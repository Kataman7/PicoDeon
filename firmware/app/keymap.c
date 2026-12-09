#include "keymap.h"
#include <string.h>

picodeon_config_t g_config;

static inline key_entry_t K_NOTE(uint8_t midi) {
    return (key_entry_t){ ACT_NOTE, midi, 0 };
}

static inline key_entry_t K_ACT(uint8_t type, uint8_t p1, uint8_t p2) {
    return (key_entry_t){ type, p1, p2 };
}

static void init_fn_controls(slot_keymap_t *slot) {
    /* Control keys in Fn layer (matches PicoDeon keyboard-layout.json) */
    slot->layers[1][0 * MATRIX_COLS + 0] = K_ACT(ACT_BOOTLOADER, 0, 0);
    slot->layers[1][1 * MATRIX_COLS + 0] = K_ACT(ACT_TRANSPOSE_DOWN, 0, 0);
    slot->layers[1][2 * MATRIX_COLS + 0] = K_ACT(ACT_TRANSPOSE_UP, 0, 0);
    slot->layers[1][3 * MATRIX_COLS + 0] = K_ACT(ACT_TRANSPOSE_RESET, 0, 0);
    slot->layers[1][4 * MATRIX_COLS + 0] = K_ACT(ACT_NONE, 0, 0);

    /* Quick slot selection in Fn layer on top musical keys [0, 1..8] -> Slot 1..8 */
    for (uint8_t s = 0; s < NUM_SLOTS; s++) {
        slot->layers[1][0 * MATRIX_COLS + 1 + s] = K_ACT(ACT_SLOT_SET, s, 0);
    }
}

static void init_slot_controls(slot_keymap_t *slot) {
    slot->layers[0][0 * MATRIX_COLS + 0] = K_ACT(ACT_OCTAVE_DOWN, 0, 0);
    slot->layers[0][2 * MATRIX_COLS + 0] = K_ACT(ACT_OCTAVE_UP, 0, 0);
    slot->layers[0][4 * MATRIX_COLS + 0] = K_ACT(ACT_FN, 0, 0);
    init_fn_controls(slot);
}

static void init_slot_c_system(slot_keymap_t *slot) {
    memset(slot, 0, sizeof(*slot));

    static const uint8_t base_notes[MATRIX_ROWS][MATRIX_COLS] = {
        /* Row 0: [0]=OCT- then G3..Db6 (+3 semitones) */
        {  0, 55, 58, 61, 64, 67, 70, 73, 76, 79, 82, 85 },
        /* Row 1: F#3..Eb6 */
        { 54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87 },
        /* Row 2: [0]=OCT+ then Ab3..D6 */
        {  0, 56, 59, 62, 65, 68, 71, 74, 77, 80, 83, 86 },
        /* Row 3: G3..E6 */
        { 55, 58, 61, 64, 67, 70, 73, 76, 79, 82, 85, 88 },
        /* Row 4: [0]=FN then A3..Eb6 */
        {  0, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87 }
    };

    for (uint8_t r = 0; r < MATRIX_ROWS; r++) {
        for (uint8_t c = 0; c < MATRIX_COLS; c++) {
            uint8_t idx = (uint8_t)(r * MATRIX_COLS + c);
            key_entry_t e = K_NOTE(base_notes[r][c]);
            slot->layers[0][idx] = e;
            slot->layers[1][idx] = e;
        }
    }

    slot->layers[0][0 * MATRIX_COLS + 0] = K_ACT(ACT_OCTAVE_DOWN, 0, 0);
    slot->layers[0][2 * MATRIX_COLS + 0] = K_ACT(ACT_OCTAVE_UP, 0, 0);
    slot->layers[0][4 * MATRIX_COLS + 0] = K_ACT(ACT_FN, 0, 0);

    init_fn_controls(slot);
}

static void init_slot_b_system(slot_keymap_t *slot) {
    memset(slot, 0, sizeof(*slot));

    /* Classic 5-row B-System chromatic accordion */
    static const uint8_t row_starts[MATRIX_ROWS] = { 55, 56, 57, 55, 56 };
    for (uint8_t r = 0; r < MATRIX_ROWS; r++) {
        for (uint8_t c = 0; c < MATRIX_COLS; c++) {
            uint8_t idx = (uint8_t)(r * MATRIX_COLS + c);
            uint8_t note = (uint8_t)(row_starts[r] + (c - (r == 0 || r == 2 || r == 4 ? 1 : 0)) * 3);
            if ((r == 0 || r == 2 || r == 4) && c == 0) note = 0;
            key_entry_t e = K_NOTE(note);
            slot->layers[0][idx] = e;
            slot->layers[1][idx] = e;
        }
    }

    slot->layers[0][0 * MATRIX_COLS + 0] = K_ACT(ACT_OCTAVE_DOWN, 0, 0);
    slot->layers[0][2 * MATRIX_COLS + 0] = K_ACT(ACT_OCTAVE_UP, 0, 0);
    slot->layers[0][4 * MATRIX_COLS + 0] = K_ACT(ACT_FN, 0, 0);

    init_fn_controls(slot);
}

