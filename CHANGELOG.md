## 2026-12-04
* Added per-song local audio addresses. Each row of the Config tab's single-music list has a
  folder button that opens a dialog for the selected track: a local address (`./local/x.mp3` or
  any URL) makes that song play from it instead of the cloud, and "Use cloud" clears the
  override. Overrides are keyed by music id and stored under `localSources`, so they follow the
  track, survive reloads, and apply immediately to the song that is playing.
* Added **Reverse** to the Player tab: tracks play backwards from the next track on, in both
  directions — flipping the switch never restarts the track that is already playing. Because a
  media element cannot play backwards, the track is fetched, decoded, sample-flipped and
  re-encoded as a WAV blob (`app/lib/reverseAudio.ts`) that the same element plays, so tempo,
  pitch, sine and wobble all keep working. Reversal costs one decode + encode before the track
  starts; the blob is revoked when the next track is prepared.
* Added a **Playback** drawer to the Config tab with "Reverse takes effect immediately". With it
  on, flipping Reverse re-prepares the current track instead of waiting for the next one, and
  resumes at the mirrored position (`duration - currentTime`).
* Added a **Wobble** option to the Player tab: a slow sine swing of the playback speed and/or of
  the key. Each stage has its own switch, **Period** (0.2–10 s) and **Range** (speed ±0–50 % of
  the tempo, pitch ±0–12 semitones). The speed stage is driven by a 50 Hz timer that moves the
  media element's `playbackRate` and SoundTouch's compensating `playbackRate` together, so the key
  stays put; the pitch stage is an oscillator into `stNode.pitch`. A very fast speed swing
  outruns the stretch compensation and leaves a little pitch warble. Settings are stored locally.
* Each of the wobble's four values now has a **shuffle** button: with it on, a new value is drawn
  at the start of every track from that value's own min–max interval, which is edited in the two
  small fields under the slider. Turning it off restores the fixed slider value; the draws are
  snapped to the slider grid and clamped to the supported range.
* Tempo and pitch are now continuous: the sliders move on a 0.01x and 0.1-semitone grid, and each
  value readout is an editable field. A typed value outside the supported range is replaced by the
  nearest allowed one, a value that is not a number leaves the current setting untouched, and
  Escape cancels the edit. Enter, Tab or leaving the field commits it, and the committed value is
  snapped to the slider's grid, so typed and dragged values are stored the same way.
* Added a single **Sine Wave** option to the Player tab that opens a panel with two independent
  stages, each with its own switch:
  * **Spectrum comb** — multiplies the music's spectrum by a sine wave over frequency
    (**Frequency** = notch spacing, 30–2000 Hz; **Amplitude** = depth, 0–100 %). The multiplier
    never exceeds 1, so shaping only removes energy.
  * **Sine timbre** — rebuilds the track from the strongest spectral peaks of every STFT frame
    (**Sinusoids**, 1–64), so the melody and harmony stay but the original instruments are
    replaced by pure sine waves.
  Both stages are AudioWorklets (`public/spectrum-sine-processor.js`,
  `public/sine-timbre-processor.js`) using an STFT with Hann analysis/synthesis windows at 50 %
  overlap. A stage that is switched off is a bit-exact, latency-free passthrough; a running STFT
  costs ~21 ms of latency. The settings are stored locally, and the measured DSP of both
  processors is covered by unit tests that run the real worklets in Node.

## 2026-11-25
* Network games now synchronize the host's independent tempo and pitch to connected players and
  observers, including changes made during a match. Tuning uses a lightweight event that does not
  reset the match, and clients apply it without overwriting their own saved solo preferences.
* The host's random pitch and random tempo switches are mirrored to clients, and only the host
  draws the random values so every device hears the same key and speed.

## 2026-11-24
* Added independent tempo and pitch controls to the Player and List tabs. Tempo drives the media
  element's playback rate; the SoundTouch AudioWorklet (`stNode.playbackRate`) compensates the
  resulting pitch change, while `stNode.pitch.value` shifts the key independently. Both can be
  changed during playback and are persisted.
* Added `/audio-lab`, a local 440 Hz demo with live AudioParam and measured-frequency readouts.
* Added independent Random Pitch and Random Tempo options to the Player tab. Each enabled option
  draws a new value when the next track loads, without re-tuning the track already playing.
* Added `npm run lan`, which serves the production build over HTTP on localhost and HTTPS on the
  LAN. The HTTPS listener uses a generated self-signed certificate so AudioWorklet remains
  available on phones and other computers.
* Added a LAN opponent mode between the CPU and PvP modes. It uses a PeerJS signaling server
  hosted by `npm run lan` and reverse-proxied under `/peerjs` on the same HTTPS origin, so LAN
  match signaling needs neither the public PeerJS cloud nor an extra firewall port; game data
  still travels directly over WebRTC. Music still comes from the selected source (the default
  THBWiki source needs internet). LAN join links carry `lan=1` and the server/observer settings
  are otherwise identical to PvP.
* THBWiki is now the default music source because it sends the CORS headers that Web Audio needs.

## 2026-04-17
* Update super deform card image of Narishiko and Nina in th20.

## 2026-10-14
* Restructured the project into smaller components and utility files.
* Added a "Hide Display" toggle, to allow 1v1 offline game without a judge.
* Added Th06 New Classic music support, with a new idpreset.
* Bugfix: remove "魔法少女達の百年祭" from "フランドール・スカーレット".

## 2026-10-15
* Added "霊長新益京　～ Artificial Utopia in Ruins." songs.
* Updated card of "ニナ" and "馴子".
* Adjust CPU match settings to be more realisitic.
* Added Japanese locale (`?locale=ja`, or auto-detected from the browser language).
* Added PvP join links: the server can copy a client/observer link (`?code=...&role=...`) that opens the game board with the role and share code prefilled.

## 2026-10-26
* Moved the "Hide Display" button to a row of its own on the Player tab.
* Bugfix: name plates over the collected piles now label the player they sit above: an observer no longer sees their own name on a player's plate, and every melee client sees their own name on the near side instead of the server's.
* Bugfix: a client or observer that loses the server keeps its own name in the waiting roster instead of inheriting the name of the client that sat in slot 1.
* Bugfix: "Random Fill" now draws from every character the board offers instead of a possibly stale playing order, never picks a character that is already in a deck or a collected pile, keeps trying when a candidate is refused (instead of leaving the slot empty), and greys itself out once no character is left to place.
* The "Match" tab is now offered on tablets as well as desktops, based on the screen rather than the window width; phones still hide it in both orientations.