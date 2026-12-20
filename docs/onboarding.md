# Tartlet — Onboarding Reference

_For humans and AI coding agents._
Everything you need to author Strudel-family music compositions, validate and sanity-check them from the command line with Node.js (zero install), embed `<tartlet-player>` or procedural Web Audio SFX into any website, and open or share tracks in the Tartlet Playground.

- **Tartlet Playground Web UI:** `https://tartlet.cognotik.com/`
- **Standalone Tartlet CLI (Node 22+, zero deps):** `https://tartlet.cognotik.com/tartlet.mjs`
- **Node.js CLI Reference (WAV/MP3 render, parse, validate):** `https://tartlet.cognotik.com/cli.md` ([HTML](./cli.html))
- **Standalone Browser Runtime (`<tartlet-player>` + core, zero deps):** `https://tartlet.cognotik.com/tartlet-player.mjs`
- **Language Reference:** `https://tartlet.cognotik.com/language.md` ([HTML](./language.html))
- **Embedding Guide:** `https://tartlet.cognotik.com/embedding.md` ([HTML](./embedding.html))
- **Diagnostics & Recovery:** `https://tartlet.cognotik.com/diagnostics.md` ([HTML](./diagnostics.html))
- **Samples & Banks:** `https://tartlet.cognotik.com/samples.md` ([HTML](./samples.html))
- **This page (Markdown / HTML):** `https://tartlet.cognotik.com/onboarding.md` ([HTML](./onboarding.html))
- **Live Interactive Demos:** [SFX Demo](./sfx-demo/) · [Synth Keyboard](./synth-keyboard/) · [Theremin](./theremin/)

---

## 1. Quick Start

### 1.1 Fetch the standalone CLI

Tartlet ships a single-file, zero-dependency ES module CLI directly from the website — no `npm install`, `package.json`, or repository clone required:

```bash
mkdir -p .tartlet
curl -fsSL https://tartlet.cognotik.com/tartlet.mjs -o .tartlet/tartlet.mjs
```

### 1.2 Print the compact language cheatsheet (optional)

The CLI can emit a registry-generated system prompt summarizing every supported constructor, control, transform, and scale:

```bash
node .tartlet/tartlet.mjs prompt
```

### 1.3 Write a composition

Create `track.tartlet` (plain text — `.tartlet`, `.strudel`, or `.js` are all fine; Tartlet never evaluates source as JavaScript):

```js
setcpm(108 / 4);

$: s('bd*2 [~ bd] sd ~, hh*8').gain(0.8);
$: note('<d2 d2 f2 c2>').s('sawtooth').lpf(650).release(0.2);
$: n('<0 2 4 6>').scale('D:minor').s('triangle').room(0.35).slow(2);
```

### 1.4 Parse, validate, sanity-check, and render to WAV / MP3

```bash
node .tartlet/tartlet.mjs parse track.tartlet --json
node .tartlet/tartlet.mjs validate track.tartlet --strict --sanity --cycles 8 --json
node .tartlet/tartlet.mjs render track.tartlet -o track.wav --cycles 4 --normalize --json
node .tartlet/tartlet.mjs render track.tartlet -o track.mp3 --seconds 15 --bitrate 192k
node .tartlet/tartlet.mjs share track.tartlet
```

- `parse` lexes and parses the source into its AST and syntax diagnostics (`--json`).
- `validate` (alias for `check`) parses and type-checks every track independently, printing either a compact model-friendly repair payload (default) or raw diagnostics JSON (`--json`). Add `--sanity` to verify event density, silence, pitch range, and piece length in one command, or run `sanity` standalone.
- `render` synthesizes stereo PCM audio offline to **WAV** (pure JS, zero external tools) or **MP3** (via `ffmpeg` on `PATH`). Pass `-` as the filename to read from `stdin`, or omit `-o` to stream audio bytes to `stdout`.
- `share` prints a clickable `https://tartlet.cognotik.com/#src=...` Playground URL.

See the full [Node.js CLI Reference](./cli.html) (`cli.md`) for every subcommand and flag.

Iterate on `track.tartlet` until `validate` exits `0` with zero errors and `sanity` reports `"ok": true`.

### 1.5 Embed in any website (zero install)

Fetch the standalone browser bundle (or import it directly over HTTPS):

```bash
curl -fsSL https://tartlet.cognotik.com/tartlet-player.mjs -o vendor/tartlet-player.mjs
```

