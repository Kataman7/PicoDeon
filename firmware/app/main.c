#include "pico/stdlib.h"
#include "pico/time.h"
#include "tusb.h"

#include "board_picodeon.h"
#include "keymap.h"
#include "storage.h"
#include "matrix.h"
#include "midi_engine.h"
#include "ota.h"
#include "protocol.h"

__attribute__((used)) const fw_info_tag_t g_fw_info_tag = {
    .magic            = FW_INFO_TAG_MAGIC,
    .version_major    = FW_VERSION_MAJOR,
    .version_minor    = FW_VERSION_MINOR,
    .version_patch    = FW_VERSION_PATCH,
    .protocol_version = PROTOCOL_VERSION,
    .hw_rev           = HW_REV,
    .reserved         = { 0, 0, 0 }
};

int main(void) {
    storage_load();
    matrix_init(midi_engine_on_key);
    midi_engine_init();
    ota_init();
    protocol_init();

    tusb_init();

    uint32_t last_scan_us = time_us_32();

    while (true) {
        tud_task();
        protocol_poll();

        uint32_t now_us = time_us_32();
        if ((uint32_t)(now_us - last_scan_us) >= MATRIX_SCAN_INTERVAL_US) {
            last_scan_us = now_us;
            matrix_scan(now_us);
        }

        ota_poll_reboot();
    }

    return 0;
}
