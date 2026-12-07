## Summary

<!-- Describe what this PR changes and why. -->

## Area

- [ ] Firmware (`firmware/`)
- [ ] Web App (`web/`)
- [ ] Hardware / 3D (`3d/`)
- [ ] Documentation / Workflows

## Verification

- [ ] Host C tests pass (`gcc -Wall -Wextra -Werror -Ifirmware/common -Ifirmware/app firmware/tests/test_common.c firmware/app/keymap.c firmware/common/crc.c firmware/common/sysex_codec.c -o /tmp/test_common && /tmp/test_common`)
- [ ] Firmware builds cleanly (`cd firmware && ./build.sh` or CI)
- [ ] Web syntax & unit tests pass (`for f in web/js/*.js; do node --check "$f"; done && node --test web/tests/protocol.test.mjs`)
- [ ] Tested with hardware (if applicable)

## Screenshots / Notes

<!-- Optional -->
