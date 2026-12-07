file(READ "${PICO_DEFAULT_LD}" _BOOT_LD_CONTENT)
string(REGEX REPLACE
    "INCLUDE[ \t]+\"pico_flash_region\\.ld\""
    "FLASH(rx) : ORIGIN = 0x10000000, LENGTH = 32k"
    _BOOT_LD_CONTENT
    "${_BOOT_LD_CONTENT}")
string(REGEX REPLACE
    "ORIGIN[ \t]*=[ \t]*0x10000000[ \t]*,[ \t]*LENGTH[ \t]*=[ \t]*[0-9]+[kKmM]"
    "ORIGIN = 0x10000000, LENGTH = 32k"
    _BOOT_LD_CONTENT
    "${_BOOT_LD_CONTENT}")
set(_BOOT_LD_PATH "${CMAKE_CURRENT_BINARY_DIR}/memmap_bootloader.ld")
file(WRITE "${_BOOT_LD_PATH}" "${_BOOT_LD_CONTENT}")

add_executable(picodeon_bootloader
    main.c
    ${CMAKE_SOURCE_DIR}/common/crc.c
)

target_include_directories(picodeon_bootloader PRIVATE
    ${CMAKE_SOURCE_DIR}/common
)

target_compile_options(picodeon_bootloader PRIVATE
    -Os
    -Wall
    -Wextra
)

target_link_libraries(picodeon_bootloader
    pico_stdlib
    hardware_flash
    hardware_sync
    hardware_structs
    pico_bootrom
)

pico_set_linker_script(picodeon_bootloader "${_BOOT_LD_PATH}")
pico_add_extra_outputs(picodeon_bootloader)
