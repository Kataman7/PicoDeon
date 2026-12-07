#ifndef PICODEON_MIDI_ENGINE_H
#define PICODEON_MIDI_ENGINE_H

#include <stdbool.h>
#include <stdint.h>
#include "picodeon_protocol.h"

void midi_engine_init(void);
void midi_engine_on_key(uint8_t key_idx, bool pressed);
void midi_engine_all_notes_off(void);
void midi_engine_apply_settings(void);
void midi_engine_set_active_slot(uint8_t slot);

int8_t  midi_engine_get_octave(void);
int8_t  midi_engine_get_transpose(void);
uint8_t midi_engine_get_active_layer(void);
uint8_t midi_engine_get_active_slot(void);

#endif /* PICODEON_MIDI_ENGINE_H */