```html
<tartlet-player document-id="my-site" blob-index="intro">
  setcpm(108 / 4); $: s("bd*2 [~ bd] sd ~, hh*8").gain(0.8); $: note("&lt;d2 d2 f2
  c2&gt;").s("sawtooth").lpf(650).release(0.2);
</tartlet-player>
<script type="module">
  import { defineTartletPlayer } from './vendor/tartlet-player.mjs';
  defineTartletPlayer();
</script>
```

> Note: When embedding source inline inside HTML, escape `<` and `>` as `&lt;` and `&gt;`, or assign `player.source = \`...\`` from JavaScript (recommended for anything beyond a one-liner).

### 1.6 Open and share in the Tartlet Playground

Any validated composition or album opens directly in `https://tartlet.cognotik.com/`:

- **Share a single sketch via URL hash:** `https://tartlet.cognotik.com/#src=<base64url-utf8-source>`
- **Link to a built-in preset:** `https://tartlet.cognotik.com/#preset=<id>`
- **Mount an external album JSON (repeatable):** `https://tartlet.cognotik.com/?album=<url-to-album.json>`

---

## 2. Standalone Browser Runtime (`tartlet-player.mjs`)

`https://tartlet.cognotik.com/tartlet-player.mjs` is a self-contained, zero-dependency ES module bundle for browsers. It never uses `eval`, `new Function`, or string timers, and routes every voice through Tartlet's non-bypassable master-bus limiter and NaN/Infinity guard.

### 2.1 Exports

- **Custom element:** `defineTartletPlayer()`, `TartletPlayerElement`
- **Core pipeline (DOM-free):** `check`, `compile`, `sanity`, `locator`, `repairPayload`, `pieceLength`, `formatDuration`, `rat`, `eq`, `sub`, `toNumber`, `createCatalog`, `systemPrompt`
- **Web Audio & scheduling:** `AudioEngine`, `Scheduler`, `cycleToTime`
- **Samples:** `SampleLibrary`, `loadSamples`, `loadClipFromUrl`

### 2.2 `<tartlet-player>` Attributes, Properties & Events

| Interface | Name                                                                                          | Notes                                                                                  |
| --------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Attribute | `document-id`, `blob-index`, `seed`                                                           | Deterministic seed inputs (`inline`, `0`, `default`). Keep stable across edits.        |
| Attribute | `sample-base`                                                                                 | Same-origin root path for declared `sample()` / `samples()` WAVs and manifests.        |
| Property  | `source` (get/set)                                                                            | Triggers a background check without side effects; live-updates tempo & patterns.       |
| Property  | `program`, `diagnostics`, `playing`, `params`                                                 | Latest checked IR, diagnostics list, playback state, and live `param(...)` values.     |
| Property  | `resolveSample`                                                                               | Optional host hook `(path) => Promise<ArrayBuffer \| null>` (set before `source`).     |
| Method    | `play()`, `stop()`                                                                            | `play()` must be called from a user gesture to unlock Web Audio.                       |
| Method    | `setParam(name, value)`, `setParams(mapOrObj)`                                                | Updates live `param(...)` controls in real time across scheduler and sustained voices. |
| Method    | `noteOn(id, controls)`, `updateVoice(id, controls, glideSec?)`, `noteOff(id)`, `releaseAll()` | Polyphonic realtime note injection & continuous voice modulation.                      |
| Event     | `diagnostics` (`detail`: `Diagnostic[]`)                                                      | Fires after every check and after sample loading completes.                            |
| Event     | `statechange` (`detail`: `{ playing }`)                                                       | Fires when transport starts or stops.                                                  |
| Event     | `beforeplay` (`detail`: `{ advisories }`, cancelable)                                         | Cancel to show a host warning (e.g. steady 3–30 Hz pulse advisory `I-EXT-PULSE`).      |

### 2.3 Theming & CSP

Theme `<tartlet-player>` by setting CSS custom properties on the element (shadow DOM automatically respects `prefers-color-scheme` and `prefers-reduced-motion`):

```css
tartlet-player {
  --tt-accent: var(--color-brand, #e8505b);
  --tt-accent-2: var(--color-accent-warm, #f9a26c);
  --tt-bg: var(--color-surface-1, #ffffff);
  --tt-fg: var(--color-text, #2a1e1a);
  --tt-muted: var(--color-text-muted, #8b7b72);
  --tt-border: var(--color-border, #eadfd7);
  --tt-error: var(--color-danger, #c62839);
  --tt-warning: var(--color-warning, #b26a00);
  --tt-info: var(--color-accent-sky, #4f6d8a);
}
```

Minimum Content Security Policy (no `unsafe-eval`, no `unsafe-inline` scripts):

```text
default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'
```

(`blob:` in `script-src` is required for the static AudioWorklet safety chain.)

---

