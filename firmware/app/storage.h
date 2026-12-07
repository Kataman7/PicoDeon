#ifndef PICODEON_STORAGE_H
#define PICODEON_STORAGE_H

#include <stdbool.h>

void storage_load(void);
bool storage_save(void);
bool storage_factory_reset(void);

#endif /* PICODEON_STORAGE_H */
