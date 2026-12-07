# PicoDeon

[![CI](https://github.com/Kataman7/PicoDeon/actions/workflows/ci.yml/badge.svg)](https://github.com/Kataman7/PicoDeon/actions/workflows/ci.yml)
[![Deploy GitHub Pages](https://github.com/Kataman7/PicoDeon/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/Kataman7/PicoDeon/actions/workflows/deploy-pages.yml)
[![Release Firmware](https://github.com/Kataman7/PicoDeon/actions/workflows/release.yml/badge.svg)](https://github.com/Kataman7/PicoDeon/actions/workflows/release.yml)
[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-lightgrey.svg)](http://creativecommons.org/licenses/by-nc-sa/4.0/)

Open-source **5×12 chromatic MIDI button accordion** (`RP2040`), complete with native ultra-low-latency firmware, browser-based synthesizer & Remap Studio (hosted on **GitHub Pages**), 1-click USB-MIDI OTA updates, and 3D printable hardware files.

- **Web Player & Remap Studio (GitHub Pages)**: [`https://picodeon.fr/`](https://picodeon.fr/)
- **Shop & Hardware Kits**: [PicoKeebs.fr](https://www.picokeebs.fr/picodeon.php)
- **Video Demo**: [YouTube](https://youtu.be/MS7t3GJ2ovU)
- **Quick Start Guide**: [`GETTING_STARTED.md`](GETTING_STARTED.md)

---

## Repository Layout

| Path | Description |
|------|-------------|
| [`firmware/`](firmware/README.md) | Native RP2040 C/TinyUSB firmware (`v2.3.0`): 32 KB bootloader, 4 kHz matrix scan, 7 persistent Flash slots, Dual-Bank SysEx OTA |
| [`web/`](web/) | Companion Web Player (SpessaSynth AudioWorklet + GeneralUser GS SF3), Remap Studio, and 1-click Firmware Updater |
| [`3d/`](3d/) | 3D printable keycaps and switch mount CAD/mesh files (`.stl`, `.step`, `.sldprt`, `.x_t`) |
| [`img/`](img/) | Photos, PCB schematics, and layout diagrams |
| [`archive/qmk/`](archive/qmk/README.md) | Archived legacy `v1.0` QMK firmware & prebuilt `.uf2` |
| [`.github/`](.github/) | CI (`ci.yml`), GitHub Pages deployment (`deploy-pages.yml`), tagged release automation (`release.yml`), PR & issue templates |

---

## Key Features

### Native RP2040 Firmware (`firmware/`)
- **Ultra-low latency**: 4 kHz direct-SIO `5×12` matrix scanner with eager press debounce (`0 ms` press latency) and full 60-key NKRO.
- **7 Persistent Flash Slots**: `C-System`, `B-System`, `Isomorphic`, `Chromatic`, plus **3 blank custom slots** (`Custom 1..3`) with `Base` + `Fn` layers stored in wear-leveled CRC32-protected ping-pong Flash banks.
- **Dual-Bank Unbrickable OTA**: Firmware upgrades stream over standard USB-MIDI SysEx (`CRC32` verified) and swap atomically in the bootloader.

### Web App (`web/`, GitHub Pages)
- **Play**: General MIDI SoundFont engine powered by `SpessaSynth` (`AudioWorklet`) + `GeneralUserGS.sf3` with true loop sustain, Reverb, custom `.sf2`/`.sf3` support, octave shift, and Solfège/English notation.
- **Remap**: Visual interactive keymap studio synced 1:1 with the hardware Flash slots — click or press a physical PicoDeon key to assign notes/actions/MIDI CCs, drag keys to swap, or edit `Custom 1..3` and save directly to Flash.
- **Firmware**: Live device inspector, hardware config editor (MIDI channel, velocity, debounce, duplicate-note hold/retrigger), and **1-click OTA update** (plus advanced custom `.bin` upload).

---

## Local Development

### Run the Web Player & Firmware Dev Server
```bash
docker compose up -d --build
```
Then open `http://localhost:8080` in Chrome, Edge, Brave, or Opera.

### Build the Firmware & Run Tests
```bash
# C host tests
gcc -Wall -Wextra -Werror -Ifirmware/common -Ifirmware/app \
  firmware/tests/test_common.c firmware/app/keymap.c \
  firmware/common/crc.c firmware/common/sysex_codec.c \
  -o /tmp/test_common && /tmp/test_common

# Web syntax & protocol unit tests
for f in web/js/*.js; do node --check "$f"; done
node --test web/tests/protocol.test.mjs

# Cross-compile RP2040 bootloader + app (Waveshare RP2040-Zero) via Docker
cd firmware && ./build.sh
```

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for pull request guidelines and the tagged release workflow (`vX.Y.Z`).

---

## Hardware & Schematics

<img src="./img/keyboard-layout.png" alt="PicoDeon Keyboard Layout">
<img src="./img/pcb_schematic.png" alt="PicoDeon PCB Schematic">
<img src="./img/top_plate.png" alt="PicoDeon Top Plate">
<img src="./img/pcb.png" alt="PicoDeon PCB">
<img src="./img/bottom_plate.png" alt="PicoDeon Bottom Plate">
<img src="./img/keycaps.png" alt="PicoDeon Keycaps">

---

## License

This work is licensed under a [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License](http://creativecommons.org/licenses/by-nc-sa/4.0/).

[![CC BY-NC-SA 4.0](https://licensebuttons.net/l/by-nc-sa/4.0/88x31.png)](http://creativecommons.org/licenses/by-nc-sa/4.0/)
