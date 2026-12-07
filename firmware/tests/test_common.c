#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "../common/crc.h"
#include "../common/sysex_codec.h"
#include "../common/picodeon_protocol.h"
#include "../common/picodeon_flash_layout.h"
#include "../app/keymap.h"

int main(void) {
    /* Verify struct sizes */
    assert(NUM_SLOTS == 7u);
    assert(sizeof(key_entry_t) == 3);
    assert(sizeof(slot_keymap_t) == 2 * 60 * 3); /* 360 */
    assert(sizeof(slot_keymap_t) * NUM_SLOTS < 4096u);
    assert(sizeof(device_settings_t) == 8);
    assert(sizeof(ota_meta_t) == 24);

    /* Standard CRC32 test vector: "123456789" -> 0xCBF43926 */
    const uint8_t vec[] = "123456789";
    uint32_t c32 = picodeon_crc32(vec, 9);
    assert(c32 == 0xCBF43926u);

    /* Incremental CRC32 */
    uint32_t c32_part = picodeon_crc32_update(0u, vec, 4);
    c32_part = picodeon_crc32_update(c32_part, vec + 4, 5);
    assert(c32_part == 0xCBF43926u);

    /* Standard CRC8 poly 0x07 init 0x00 test vector: "123456789" -> 0xF4 */
    uint8_t c8 = picodeon_crc8(vec, 9);
    assert(c8 == 0xF4u);

    /* 7-bit SysEx codec round-trip across lengths 0..200 with high bits set */
    uint8_t raw[200];
    uint8_t enc[256];
    uint8_t dec[200];
    for (size_t i = 0; i < sizeof(raw); i++) {
        raw[i] = (uint8_t)((i * 37u + 0x80u) & 0xFFu);
    }

    for (size_t len = 0; len <= sizeof(raw); len++) {
        size_t expected_len = sysex_7bit_encoded_len(len);
        size_t enc_len = sysex_7bit_encode(raw, len, enc, sizeof(enc));
        assert(enc_len == expected_len);
        for (size_t j = 0; j < enc_len; j++) {
            assert((enc[j] & 0x80u) == 0); /* strictly 7-bit safe */
        }
        size_t dec_len = 999;
        int ok = sysex_7bit_decode(enc, enc_len, dec, sizeof(dec), &dec_len);
        assert(ok == 1);
        assert(dec_len == len);
        if (len > 0) {
            assert(memcmp(raw, dec, len) == 0);
        }
    }

    /* Invalid 7-bit input rejection */
    uint8_t bad1[] = {0x80, 0x01};
    size_t out_len = 0;
    assert(sysex_7bit_decode(bad1, 2, dec, sizeof(dec), &out_len) == 0);
    uint8_t bad2[] = {0x00}; /* trailing MSB without payload */
    assert(sysex_7bit_decode(bad2, 1, dec, sizeof(dec), &out_len) == 0);

    /* Keymap defaults & sanitization tests */
    keymap_load_defaults();
    assert(g_config.settings.active_slot == 0u);
    assert(g_config.settings.velocity == 100u);

    /* C-System [0,0]=OCT-, [2,0]=OCT+, [4,0]=FN, [0,1]=G3 (55) */
    assert(keymap_get_entry(0, 0, 0)->type == ACT_OCTAVE_DOWN);
    assert(keymap_get_entry(0, 0, 24)->type == ACT_OCTAVE_UP);
    assert(keymap_get_entry(0, 0, 48)->type == ACT_FN);
    assert(keymap_get_entry(0, 0, 1)->type == ACT_NOTE);
    assert(keymap_get_entry(0, 0, 1)->param1 == 55u);

    /* Blank custom slots (4, 5, 6): musical keys empty, controls & Fn slot switching preserved */
    for (uint8_t s = 4; s < NUM_SLOTS; s++) {
        assert(keymap_get_entry(s, 0, 0)->type == ACT_OCTAVE_DOWN);
        assert(keymap_get_entry(s, 0, 24)->type == ACT_OCTAVE_UP);
        assert(keymap_get_entry(s, 0, 48)->type == ACT_FN);
        assert(keymap_get_entry(s, 0, 1)->type == ACT_NONE);
        assert(keymap_get_entry(s, 1, 0)->type == ACT_BOOTLOADER);
        for (uint8_t target = 0; target < NUM_SLOTS; target++) {
            const key_entry_t *slot_key = keymap_get_entry(s, 1, (uint8_t)(1u + target));
            assert(slot_key->type == ACT_SLOT_SET);
            assert(slot_key->param1 == target);
        }
    }

    /* Bounds checking & sanitization */
    assert(keymap_get_entry(NUM_SLOTS, 0, 0) == NULL);
    assert(keymap_set_entry(NUM_SLOTS, 0, 0, (key_entry_t){ ACT_NOTE, 60, 0 }) == false);
    assert(keymap_set_entry(0, NUM_LAYERS, 0, (key_entry_t){ ACT_NOTE, 60, 0 }) == false);
    assert(keymap_set_entry(0, 0, MATRIX_KEYS, (key_entry_t){ ACT_NOTE, 60, 0 }) == false);
    assert(keymap_set_entry(4, 0, 1, (key_entry_t){ ACT_NOTE, 200, 99 }) == true);
    assert(keymap_get_entry(4, 0, 1)->param1 == 127u);
    assert(keymap_get_entry(4, 0, 1)->param2 == 0u);

    device_settings_t bad_cfg = {
        .midi_channel = 20,
        .velocity = 0,
        .default_octave = -9,
        .default_transpose = 25,
        .active_slot = 99,
        .debounce_press_ms = 50,
        .debounce_release_ms = 40,
        .dup_note_mode = 5
    };
    keymap_sanitize_settings(&bad_cfg);
    assert(bad_cfg.midi_channel == 0u);
    assert(bad_cfg.velocity == 1u);
    assert(bad_cfg.default_octave == -3);
    assert(bad_cfg.default_transpose == 12);
    assert(bad_cfg.active_slot == 0u);
    assert(bad_cfg.debounce_press_ms == 30u);
    assert(bad_cfg.debounce_release_ms == 30u);
    assert(bad_cfg.dup_note_mode == DUP_NOTE_HOLD);

    key_entry_t bad_act = { ACT_MAX, 42, 7 };
    keymap_sanitize_entry(&bad_act);
    assert(bad_act.type == ACT_NONE && bad_act.param1 == 0 && bad_act.param2 == 0);

    key_entry_t bad_slot_act = { ACT_SLOT_SET, 99, 5 };
    keymap_sanitize_entry(&bad_slot_act);
    assert(bad_slot_act.type == ACT_SLOT_SET && bad_slot_act.param1 == 0 && bad_slot_act.param2 == 0);

    key_entry_t layer_buf[MATRIX_KEYS];
    for (size_t i = 0; i < MATRIX_KEYS; i++) {
        layer_buf[i] = (key_entry_t){ ACT_MIDI_CC, 200, 150 };
    }
    assert(keymap_set_layer(NUM_SLOTS, 0, layer_buf) == false);
    assert(keymap_set_layer(6, 1, NULL) == false);
    assert(keymap_set_layer(6, 1, layer_buf) == true);
    assert(keymap_get_entry(6, 1, 10)->type == ACT_MIDI_CC);
    assert(keymap_get_entry(6, 1, 10)->param1 == 127u);
    assert(keymap_get_entry(6, 1, 10)->param2 == 127u);

    printf("test_common passed! crc32=0x%08X crc8=0x%02X\n", c32, c8);
    return 0;
}