## 3. Standalone CLI Reference (`tartlet.mjs`)

```bash
node .tartlet/tartlet.mjs <command> [file] [options]
```

| Command                                                                       | Description                                                                                    | Exit Code              |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------- |
| `check <file> [--json] [--all] [--min-seconds <n>]`                           | Parse & check composition. Default prints compact model repair payload + piece length.         | `1` on any error       |
| `sanity <file> [--cycles <n>]`                                                | Query `n` cycles (default `4`, max `4096`); report silent outputs, density, pitch, and length. | `1` if `ok` is `false` |
| `events <file> [begin] [end]`                                                 | Print queried events in decimal cycle span `[begin, end)` (default `0` to `1`), one JSON/line. | `0`                    |
| `ir <file>`                                                                   | Emit lowered `tartlet/1` Music IR as JSON.                                                     | `0`                    |
| `prompt`                                                                      | Print the authoritative registry-generated system prompt for LLM composition authoring.        | `0`                    |
| `samples import <dir> --into <col> [--bank b] [--license spdx] [--root note]` | Validate, normalize, and hash WAV files into a sample bank with a `manifest.json`.             | `0`                    |
| `samples verify <collection>`                                                 | Re-hash and re-validate every WAV and license in a collection.                                 | `1` on any problem     |
| `samples list <collection> [--json]`                                          | List every bank entry, kind, take count, root notes, and license.                              | `0`                    |
| `corpus <runs-dir>`                                                           | Classify `*.json` model-output records under `<runs-dir>` and rank misses.                     | `0`                    |

### `sanity` Output Schema

```json
{
  "totalEvents": 128,
  "eventsPerCycle": 16,
  "maxEventsPerCycle": 18,
  "silentOutputs": [],
  "mutedOutputs": [],
  "pitch": { "min": 38, "max": 69 },
  "periods": { "drums": 1, "bass": 4, "chords": 8, "arp": null },
  "ok": true,
  "length": { "cycles": 8, "seconds": 17.778, "text": "18 s" }
}
```

### `check --json` Diagnostic Schema

Each diagnostic carries `{ id, severity, message, range, effect, output?, fix? }`. See the [Diagnostics Reference](./diagnostics.md) for every code (`E-*`, `W-*`, `I-*`) and recovery rule.

---

## 4. Composition Authoring & Agent Repair Loop

Tartlet parses a closed expression language in the Strudel family (never JavaScript `eval`). Key rules:

- **Tracks:** `$: expr` creates an anonymous track (`$0`, `$1`, …); `name: expr` or `.label("name")` creates a named track. Every track plays in parallel and is checked independently — a broken track is muted while valid tracks keep playing.
- **Bindings & functions:** `const bassLine = note("<d2 f2>")` binds reusable patterns, constants, or lambdas (`const warm = p => p.lpf(900).room(0.3)`). No forward references, and never shadow built-in control or function names like `cutoff`, `space`, `room`, or `gain` (`E-NAME-SHADOW`).
- **Tempo:** `setcpm(bpm / 4)` (4 beats per cycle) or `setcps(cyclesPerSecond)`. Default is `0.5` cps (120 BPM at 4 beats/cycle).
- **Mini-notation:** `"a b c"` subdivides a cycle; `[a b]` groups; `<a b c>` alternates one per cycle; `a*4` repeats; `a/2` slows; `a, b` stacks; `~` rests; `a?` drops randomly (deterministically seeded); `a(3,8)` Euclidean rhythms.
- **Live parameters:** `param("cutoff", 800, 100, 4000)` declares a live-controllable parameter that hosts can modulate via `<tartlet-player>.setParam("cutoff", 1600)` without restarting playback.
- **Long-form structure:** Use `song(sections, mode?)` (`"loop"` or `"once"`), `arrange([bars, pat], ...)`, `cat(...)`, `every(n, fn)`, and `sometimesBy(p, fn)` so pieces evolve over time.

### Recommended Agent Validation Loop

1. Write or edit the composition file.
2. Run `node .tartlet/tartlet.mjs check track.tartlet` (compact repair payload) or `--json` (structured diagnostics).
3. Fix every `error` (and review `warning` diagnostics such as `W-RANGE`, `W-SONG-SHORT`, or unknown sound names).
4. Run `node .tartlet/tartlet.mjs sanity track.tartlet --cycles 8` and confirm `"ok": true`, `"silentOutputs": []`, `"mutedOutputs": []`, reasonable `eventsPerCycle`, and expected `pitch` range.
5. Inspect concrete events if timing or harmony looks unexpected: `node .tartlet/tartlet.mjs events track.tartlet 0 2`.

---

