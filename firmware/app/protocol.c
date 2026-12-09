#include "protocol.h"
#include "board_picodeon.h"
#include "picodeon_protocol.h"
#include "keymap.h"
#include "storage.h"
#include "midi_engine.h"
#include "ota.h"
#include "crc.h"
#include "sysex_codec.h"

#include <string.h>
#include "pico/unique_id.h"
#include "pico/bootrom.h"
#include "pico/time.h"
#include "tusb.h"

#define SYSEX_RX_MAX 384u
#define SYSEX_TX_MAX 384u
#define RAW_BUF_MAX  256u

static bool     telemetry_enabled = false;
static bool     in_sysex = false;
static uint16_t sysex_len = 0;
static uint8_t  sysex_rx_buf[SYSEX_RX_MAX];

static bool            bootsel_pending = false;
static absolute_time_t bootsel_deadline;

static void usb_midi_write_all(const uint8_t *buf, uint32_t len) {
    if (!tud_mounted() || len == 0u) return;
    uint32_t sent = 0u;
    absolute_time_t deadline = make_timeout_time_ms(50);
    while (sent < len && tud_mounted()) {
        uint32_t n = tud_midi_stream_write(0, buf + sent, len - sent);
        sent += n;
        if (sent < len) {
            if (absolute_time_diff_us(get_absolute_time(), deadline) <= 0) break;
            tud_task();
        }
    }
}

static void send_framed_response(uint8_t cmd, uint8_t seq, const uint8_t *raw, size_t raw_len) {
    uint8_t tx[SYSEX_TX_MAX];
    uint8_t crc_input[2u + RAW_BUF_MAX];

    if (raw_len > RAW_BUF_MAX) return;

    crc_input[0] = (uint8_t)(cmd & 0x7Fu);
    crc_input[1] = (uint8_t)(seq & 0x7Fu);
    if (raw_len > 0u && raw) {
        memcpy(crc_input + 2u, raw, raw_len);
    }
    uint8_t crc7 = (uint8_t)(picodeon_crc8(crc_input, 2u + raw_len) & 0x7Fu);

    size_t pos = 0u;
    tx[pos++] = SYSEX_START;
    tx[pos++] = SYSEX_MFG_ID;
    tx[pos++] = SYSEX_PROD_P;
    tx[pos++] = SYSEX_PROD_D;
    tx[pos++] = (uint8_t)(cmd & 0x7Fu);
    tx[pos++] = (uint8_t)(seq & 0x7Fu);

    if (raw_len > 0u && raw) {
        size_t enc_len = sysex_7bit_encode(raw, raw_len, tx + pos, sizeof(tx) - pos - 2u);
        if (enc_len == 0u) return;
        pos += enc_len;
    }

    tx[pos++] = crc7;
    tx[pos++] = SYSEX_END;
    usb_midi_write_all(tx, (uint32_t)pos);
}

static void send_status(uint8_t cmd, uint8_t seq, uint8_t status) {
    send_framed_response(cmd, seq, &status, 1u);
}

static inline uint32_t read_u32_le(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static inline void write_u32_le(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)(v & 0xFFu);
    p[1] = (uint8_t)((v >> 8) & 0xFFu);
    p[2] = (uint8_t)((v >> 16) & 0xFFu);
    p[3] = (uint8_t)((v >> 24) & 0xFFu);
}

