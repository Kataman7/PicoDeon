# Contributing to PicoDeon

Thank you for contributing to **PicoDeon**! Pull requests are welcome across the RP2040 firmware, web player / remap studio, hardware/3D files, and documentation.

## Repository Structure

```text
PicoDeon/
├── firmware/     # Native RP2040 bootloader + C/TinyUSB USB-MIDI application
├── web/          # Companion Web Player, Remap Studio, and Firmware Updater (GitHub Pages)
├── 3d/           # 3D printable keycaps & switch mount files (STL, STEP, SLDPRT)
├── img/          # Photos, PCB schematics, and layout diagrams
├── archive/qmk/  # Archived v1.0 QMK firmware (superseded by firmware/)
└── .github/      # CI, GitHub Pages deploy, and tagged Release workflows
```

## Development Setup

### Prerequisites
- **Docker** + **Docker Compose** (for reproducible RP2040 builds and local web server preview)
- **Node.js 20+** (for running web syntax & unit tests)
- **GCC / Clang** (for running firmware host unit tests)

### 1. Local Web App & Firmware OTA Dev Server

Start the Nginx container serving [`web/`](web/) and mounting [`firmware/dist/`](firmware/dist/) at `/firmware/`:

```bash
docker compose up -d --build
```

Open `http://localhost:8080` in a Web MIDI-compatible browser (**Chrome**, **Edge**, **Brave**, **Opera**).

### 2. Building the RP2040 Firmware

Compile both the 32 KB bootloader and the application firmware (`PICO_BOARD=waveshare_rp2040_zero`) using the reproducible Docker toolchain:

```bash
cd firmware
./build.sh
```

Generated artifacts are written to `firmware/dist/`:
- `picodeon-factory-vX.Y.Z.uf2` — Factory UF2 (Bootloader + App) for `RPI-RP2`
- `picodeon-app-vX.Y.Z.bin` — OTA payload for 1-click browser updates
- `manifest.json` — Release metadata verified by CI and the web updater

## Running Tests

Every pull request runs the full test matrix in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). Run all checks locally before opening a PR:

### Firmware Host C Tests
```bash
gcc -Wall -Wextra -Werror \
  -Ifirmware/common \
  -Ifirmware/app \
  firmware/tests/test_common.c \
  firmware/app/keymap.c \
  firmware/common/crc.c \
  firmware/common/sysex_codec.c \
  -o /tmp/test_common
/tmp/test_common
```

### Web Syntax & Protocol Tests
```bash
for f in web/js/*.js; do node --check "$f"; done
node --test web/tests/protocol.test.mjs
```

## Coding Guidelines

- **Firmware**: Pure C11 without external runtime bloat; keep matrix scan & MIDI paths lock-free and zero-allocation. Any protocol or persistent Flash struct change must bump `CONFIG_FORMAT_VERSION` in [`firmware/app/storage.c`](firmware/app/storage.c) or `PROTOCOL_VERSION` in [`firmware/common/picodeon_protocol.h`](firmware/common/picodeon_protocol.h).
- **Web**: Vanilla ES modules (no bundler required so `web/` deploys cleanly to GitHub Pages). Keep `web/js/notes.js` and `web/js/protocol.js` in sync with `firmware/common/picodeon_protocol.h`.
- **Tests**: Add regression coverage to `firmware/tests/test_common.c` and/or `web/tests/protocol.test.mjs` when modifying codecs, layouts, or protocol messages.

## Release Process (Maintainers)

1. Update `FW_VERSION_MAJOR` / `FW_VERSION_MINOR` / `FW_VERSION_PATCH` in [`firmware/common/picodeon_protocol.h`](firmware/common/picodeon_protocol.h).
2. Rebuild firmware artifacts (`cd firmware && ./build.sh`), update [`CHANGELOG.md`](CHANGELOG.md), and verify all tests pass.
3. Commit changes to `main`, then create and push a matching semver tag:
   ```bash
   git tag -a v2.3.0 -m "Release v2.3.0"
   git push origin main --tags
   ```
4. [`.github/workflows/release.yml`](.github/workflows/release.yml) verifies that the tag matches `firmware/dist/manifest.json`, runs all checks, generates `SHA256SUMS.txt`, and publishes the GitHub Release assets automatically.
