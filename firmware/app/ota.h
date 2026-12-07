#ifndef PICODEON_OTA_H
#define PICODEON_OTA_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

void    ota_init(void);
uint8_t ota_begin(uint32_t size, uint32_t crc32, uint8_t maj, uint8_t min, uint8_t pat);
uint8_t ota_chunk(uint32_t offset, const uint8_t *data, size_t len, uint32_t *next_offset);
uint8_t ota_finish(void);
void    ota_poll_reboot(void);

#endif /* PICODEON_OTA_H */