static void handle_command(uint8_t cmd, uint8_t seq, const uint8_t *raw, size_t raw_len) {
    switch (cmd) {
        case CMD_GET_INFO: {
            uint8_t resp[20];
            pico_unique_board_id_t uid;
            pico_get_unique_board_id(&uid);

            resp[0] = g_fw_info_tag.version_major;
            resp[1] = g_fw_info_tag.version_minor;
            resp[2] = g_fw_info_tag.version_patch;
            resp[3] = g_fw_info_tag.protocol_version;
            resp[4] = g_fw_info_tag.hw_rev;
            resp[5] = MATRIX_ROWS;
            resp[6] = MATRIX_COLS;
            resp[7] = NUM_SLOTS;
            resp[8] = midi_engine_get_active_slot();
            resp[9] = (uint8_t)(midi_engine_get_octave() + 64);
            resp[10] = (uint8_t)(midi_engine_get_transpose() + 64);
            resp[11] = midi_engine_get_active_layer();
            memcpy(resp + 12, uid.id, PICO_UNIQUE_BOARD_ID_SIZE_BYTES);
            send_framed_response(cmd, seq, resp, sizeof(resp));
            break;
        }
        case CMD_SET_TELEMETRY: {
            if (raw_len < 1u) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            telemetry_enabled = (raw[0] != 0u);
            send_status(cmd, seq, PROTO_STATUS_OK);
            if (telemetry_enabled) {
                protocol_emit_state(
                    midi_engine_get_active_slot(),
                    midi_engine_get_octave(),
                    midi_engine_get_transpose(),
                    midi_engine_get_active_layer()
                );
            }
            break;
        }
        case CMD_GET_LAYER: {
            if (raw_len < 2u || raw[0] >= NUM_SLOTS || raw[1] >= NUM_LAYERS) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            uint8_t resp[2u + MATRIX_KEYS * sizeof(key_entry_t)];
            resp[0] = raw[0];
            resp[1] = raw[1];
            memcpy(resp + 2u, g_config.slots[raw[0]].layers[raw[1]], MATRIX_KEYS * sizeof(key_entry_t));
            send_framed_response(cmd, seq, resp, sizeof(resp));
            break;
        }
        case CMD_SET_KEY: {
            if (raw_len < 6u) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            key_entry_t e = { raw[3], raw[4], raw[5] };
            bool ok = keymap_set_entry(raw[0], raw[1], raw[2], e);
            send_status(cmd, seq, ok ? PROTO_STATUS_OK : PROTO_STATUS_ERR_BAD_ARG);
            break;
        }
        case CMD_SET_LAYER: {
            if (raw_len < 2u + MATRIX_KEYS * sizeof(key_entry_t)) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            bool ok = keymap_set_layer(raw[0], raw[1], (const key_entry_t *)(raw + 2u));
            send_status(cmd, seq, ok ? PROTO_STATUS_OK : PROTO_STATUS_ERR_BAD_ARG);
            break;
        }
        case CMD_SET_ACTIVE_SLOT: {
            if (raw_len < 1u || raw[0] >= NUM_SLOTS) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            midi_engine_set_active_slot(raw[0]);
            send_status(cmd, seq, PROTO_STATUS_OK);
            break;
        }
        case CMD_GET_SETTINGS: {
            send_framed_response(cmd, seq, (const uint8_t *)&g_config.settings, sizeof(device_settings_t));
            break;
        }
        case CMD_SET_SETTINGS: {
            if (raw_len < sizeof(device_settings_t)) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            midi_engine_all_notes_off();
            memcpy(&g_config.settings, raw, sizeof(device_settings_t));
            keymap_sanitize_settings(&g_config.settings);
            midi_engine_apply_settings();
            send_status(cmd, seq, PROTO_STATUS_OK);
            break;
        }
        case CMD_SAVE_CONFIG: {
            bool ok = storage_save();
            send_status(cmd, seq, ok ? PROTO_STATUS_OK : PROTO_STATUS_ERR_FLASH);
            break;
        }
        case CMD_RELOAD_CONFIG: {
            midi_engine_all_notes_off();
            storage_load();
            midi_engine_apply_settings();
            send_status(cmd, seq, PROTO_STATUS_OK);
            if (telemetry_enabled) {
                protocol_emit_state(
                    midi_engine_get_active_slot(),
                    midi_engine_get_octave(),
                    midi_engine_get_transpose(),
                    midi_engine_get_active_layer()
                );
            }
            break;
        }
        case CMD_FACTORY_RESET: {
            midi_engine_all_notes_off();
            bool ok = storage_factory_reset();
            midi_engine_apply_settings();
            send_status(cmd, seq, ok ? PROTO_STATUS_OK : PROTO_STATUS_ERR_FLASH);
            break;
        }
        case CMD_GET_CHORDS: {
            send_framed_response(
                cmd,
                seq,
                (const uint8_t *)g_config.custom_chords,
                MAX_CUSTOM_CHORDS * sizeof(custom_chord_t)
            );
            break;
        }
        case CMD_SET_CHORDS: {
            if (raw_len < MAX_CUSTOM_CHORDS * sizeof(custom_chord_t)) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            midi_engine_all_notes_off();
            bool ok = keymap_set_custom_chords((const custom_chord_t *)raw);
            send_status(cmd, seq, ok ? PROTO_STATUS_OK : PROTO_STATUS_ERR_BAD_ARG);
            break;
        }
        case CMD_OTA_BEGIN: {
            if (raw_len < 11u) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            midi_engine_all_notes_off();
            uint32_t size = read_u32_le(raw);
            uint32_t crc32 = read_u32_le(raw + 4u);
            uint8_t st = ota_begin(size, crc32, raw[8], raw[9], raw[10]);
            uint8_t resp[2] = { st, OTA_MAX_CHUNK_RAW_BYTES };
            send_framed_response(cmd, seq, resp, sizeof(resp));
            break;
        }
        case CMD_OTA_CHUNK: {
            if (raw_len < 5u) {
                send_status(cmd, seq, PROTO_STATUS_ERR_BAD_ARG);
                break;
            }
            uint32_t offset = read_u32_le(raw);
            uint32_t next_off = 0u;
            uint8_t st = ota_chunk(offset, raw + 4u, raw_len - 4u, &next_off);
            uint8_t resp[5];
            resp[0] = st;
            write_u32_le(resp + 1u, next_off);
            send_framed_response(cmd, seq, resp, sizeof(resp));
            break;
        }
        case CMD_OTA_FINISH: {
            uint8_t st = ota_finish();
            send_status(cmd, seq, st);
            break;
        }
        case CMD_REBOOT_BOOTSEL: {
            send_status(cmd, seq, PROTO_STATUS_OK);
            protocol_request_bootsel();
            break;
        }
        default:
            send_status(cmd, seq, PROTO_STATUS_ERR_UNKNOWN);
            break;
    }
}

