#ifndef PICODEON_PROTOCOL_HANDLER_H
#define PICODEON_PROTOCOL_HANDLER_H

#include <stdbool.h>
#include <stdint.h>

void protocol_init(void);
void protocol_poll(void);
void protocol_set_telemetry(bool enabled);
bool protocol_telemetry_enabled(void);

void protocol_emit_matrix(uint8_t key_idx, bool pressed, uint8_t layer, uint8_t midi_note);
void protocol_emit_state(uint8_t active_slot, int8_t octave, int8_t transpose, uint8_t active_layer);
void protocol_request_bootsel(void);

#endif /* PICODEON_PROTOCOL_HANDLER_H */
