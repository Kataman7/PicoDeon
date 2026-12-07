#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IMAGE_NAME="picodeon-rp2040-builder:2.1.1"

echo "==> Running host unit tests..."
gcc -Wall -Wextra -Werror \
    -I"$SCRIPT_DIR/common" \
    -I"$SCRIPT_DIR/app" \
    "$SCRIPT_DIR/tests/test_common.c" \
    "$SCRIPT_DIR/app/keymap.c" \
    "$SCRIPT_DIR/common/crc.c" \
    "$SCRIPT_DIR/common/sysex_codec.c" \
    -o /tmp/picodeon_test_common
/tmp/picodeon_test_common

echo "==> Building Docker toolchain image ($IMAGE_NAME)..."
docker build -t "$IMAGE_NAME" "$SCRIPT_DIR"

echo "==> Compiling RP2040 bootloader & application firmware..."
docker run --rm \
    -u "$(id -u):$(id -g)" \
    -v "$SCRIPT_DIR:/workspace" \
    "$IMAGE_NAME" \
    bash -c '
        set -euo pipefail
        cmake -S /workspace -B /workspace/build -G Ninja -DCMAKE_BUILD_TYPE=Release -DPICO_NO_PICOTOOL=1
        cmake --build /workspace/build -j"$(nproc)"
        python3 /workspace/tools/pack_firmware.py \
            --bootloader /workspace/build/bootloader/picodeon_bootloader.bin \
            --app /workspace/build/app/picodeon_app.bin \
            --out-dir /workspace/dist
    '

echo "==> Done! Artifacts in $SCRIPT_DIR/dist:"
ls -lh "$SCRIPT_DIR/dist"