static void init_slot_isomorphic(slot_keymap_t *slot) {
    memset(slot, 0, sizeof(*slot));

    /* Wicki-Hayden inspired isomorphic layout: +2 semitones across, +5 per row up */
    static const uint8_t row_starts[MATRIX_ROWS] = { 62, 57, 52, 47, 42 };
    for (uint8_t r = 0; r < MATRIX_ROWS; r++) {
        for (uint8_t c = 0; c < MATRIX_COLS; c++) {
            uint8_t idx = (uint8_t)(r * MATRIX_COLS + c);
            int note = (int)row_starts[r] + (int)c * 2;
            if (note > 127) note = 127;
            key_entry_t e = K_NOTE((uint8_t)note);
            slot->layers[0][idx] = e;
            slot->layers[1][idx] = e;
        }
    }

    slot->layers[0][0 * MATRIX_COLS + 0] = K_ACT(ACT_OCTAVE_DOWN, 0, 0);
    slot->layers[0][2 * MATRIX_COLS + 0] = K_ACT(ACT_OCTAVE_UP, 0, 0);
    slot->layers[0][4 * MATRIX_COLS + 0] = K_ACT(ACT_FN, 0, 0);

    init_fn_controls(slot);
}

static void init_slot_chromatic(slot_keymap_t *slot) {
    memset(slot, 0, sizeof(*slot));

    /* Sequential chromatic grid (+1 semitone left-to-right, bottom-to-top or top-to-bottom) */
    uint8_t note = 36; /* C2 */
    for (uint8_t r = 0; r < MATRIX_ROWS; r++) {
        for (uint8_t c = 0; c < MATRIX_COLS; c++) {
            uint8_t idx = (uint8_t)(r * MATRIX_COLS + c);
            key_entry_t e = K_NOTE(note < 127 ? note++ : 127);
            slot->layers[0][idx] = e;
            slot->layers[1][idx] = e;
        }
    }

    init_slot_controls(slot);
}

static void init_slot_stradella(slot_keymap_t *slot) {
    memset(slot, 0, sizeof(*slot));

    /* Pigini-style 5-row 60-bass Stradella: Db Ab Eb Bb F [C] G D A E B F# */
    static const uint8_t fifths[MATRIX_COLS] = { 1, 8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6 };

    for (uint8_t r = 0; r < MATRIX_ROWS; r++) {
        uint8_t start_col = (r == 0 || r == 2 || r == 4) ? 1u : 0u;
        for (uint8_t c = start_col; c < MATRIX_COLS; c++) {
            uint8_t idx = (uint8_t)(r * MATRIX_COLS + c);
            uint8_t pc = fifths[c];
            key_entry_t e;
            switch (r) {
                case 0: /* Counterbass (major 3rd in bass octave C2..B2) */
                    e = K_NOTE((uint8_t)(36u + ((pc + 4u) % 12u)));
                    break;
                case 1: /* Fundamental bass (C2..B2) */
                    e = K_NOTE((uint8_t)(36u + pc));
                    break;
                case 2: /* Major chord (1-octave folded reed bank C3..B3) */
                    e = K_ACT(ACT_CHORD, (uint8_t)(48u + pc), CHORD_STRADELLA_MAJ);
                    break;
                case 3: /* Minor chord (C3..B3) */
                    e = K_ACT(ACT_CHORD, (uint8_t)(48u + pc), CHORD_STRADELLA_MIN);
                    break;
                default: /* Dominant 7th without 5th (C3..B3) */
                    e = K_ACT(ACT_CHORD, (uint8_t)(48u + pc), CHORD_STRADELLA_7);
                    break;
            }
            slot->layers[0][idx] = e;
            slot->layers[1][idx] = e;
        }
    }

    init_slot_controls(slot);
}

static void init_slot_custom(slot_keymap_t *slot) {
    memset(slot, 0, sizeof(*slot));

    /* Blank musical keys (ACT_NONE = 0), keeping left controls and Fn slot switching */
    init_slot_controls(slot);
}

