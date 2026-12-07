#include "matrix.h"
#include "board_picodeon.h"
#include "hardware/gpio.h"
#include "hardware/structs/sio.h"
#include "pico/time.h"

typedef struct {
    bool     pressed;
    bool     release_pending;
    uint32_t press_lockout_until_us;
    uint32_t release_start_us;
} key_debounce_t;

static key_debounce_t key_states[MATRIX_KEYS];
static matrix_event_cb_t event_cb = NULL;
static uint32_t debounce_press_us = 5000u;
static uint32_t debounce_release_us = 5000u;

void matrix_init(matrix_event_cb_t cb) {
    event_cb = cb;

    for (uint8_t r = 0; r < MATRIX_ROWS; r++) {
        uint8_t pin = PICODEON_ROW_PINS[r];
        gpio_init(pin);
        gpio_set_dir(pin, GPIO_IN);
        gpio_disable_pulls(pin);
    }

    for (uint8_t c = 0; c < MATRIX_COLS; c++) {
        uint8_t pin = PICODEON_COL_PINS[c];
        gpio_init(pin);
        gpio_set_dir(pin, GPIO_IN);
        gpio_pull_up(pin);
    }

    for (uint8_t i = 0; i < MATRIX_KEYS; i++) {
        key_states[i].pressed = false;
        key_states[i].release_pending = false;
        key_states[i].press_lockout_until_us = 0;
        key_states[i].release_start_us = 0;
    }
}

void matrix_set_debounce(uint8_t press_ms, uint8_t release_ms) {
    if (press_ms > 30u) press_ms = 30u;
    if (release_ms > 30u) release_ms = 30u;
    debounce_press_us = (uint32_t)press_ms * 1000u;
    debounce_release_us = (uint32_t)release_ms * 1000u;
}

static inline uint16_t read_cols_bitmask(void) {
    /* Active-LOW columns: GP5..GP15 -> bits 0..10, GP26 -> bit 11 */
    uint32_t inv = ~sio_hw->gpio_in;
    return (uint16_t)(((inv >> 5) & 0x07FFu) | (((inv >> 26) & 1u) << 11));
}

void matrix_scan(uint32_t now_us) {
    for (uint8_t r = 0; r < MATRIX_ROWS; r++) {
        uint8_t row_pin = PICODEON_ROW_PINS[r];
        gpio_set_dir(row_pin, GPIO_OUT);
        gpio_put(row_pin, 0);

        busy_wait_us_32(3);
        uint16_t cols = read_cols_bitmask();

        /* Return row to high-Z before processing */
        gpio_set_dir(row_pin, GPIO_IN);

        uint8_t base_idx = (uint8_t)(r * MATRIX_COLS);
        for (uint8_t c = 0; c < MATRIX_COLS; c++) {
            uint8_t idx = (uint8_t)(base_idx + c);
            bool raw_pressed = ((cols >> c) & 1u) != 0;
            key_debounce_t *st = &key_states[idx];

            if (!st->pressed) {
                if (raw_pressed) {
                    /* Eager press: 0 ms latency */
                    st->pressed = true;
                    st->release_pending = false;
                    st->press_lockout_until_us = now_us + debounce_press_us;
                    if (event_cb) event_cb(idx, true);
                }
            } else {
                if (raw_pressed) {
                    st->release_pending = false;
                } else if ((int32_t)(now_us - st->press_lockout_until_us) >= 0) {
                    if (debounce_release_us == 0u) {
                        st->pressed = false;
                        st->release_pending = false;
                        if (event_cb) event_cb(idx, false);
                    } else if (!st->release_pending) {
                        st->release_pending = true;
                        st->release_start_us = now_us;
                    } else if ((uint32_t)(now_us - st->release_start_us) >= debounce_release_us) {
                        st->pressed = false;
                        st->release_pending = false;
                        if (event_cb) event_cb(idx, false);
                    }
                }
            }
        }
    }
}

bool matrix_is_key_pressed(uint8_t key_idx) {
    if (key_idx >= MATRIX_KEYS) return false;
    return key_states[key_idx].pressed;
}
