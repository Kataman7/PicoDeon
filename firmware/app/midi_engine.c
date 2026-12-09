#include "midi_engine.h"
#include "keymap.h"
#include "matrix.h"
#include "protocol.h"
#include "tusb.h"

#include <string.h>

static uint8_t active_notes[MATRIX_KEYS][CHORD_MAX_NOTES];
static uint8_t active_note_count[MATRIX_KEYS];
static uint8_t active_channel[MATRIX_KEYS];
static int8_t  active_cc[MATRIX_KEYS];
static bool    key_is_fn[MATRIX_KEYS];
static uint8_t key_layer_used[MATRIX_KEYS];

static uint8_t note_refcount[16][128];

static int8_t  current_octave = 0;
static int8_t  current_transpose = 0;
static uint8_t fn_key_count = 0;

static void send_midi_3(uint8_t status, uint8_t d1, uint8_t d2) {
    if (!tud_mounted()) return;
    uint8_t msg[3] = { status, (uint8_t)(d1 & 0x7Fu), (uint8_t)(d2 & 0x7Fu) };
    tud_midi_stream_write(0, msg, 3);
}

static void send_note_on(uint8_t ch, uint8_t note, uint8_t vel) {
    send_midi_3((uint8_t)(0x90u | (ch & 0x0Fu)), note, vel);
}

static void send_note_off(uint8_t ch, uint8_t note) {
    send_midi_3((uint8_t)(0x80u | (ch & 0x0Fu)), note, 0u);
}

static void send_cc(uint8_t ch, uint8_t cc, uint8_t val) {
    send_midi_3((uint8_t)(0xB0u | (ch & 0x0Fu)), cc, val);
}

static void trigger_note_on(uint8_t ch, uint8_t note, uint8_t vel) {
    if (note_refcount[ch][note] == 0u) {
        send_note_on(ch, note, vel);
    } else if (g_config.settings.dup_note_mode == DUP_NOTE_RETRIGGER) {
        send_note_off(ch, note);
        send_note_on(ch, note, vel);
    }
    if (note_refcount[ch][note] < 255u) {
        note_refcount[ch][note]++;
    }
}

static void trigger_note_off(uint8_t ch, uint8_t note) {
    if (note_refcount[ch][note] > 0u) {
        note_refcount[ch][note]--;
        if (note_refcount[ch][note] == 0u) {
            send_note_off(ch, note);
        }
    }
}

static void release_key_notes(uint8_t key_idx) {
    uint8_t count = active_note_count[key_idx];
    if (count == 0u) return;
    uint8_t ch = active_channel[key_idx];
    for (uint8_t i = 0u; i < count; i++) {
        trigger_note_off(ch, active_notes[key_idx][i]);
    }
    active_note_count[key_idx] = 0u;
}

static void notify_state(void) {
    protocol_emit_state(
        g_config.settings.active_slot,
        current_octave,
        current_transpose,
        midi_engine_get_active_layer()
    );
}

void midi_engine_init(void) {
    memset(active_notes, 0, sizeof(active_notes));
    memset(active_note_count, 0, sizeof(active_note_count));
    memset(active_channel, 0, sizeof(active_channel));
    memset(active_cc, -1, sizeof(active_cc));
    memset(key_is_fn, 0, sizeof(key_is_fn));
    memset(key_layer_used, 0, sizeof(key_layer_used));
    memset(note_refcount, 0, sizeof(note_refcount));

    fn_key_count = 0;
    midi_engine_apply_settings();
}

void midi_engine_apply_settings(void) {
    current_octave = g_config.settings.default_octave;
    current_transpose = g_config.settings.default_transpose;
    matrix_set_debounce(g_config.settings.debounce_press_ms, g_config.settings.debounce_release_ms);
}

void midi_engine_all_notes_off(void) {
    for (uint8_t i = 0; i < MATRIX_KEYS; i++) {
        release_key_notes(i);
        if (active_cc[i] >= 0) {
            send_cc(active_channel[i], (uint8_t)active_cc[i], 0u);
            active_cc[i] = -1;
        }
        key_is_fn[i] = false;
    }
    fn_key_count = 0;
}

void midi_engine_set_active_slot(uint8_t slot) {
    if (slot >= NUM_SLOTS) return;
    if (g_config.settings.active_slot == slot) return;
    midi_engine_all_notes_off();
    g_config.settings.active_slot = slot;
    notify_state();
}

static uint8_t clamp_note(int note) {
    if (note < 0) return 0u;
    if (note > 127) return 127u;
    return (uint8_t)note;
}

