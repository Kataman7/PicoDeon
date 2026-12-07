# PicoDeon Native USB-MIDI SysEx Protocol (v1)

## Transport
- Single Class-Compliant USB-MIDI port (`PicoDeon` by `PicoKeebs`, VID `0xFEED`, PID `0x0000`).
- No drivers needed on Windows, macOS, Linux, Android, or iOS.
- When telemetry is disabled (default at power-on), PicoDeon emits **only standard MIDI messages** (Note On/Off, Control Change).

## SysEx Header
Every PicoDeon SysEx frame starts with:
```text
F0 7D 50 44 ... F7
```
(`0x7D` = Educational/Non-Commercial SysEx ID, `0x50 0x44` = `"PD"`).

## Real-Time Telemetry Events (Device -> Host)
Sent only after `CMD_SET_TELEMETRY(1)`:

- **`0x03` `EVT_MATRIX`** (9 bytes):
  `F0 7D 50 44 03 <keyIdx 0..59> <flags> <midiNote 0..127> F7`
  - `keyIdx`: `row * 12 + col` (`0..59`)
  - `flags`: bit 0 = `pressed` (`1`/`0`), bit 1 = `activeLayer` (`0`/`1`)
  - `midiNote`: MIDI note or CC number emitted (or `0` for non-note actions)

- **`0x04` `EVT_STATE`** (10 bytes):
  `F0 7D 50 44 04 <activeSlot 0..6> <octave+64> <transpose+64> <activeLayer 0..1> F7`

## Framed Request / Response Commands
```text
F0 7D 50 44 <cmd> <seq> <7-bit packed payload...> <crc8_7bit> F7
```
- **7-bit packing**: groups of up to 7 raw bytes become `[msb_byte, b0&0x7F, ..., bn&0x7F]` where bit `i` of `msb_byte` is `(bi >> 7) & 1`.
- **CRC8**: polynomial `0x07`, init `0x00` computed over `[cmd, seq, ...raw_bytes]`, masked `& 0x7F`.

| Cmd | Name | Request Raw Payload | Response Raw Payload |
|-----|------|---------------------|----------------------|
| `0x01` | `CMD_GET_INFO` | empty | `[fwMaj, fwMin, fwPat, protoVer, hwRev, rows, cols, numSlots, activeSlot, oct+64, tr+64, layer, uid[8]]` |
| `0x02` | `CMD_SET_TELEMETRY` | `[enabled 0/1]` | `[status]` |
| `0x11` | `CMD_GET_LAYER` | `[slot, layer]` | `[slot, layer, 60 * {type, p1, p2}]` |
| `0x12` | `CMD_SET_KEY` | `[slot, layer, keyIdx, type, p1, p2]` | `[status]` |
| `0x13` | `CMD_SET_LAYER` | `[slot, layer, 60 * {type, p1, p2}]` | `[status]` |
| `0x15` | `CMD_SET_ACTIVE_SLOT` | `[slot]` | `[status]` |
| `0x16` | `CMD_GET_SETTINGS` | empty | `device_settings_t` (8 bytes) |
| `0x17` | `CMD_SET_SETTINGS` | `device_settings_t` (8 bytes) | `[status]` |
| `0x18` | `CMD_SAVE_CONFIG` | empty | `[status]` |
| `0x19` | `CMD_RELOAD_CONFIG` | empty | `[status]` |
| `0x1A` | `CMD_FACTORY_RESET` | empty | `[status]` |
| `0x20` | `CMD_OTA_BEGIN` | `[u32 size, u32 crc32, maj, min, pat]` | `[status, maxChunkRawBytes=128]` |
| `0x21` | `CMD_OTA_CHUNK` | `[u32 offset, data...]` | `[status, u32 nextOffset]` |
| `0x22` | `CMD_OTA_FINISH` | empty | `[status]` (reboots after ~120 ms on OK) |
| `0x2F` | `CMD_REBOOT_BOOTSEL` | empty | `[status]` (enters RP2040 UF2 BOOTSEL) |

> **Note**: Layout names are fixed client-side (`C-System`, `B-System`, `Isomorphic`, `Chromatic`, `Custom 1..3`) since `v2.3.0`; zero bytes of slot names are stored on the MCU (`slot_keymap_t` is 360 bytes).
