#include "sysex_codec.h"

size_t sysex_7bit_encoded_len(size_t raw_len) {
    if (raw_len == 0) return 0;
    size_t full_groups = raw_len / 7u;
    size_t rem = raw_len % 7u;
    return full_groups * 8u + (rem ? (1u + rem) : 0u);
}

size_t sysex_7bit_encode(const uint8_t *raw, size_t raw_len, uint8_t *out, size_t out_cap) {
    if (raw_len == 0) return 0;
    size_t needed = sysex_7bit_encoded_len(raw_len);
    if (out_cap < needed) return 0;

    size_t in_idx = 0;
    size_t out_idx = 0;
    while (in_idx < raw_len) {
        size_t chunk = raw_len - in_idx;
        if (chunk > 7u) chunk = 7u;

        uint8_t msb = 0;
        for (size_t i = 0; i < chunk; i++) {
            uint8_t b = raw[in_idx + i];
            if (b & 0x80u) {
                msb |= (uint8_t)(1u << i);
            }
            out[out_idx + 1u + i] = (uint8_t)(b & 0x7Fu);
        }
        out[out_idx] = msb;
        in_idx += chunk;
        out_idx += 1u + chunk;
    }
    return out_idx;
}

int sysex_7bit_decode(const uint8_t *in, size_t in_len, uint8_t *out, size_t out_cap, size_t *out_len) {
    if (in_len == 0) {
        if (out_len) *out_len = 0;
        return 1;
    }

    size_t in_idx = 0;
    size_t out_idx = 0;

    while (in_idx < in_len) {
        uint8_t msb = in[in_idx++];
        if (msb & 0x80u) return 0;

        size_t avail = in_len - in_idx;
        if (avail == 0) return 0; /* trailing MSB byte with no payload */
        size_t chunk = avail > 7u ? 7u : avail;

        if (out_idx + chunk > out_cap) return 0;

        for (size_t i = 0; i < chunk; i++) {
            uint8_t lo = in[in_idx++];
            if (lo & 0x80u) return 0;
            uint8_t b = lo | (uint8_t)(((msb >> i) & 1u) << 7);
            out[out_idx++] = b;
        }
    }

    if (out_len) *out_len = out_idx;
    return 1;
}
