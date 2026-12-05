# Touhou Cards V3

Touhou Cards V3 is a browser-based deck experience that mixes visual flair with flexible multiplayer tooling. Launch the live build at [Touhou Cards V3](https://lightbulb128.github.io/touhou-card-player-v3/) or jump directly into presets:

- [Base URL](https://lightbulb128.github.io/touhou-card-player-v3/)
- [Glitch effect](https://lightbulb128.github.io/touhou-card-player-v3/?g=1)
- [Chinese locale](https://lightbulb128.github.io/touhou-card-player-v3/?locale=zh)
- [English locale](https://lightbulb128.github.io/touhou-card-player-v3/?locale=en)
- [Japanese locale](https://lightbulb128.github.io/touhou-card-player-v3/?locale=ja)
- [Use R2 bucket for cards rendering](https://lightbulb128.github.io/touhou-card-player-v3/?r2=1). We use Github Pages images by default.

## What this is

A fan-made Touhou card game that you play by ear, bundled with a music player for the soundtrack it draws on.

- **The game.** Each turn a Touhou track starts playing. Click the card of the character that track
  belongs to — the first correct pick takes it.
- **Two ways to win.** *Classic Mode* makes a wrong pick cost you cards and is won by emptying your
  deck first; *Leisure Mode* ignores wrong picks and is won by holding more cards once the board is
  cleared.
- **Opponents.** Play solo as a sandbox, against a CPU rival whose reaction time and mistake rate
  you set, or against other players — one on one, or a multi-player melee — using either the public
  PeerJS cloud or the local-network game mode.
- **The music player.** Queue characters and reorder, shuffle or reset that order, temporarily
  disable any of them without losing the rest, switch card art or music source, or give one
  character a custom theme. `[`, `]` and `space` drive playback from the Player and List tabs.
- **Nothing to install or host.** The deployed site is a static page: the rules run in the browser,
  matches go peer-to-peer over WebRTC (PeerJS) with one player hosting, and preferences stay in
  localStorage. Card art and music are credited in the Config tab.

## Running

### Development
1. Install dependencies: `npm install`
2. Start the dev server with hot reload: `npm run dev`
3. Visit http://localhost:3000 and iterate inside the `app/` directory.

### Build & Preview
1. Produce an optimized bundle: `npm run build`
2. Preview the production build locally: `npm run start`

### LAN (phone, tablet, another PC)
Run:

```bash
npm run lan
```

This builds the app and starts it on every network interface:

- Local: `http://localhost:3000`
- LAN: `https://<this-machine's-LAN-IP>:3443`

Use the HTTPS address from other devices. A plain `http://192.168.x.x:3000` address is redirected
to HTTPS because browsers only expose `AudioWorklet` in a secure context; without it, the
independent tempo/pitch engine cannot start. The server generates a self-signed certificate in
`.lan-certs/` on first run and reuses it until the machine's LAN addresses change. Accept the
browser warning once per device.

The same process runs a local PeerJS signaling server, reverse-proxied under `/peerjs` on the
same HTTPS origin as the page. Signaling therefore uses the certificate exception you already
accepted for the page, with no second port or second warning. In the Game tab, switch the
opponent mode to **LAN Mode**, then share the generated client or observer link. Other players
on the same network open that link and press Connect; the game data travels directly between
browsers over WebRTC. The public PeerJS cloud is not used, and match signaling stays on the LAN.
Music still comes from the selected source, so the default THBWiki source needs internet access.
LAN Mode requires the `npm run lan` / `npm run lan:serve` server; it is not available from a plain
`npm start` process. The host's independent tempo and pitch apply to every connected player and
observer; client devices follow the host without overwriting their own saved solo preferences.
The host's random pitch and random tempo switches also apply to clients, but only the host draws
the random values, so every device hears the same key and speed.

If the panel stays on “Generating connection ID...”, confirm the server was started with
`npm run lan` (not `npm start`), hard-refresh the page, and check that ports 3000/3443 are
reachable. The panel also shows an error message when signaling reports a failure.

To serve an existing build without rebuilding, use `npm run lan:serve`. The HTTP and HTTPS ports
can be changed with `PORT` and `LAN_HTTPS_PORT`.

The server does not start automatically after a reboot. Start it again with `npm run lan:serve`,
or double-click `start-lan.cmd` in the project folder, and use the HTTPS address printed in that
window. Do not reuse an old bookmark: the router may assign this machine a different LAN IP after
a reboot. For a stable address, reserve this machine's current IP in the router's DHCP settings.

If another device cannot connect, allow inbound TCP 3000 and 3443 through the host firewall, for
example from an elevated PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Touhou Cards LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000,3443
```

The generated certificate and private key are ignored by git; do not commit them.

### Checks
- `npm test` — unit tests (Vitest).
- `npm run test:watch` — unit tests in watch mode.
- `npm run typecheck` — `tsc --noEmit`.
- `npm run lint` — ESLint.

### Independent speed / pitch
The Player and List tabs have two separate sliders:

- **Tempo** changes the media element's `playbackRate` (the tempo transport), on a fine 0.01x grid.
- **Pitch** changes `stNode.pitch.value` in semitones, on a fine 0.1 semitone grid.

Each readout is also an input: click it, type a value and press Enter (or leave the field). A
number outside the supported range is replaced by the nearest allowed value; anything that is not
a number leaves the current value untouched, and Escape cancels the edit. Both bounds are snapped
to the same grid the slider uses, so a typed and a dragged value are stored identically.

Native Web Audio `playbackRate` / `detune` are not used for pitch shifting: they are varispeed.
The soundtrack runs through `media element -> SoundTouchNode -> GainNode -> AnalyserNode ->
destination`; the SoundTouch AudioWorklet receives the same rate as the source and removes the
pitch change that resampling introduced. Changing either slider while audio is playing is
therefore independent and live. The implementation lives in `app/lib/soundTouchEngine.ts`, with
the controls in `app/components/AudioTuningControls.tsx`.

The optional **Sine Wave** toggle opens a panel with two stages, both between the SoundTouch
worklet and the volume gain, and both filters rather than added tones. Each stage has its own
switch inside the panel, so either can be used alone:

- **Spectrum comb** — multiplies the signal's spectrum by a sine wave over frequency.
  **Frequency** is the comb spacing — one notch every N Hz — and **Amplitude** is how deep the
  notches cut; the multiplier stays inside 0..1, so shaping never boosts. DSP:
  `public/spectrum-sine-processor.js`, an STFT with Hann analysis/synthesis windows at 50 %
  overlap.
- **Sine timbre** — rebuilds the track as pure sine waves. Every STFT frame is reduced to its
  strongest spectral peaks (found by parabolic interpolation of the magnitude spectrum) and
  those partials — up to **Sinusoids** of them — are re-rendered as oscillators and
  overlap-added. The melody, harmony and rhythm survive; the original instruments' timbre does
  not, because everything that was not picked as a peak is gone. Fewer sinusoids sound more like
  a pure tone, more keep more of the original. DSP: `public/sine-timbre-processor.js`.

A stage that is switched off makes its worklet a bit-exact passthrough with no latency; with both
off the graph is untouched. A running STFT adds 1024 samples (~21 ms at 48 kHz). All settings are
stored in localStorage under one key.

The optional **Wobble** toggle adds two slow sine LFOs, each with its own switch: one swings the
**playback speed** (period and range — the rate follows `tempo * (1 ± range)`, and SoundTouch's
`playbackRate` is moved in the same tick so the key stays put), the other swings
`stNode.pitch` (period and range in semitones, around the manually set key). Each of those four
numbers can be fixed or **drawn randomly per track**: press the shuffle button on a value and it
picks a fresh value at the start of every song from its own min–max interval (editable fields
next to the slider). Periods run from 0.2 s to 10 s, so speed and key can drift at different rates,
and either stage can run alone. The speed stage is driven by a 50 Hz timer because
`playbackRate` is not an AudioParam; the pitch stage is an `OscillatorNode` into the pitch
AudioParam. A very fast speed swing outruns the processor's stretch compensation, which leaves a
little tape-like pitch warble — slow swings stay pitch-stable. Settings are stored in
localStorage.

The **Reverse** toggle plays tracks backwards. By default it takes effect from the next track on,
in both directions: flipping the switch never restarts what is already playing. The Config tab's
**Playback** drawer has "Reverse takes effect immediately", which instead re-prepares the current
track on the spot and keeps the place — reversal mirrors a track, so the new position is
`duration - currentTime`. A media element cannot play backwards, so the track is fetched, decoded,
its samples flipped and re-encoded as a WAV blob (`app/lib/reverseAudio.ts`), which the same
`<audio>` element then plays — so the tempo, pitch, sine and wobble stages keep working unchanged.
A reversed track costs one decode and one encode (a few hundred milliseconds) before it starts,
and a 4-minute stereo track becomes a ~40 MB blob while it is loaded.

A self-contained local demo with a 440 Hz test tone is available at
[http://localhost:3000/audio-lab](http://localhost:3000/audio-lab). It shows the live
`sourcePlaybackRate`, `stNode.playbackRate`, `stNode.pitch`, output level, and measured fundamental
frequency, so the independence can be checked by ear and by number.

**CORS requirement:** Web Audio can only read cross-origin media that sends
`Access-Control-Allow-Origin`. The THBWiki mirror does; the NetEase and R2 mirrors currently do not,
so they will play silently through the SoundTouch graph. THBWiki is the default source for this
reason; choose another source only if you do not need independent tempo/pitch.

## Architecture

The app is a pure front end: it fetches its data from `public/`, keeps settings in
localStorage, and uses PeerJS for multiplayer. Code is grouped by responsibility rather
than by screen.

```
app/
  page.tsx                 tab shell only: composes the two hooks below and renders tabs
  lib/                     framework-agnostic logic + hooks shared by every screen
    geometry.ts            board layout maths (computeBoardLayout, deck hit-testing, ...)
    cardImages.ts          card image urls (collection -> prefix, local or R2)
    cardState.ts           CardBackgroundState, the visual state a card is drawn in
    unusedCards.ts         the "is this card unused" rule + pile helpers
    music.ts               music lookup (musicIdFor / musicInfoFor / musicSourceFor)
    math.ts                clamp
    format.ts              clock formatting
    persistence.ts         every localStorage key, with validation
    features.ts            ?g / ?r2 / ?locale / ?cheatcode feature flags, read once
    joinLink.ts            builds and reads ?code / ?role PvP join links
    playbackActions.ts     transport rules shared by the buttons and the hotkeys
    screenClass.ts         phone vs tablet/desktop classification from the screen size
    useGameData.ts         character + music dataset, the user's selection, dataset actions
    useMusicPlayer.ts      audio engine: playback, transport, countdown bell, tuning
    soundTouchEngine.ts    SoundTouch AudioWorklet graph + live tempo/pitch/sine AudioParams
    audioTuning.ts         tempo/pitch ranges, clamping and semitone -> ratio
    sine.ts                the Sine option: comb spacing/depth, voice count, transfer curve
    wobble.ts              the Wobble option: periods and ranges, LFO maths, normalization
    reverseAudio.ts        reversed playback: sample flip, WAV encode, decode-to-blob
    localSources.ts        per-song local audio addresses: parsing, resolution, updates
    usePlaybackHotkeys.ts  `[` / `]` / space on the Player and List tabs
    useAudioClock.ts       follows a track's position where it is displayed
    useVersion.ts          the render nudge used by the mutable models
    useWindowWidth.ts      responsive hooks: window width and whether the game board is offered
    fetchJson.ts           fetch + status check
  types/
    Configs.ts             GlobalData, playback settings, playing-order helpers
    GameTypes.ts           shared game value types (CardInfo, MatchType, ...)
    GameEvents.ts          the wire protocol (every Event variant)
    syncCodec.ts           encode/decode/frame validation for the wire protocol
    GamePeer.ts            WebRTC/PeerJS transport only
    GameJudge.ts           rules engine: decks, turns, picks, scoring, CPU
    Localization.ts        bilingual strings (GetLocalizedString / Localization)
  components/
    GameTab.tsx            board composition (layout + layers)
    game/
      useGameSession.ts    game state, peer wiring, effects, board actions
      useBoardSetting.ts   the persisted board shape (card width + deck size)
      useUnusedCards.ts    the unused pile, with a stable order across changes
      gameButtonModels.ts  pure start / opponent / next-turn button models
      cardVisuals.ts       pure pass that positions every card and overlay model
      cardDrag.ts          drag & drop handlers
      GameControls.tsx     deck column, middle bar, volume, opponent panel
      CardLayer.tsx        absolutely positioned cards and placeholders
      CollectedPiles.tsx   score badges, name labels, observer list
      ConnectionPanel.tsx  join/share code panel
      PlayerNameOverlay.tsx, ChatPanel.tsx, CheatOverlay.tsx, GameTimerDisplay.tsx
    PlayerTab.tsx / ListTab.tsx / ConfigTab.tsx / …   the other tabs
  audio-lab/
    page.tsx              local 440 Hz demo of independent tempo/pitch + live AudioParam readout
```

Four conventions are worth knowing when making changes:

- **`GameJudge` is one mutable model.** `useGameSession` creates it once and everything mutates
  that same object: the rules engine, the peer event handlers and the board actions. Publishing a
  change only bumps a version counter (`useVersion`), so React re-renders while every holder still
  sees the same instance. Never clone it — a second instance silently disconnects the rules engine
  from the handlers and half of every update is lost. The rules themselves are pure functions of
  the judge's fields, which is what the tests exercise.
- **The rules engine never publishes synchronously.** A rule mutates and returns (a "changed"
  flag where the caller needs one); the session layer calls `markJudgeChanged()` after invoking
  it. The single exception is the deferred next-turn timer the rules own, which has no caller on
  the stack to publish for it. This is what keeps `confirmStart()`/`addPlayer()` from freezing a
  half-updated judge into a snapshot.
- **Long-lived objects are wired after commit.** The peer callbacks and the `outerRef` hooks the
  judge calls back into are installed in effects, not during render, so the wiring order is
  explicit and a render never has side effects.
- **The outer ref is not readable during render.** Its mirrors of React state
  (`playingOrder`, `characterTemporaryDisabled`, ...) are refreshed by an effect, so during a
  render they still hold the previous commit's values. The judge reads them inside actions, which
  run after the commit; anything a render needs is passed in as an argument or a prop instead
  (`useGameSession` derives e.g. `isMusicFilteredByDeck` from the live state for this reason).
- **Board geometry is one object.** `computeBoardLayout` returns every derived coordinate
  (deck bounds, middle bar, collected rows, name plates), and `computeDeckColumnLayout` returns
  the `top` of every button in the deck column plus the cursor end the canvas has to clear.
  Components position themselves from those results instead of replaying a shared `y` cursor,
  so a layout change only has to be made in one place.


## Playing
- **Play tab**: Queue characters; Click any card in the queue to temporarily disable it without losing your ordering.
- **List tab**: Rapidly filter and jump between every available character for quick playing.
- **Tempo / Pitch**: Independently change speed and key from the Player or List tab, on fine grids (0.01x / 0.1 st). The value readouts are editable: type a number and press Enter; out-of-range values snap to the nearest allowed one and unparsable text is ignored. Both controls work during playback and are saved locally.
- **Sine Wave**: One panel for both sine stages — a spectrum comb (spacing + depth) and a sine-timbre resynthesis ("Sinusoids"), each with its own switch. It filters whatever is playing, so it works during a match and respects the volume slider.
- **Wobble**: Slow sine swings of the playback speed and/or the pitch. Each stage has its own switch, period (0.2–10 s) and range; the speed swing is ±0–50 % of the tempo, the pitch swing ±0–12 semitones around the key you set. Any of those four values can randomise itself per track from an editable min–max interval.
- **Reverse**: Play the tracks backwards. By default the switch applies from the next track onward; the Config tab's **Playback** drawer can make it take effect immediately on the current track, keeping the mirrored position.
- **Random Pitch / Random Tempo**: Toggle either option next to Hide Display. A random draw is made independently per option when the next track loads; changing an option never re-tunes the track that is already playing.
- **Match tab**: The game board. Offered on desktops and tablets; phones have no room for the
  board, so the tab stays hidden there and a PvP join link does not open it.
- **Hotkeys**: On the Play and List tabs, `[` plays the previous song, `]` the next one, and
  `space` toggles play/pause. They stay inactive while a text field has focus and while a match
  is running.

## Config
- Swap between multiple card collections to your liking.
- Choose where music loads from.
- Load predefined music presets choose musics you like.
- Override the soundtrack for any single character when you need a custom anthem.
- **Local sources.** Every row of the single-music list has a folder button that opens the local
  source dialog: type an audio address — a file served by the app (`./local/track.mp3`) or any URL
  the browser can load — and that song plays from it instead of the cloud. "Use cloud" clears the
  entry. The override is stored per song (by music id) under the `localSources` key, so it
  survives reloads and follows the track, not the character; a song without an entry keeps using
  the selected cloud source.

## Game Matching
- **Single practice**: Solo sandbox with instant resets for testing lineups.
- **CPU opponent**: Battle an automated rival to keep skills sharp offline.
- **Remote opponent (WebRTC via PeerJS)**:
  - One player acts as server, sharing a join code for other players (can be 1 opponent for 1v1 or multiple for a melee mode!) to connect.
	- The server can also copy a ready-made join link for an opponent or an observer (`?code=...&role=client|observer`); opening it goes straight to the game board with the role and share code prefilled, so the recipient only clicks Connect.
	- Settings sync automatically on connection and again when the game begins.
	- Set your display name so friends can find you in the lobby list.
	- Card handoffs are resilient, ensuring transfers finish even on unstable links.

## More Features
- Local storage keeps visual settings, playlists.
- Built with Next.js, React 19, and MUI 7 for fast UI iteration and theme consistency.
