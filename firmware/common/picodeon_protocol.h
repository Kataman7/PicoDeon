#ifndef PICODEON_PROTOCOL_H
#define PICODEON_PROTOCOL_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define FW_VERSION_MAJOR    2u
#define FW_VERSION_MINOR    4u
#define FW_VERSION_PATCH    0u
#define PROTOCOL_VERSION    2u
#define HW_REV              1u

#define MATRIX_ROWS         5u
#define MATRIX_COLS         12u
#define MATRIX_KEYS         (MATRIX_ROWS * MATRIX_COLS)

#define NUM_SLOTS           8u
#define NUM_LAYERS          2u

#define CHORD_MAX_NOTES     6u
#define CHORD_MAX_OFFSETS   (CHORD_MAX_NOTES - 1u)
#define MAX_CUSTOM_CHORDS   32u
#define CHORD_CUSTOM_BASE   128u

#define SYSEX_START         0xF0u
#define SYSEX_END           0xF7u
#define SYSEX_MFG_ID        0x7Du
#define SYSEX_PROD_P        0x50u /* 'P' */
#define SYSEX_PROD_D        0x44u /* 'D' */

/* Unencoded fast telemetry events (device -> host) */
#define EVT_MATRIX          0x03u
#define EVT_STATE           0x04u

/* Framed commands (host <-> device) */
#define CMD_GET_INFO        0x01u
#define CMD_SET_TELEMETRY   0x02u

#define CMD_GET_LAYER       0x11u
#define CMD_SET_KEY         0x12u
#define CMD_SET_LAYER       0x13u
#define CMD_SET_ACTIVE_SLOT 0x15u
#define CMD_GET_SETTINGS    0x16u
#define CMD_SET_SETTINGS    0x17u
#define CMD_SAVE_CONFIG     0x18u
#define CMD_RELOAD_CONFIG   0x19u
#define CMD_FACTORY_RESET   0x1Au
#define CMD_GET_CHORDS      0x1Bu
#define CMD_SET_CHORDS      0x1Cu

#define CMD_OTA_BEGIN       0x20u
#define CMD_OTA_CHUNK       0x21u
#define CMD_OTA_FINISH      0x22u
#define CMD_REBOOT_BOOTSEL  0x2Fu

#define PROTO_STATUS_OK             0x00u
#define PROTO_STATUS_ERR_BAD_FRAME  0x01u
#define PROTO_STATUS_ERR_BAD_ARG    0x02u
#define PROTO_STATUS_ERR_UNKNOWN    0x03u
#define PROTO_STATUS_ERR_FLASH      0x04u
#define PROTO_STATUS_ERR_OTA_STATE  0x05u
#define PROTO_STATUS_ERR_OTA_CRC    0x06u
#define PROTO_STATUS_ERR_OTA_SIZE   0x07u

#define OTA_MAX_CHUNK_RAW_BYTES     128u

/* Firmware image embedded metadata tag for inspection by packager / web UI */
#define FW_INFO_TAG_MAGIC   0x57464450u /* "PDFW" little-endian */

typedef struct __attribute__((packed)) {
    uint32_t magic;
    uint8_t  version_major;
    uint8_t  version_minor;
    uint8_t  version_patch;
    uint8_t  protocol_version;
    uint8_t  hw_rev;
    uint8_t  reserved[3];
} fw_info_tag_t;

typedef enum {
    ACT_NONE            = 0,
    ACT_NOTE            = 1,  /* param1: MIDI note 0..127, param2: 0=global ch, 1..16=override */
    ACT_OCTAVE_DOWN     = 2,
    ACT_OCTAVE_UP       = 3,
    ACT_TRANSPOSE_DOWN  = 4,
    ACT_TRANSPOSE_UP    = 5,
    ACT_TRANSPOSE_RESET = 6,
    ACT_FN              = 7,
    ACT_SLOT_SET        = 8,  /* param1: slot 0..7 */
    ACT_SLOT_NEXT       = 9,
    ACT_MIDI_CC         = 10, /* param1: CC# 0..127, param2: value 0..127 */
    ACT_BOOTLOADER      = 11,
    ACT_CHORD           = 12, /* param1: root MIDI note 0..127, param2: chord preset or 128..159 custom */
    ACT_MAX             = 13
} key_action_type_t;

typedef enum {
    CHORD_MAJ            = 0,  /* 0, 4, 7 */
    CHORD_MIN            = 1,  /* 0, 3, 7 */
    CHORD_DOM7           = 2,  /* 0, 4, 7, 10 */
    CHORD_MAJ7           = 3,  /* 0, 4, 7, 11 */
    CHORD_MIN7           = 4,  /* 0, 3, 7, 10 */
    CHORD_DIM7           = 5,  /* 0, 3, 6, 9 */
    CHORD_SUS2           = 6,  /* 0, 2, 7 */
    CHORD_SUS4           = 7,  /* 0, 5, 7 */
    CHORD_AUG            = 8,  /* 0, 4, 8 */
    CHORD_POWER5         = 9,  /* 0, 7 */
    CHORD_OCTAVE         = 10, /* 0, 12 */
    CHORD_DIM            = 11, /* 0, 3, 6 */
    CHORD_STRADELLA_MAJ  = 16, /* 1-octave folded 0, 4, 7 */
    CHORD_STRADELLA_MIN  = 17, /* 1-octave folded 0, 3, 7 */
    CHORD_STRADELLA_7    = 18, /* 1-octave folded 0, 4, 10 (omitted 5th) */
    CHORD_STRADELLA_DIM7 = 19  /* 1-octave folded 0, 3, 9 (omitted 5th) */
} chord_preset_t;

typedef struct __attribute__((packed)) {
    int8_t offsets[CHORD_MAX_OFFSETS]; /* semitones from root (-24..+24), 0 = unused */
} custom_chord_t;

typedef struct __attribute__((packed)) {
    uint8_t type;
    uint8_t param1;
    uint8_t param2;
} key_entry_t;

typedef struct __attribute__((packed)) {
    key_entry_t layers[NUM_LAYERS][MATRIX_KEYS];
} slot_keymap_t;

typedef enum {
    DUP_NOTE_HOLD      = 0,
    DUP_NOTE_RETRIGGER = 1
} dup_note_mode_t;

typedef struct __attribute__((packed)) {
    uint8_t midi_channel;        /* 0..15 */
    uint8_t velocity;            /* 1..127 */
    int8_t  default_octave;      /* -3..+3 */
    int8_t  default_transpose;   /* -12..+12 */
    uint8_t active_slot;         /* 0..6 */
    uint8_t debounce_press_ms;   /* 0..30 */
    uint8_t debounce_release_ms; /* 0..30 */
    uint8_t dup_note_mode;       /* 0=hold, 1=retrigger */
} device_settings_t;

#ifdef __cplusplus
}
#endif

#endif /* PICODEON_PROTOCOL_H */
