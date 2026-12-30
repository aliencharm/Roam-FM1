// SPDX-License-Identifier: MPL-2.0
#include "libremotefm1/src/session.c"
// Apply the USB screen quota without restarting an active panel session.
void brick_budget(rfm_session_t *s,unsigned bytes){
    s->cfg.budget=bytes;
    if(!s->ble)s->budget=bytes;
}