## 5. Musical Design Direction

**Do not settle for a sterile 1-bar sine-wave metronome.** Tartlet includes synthesized drums, expressive multi-oscillator and FM/karplus/formant voices, resonant filters, ADSR envelopes, stereo panning, per-orbit reverb & delay, binaural spatialization, and procedural textures — all protected by a deterministic scheduler and a master safety limiter.

When composing music or SFX with Tartlet:

1. **Layer distinct frequency bands and timbres.** Give the low end (`note("<d2 ...>").s("sawtooth").lpf(500)`), midrange harmony/chords (`.s("triangle")` or `.s("supersaw").lpf(1400)`), percussion (`s("bd ... sd ... hh ...")`), and lead/texture their own registers and envelopes so they don't mask each other.
2. **Shape dynamics and movement.** Avoid flat static tones. Use `.attack()`, `.decay()`, `.sustain()`, `.release()`, `.lpf(sine.range(400, 2200).slow(8))`, `.pan(sine.range(0.25, 0.75).slow(6))`, `.gain(...)`, and `.velocity(...)` to make patterns breathe.
3. **Create form over multiple cycles.** Alternate chord progressions with `<...>`, vary fills with `.every(4, ...)`, introduce/drop parts with `arrange(...)` or `song(...)`, and verify duration with `check --min-seconds 30` when writing full tracks.
4. **Use space purposefully.** Combine `.room()` / `.size()` and `.delay()` / `.delaytime()` / `.delayfeedback()` with restraint so percussive transients stay crisp while melodic voices bloom.
5. **Expose `param(...)` hooks for interactive apps.** When embedding music into a game, tool, or landing page, expose 2–4 musical parameters (e.g., `energy`, `cutoff`, `density`, `space`) so the host UI can smoothly steer the soundtrack in real time.

---

## 6. Onboarding Workflows

### Workflow A: Embedding Live Music in Docs, Blogs, or Web Apps

1. Fetch `tartlet-player.mjs` into your site's assets (or import from `https://tartlet.cognotik.com/tartlet-player.mjs`).
2. Author and validate each composition with `node .tartlet/tartlet.mjs check` and `sanity`.
3. Render `<tartlet-player document-id="<page>" blob-index="<slot>">` elements and call `defineTartletPlayer()`.
4. Style `--tt-*` CSS variables to match your site's theme (if using ThemeCAD, map directly to `--color-*` tokens).
5. If using custom WAV samples, validate them with `tartlet.mjs samples import` + `samples verify` and set `sample-base="samples/"` on `<tartlet-player>`.

### Workflow B: Procedural UI Sound Effects (Zero Audio Files)

Use the headless pipeline + `AudioEngine` from `tartlet-player.mjs` to trigger crisp, deterministic UI clicks, confirmations, hover ticks, and notifications without shipping MP3/WAV assets:

```js
import { check, compile, locator, rat, eq, sub, toNumber, AudioEngine } from './vendor/tartlet-player.mjs';

const OPTS = { documentId: 'ui-sfx', blobIndex: '0' };
let engine;

async function unlockAudio() {
  engine ??= await AudioEngine.create();
  return engine;
}

export async function playSfx(source) {
  const audio = await unlockAudio();
  const r = check(source, OPTS);
  const program = compile(r.program, { locate: locator(source), ...OPTS });
  const cps = toNumber(r.program.settings.cps);
  const now = audio.now() + 0.01;

  for (const ev of program.query({ begin: rat(0), end: rat(1) }, { provenance: false }).events) {
    if (!ev.whole || !eq(ev.whole.begin, ev.part.begin)) continue;
    const at = now + toNumber(ev.whole.begin) / cps;
    const dur = toNumber(sub(ev.whole.end, ev.whole.begin)) / cps;
    audio.trigger(ev.value, at, dur);
  }
}

// Example click chime (call inside a user gesture):
button.addEventListener('click', () => {
  playSfx('setcpm(180/4); $: note("e5 b5").s("triangle").attack(0.005).release(0.14).gain(0.28)');
});
```

### Workflow C: Interactive Instrument or Adaptive Soundtrack

1. Declare `param("cutoff", 1200, 200, 5000)` and `param("reverb", 0.25, 0, 0.8)` inside your Tartlet source.
2. Wire sliders, pointer position, or game state to `player.setParam("cutoff", value)`.
3. For playable keyboards or theremins, trigger and glide sustained voices directly through the safety chain with `player.noteOn(id, { note: 60, s: 'sawtooth', lpf: 1200, gain: 0.35 })`, `player.updateVoice(id, { note: 64, lpf: 2400 }, 0.05)`, and `player.noteOff(id)`.

