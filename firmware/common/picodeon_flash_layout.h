#ifndef PICODEON_FLASH_LAYOUT_H
#define PICODEON_FLASH_LAYOUT_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define RP2040_XIP_BASE            0x10000000u
#define RP2040_FLASH_SECTOR_SIZE   4096u
#define RP2040_FLASH_PAGE_SIZE     256u

#define FLASH_BOOTLOADER_OFFSET    0x00000000u
#define FLASH_BOOTLOADER_SIZE      0x00008000u /* 32 KB */

#define FLASH_SLOT_A_OFFSET        0x00008000u
#define FLASH_SLOT_SIZE            0x00080000u /* 512 KB */

#define FLASH_SLOT_B_OFFSET        0x00088000u

#define FLASH_OTA_META_OFFSET      0x00108000u
#define FLASH_OTA_META_SIZE        0x00001000u /* 4 KB */

#define FLASH_CONFIG_BANK0_OFFSET  0x001F0000u
#define FLASH_CONFIG_BANK1_OFFSET  0x001F1000u
#define FLASH_CONFIG_BANK_SIZE     0x00001000u /* 4 KB each */

#define APP_BASE_ADDR              (RP2040_XIP_BASE + FLASH_SLOT_A_OFFSET)
#define APP_VTOR_OFFSET            0x00000100u /* 256B past .boot2 */
#define APP_VTOR_ADDR              (APP_BASE_ADDR + APP_VTOR_OFFSET)

#define OTA_META_MAGIC             0x50444F54u /* "PDOT" */
#define OTA_STATE_IDLE             0u
#define OTA_STATE_PENDING          1u
#define OTA_STATE_FAILED           2u

typedef struct __attribute__((packed)) {
    uint32_t magic;
    uint32_t state;
    uint32_t image_size;
    uint32_t image_crc32;
    uint8_t  version_major;
    uint8_t  version_minor;
    uint8_t  version_patch;
    uint8_t  reserved;
    uint32_t meta_crc32;
} ota_meta_t;

#ifdef __cplusplus
}
#endif

#endif /* PICODEON_FLASH_LAYOUT_H */
