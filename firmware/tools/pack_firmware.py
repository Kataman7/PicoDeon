#!/usr/bin/env python3
"""Package picodeon_bootloader.bin + picodeon_app.bin into OTA .bin, factory .uf2, and manifest.json."""

import argparse
import json
import os
import struct
import zlib

UF2_MAGIC_START0 = 0x0A324655
UF2_MAGIC_START1 = 0x9E5D5157
UF2_MAGIC_END    = 0x0AB16F30
UF2_FLAG_FAMILY  = 0x00002000
RP2040_FAMILY_ID = 0xE48BFF56

FLASH_BOOT_BASE  = 0x10000000
FLASH_BOOT_MAX   = 32 * 1024
FLASH_APP_BASE   = 0x10008000
FLASH_APP_MAX    = 512 * 1024
APP_VTOR_OFFSET  = 0x100
FW_INFO_MAGIC    = b"PDFW"


def find_fw_info(app_bytes: bytes):
    idx = app_bytes.find(FW_INFO_MAGIC)
    if idx < 0 or idx + 12 > len(app_bytes):
        raise ValueError("Could not find PDFW firmware info tag in picodeon_app.bin")
    _, maj, min_, pat, proto, hw_rev = struct.unpack_from("<4sBBBBB", app_bytes, idx)
    return {
        "version": f"{maj}.{min_}.{pat}",
        "major": maj,
        "minor": min_,
        "patch": pat,
        "protocol_version": proto,
        "hw_rev": hw_rev,
    }


def validate_app(app_bytes: bytes):
    if len(app_bytes) <= APP_VTOR_OFFSET + 8:
        raise ValueError(f"App binary too small ({len(app_bytes)} bytes)")
    if len(app_bytes) > FLASH_APP_MAX:
        raise ValueError(f"App binary exceeds 512 KB slot ({len(app_bytes)} bytes)")

    sp, reset_handler = struct.unpack_from("<II", app_bytes, APP_VTOR_OFFSET)
    if not (0x20000000 <= sp <= 0x20042000):
        raise ValueError(f"Invalid app initial SP at +0x100: 0x{sp:08X}")
    if (reset_handler & 1) == 0 or not (FLASH_APP_BASE + APP_VTOR_OFFSET <= reset_handler < FLASH_APP_BASE + FLASH_APP_MAX):
        raise ValueError(f"Invalid app Reset_Handler at +0x104: 0x{reset_handler:08X}")


def validate_bootloader(boot_bytes: bytes):
    if len(boot_bytes) == 0:
        raise ValueError("Bootloader binary is empty")
    if len(boot_bytes) > FLASH_BOOT_MAX:
        raise ValueError(f"Bootloader binary exceeds 32 KB ({len(boot_bytes)} bytes)")


def make_uf2_blocks(segments):
    """Build RP2040 UF2 blocks for a list of (base_addr, data_bytes)."""
    raw_blocks = []
    for base_addr, data in segments:
        # Pad each segment to 256-byte page boundary with 0xFF
        rem = len(data) % 256
        if rem:
            data = data + b"\xFF" * (256 - rem)
        for off in range(0, len(data), 256):
            raw_blocks.append((base_addr + off, data[off:off + 256]))

    total_blocks = len(raw_blocks)
    out = bytearray()
    for block_no, (addr, payload) in enumerate(raw_blocks):
        header = struct.pack(
            "<IIIIIIII",
            UF2_MAGIC_START0,
            UF2_MAGIC_START1,
            UF2_FLAG_FAMILY,
            addr,
            256,
            block_no,
            total_blocks,
            RP2040_FAMILY_ID,
        )
        block = header + payload + b"\x00" * (476 - 256) + struct.pack("<I", UF2_MAGIC_END)
        assert len(block) == 512
        out.extend(block)
    return bytes(out)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bootloader", required=True)
    parser.add_argument("--app", required=True)
    parser.add_argument("--out-dir", required=True)
    args = parser.parse_args()

    with open(args.bootloader, "rb") as f:
        boot_bytes = f.read()
    with open(args.app, "rb") as f:
        app_bytes = f.read()

    validate_bootloader(boot_bytes)
    validate_app(app_bytes)
    info = find_fw_info(app_bytes)

    os.makedirs(args.out_dir, exist_ok=True)
    ver = info["version"]

    app_filename = f"picodeon-app-v{ver}.bin"
    uf2_filename = f"picodeon-factory-v{ver}.uf2"

    app_out_path = os.path.join(args.out_dir, app_filename)
    uf2_out_path = os.path.join(args.out_dir, uf2_filename)
    manifest_path = os.path.join(args.out_dir, "manifest.json")

    with open(app_out_path, "wb") as f:
        f.write(app_bytes)

    boot_padded = boot_bytes + b"\xFF" * (FLASH_BOOT_MAX - len(boot_bytes))
    uf2_bytes = make_uf2_blocks([
        (FLASH_BOOT_BASE, boot_padded + app_bytes),
    ])
    with open(uf2_out_path, "wb") as f:
        f.write(uf2_bytes)

    crc32_val = zlib.crc32(app_bytes) & 0xFFFFFFFF
    manifest = {
        "version": ver,
        "major": info["major"],
        "minor": info["minor"],
        "patch": info["patch"],
        "protocol_version": info["protocol_version"],
        "hw_rev": info["hw_rev"],
        "file": app_filename,
        "factory_uf2": uf2_filename,
        "size": len(app_bytes),
        "crc32": f"0x{crc32_val:08x}",
        "crc32_u32": crc32_val,
        "bootloader_size": len(boot_bytes),
        "notes": "Native RP2040 low-latency firmware (zero QMK, Stradella & custom chords, 8-slot remapping, Dual-Bank OTA)",
    }
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    print(f"Bootloader : {len(boot_bytes)} / {FLASH_BOOT_MAX} bytes")
    print(f"App        : {len(app_bytes)} / {FLASH_APP_MAX} bytes (v{ver}, CRC32=0x{crc32_val:08X})")
    print(f"Outputs    : {app_out_path}, {uf2_out_path}, {manifest_path}")


if __name__ == "__main__":
    main()