### Workflow D: Authoring & Sharing a Multi-Track Album JSON

Create an album JSON file matching Tartlet's `tartlet-album` v2 schema, host it with CORS enabled (e.g. GitHub raw or your own site), and open it in the Playground with `https://tartlet.cognotik.com/?album=<encoded-url>`:

```json
{
  "format": "tartlet-album",
  "version": 2,
  "id": "my-album",
  "name": "Night Studies",
  "description": "Validated Tartlet sketches for ambient focus.",
  "author": "Your Name",
  "license": "CC-BY-4.0",
  "category": "Ambient",
  "tags": ["ambient", "downtempo"],
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "sketches": [
    {
      "id": "velvet-pulse",
      "name": "Velvet Pulse",
      "description": "Warm D-minor polyrhythm with breathing filter.",
      "category": "Ambient",
      "tags": ["d-minor", "polyrhythm"],
      "source": "setcpm(104 / 4);\n$: s('bd*2 [~ bd] sd ~, hh*8').gain(0.75);\n$: note('<d2 d2 f2 c2>').s('sawtooth').lpf(650).release(0.25);",
      "seed": "v1",
      "savedAt": "2026-01-01T00:00:00.000Z"
    }
  ]
}
```

---

## 7. Worked Example

### 7.1 Validated Multi-Track Composition (`night-drive.tartlet`)

```js
setcpm(108 / 4);

const filterHz = param('cutoff', 1100, 300, 3600);
const reverbAmt = param('space', 0.35, 0, 0.75);

drums: s('bd(3,8), [~ sd]*2, hh*8').gain(0.78).room(0.12);

bass: note('<d2 d2 f2 c2>')
  .s('sawtooth')
  .lpf(filterHz)
  .lpq(3)
  .attack(0.01)
  .decay(0.25)
  .sustain(0.35)
  .release(0.2)
  .gain(0.55);

chords: note('<[d3,f3,a3,c4] [f3,a3,c4,e4] [g3,bb3,d4,f4] [a3,c4,e4,g4]>')
  .s('triangle')
  .lpf(1800)
  .attack(0.08)
  .release(0.6)
  .room(reverbAmt)
  .gain(0.32)
  .slow(2);

arp: n('<0 2 4 7 6 4 2 1>*2')
  .scale('D:minor')
  .s('sine')
  .delay(0.3)
  .delaytime(0.25)
  .delayfeedback(0.35)
  .pan(sine.range(0.25, 0.75).slow(6))
  .gain(0.24)
  .every(4, (p) => p.rev());
```

Validate from the CLI:

```bash
node .tartlet/tartlet.mjs check night-drive.tartlet --json
node .tartlet/tartlet.mjs sanity night-drive.tartlet --cycles 8
```

### 7.2 Drop-In HTML Page with Live Parameter Sliders

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Night Drive — Tartlet</title>
  </head>
  <body>
    <tartlet-player id="player" document-id="night-drive" blob-index="main"></tartlet-player>
    <label>Filter <input id="cutoff" type="range" min="300" max="3600" value="1100" /></label>
    <label>Space <input id="space" type="range" min="0" max="0.75" step="0.01" value="0.35" /></label>

    <script type="module">
      import { defineTartletPlayer } from './vendor/tartlet-player.mjs';
      defineTartletPlayer();

      const player = document.getElementById('player');
      player.source = await (await fetch('./night-drive.tartlet')).text();

      document.getElementById('cutoff').addEventListener('input', (e) => {
        player.setParam('cutoff', Number(e.target.value));
      });
      document.getElementById('space').addEventListener('input', (e) => {
        player.setParam('space', Number(e.target.value));
      });
    </script>
  </body>
</html>
```

---

## 8. Pre-Ship Checklist

- `node .tartlet/tartlet.mjs check <file>` exits `0` with zero errors (and no unintended warnings).
- `node .tartlet/tartlet.mjs sanity <file> --cycles 8` exits `0` with `"ok": true`, `"silentOutputs": []`, and `"mutedOutputs": []`.
- Every `<tartlet-player>` element sets stable `document-id` and `blob-index` attributes so seeded randomness never drifts unexpectedly.
- Playback (`play()` or `AudioEngine.create()`) is only started inside a user gesture (`click`, `pointerdown`, or `keydown`).
- If using custom WAV samples, `node .tartlet/tartlet.mjs samples verify <collection>` exits `0` and `sample-base` points to a same-origin directory.
- `--tt-*` CSS variables are wired to the host site's colour theme, and the site CSP allows `script-src 'self' blob:` (never `unsafe-eval`).
