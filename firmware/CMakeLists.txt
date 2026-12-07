cmake_minimum_required(VERSION 3.13)

set(PICO_BOARD waveshare_rp2040_zero CACHE STRING "Board type")

# Pull in Pico SDK before project()
if(DEFINED ENV{PICO_SDK_PATH} AND NOT PICO_SDK_PATH)
    set(PICO_SDK_PATH $ENV{PICO_SDK_PATH})
endif()

include(${PICO_SDK_PATH}/external/pico_sdk_import.cmake)

project(picodeon_firmware C CXX ASM)
set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 17)

pico_sdk_init()

# Locate memmap_default.ld (SDK 2.x vs 1.5.x)
if(EXISTS "${PICO_SDK_PATH}/src/rp2_common/pico_crt0/rp2040/memmap_default.ld")
    set(PICO_DEFAULT_LD "${PICO_SDK_PATH}/src/rp2_common/pico_crt0/rp2040/memmap_default.ld")
elseif(EXISTS "${PICO_SDK_PATH}/src/rp2_common/pico_standard_link/memmap_default.ld")
    set(PICO_DEFAULT_LD "${PICO_SDK_PATH}/src/rp2_common/pico_standard_link/memmap_default.ld")
else()
    message(FATAL_ERROR "Could not locate RP2040 memmap_default.ld in PICO_SDK_PATH=${PICO_SDK_PATH}")
endif()

add_subdirectory(bootloader)
add_subdirectory(app)
