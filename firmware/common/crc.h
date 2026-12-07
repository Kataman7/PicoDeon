#ifndef PICODEON_CRC_H
#define PICODEON_CRC_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

uint32_t picodeon_crc32_update(uint32_t crc, const uint8_t *data, size_t len);
uint32_t picodeon_crc32(const uint8_t *data, size_t len);
uint8_t  picodeon_crc8(const uint8_t *data, size_t len);

#ifdef __cplusplus
}
#endif

#endif /* PICODEON_CRC_H */
