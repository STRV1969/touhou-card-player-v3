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