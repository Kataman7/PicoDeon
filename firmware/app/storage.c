#include "storage.h"
#include "keymap.h"
#include "picodeon_flash_layout.h"
#include "crc.h"

#include <string.h>
#include "hardware/flash.h"
#include "hardware/sync.h"
#include "pico/stdlib.h"

#define CONFIG_RECORD_MAGIC   0x50444346u /* "PDCF" */
#define CONFIG_FORMAT_VERSION 5u

typedef struct __attribute__((packed)) {
    uint32_t          magic;
    uint32_t          format_version;
    uint32_t          seq;
    picodeon_config_t config;
    uint32_t          crc32;
} flash_config_record_t;

/* Pad programming size up to 256-byte RP2040 flash page boundary */
#define CONFIG_PROGRAM_BYTES \
    (((sizeof(flash_config_record_t) + RP2040_FLASH_PAGE_SIZE - 1u) / RP2040_FLASH_PAGE_SIZE) * RP2040_FLASH_PAGE_SIZE)

_Static_assert(CONFIG_PROGRAM_BYTES <= FLASH_CONFIG_BANK_SIZE, "Config record exceeds 4 KB flash bank");

static uint32_t current_seq = 0;
static uint8_t  next_bank = 0;
static uint8_t  write_buf[CONFIG_PROGRAM_BYTES];

static bool record_is_valid(const flash_config_record_t *rec) {
    if (rec->magic != CONFIG_RECORD_MAGIC) return false;
    if (rec->format_version != CONFIG_FORMAT_VERSION) return false;
    uint32_t calc = picodeon_crc32((const uint8_t *)rec, offsetof(flash_config_record_t, crc32));
    return calc == rec->crc32;
}

static void sanitize_loaded_config(void) {
    keymap_sanitize_settings(&g_config.settings);
    for (uint8_t s = 0; s < NUM_SLOTS; s++) {
        for (uint8_t l = 0; l < NUM_LAYERS; l++) {
            for (uint8_t k = 0; k < MATRIX_KEYS; k++) {
                keymap_sanitize_entry(&g_config.slots[s].layers[l][k]);
            }
        }
    }
    keymap_sanitize_custom_chords(g_config.custom_chords);
}

void storage_load(void) {
    const flash_config_record_t *b0 = (const flash_config_record_t *)(RP2040_XIP_BASE + FLASH_CONFIG_BANK0_OFFSET);
    const flash_config_record_t *b1 = (const flash_config_record_t *)(RP2040_XIP_BASE + FLASH_CONFIG_BANK1_OFFSET);

    bool v0 = record_is_valid(b0);
    bool v1 = record_is_valid(b1);

    const flash_config_record_t *best = NULL;
    if (v0 && v1) {
        if ((int32_t)(b1->seq - b0->seq) >= 0) {
            best = b1;
            next_bank = 0;
        } else {
            best = b0;
            next_bank = 1;
        }
    } else if (v0) {
        best = b0;
        next_bank = 1;
    } else if (v1) {
        best = b1;
        next_bank = 0;
    }

    if (best) {
        memcpy(&g_config, &best->config, sizeof(g_config));
        current_seq = best->seq;
        sanitize_loaded_config();
    } else {
        keymap_load_defaults();
        current_seq = 0;
        next_bank = 0;
    }
}

static void __no_inline_not_in_flash_func(flash_program_config)(uint32_t offset, const uint8_t *buf, size_t len) {
    uint32_t ints = save_and_disable_interrupts();
    flash_range_erase(offset, FLASH_CONFIG_BANK_SIZE);
    flash_range_program(offset, buf, len);
    restore_interrupts(ints);
}

bool storage_save(void) {
    memset(write_buf, 0xFF, sizeof(write_buf));

    flash_config_record_t *rec = (flash_config_record_t *)write_buf;
    rec->magic = CONFIG_RECORD_MAGIC;
    rec->format_version = CONFIG_FORMAT_VERSION;
    rec->seq = ++current_seq;
    memcpy(&rec->config, &g_config, sizeof(g_config));
    rec->crc32 = picodeon_crc32((const uint8_t *)rec, offsetof(flash_config_record_t, crc32));

    uint32_t offset = (next_bank == 0u) ? FLASH_CONFIG_BANK0_OFFSET : FLASH_CONFIG_BANK1_OFFSET;
    flash_program_config(offset, write_buf, sizeof(write_buf));

    const flash_config_record_t *verify = (const flash_config_record_t *)(RP2040_XIP_BASE + offset);
    if (!record_is_valid(verify)) {
        return false;
    }

    next_bank ^= 1u;
    return true;
}

bool storage_factory_reset(void) {
    keymap_load_defaults();
    return storage_save();
}