static void process_sysex_frame(const uint8_t *frame, size_t len) {
    /* Minimum frame: 7D 50 44 <cmd> <seq> <crc8> -> 6 inner bytes */
    if (len < 6u) return;
    if (frame[0] != SYSEX_MFG_ID || frame[1] != SYSEX_PROD_P || frame[2] != SYSEX_PROD_D) {
        return;
    }

    uint8_t cmd = frame[3];
    uint8_t seq = frame[4];
    uint8_t rx_crc = frame[len - 1u];

    uint8_t raw[RAW_BUF_MAX];
    size_t raw_len = 0u;
    size_t enc_len = len - 6u;
    if (!sysex_7bit_decode(frame + 5u, enc_len, raw, sizeof(raw), &raw_len)) {
        send_status(cmd, seq, PROTO_STATUS_ERR_BAD_FRAME);
        return;
    }

    uint8_t crc_input[2u + RAW_BUF_MAX];
    crc_input[0] = cmd;
    crc_input[1] = seq;
    if (raw_len > 0u) memcpy(crc_input + 2u, raw, raw_len);
    uint8_t calc_crc = (uint8_t)(picodeon_crc8(crc_input, 2u + raw_len) & 0x7Fu);

    if (calc_crc != rx_crc) {
        send_status(cmd, seq, PROTO_STATUS_ERR_BAD_FRAME);
        return;
    }

    handle_command(cmd, seq, raw, raw_len);
}

void protocol_init(void) {
    telemetry_enabled = false;
    in_sysex = false;
    sysex_len = 0;
    bootsel_pending = false;
}

void protocol_set_telemetry(bool enabled) {
    telemetry_enabled = enabled;
}

bool protocol_telemetry_enabled(void) {
    return telemetry_enabled;
}

void protocol_emit_matrix(uint8_t key_idx, bool pressed, uint8_t layer, uint8_t midi_note) {
    if (!telemetry_enabled || !tud_mounted()) return;
    uint8_t msg[8] = {
        SYSEX_START,
        SYSEX_MFG_ID,
        SYSEX_PROD_P,
        SYSEX_PROD_D,
        EVT_MATRIX,
        (uint8_t)(key_idx & 0x7Fu),
        (uint8_t)((pressed ? 1u : 0u) | ((layer & 1u) << 1)),
        (uint8_t)(midi_note & 0x7Fu)
    };
    uint8_t full[9];
    memcpy(full, msg, 8);
    full[8] = SYSEX_END;
    tud_midi_stream_write(0, full, sizeof(full));
}

void protocol_emit_state(uint8_t active_slot, int8_t octave, int8_t transpose, uint8_t active_layer) {
    if (!telemetry_enabled || !tud_mounted()) return;
    uint8_t msg[10] = {
        SYSEX_START,
        SYSEX_MFG_ID,
        SYSEX_PROD_P,
        SYSEX_PROD_D,
        EVT_STATE,
        (uint8_t)(active_slot & 0x0Fu),
        (uint8_t)((octave + 64) & 0x7Fu),
        (uint8_t)((transpose + 64) & 0x7Fu),
        (uint8_t)(active_layer & 0x01u),
        SYSEX_END
    };
    tud_midi_stream_write(0, msg, sizeof(msg));
}

void protocol_request_bootsel(void) {
    bootsel_pending = true;
    bootsel_deadline = make_timeout_time_ms(80);
}

void protocol_poll(void) {
    if (bootsel_pending && absolute_time_diff_us(get_absolute_time(), bootsel_deadline) <= 0) {
        bootsel_pending = false;
        reset_usb_boot(0, 0);
    }

    uint8_t buf[64];
    while (tud_midi_available()) {
        uint32_t count = tud_midi_stream_read(buf, sizeof(buf));
        for (uint32_t i = 0; i < count; i++) {
            uint8_t b = buf[i];
            if (b >= 0xF8u) {
                /* MIDI System Real-Time message: allowed anywhere without breaking SysEx */
                continue;
            }
            if (b == SYSEX_START) {
                in_sysex = true;
                sysex_len = 0;
            } else if (b == SYSEX_END) {
                if (in_sysex) {
                    in_sysex = false;
                    process_sysex_frame(sysex_rx_buf, sysex_len);
                    sysex_len = 0;
                }
            } else if (b & 0x80u) {
                /* Any other status byte aborts current SysEx */
                in_sysex = false;
                sysex_len = 0;
            } else if (in_sysex) {
                if (sysex_len < SYSEX_RX_MAX) {
                    sysex_rx_buf[sysex_len++] = b;
                } else {
                    in_sysex = false;
                    sysex_len = 0;
                }
            }
        }
    }
}

void tud_umount_cb(void) {
    telemetry_enabled = false;
    midi_engine_all_notes_off();
}