void midi_engine_on_key(uint8_t key_idx, bool pressed) {
    if (key_idx >= MATRIX_KEYS) return;

    if (pressed) {
        uint8_t layer = midi_engine_get_active_layer();
        uint8_t slot = g_config.settings.active_slot;
        const key_entry_t *e = keymap_get_entry(slot, layer, key_idx);
        if (!e) return;

        key_layer_used[key_idx] = layer;
        uint8_t emitted_note = 0u;

        switch (e->type) {
            case ACT_NOTE: {
                release_key_notes(key_idx);
                uint8_t ch = (e->param2 >= 1u && e->param2 <= 16u)
                    ? (uint8_t)(e->param2 - 1u)
                    : g_config.settings.midi_channel;
                uint8_t note = clamp_note((int)e->param1 + (int)current_octave * 12 + (int)current_transpose);
                uint8_t vel = g_config.settings.velocity;

                trigger_note_on(ch, note, vel);
                active_notes[key_idx][0] = note;
                active_note_count[key_idx] = 1u;
                active_channel[key_idx] = ch;
                emitted_note = note;
                break;
            }
            case ACT_CHORD: {
                release_key_notes(key_idx);
                uint8_t ch = g_config.settings.midi_channel;
                uint8_t vel = g_config.settings.velocity;
                uint8_t notes[CHORD_MAX_NOTES];
                uint8_t count = keymap_resolve_chord(
                    e->param1,
                    e->param2,
                    current_octave,
                    current_transpose,
                    notes
                );
                for (uint8_t i = 0u; i < count; i++) {
                    trigger_note_on(ch, notes[i], vel);
                    active_notes[key_idx][i] = notes[i];
                }
                active_note_count[key_idx] = count;
                active_channel[key_idx] = ch;
                emitted_note = (count > 0u) ? notes[0] : 0u;
                break;
            }
            case ACT_OCTAVE_DOWN:
                if (current_octave > -3) current_octave--;
                notify_state();
                break;
            case ACT_OCTAVE_UP:
                if (current_octave < 3) current_octave++;
                notify_state();
                break;
            case ACT_TRANSPOSE_DOWN:
                if (current_transpose > -12) current_transpose--;
                notify_state();
                break;
            case ACT_TRANSPOSE_UP:
                if (current_transpose < 12) current_transpose++;
                notify_state();
                break;
            case ACT_TRANSPOSE_RESET:
                current_transpose = 0;
                notify_state();
                break;
            case ACT_FN:
                key_is_fn[key_idx] = true;
                fn_key_count++;
                notify_state();
                break;
            case ACT_SLOT_SET:
                midi_engine_set_active_slot(e->param1);
                break;
            case ACT_SLOT_NEXT:
                midi_engine_set_active_slot((uint8_t)((g_config.settings.active_slot + 1u) % NUM_SLOTS));
                break;
            case ACT_MIDI_CC: {
                uint8_t ch = g_config.settings.midi_channel;
                send_cc(ch, e->param1, e->param2);
                active_cc[key_idx] = (int8_t)e->param1;
                active_channel[key_idx] = ch;
                emitted_note = e->param1;
                break;
            }
            case ACT_BOOTLOADER:
                midi_engine_all_notes_off();
                protocol_emit_matrix(key_idx, true, layer, 0u);
                protocol_request_bootsel();
                return;
            case ACT_NONE:
            default:
                break;
        }

        protocol_emit_matrix(key_idx, true, layer, emitted_note);
    } else {
        uint8_t layer_used = key_layer_used[key_idx];
        uint8_t emitted_note = 0u;

        if (active_note_count[key_idx] > 0u) {
            emitted_note = active_notes[key_idx][0];
            release_key_notes(key_idx);
        } else if (active_cc[key_idx] >= 0) {
            uint8_t cc = (uint8_t)active_cc[key_idx];
            uint8_t ch = active_channel[key_idx];
            emitted_note = cc;
            send_cc(ch, cc, 0u);
            active_cc[key_idx] = -1;
        } else if (key_is_fn[key_idx]) {
            key_is_fn[key_idx] = false;
            if (fn_key_count > 0u) fn_key_count--;
            notify_state();
        }

        protocol_emit_matrix(key_idx, false, layer_used, emitted_note);
    }
}

int8_t midi_engine_get_octave(void) {
    return current_octave;
}

int8_t midi_engine_get_transpose(void) {
    return current_transpose;
}

uint8_t midi_engine_get_active_layer(void) {
    return fn_key_count > 0u ? 1u : 0u;
}

uint8_t midi_engine_get_active_slot(void) {
    return g_config.settings.active_slot;
}
