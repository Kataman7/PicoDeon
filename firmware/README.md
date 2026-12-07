# PicoDeon Native RP2040 Firmware

Production-ready, zero-QMK firmware for the **PicoDeon** 5×12 chromatic MIDI accordion (`RP2040` / `Waveshare RP2040-Zero`).

## Key Features
- **Zero-latency Eager Debounce**: 4 kHz direct-SIO matrix scan (`GP0..GP4` rows, `GP5..GP15, GP26` cols, `COL2ROW`) with immediate press reporting (`0 ms` debounce delay on press) and configurable release debounce.
- **Full 60-key NKRO & Smart Polyphony**: per-key note tracking + refcounting so octave/transpose/slot changes never leave stuck notes.
- **Matrix Telemetry over USB-MIDI**: companion mode reports exact `(row, col)` physical presses to the web app (fixing duplicate-note highlights across rows).
- **7 Persistent Flash Slots + Fn Layer**: 4 chromatic/isomorphic templates (`C-System`, `B-System`, `Isomorphic`, `Chromatic`) + 3 blank user slots (`Custom 1..3`) stored in wear-leveled CRC32-protected ping-pong Flash banks with 0 bytes of string names in MCU RAM/Flash.
- **Unbrickable Dual-Bank OTA**: 1-click firmware updates directly from the browser over Web MIDI SysEx, verified by CRC32 before atomic swap in the 32 KB bootloader.

## Flash Memory Map (2 MB)
- `0x10000000` (32 KB): Bootloader (Bootmagic at `[0,0]`, OTA Slot B → Slot A copy)
- `0x10008000` (512 KB): Slot A (Active Application)
- `0x10088000` (512 KB): Slot B (OTA Staging)
- `0x10108000` (4 KB): OTA Control Metadata
- `0x101F0000` (8 KB): Ping-Pong Config Banks 0 & 1

## Build & Test
```bash
# Host C unit tests
gcc -Wall -Wextra -Werror -Icommon -Iapp common/crc.c common/sysex_codec.c app/keymap.c tests/test_common.c -o /tmp/test_common
/tmp/test_common

# Full RP2040 Bootloader + App build (Waveshare RP2040-Zero)
./build.sh
```

Artifacts generated in [`dist/`](dist/):
- `picodeon-factory-v2.3.0.uf2`: Initial/factory UF2 (Bootloader + App) — drag onto `RPI-RP2`.
- `picodeon-app-v2.3.0.bin`: OTA binary for 1-click browser updates.
- `manifest.json`: Release metadata (`version`, `size`, `crc32`).

See [`PROTOCOL.md`](PROTOCOL.md) for the full Web MIDI SysEx frame specification.
