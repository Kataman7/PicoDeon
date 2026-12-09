#ifndef PICODEON_KEYMAP_H
#define PICODEON_KEYMAP_H

#include <stdbool.h>
#include <stdint.h>
#include "picodeon_protocol.h"

typedef struct {
    device_settings_t settings;
    slot_keymap_t     slots[NUM_SLOTS];
    custom_chord_t    custom_chords[MAX_CUSTOM_CHORDS];
} picodeon_config_t;

extern picodeon_config_t g_config;

void keymap_load_defaults(void);
void keymap_sanitize_settings(device_settings_t *s);
void keymap_sanitize_entry(key_entry_t *e);
void keymap_sanitize_custom_chords(custom_chord_t chords[MAX_CUSTOM_CHORDS]);

const key_entry_t *keymap_get_entry(uint8_t slot, uint8_t layer, uint8_t key_idx);
bool keymap_set_entry(uint8_t slot, uint8_t layer, uint8_t key_idx, key_entry_t entry);
bool keymap_set_layer(uint8_t slot, uint8_t layer, const key_entry_t entries[MATRIX_KEYS]);
bool keymap_set_custom_chords(const custom_chord_t chords[MAX_CUSTOM_CHORDS]);
uint8_t keymap_resolve_chord(
    uint8_t root_midi,
    uint8_t chord_id,
    int8_t octave_shift,
    int8_t transpose_shift,
    uint8_t out_notes[CHORD_MAX_NOTES]
);

#endif /* PICODEON_KEYMAP_H */
