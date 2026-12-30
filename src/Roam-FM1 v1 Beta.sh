#!/bin/sh
dir="$(dirname "$0")/Roam-FM1 v1 Beta"
[ -f "$dir/run" ] || dir="/userdata/roms/ports/Roam-FM1 v1 Beta"
cd "$dir" || exit 1
exec sh ./run ports