void keymap_sanitize_settings(device_settings_t *s) {
    if (s->midi_channel >= 16u) s->midi_channel = 0u;
    if (s->velocity == 0u) s->velocity = 1u;
    if (s->velocity > 127u) s->velocity = 127u;
    if (s->default_octave < -3) s->default_octave = -3;
    if (s->default_octave > 3) s->default_octave = 3;
    if (s->default_transpose < -12) s->default_transpose = -12;
    if (s->default_transpose > 12) s->default_transpose = 12;
    if (s->active_slot >= NUM_SLOTS) s->active_slot = 0u;
    if (s->debounce_press_ms > 30u) s->debounce_press_ms = 30u;
    if (s->debounce_release_ms > 30u) s->debounce_release_ms = 30u;
    if (s->dup_note_mode > DUP_NOTE_RETRIGGER) s->dup_note_mode = DUP_NOTE_HOLD;
}

void keymap_sanitize_entry(key_entry_t *e) {
    if (e->type >= ACT_MAX) {
        e->type = ACT_NONE;
        e->param1 = 0;
        e->param2 = 0;
        return;
    }
    switch (e->type) {
        case ACT_NOTE:
            if (e->param1 > 127u) e->param1 = 127u;
            if (e->param2 > 16u) e->param2 = 0u;
            break;
        case ACT_SLOT_SET:
            if (e->param1 >= NUM_SLOTS) e->param1 = 0u;
            e->param2 = 0;
            break;
        case ACT_MIDI_CC:
            if (e->param1 > 127u) e->param1 = 127u;
            if (e->param2 > 127u) e->param2 = 127u;
            break;
        case ACT_CHORD: {
            if (e->param1 > 127u) e->param1 = 127u;
            bool is_preset = (e->param2 <= CHORD_DIM);
            bool is_stradella = (e->param2 >= CHORD_STRADELLA_MAJ && e->param2 <= CHORD_STRADELLA_DIM7);
            bool is_custom = (e->param2 >= CHORD_CUSTOM_BASE && e->param2 < (CHORD_CUSTOM_BASE + MAX_CUSTOM_CHORDS));
            if (!is_preset && !is_stradella && !is_custom) {
                e->param2 = CHORD_MAJ;
            }
            break;
        }
        default:
            break;
    }
}

void keymap_sanitize_custom_chords(custom_chord_t chords[MAX_CUSTOM_CHORDS]) {
    if (!chords) return;
    for (uint8_t i = 0; i < MAX_CUSTOM_CHORDS; i++) {
        for (uint8_t j = 0; j < CHORD_MAX_OFFSETS; j++) {
            if (chords[i].offsets[j] < -24) chords[i].offsets[j] = -24;
            if (chords[i].offsets[j] > 24) chords[i].offsets[j] = 24;
        }
    }
}

void keymap_load_defaults(void) {
    memset(&g_config, 0, sizeof(g_config));
    g_config.settings = (device_settings_t){
        .midi_channel = 0u,
        .velocity = 100u,
        .default_octave = 0,
        .default_transpose = 0,
        .active_slot = 0u,
        .debounce_press_ms = 5u,
        .debounce_release_ms = 5u,
        .dup_note_mode = DUP_NOTE_HOLD
    };

    init_slot_c_system(&g_config.slots[0]);
    init_slot_b_system(&g_config.slots[1]);
    init_slot_isomorphic(&g_config.slots[2]);
    init_slot_chromatic(&g_config.slots[3]);
    init_slot_stradella(&g_config.slots[4]);
    init_slot_custom(&g_config.slots[5]);
    init_slot_custom(&g_config.slots[6]);
    init_slot_custom(&g_config.slots[7]);
}

const key_entry_t *keymap_get_entry(uint8_t slot, uint8_t layer, uint8_t key_idx) {
    if (slot >= NUM_SLOTS || layer >= NUM_LAYERS || key_idx >= MATRIX_KEYS) return NULL;
    return &g_config.slots[slot].layers[layer][key_idx];
}

bool keymap_set_entry(uint8_t slot, uint8_t layer, uint8_t key_idx, key_entry_t entry) {
    if (slot >= NUM_SLOTS || layer >= NUM_LAYERS || key_idx >= MATRIX_KEYS) return false;
    keymap_sanitize_entry(&entry);
    g_config.slots[slot].layers[layer][key_idx] = entry;
    return true;
}

bool keymap_set_layer(uint8_t slot, uint8_t layer, const key_entry_t entries[MATRIX_KEYS]) {
    if (slot >= NUM_SLOTS || layer >= NUM_LAYERS || !entries) return false;
    for (uint8_t i = 0; i < MATRIX_KEYS; i++) {
        key_entry_t e = entries[i];
        keymap_sanitize_entry(&e);
        g_config.slots[slot].layers[layer][i] = e;
    }
    return true;
}

