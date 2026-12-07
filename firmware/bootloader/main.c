#include <stdint.h>
#include <stdbool.h>
#include <string.h>

#include "pico/stdlib.h"
#include "pico/bootrom.h"
#include "hardware/flash.h"
#include "hardware/sync.h"
#include "hardware/gpio.h"
#include "hardware/structs/scb.h"
#include "hardware/structs/systick.h"

#include "picodeon_flash_layout.h"
#include "crc.h"

#define BOOTMAGIC_ROW_PIN  0u
#define BOOTMAGIC_COL_PIN  5u

static uint8_t sector_buf[RP2040_FLASH_SECTOR_SIZE];

static bool check_bootmagic(void) {
    gpio_init(BOOTMAGIC_ROW_PIN);
    gpio_set_dir(BOOTMAGIC_ROW_PIN, GPIO_OUT);
    gpio_put(BOOTMAGIC_ROW_PIN, 0);

    gpio_init(BOOTMAGIC_COL_PIN);
    gpio_set_dir(BOOTMAGIC_COL_PIN, GPIO_IN);
    gpio_pull_up(BOOTMAGIC_COL_PIN);

    busy_wait_us_32(100);

    bool pressed = true;
    for (int i = 0; i < 8; i++) {
        if (gpio_get(BOOTMAGIC_COL_PIN)) {
            pressed = false;
            break;
        }
        busy_wait_us_32(50);
    }

    gpio_deinit(BOOTMAGIC_ROW_PIN);
    gpio_deinit(BOOTMAGIC_COL_PIN);
    return pressed;
}

static void __no_inline_not_in_flash_func(flash_erase_sector)(uint32_t flash_offset) {
    uint32_t ints = save_and_disable_interrupts();
    flash_range_erase(flash_offset, RP2040_FLASH_SECTOR_SIZE);
    restore_interrupts(ints);
}

static void __no_inline_not_in_flash_func(flash_write_sector)(uint32_t flash_offset, const uint8_t *ram_buf) {
    uint32_t ints = save_and_disable_interrupts();
    flash_range_erase(flash_offset, RP2040_FLASH_SECTOR_SIZE);
    flash_range_program(flash_offset, ram_buf, RP2040_FLASH_SECTOR_SIZE);
    restore_interrupts(ints);
}

static bool ota_meta_is_valid(const ota_meta_t *meta) {
    if (meta->magic != OTA_META_MAGIC) return false;
    uint32_t calc = picodeon_crc32((const uint8_t *)meta, offsetof(ota_meta_t, meta_crc32));
    return calc == meta->meta_crc32;
}

static void process_pending_ota(void) {
    const ota_meta_t *meta = (const ota_meta_t *)(RP2040_XIP_BASE + FLASH_OTA_META_OFFSET);
    if (!ota_meta_is_valid(meta)) return;
    if (meta->state != OTA_STATE_PENDING) return;

    uint32_t size = meta->image_size;
    uint32_t expected_crc = meta->image_crc32;

    if (size <= APP_VTOR_OFFSET + 8u || size > FLASH_SLOT_SIZE) {
        flash_erase_sector(FLASH_OTA_META_OFFSET);
        return;
    }

    /* Verify Slot B image integrity before touching Slot A */
    const uint8_t *slot_b = (const uint8_t *)(RP2040_XIP_BASE + FLASH_SLOT_B_OFFSET);
    if (picodeon_crc32(slot_b, size) != expected_crc) {
        flash_erase_sector(FLASH_OTA_META_OFFSET);
        return;
    }

    /* Copy Slot B -> Slot A in 4 KB sectors */
    for (uint32_t offset = 0; offset < size; offset += RP2040_FLASH_SECTOR_SIZE) {
        uint32_t chunk = size - offset;
        if (chunk > RP2040_FLASH_SECTOR_SIZE) chunk = RP2040_FLASH_SECTOR_SIZE;

        memset(sector_buf, 0xFF, sizeof(sector_buf));
        memcpy(sector_buf, slot_b + offset, chunk);
        flash_write_sector(FLASH_SLOT_A_OFFSET + offset, sector_buf);
    }

    /* Verify Slot A after copy; only clear OTA meta if Slot A is valid */
    const uint8_t *slot_a = (const uint8_t *)(RP2040_XIP_BASE + FLASH_SLOT_A_OFFSET);
    if (picodeon_crc32(slot_a, size) == expected_crc) {
        flash_erase_sector(FLASH_OTA_META_OFFSET);
    }
}

static bool app_vectors_valid(void) {
    const uint32_t *vtor = (const uint32_t *)APP_VTOR_ADDR;
    uint32_t sp = vtor[0];
    uint32_t reset_handler = vtor[1];

    if (sp < 0x20000000u || sp > 0x20042000u) return false;
    if ((reset_handler & 1u) == 0u) return false;
    if (reset_handler < APP_VTOR_ADDR || reset_handler >= (APP_BASE_ADDR + FLASH_SLOT_SIZE)) return false;
    return true;
}

static void __attribute__((noreturn)) jump_to_app(void) {
    const uint32_t *vtor = (const uint32_t *)APP_VTOR_ADDR;
    uint32_t sp = vtor[0];
    uint32_t reset_handler = vtor[1];

    /* Disable SysTick & all NVIC interrupts before switching VTOR */
    systick_hw->csr = 0;
    *(volatile uint32_t *)0xE000E180u = 0xFFFFFFFFu; /* NVIC_ICER */
    *(volatile uint32_t *)0xE000E280u = 0xFFFFFFFFu; /* NVIC_ICPR */

    scb_hw->vtor = APP_VTOR_ADDR;

    __asm volatile (
        "dsb\n"
        "isb\n"
        "msr msp, %0\n"
        "bx %1\n"
        :
        : "r"(sp), "r"(reset_handler)
        : "memory"
    );
    __builtin_unreachable();
}

int main(void) {
    if (check_bootmagic()) {
        reset_usb_boot(0, 0);
    }

    process_pending_ota();

    if (!app_vectors_valid()) {
        reset_usb_boot(0, 0);
    }

    jump_to_app();
}
