# Roam-FM1 v1 Beta

**Go off-grid. Stay in tune.** Turn your TrimUI Brick Pro running KNULLI into a pocket synth. The Brick generates the sound. Play with its buttons, plug in a USB MIDI controller, or use an FM-1 running [RemoteFM1](https://github.com/Quixotic7/RemoteFM1).

[Download the free beta](https://github.com/aliencharm/Roam-FM1/releases/download/v1.0-beta/Roam-FM1-v1-Beta.zip) · [Field manual](https://aliencharm.github.io/Roam-FM1/#guide) · [Source and credits](src/Roam-FM1%20v1%20Beta/docs/THIRD-PARTY-NOTICES.txt)

## Your first minute

1. Download **Roam-FM1-v1-Beta.zip** from Releases. Back up any existing installation outside Ports, including your instruments and settings.
2. Extract into `/userdata/roms/ports/`. Keep `Roam-FM1 v1 Beta.sh` and the `Roam-FM1 v1 Beta/` folder side by side.
3. Refresh the KNULLI game list. Open **Ports → Roam-FM1 v1 Beta**. Follow the button prompts or press B to skip.
4. Choose **Offworld 0.7.0**, **FMini-1 2.6.0** or **Frasil 3.5** in Local and press A. All three work offline.
5. For a first scale, try FMini-1. Tap R2, then play Left, Down, Up, Right, Y, B, X, A from low C to high C.

| In an instrument | Action |
| --- | --- |
| R2 | Toggle Keys and Knobs |
| L1 / R1 | Shift the Brick’s octave after releasing notes |
| Left / Right, Up / Down | Select and turn a knob in Knobs mode |
| Hold Select | Return to the library |
| Hold L1 + R1 for two seconds, then release | Quit |

In the library, Start selects Both, Brick only or Audio USB. In Local, L2 changes latency with the mic test closed. Balanced is the default. Stable adds headroom. Fast is experimental and may click.

Use R1 to browse Online RFM1 over Wi-Fi. Press A to install, then A to play. Updates replace older versions without leaving .old files. Copy instruments you want to keep before updating. For offline installation, put .rfm1 files into the app’s firmwares folder.

[Controls and microphone instructions](src/Roam-FM1%20v1%20Beta/docs/Readme.txt)

## Beta limits

This build targets the TrimUI Brick Pro on KNULLI. Other devices are unverified. Only .rfm1 host packages are supported. Firmware SAVE does not persist edits to disk. Multiverse can stutter. Voxborg is a separate download. Use headphones at low volume when testing the microphone.

## Build from source

The release contains the instrument binaries. For the same starter set, copy the three .rfm1 files from the verified release into the source app’s firmwares directory before packaging. The app can also run with an empty library.

On AArch64 GNU/Linux install a C compiler, Node 22 development headers in /usr/include/node, SDL2 development tools with sdl2-config and ALSA development headers. The precomputed font atlas is included. To regenerate it use Python, Pillow and Open Sans Semibold as specified in native/fontgen.py.

Use the official [Node v22.22.0 Linux arm64 archive](https://nodejs.org/dist/v22.22.0/) and check its published checksum. Extract the node-v22.22.0-linux-arm64 directory beside src. From the repository root run

```sh
set -eu
sh native/build.sh
app="src/Roam-FM1 v1 Beta"
mkdir -p "$app/firmwares"
cp native/panel.node native/mic.node native/mirror.node "$app/runtime/"
cp node-v22.22.0-linux-arm64/bin/node "$app/runtime/"
cp native/libremotefm1/LICENSE "$app/docs/MPL-2.0.txt"
(cd native && zip -qr "../$app/docs/native-source.zip" . -x '*.node')
(cd src && zip -qr ../Roam-FM1-v1-Beta.zip 'Roam-FM1 v1 Beta.sh' 'Roam-FM1 v1 Beta')
```

Build in a clean checkout with a compatible target libc. The development cross-compiler targeted aarch64-linux-gnu.2.28 and Cortex-A53. The native recipe is a functional alternative and compiler outputs can differ. Keep built assets out of source control.

## Credits and licensing

- Application runtime under GPL-3.0-only per source headers. See LICENSE. Engine and common helpers from [Quixotic7/RemoteFM1](https://github.com/Quixotic7/RemoteFM1) under GPL-3.0-only.
- [libremotefm1](native/libremotefm1/README.md) from RemoteFM1 via [FM-1Ception](https://github.com/stevexfer/FM-1Ception). See the vendored MPL-2.0 license and native/session111.c. FM-1Ception also informed the catalog design.
- Node.js, Open Sans and RemoteFM1 notices are in [docs](src/Roam-FM1%20v1%20Beta/docs/). Uses SDL2 and ALSA on the device.
- Firmware authors retain their own licenses. The site shows Offworld, FMini-1 and Frasil. Those three unmodified instruments are included in the release ZIP. See the [instrument source links and original notices](src/Roam-FM1%20v1%20Beta/docs/THIRD-PARTY-NOTICES.txt). This project is independent.
