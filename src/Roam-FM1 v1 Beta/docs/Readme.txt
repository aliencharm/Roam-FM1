Roam-FM1 v1 Beta | TrimUI Brick Pro | KNULLI
One complete installation. Back up your instrument folders and settings first.
Extract the folder and launcher together in /userdata/roms/ports/ and refresh Ports.
Keep one launcher named Roam-FM1 v1 Beta.sh. Move older test launchers and
folders outside Ports after saving your instruments. Keep the new runtime intact.
FMini-1, Frasil and Offworld are included. See docs/THIRD-PARTY-NOTICES.txt for credits.

Performance
Load FMini-1 and wait for startup. In knob mode A B X Y play C D E G.
Tap R2 by itself during performance to switch between knobs and keys.
Left Down Up Right play C D E F. Y B X A play G A B and upper C.
Release notes, then tap L1 for one octave down or R1 for one up.
Check Oct at top left. Both layouts support -3 to +3 on MIDI instruments.
At Oct 0 the Brick plays the original panel. Shifted notes use MIDI channel 1.
External keyboard notes stay unchanged. Panel-only instruments use their
own octave buttons. Drum maps and special instruments can respond differently.
L2 + face buttons
still operate FX, SEL, ENV and LFO. Release all notes before switching.
These are FM-1 panel positions. Actual pitches and polyphony depend on firmware.
For USB MIDI, use knob mode and an ordinary MIDI keyboard on USB HOST.
Wait until the instrument finishes loading. Check USB MIDI at the top and the last note and velocity below the screen.
Disconnect the FM-1 first. Check midi.log after quitting for MIDI bytes and counts.

The runtime is in runtime/ and firmwares/ contains three instruments.
Use R1 to open Online RFM1 on Wi-Fi. Press A to install a compatible
package, then A to load it. Or copy your own .rfm1 files into firmwares/.
No .fwsc emulation is included. This app does not flash your FM-1.
To launch from SSH with EmulationStation running:
sh "/userdata/roms/ports/Roam-FM1 v1 Beta/start"

If needed copy personal .rfm1 files missing from the new firmwares folder.
User data and settings from your previous installation are not bundled.
Optional old settings include middle7.json, mode.txt and audio-output.txt.
Keep the new runtime intact. 

Library
On first launch, follow the prompts for the two middle buttons or skip.
Open the library with either mapped middle button or by holding Select.
Up/down scrolls continuously. Left/right changes pages. Y/X jumps by
initial. A loads, B resumes or exits at startup. The next launch highlights
the last firmware loaded. This is selection memory, not a preset save.
In Local, close the mic test and tap L2 to cycle Latency.
Balanced (46 ms) is the default. Stable (65 ms) adds some delay.
Fast (24 ms, experimental) may click or pop. Your choice is saved in mode.txt
and applies on loading or returning to the instrument.
Fast also requests a 24 ms USB buffer. These targets are not measured delay.
If audio clicks, choose Balanced or Stable. Multiverse keeps a queue floor.
Voxborg still uses X in the mic test for its dedicated latency controls.
Start cycles Both, Brick only and Audio USB. Both sends to Brick and USB.
Audio USB sends exclusively to the USB playback device while it is available.
When USB is absent or fails, playback returns to the Brick. Start at low volume.
Use a single USB audio device for testing. FM-1 has priority, then iRig Keys 2 Mini.
A saved FM-1 only preference now selects Audio USB. See midi.log for USB ready. A physical FM-1 uses RemoteFM1 over USB HOST.

L1/R1 switches between Local and Online RFM1. Online checks live releases
over Wi-Fi. Select filters All, Updates and New. L2 refreshes. Press A to
install and again to load. File size and SHA-256 are checked. Successful updates replace
older versions without a backup. Copy any version you want to keep first. Required host features such as
fs1 (external file access) are not supported for new installations.
Existing packages may run with limited functionality. On-device performance varies, especially Multiverse.

Mic and latency
Use headphones at low volume. In Local tap Select to test the mic.
While the meter is visible use Left/Right for -24 to +24 dB digital gain.
Each step is 1 dB. Y resets gain to 0 dB. Keep loud peaks below CLIP.
INPUT CLIP means the signal is already saturated before digital gain.
Move away from the mic. This gain is applied before the vocoder.
X switches Voxborg between Stable (default) and Fast (experimental). This choice and
gain are saved when the mic test ends. Only Voxborg uses this profile.
Stable requests an 81 ms Brick queue and an 82 ms USB buffer. Fast
requests about 52 ms and 48 ms respectively. These are output settings,
not total microphone delay. Use Stable if clicks return. Switching profiles
during a session briefly resets audio on return to Voxborg.
A loads Voxborg with the mic if the test is active. Select + Start toggles
the mic while playing. Opening the library closes the live mic.
The mic always starts off on a fresh launch. No audio files are recorded.

Controls
Hold a modifier and press A / B / X / Y
L2      FX     SEL    ENV    LFO
L1      EDIT   GLO    HOME   SAVE
Start   ARP    SEQ    PLAY   REC
Tap L1/R1 for octaves. Start plays. Select toggles zoom. Left/right picks
a knob. Up/down turns it. Hold Select for faster turns. Hold L1+R1 for
two seconds and release to exit. Firmware SAVE does not persist to disk.
midi.log records diagnostics in this folder and rotates on the next launch.
RemoteFM1 packages contain their own manifest and credits. Native source
is in docs/native-source.zip. The Node and RemoteFM1 license files are here.
