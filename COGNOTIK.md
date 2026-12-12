# Tartlet

**Music from a few lines of text — deterministic, sandbox-safe, and built to live inside documents.**

Tartlet turns concise, readable text into rich, polyphonic music and soundscapes right in your browser. Write a few lines of Strudel-style mini-notation — such as `"bd*2 [~ bd] sd ~"` chained with sound shaping like `.lpf(600).room(0.4)` — and hear them come alive immediately through a full Web Audio synthesizer, acoustic cavity modeller, and master safety chain.

Unlike live-coding environments that run arbitrary JavaScript, **Tartlet never evaluates your composition as code**. Every sketch is parsed into a closed, declarative music language, checked for errors, and rendered deterministically. That makes Tartlet uniquely safe for interactive documents, shared links, classrooms, and AI-assisted music creation.

---

## Why Tartlet Is Different

- **Deterministic by design**: The same sketch and seed always produce the exact same rhythm, melody, and timbre — every time, on every playback.
- **Sandbox-safe**: Compositions cannot run arbitrary scripts, access the network, or lock up your browser. Even if one track has a typo, Tartlet mutes only the broken track while the rest of the piece keeps playing.
- **Exact musical time**: Rhythms, polyrhythms, and Euclidean grooves are computed in exact rational fractions rather than drifting floating-point timers.
- **Built-in audio protection**: Every sound passes through a non-bypassable master compressor, limiter, and NaN/Infinity guard so a stray parameter can never blast your speakers or headphones.
- **Rich sound palette out of the box**: Go far beyond basic beeps with a synthesized general kit, multi-voice acoustic and symphonic ensembles, singing vowel/syllable choirs, procedural nature and texture generators, binaural/headphone spatialization, and physically modelled acoustic rooms and instrument bodies.

---

## Inside the Tartlet Playground

Open [tartlet.cognotik.com](https://tartlet.cognotik.com/) to explore the full dockable workspace:

- **Albums & Curated Catalog**: Browse dozens of built-in albums — from classic grooves, symphonic sketches, and public-domain arrangements to binaural focus soundscapes, ambient biomes, and sound effects — or mount shared JSON albums directly by URL.
- **Live Editor & Diagnostics**: Edit compositions in a syntax-aware editor with inline hover docs and instant diagnostics. Changes apply smoothly without interrupting playback.
- **Interactive Controls & Live Modulation**: Compositions can declare live `param(...)` sliders so you can sweep filter cutoffs, reverb, or tempo in real time while listening.
- **Share Anywhere via Link or QR Code**: Every sketch can be shared as a self-contained URL or QR code — the entire composition lives in the link itself, with nothing uploaded to a server.
- **Ringtone & Audio Recorder**: Capture a 10–30 second loop directly in the browser and export it as a **WAV** or **M4R (iPhone)** ringtone.
- **Sample Clip Import & Calibration**: Bring in WAV clips, automatically detect pitch and trim leading silence, and play them cleanly in tune inside your patterns.
- **Personal Library, Queue & Ratings**: Save favorite sketches locally, build playlists in the playback queue, rate tracks, and switch between 13 high-contrast ThemeCAD color themes.

---

## Who Tartlet Is For

- **Musicians & Live-Coders**: Sketch beats, polyrhythms, generative melodies, and acoustic arrangements in seconds with zero DAW setup.
- **Writers, Educators & Technologists**: Embed playable musical examples directly inside interactive articles, tutorials, and Markdown2 documents without exposing readers to untrusted scripts.
- **Sound Designers & Game Developers**: Prototype procedural sound effects, foley textures, acoustic spaces, and interactive audio cues right in the browser.
- **Focus & Ambient Listeners**: Play deterministic binaural study beats, meditation drones, and procedural nature soundscapes that never repeat mechanically and work completely offline.
- **AI-Assisted Composers**: Pair Tartlet with language models to draft, iterate, and automatically repair compositions using structured diagnostics.

---

## Privacy & Offline Use

- **100% local synthesis**: All parsing, scheduling, DSP, and audio rendering happen locally inside your browser using the Web Audio API.
- **Installable PWA**: Install Tartlet as a standalone desktop or mobile app and keep composing, playing albums, and recording audio completely offline.
- **Zero-upload sharing**: Share links encode the sketch directly in the URL fragment — no account or cloud storage is required.
- **Optional external features**: Network requests occur only when you explicitly mount a remote album URL or enable the optional AI assistant panel.

---

## Explore & Launch

- **Launch the Playground**: [https://tartlet.cognotik.com/](https://tartlet.cognotik.com/)
- **Watch the Demo Series**: [Narrated Walkthroughs & Episodes](https://tools.cognotik.com/tools/tartlet/demo/series/)
- **Companion Overview**: [Cognotik Tools — Tartlet](https://tools.cognotik.com/companion/tartlet/)
- **Documentation & Language Guide**: [tartlet.cognotik.com/onboarding.html](https://tartlet.cognotik.com/onboarding.html)
- **Source Code & Issues**: [github.com/SimiaCryptus/tartlet](https://github.com/SimiaCryptus/tartlet) (Apache-2.0)

> _"Strudel" is named only to describe language compatibility. Tartlet is not affiliated with or endorsed by the Strudel project._
