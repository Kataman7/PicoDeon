# Legacy QMK Firmware Archive (`v1.0`)

> [!NOTE]
> This directory preserves the **archived QMK (`v1.0`) firmware** for reference only.  
> Active development, 1-click browser OTA updates, 7-slot flash remapping, and real-time matrix telemetry are now implemented in the native RP2040 C/TinyUSB firmware under [`/firmware`](../../firmware/README.md).

## Contents

- `picodeon-qmk-v1.0.uf2` — Original compiled v1.0 QMK factory `.uf2` image
- `config.h`, `info.json`, `rules.mk` — QMK hardware matrix & RP2040 pin definitions (`5×12`, `COL2ROW`, `GP0..GP4` rows / `GP5..GP15, GP26` cols)
- `keymaps/` — Original QMK keymaps

## Legacy QMK Build & Bootloader Notes

If you ever need to compile the legacy QMK firmware from a QMK MSYS / QMK CLI checkout:

```bash
make picodeon2:default
make picodeon2:default:flash
```

To enter RP2040 BOOTSEL mode (`RPI-RP2`):
- **Bootmagic**: Hold the top-left key `(0, 0)` while plugging in USB.
- **Reset key**: Hold the `Fn + Top-Left` bootloader action on supported keymaps, or press the physical `BOOT` button on the RP2040-Zero while connecting USB.
