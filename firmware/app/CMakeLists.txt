file(READ "${PICO_DEFAULT_LD}" _APP_LD_CONTENT)
string(REGEX REPLACE
    "INCLUDE[ \t]+\"pico_flash_region\\.ld\""
    "FLASH(rx) : ORIGIN = 0x10008000, LENGTH = 512k"
    _APP_LD_CONTENT
    "${_APP_LD_CONTENT}")
string(REGEX REPLACE
    "ORIGIN[ \t]*=[ \t]*0x10000000[ \t]*,[ \t]*LENGTH[ \t]*=[ \t]*[0-9]+[kKmM]"
    "ORIGIN = 0x10008000, LENGTH = 512k"
    _APP_LD_CONTENT
    "${_APP_LD_CONTENT}")
set(_APP_LD_PATH "${CMAKE_CURRENT_BINARY_DIR}/memmap_app.ld")
file(WRITE "${_APP_LD_PATH}" "${_APP_LD_CONTENT}")

add_executable(picodeon_app
    main.c
    usb_descriptors.c
    matrix.c
    keymap.c
    storage.c
    midi_engine.c
    ota.c
    protocol.c
    ${CMAKE_SOURCE_DIR}/common/crc.c
    ${CMAKE_SOURCE_DIR}/common/sysex_codec.c
)

target_include_directories(picodeon_app PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/common
)

target_compile_options(picodeon_app PRIVATE
    -O2
    -Wall
    -Wextra
)

target_link_libraries(picodeon_app
    pico_stdlib
    pico_unique_id
    pico_bootrom
    hardware_flash
    hardware_sync
    hardware_watchdog
    tinyusb_device
    tinyusb_board
)

pico_set_linker_script(picodeon_app "${_APP_LD_PATH}")
pico_add_extra_outputs(picodeon_app)