bool keymap_set_custom_chords(const custom_chord_t chords[MAX_CUSTOM_CHORDS]) {
    if (!chords) return false;
    memcpy(g_config.custom_chords, chords, MAX_CUSTOM_CHORDS * sizeof(custom_chord_t));
    keymap_sanitize_custom_chords(g_config.custom_chords);
    return true;
}

static uint8_t clamp_note_i(int note) {
    if (note < 0) return 0u;
    if (note > 127) return 127u;
    return (uint8_t)note;
}

static void push_unique_note(uint8_t out[CHORD_MAX_NOTES], uint8_t *count, uint8_t note) {
    if (*count >= CHORD_MAX_NOTES) return;
    for (uint8_t i = 0; i < *count; i++) {
        if (out[i] == note) return;
    }
    out[(*count)++] = note;
}

uint8_t keymap_resolve_chord(
    uint8_t root_midi,
    uint8_t chord_id,
    int8_t octave_shift,
    int8_t transpose_shift,
    uint8_t out_notes[CHORD_MAX_NOTES]
) {
    if (!out_notes) return 0u;
    if (root_midi > 127u) root_midi = 127u;

    int shift = (int)octave_shift * 12 + (int)transpose_shift;
    uint8_t count = 0u;

    /* Stradella 1-octave folded chords (Pigini single-octave reed bank) */
    if (chord_id >= CHORD_STRADELLA_MAJ && chord_id <= CHORD_STRADELLA_DIM7) {
        static const uint8_t stradella_intervals[4][4] = {
            { 3u, 0u, 4u, 7u },  /* CHORD_STRADELLA_MAJ */
            { 3u, 0u, 3u, 7u },  /* CHORD_STRADELLA_MIN */
            { 3u, 0u, 4u, 10u }, /* CHORD_STRADELLA_7 (omitted 5th) */
            { 3u, 0u, 3u, 9u }   /* CHORD_STRADELLA_DIM7 (omitted 5th) */
        };
        const uint8_t *spec = stradella_intervals[chord_id - CHORD_STRADELLA_MAJ];
        uint8_t n = spec[0];
        int base_oct = ((int)root_midi / 12) * 12;
        int root_pc = (int)root_midi % 12;
        for (uint8_t i = 0; i < n; i++) {
            int folded = base_oct + ((root_pc + (int)spec[1u + i]) % 12);
            push_unique_note(out_notes, &count, clamp_note_i(folded + shift));
        }
        return count;
    }

    /* Custom chords stored in flash table (128..159) */
    if (chord_id >= CHORD_CUSTOM_BASE && chord_id < (CHORD_CUSTOM_BASE + MAX_CUSTOM_CHORDS)) {
        const custom_chord_t *cc = &g_config.custom_chords[chord_id - CHORD_CUSTOM_BASE];
        push_unique_note(out_notes, &count, clamp_note_i((int)root_midi + shift));
        for (uint8_t i = 0; i < CHORD_MAX_OFFSETS; i++) {
            if (cc->offsets[i] != 0) {
                push_unique_note(out_notes, &count, clamp_note_i((int)root_midi + (int)cc->offsets[i] + shift));
            }
        }
        return count;
    }

    /* Stacked built-in chord presets (0..11) */
    static const uint8_t stacked_presets[12][5] = {
        { 3u, 0u, 4u, 7u,  0u }, /* CHORD_MAJ */
        { 3u, 0u, 3u, 7u,  0u }, /* CHORD_MIN */
        { 4u, 0u, 4u, 7u, 10u }, /* CHORD_DOM7 */
        { 4u, 0u, 4u, 7u, 11u }, /* CHORD_MAJ7 */
        { 4u, 0u, 3u, 7u, 10u }, /* CHORD_MIN7 */
        { 4u, 0u, 3u, 6u,  9u }, /* CHORD_DIM7 */
        { 3u, 0u, 2u, 7u,  0u }, /* CHORD_SUS2 */
        { 3u, 0u, 5u, 7u,  0u }, /* CHORD_SUS4 */
        { 3u, 0u, 4u, 8u,  0u }, /* CHORD_AUG */
        { 2u, 0u, 7u, 0u,  0u }, /* CHORD_POWER5 */
        { 2u, 0u, 12u, 0u, 0u }, /* CHORD_OCTAVE */
        { 3u, 0u, 3u, 6u,  0u }  /* CHORD_DIM */
    };
    uint8_t idx = (chord_id <= CHORD_DIM) ? chord_id : 0u;
    const uint8_t *spec = stacked_presets[idx];
    uint8_t n = spec[0];
    for (uint8_t i = 0; i < n; i++) {
        push_unique_note(out_notes, &count, clamp_note_i((int)root_midi + (int)spec[1u + i] + shift));
    }
    return count;
}
