# Changelog

All notable changes to PicoDeon firmware and web tools are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and firmware versions adhere to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.3.0] - 2026-12-07

### Changed
- Consolidated hardware, native firmware, web player, Remap Studio, and archived QMK into a single open-source monorepo with CI, GitHub Pages, and tagged GitHub Release workflows.
- Removed all slot name strings from RP2040 RAM, Flash config, and firmware binary (`sizeof(slot_keymap_t) == 360` bytes; 0 bytes of name storage on MCU); layout labels are managed client-side.
- Improved post-OTA Web MIDI reconnection with `MIDIAccess` refresh, two-phase `0% → 100%` progress feedback, and automatic reboot detection.

## [2.2.0] - 2026-12-07

### Added
- Expanded persistent Flash slots from 6 to **7 slots**: `C-System`, `B-System`, `Isomorphic`, `Chromatic`, plus three blank custom slots (`Custom 1`, `Custom 2`, `Custom 3`).
- Bumped `CONFIG_FORMAT_VERSION` to cleanly migrate Flash storage configs.

## [2.1.0] - 2026-12-07

### Added
- Added blank `Custom 1` and `Custom 2` slots directly on the PicoDeon Flash storage.
- Backward-compatible Web MIDI handshake adapting to `info.numSlots`.
- Monochrome editorial Web UI redesign with tactile depressed keys, guided Remap Studio, and SpessaSynth + GeneralUser GS SF3 AudioWorklet synthesizer.

## [2.0.0] - 2026-12-07

### Added
- Complete rewrite of the PicoDeon firmware in native RP2040 C + TinyUSB (`pico-sdk 2.1.1`), replacing QMK.
- 4 kHz direct-SIO `5×12` matrix scanner with eager press debounce and per-key note refcounting.
- Custom 32 KB bootloader + Dual-Bank Slot A / Slot B OTA update pipeline over USB-MIDI SysEx (`CRC32` verified).
- Ping-pong 4 KB Flash configuration banks with CRC32 integrity checks.

## [1.0.0] - Legacy

### Added
- Initial QMK-based PicoDeon firmware (`archive/qmk/`) and companion hardware design (`3d/`, `img/`).
