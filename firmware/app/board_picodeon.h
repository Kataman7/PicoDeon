#ifndef BOARD_PICODEON_H
#define BOARD_PICODEON_H

#include <stdint.h>
#include "picodeon_protocol.h"

#define PICODEON_USB_VID        0xFEEDu
#define PICODEON_USB_PID        0x0000u
#define PICODEON_USB_BCD        0x0200u

#define PICODEON_MANUFACTURER   "PicoKeebs"
#define PICODEON_PRODUCT        "PicoDeon"

/* Matrix scan interval in microseconds (250 us = 4 kHz scan rate) */
#define MATRIX_SCAN_INTERVAL_US 250u

/* Pin mapping (COL2ROW, identical to PicoDeon PCB / QMK info.json) */
static const uint8_t PICODEON_ROW_PINS[MATRIX_ROWS] = { 0, 1, 2, 3, 4 };
static const uint8_t PICODEON_COL_PINS[MATRIX_COLS] = { 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 26 };

extern const fw_info_tag_t g_fw_info_tag;

#endif /* BOARD_PICODEON_H */
