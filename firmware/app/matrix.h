#ifndef PICODEON_MATRIX_H
#define PICODEON_MATRIX_H

#include <stdbool.h>
#include <stdint.h>
#include "picodeon_protocol.h"

typedef void (*matrix_event_cb_t)(uint8_t key_idx, bool pressed);

void matrix_init(matrix_event_cb_t cb);
void matrix_set_debounce(uint8_t press_ms, uint8_t release_ms);
void matrix_scan(uint32_t now_us);
bool matrix_is_key_pressed(uint8_t key_idx);

#endif /* PICODEON_MATRIX_H */
