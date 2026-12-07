#ifndef PICODEON_SYSEX_CODEC_H
#define PICODEON_SYSEX_CODEC_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Returns exact encoded byte count for raw_len bytes (ceil(raw_len * 8 / 7)). */
size_t sysex_7bit_encoded_len(size_t raw_len);

/* Encodes raw[0..raw_len-1] into out[0..out_cap-1]. Returns encoded length or 0 on overflow (when raw_len > 0). */
size_t sysex_7bit_encode(const uint8_t *raw, size_t raw_len, uint8_t *out, size_t out_cap);

/* Decodes 7-bit packed bytes in[0..in_len-1] into out[0..out_cap-1].
 * Returns true on success and writes decoded length to *out_len.
 * Rejects any input byte >= 0x80 or truncated group of 1 byte. */
int sysex_7bit_decode(const uint8_t *in, size_t in_len, uint8_t *out, size_t out_cap, size_t *out_len);

#ifdef __cplusplus
}
#endif

#endif /* PICODEON_SYSEX_CODEC_H */
