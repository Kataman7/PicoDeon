#ifndef TUSB_CONFIG_H
#define TUSB_CONFIG_H

#ifdef __cplusplus
extern "C" {
#endif

#ifndef CFG_TUSB_MCU
#define CFG_TUSB_MCU          OPT_MCU_RP2040
#endif

#ifndef CFG_TUSB_OS
#define CFG_TUSB_OS           OPT_OS_PICO
#endif

#ifndef CFG_TUSB_RHPORT0_MODE
#define CFG_TUSB_RHPORT0_MODE OPT_MODE_DEVICE
#endif

#define CFG_TUD_ENDPOINT0_SIZE 64

/* Device class configuration: MIDI only for lowest latency and full class compliance */
#define CFG_TUD_CDC           0
#define CFG_TUD_MSC           0
#define CFG_TUD_HID           0
#define CFG_TUD_MIDI          1
#define CFG_TUD_VENDOR        0

#define CFG_TUD_MIDI_RX_BUFSIZE 1024
#define CFG_TUD_MIDI_TX_BUFSIZE 1024
#define CFG_TUD_MIDI_EP_BUFSIZE 64

#ifdef __cplusplus
}
#endif

#endif /* TUSB_CONFIG_H */
