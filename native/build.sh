#!/bin/sh
# Native AArch64 GNU/Linux with Node headers, SDL2 >= 2.0.12 and ALSA
set -eu
cd "$(dirname "$0")"
l=libremotefm1
cc -O3 -shared -fPIC -I/usr/include/node $(sdl2-config --cflags) -I"$l/include" -I"$l/proto" \
   panel.c "$l/src/codec.c" session111.c "$l/src/audio.c" "$l/src/panel.c" "$l/src/screen.c" \
   $(sdl2-config --libs) -lm -o panel.node
cc -O2 -shared -fPIC -I/usr/include/node mirror111.c -lasound -o mirror.node
cc -O2 -shared -fPIC -I/usr/include/node mic113.c -lasound -o mic.node
