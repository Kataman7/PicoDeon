#include "ota.h"
#include "picodeon_flash_layout.h"
#include "picodeon_protocol.h"
#include "crc.h"

#include <string.h>
#include "hardware/flash.h"
#include "hardware/sync.h"
#include "hardware/watchdog.h"
#include "pico/time.h"

static bool     ota_active = false;
static uint32_t ota_expected_size = 0;
static uint32_t ota_expected_crc = 0;
static uint8_t  ota_ver_maj = 0;
static uint8_t  ota_ver_min = 0;
static uint8_t  ota_ver_pat = 0;
static uint32_t ota_written = 0;
static uint32_t sector_base_offset = 0;
static size_t   sector_fill = 0;
static uint8_t  sector_buf[RP2040_FLASH_SECTOR_SIZE];

static bool            reboot_scheduled = false;
static absolute_time_t reboot_deadline;

static void __no_inline_not_in_flash_func(flash_write_4k_sector)(uint32_t flash_offset, const uint8_t *buf) {
    uint32_t ints = save_and_disable_interrupts();
    flash_range_erase(flash_offset, RP2040_FLASH_SECTOR_SIZE);
    flash_range_program(flash_offset, buf, RP2040_FLASH_SECTOR_SIZE);
    restore_interrupts(ints);
}

static void __no_inline_not_in_flash_func(flash_write_ota_meta)(const uint8_t *page_buf) {
    uint32_t ints = save_and_disable_interrupts();
    flash_range_erase(FLASH_OTA_META_OFFSET, FLASH_OTA_META_SIZE);
    flash_range_program(FLASH_OTA_META_OFFSET, page_buf, RP2040_FLASH_PAGE_SIZE);
    restore_interrupts(ints);
}

void ota_init(void) {
    ota_active = false;
    ota_expected_size = 0;
    ota_expected_crc = 0;
    ota_written = 0;
    sector_base_offset = 0;
    sector_fill = 0;
    reboot_scheduled = false;
}

uint8_t ota_begin(uint32_t size, uint32_t crc32, uint8_t maj, uint8_t min, uint8_t pat) {
    if (size <= APP_VTOR_OFFSET + 8u || size > FLASH_SLOT_SIZE) {
        return PROTO_STATUS_ERR_OTA_SIZE;
    }
    ota_active = true;
    ota_expected_size = size;
    ota_expected_crc = crc32;
    ota_ver_maj = maj;
    ota_ver_min = min;
    ota_ver_pat = pat;
    ota_written = 0;
    sector_base_offset = 0;
    sector_fill = 0;
    memset(sector_buf, 0xFF, sizeof(sector_buf));
    return PROTO_STATUS_OK;
}

uint8_t ota_chunk(uint32_t offset, const uint8_t *data, size_t len, uint32_t *next_offset) {
    if (!ota_active) {
        return PROTO_STATUS_ERR_OTA_STATE;
    }
    if (offset != ota_written || len == 0u || (offset + len) > ota_expected_size) {
        if (next_offset) *next_offset = ota_written;
        return PROTO_STATUS_ERR_BAD_ARG;
    }

    size_t pos = 0;
    while (pos < len) {
        size_t space = RP2040_FLASH_SECTOR_SIZE - sector_fill;
        size_t take = len - pos;
        if (take > space) take = space;

        memcpy(sector_buf + sector_fill, data + pos, take);
        sector_fill += take;
        pos += take;

        if (sector_fill == RP2040_FLASH_SECTOR_SIZE) {
            flash_write_4k_sector(FLASH_SLOT_B_OFFSET + sector_base_offset, sector_buf);
            sector_base_offset += RP2040_FLASH_SECTOR_SIZE;
            sector_fill = 0;
            memset(sector_buf, 0xFF, sizeof(sector_buf));
        }
    }

    ota_written += (uint32_t)len;
    if (next_offset) *next_offset = ota_written;
    return PROTO_STATUS_OK;
}

uint8_t ota_finish(void) {
    if (!ota_active || ota_written != ota_expected_size) {
        ota_active = false;
        return PROTO_STATUS_ERR_OTA_STATE;
    }

    if (sector_fill > 0u) {
        flash_write_4k_sector(FLASH_SLOT_B_OFFSET + sector_base_offset, sector_buf);
        sector_fill = 0;
    }

    const uint8_t *slot_b = (const uint8_t *)(RP2040_XIP_BASE + FLASH_SLOT_B_OFFSET);
    uint32_t actual_crc = picodeon_crc32(slot_b, ota_expected_size);
    if (actual_crc != ota_expected_crc) {
        ota_active = false;
        return PROTO_STATUS_ERR_OTA_CRC;
    }

    uint8_t page_buf[RP2040_FLASH_PAGE_SIZE];
    memset(page_buf, 0xFF, sizeof(page_buf));

    ota_meta_t *meta = (ota_meta_t *)page_buf;
    meta->magic = OTA_META_MAGIC;
    meta->state = OTA_STATE_PENDING;
    meta->image_size = ota_expected_size;
    meta->image_crc32 = ota_expected_crc;
    meta->version_major = ota_ver_maj;
    meta->version_minor = ota_ver_min;
    meta->version_patch = ota_ver_pat;
    meta->reserved = 0u;
    meta->meta_crc32 = picodeon_crc32((const uint8_t *)meta, offsetof(ota_meta_t, meta_crc32));

    flash_write_ota_meta(page_buf);

    const ota_meta_t *verify = (const ota_meta_t *)(RP2040_XIP_BASE + FLASH_OTA_META_OFFSET);
    if (verify->magic != OTA_META_MAGIC || verify->state != OTA_STATE_PENDING ||
        verify->meta_crc32 != meta->meta_crc32) {
        ota_active = false;
        return PROTO_STATUS_ERR_FLASH;
    }

    ota_active = false;
    reboot_scheduled = true;
    reboot_deadline = make_timeout_time_ms(120);
    return PROTO_STATUS_OK;
}

void ota_poll_reboot(void) {
    if (reboot_scheduled && absolute_time_diff_us(get_absolute_time(), reboot_deadline) <= 0) {
        reboot_scheduled = false;
        watchdog_reboot(0, 0, 10);
    }
}
