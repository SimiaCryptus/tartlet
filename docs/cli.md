# Tartlet — Node.js CLI Reference

_For humans and AI coding agents._
**Tartlet** ships a **single-file, zero-dependency Node.js (`>= 22`) ES module** (`tartlet.mjs`) that parses, validates, sanity-checks, renders compositions offline to **WAV** or **MP3**, queries discrete musical events, emits Music IR, generates shareable Playground URLs, prints the LLM language cheatsheet, and manages local sample banks.

- **Download Standalone CLI:** `https://tartlet.cognotik.com/tartlet.mjs`
- **Playground Web UI:** `https://tartlet.cognotik.com/`
- **Agent Onboarding:** `https://tartlet.cognotik.com/onboarding.md` ([HTML](./onboarding.html))
- **Language Reference:** `https://tartlet.cognotik.com/language.md` ([HTML](./language.html))
- **This page (Markdown / HTML):** `https://tartlet.cognotik.com/cli.md` ([HTML](./cli.html))

---

## 1. Install & Run (Zero Dependencies)

Download the self-contained script directly from the hosted site — no `npm install`, `package.json`, or repository clone required:

```bash
curl -fsSL https://tartlet.cognotik.com/tartlet.mjs -o tartlet.mjs
chmod +x tartlet.mjs
node tartlet.mjs --help
```

Or run directly from a repository checkout:

```bash
node apps/playground/dist/tartlet.mjs --help
```

`tartlet.mjs` also exports `runCli`, `renderAudio`, `renderToWavBytes`, and `encodeMp3FromWav` when imported as an ES module.

---

## 2. Quick Start for Humans & AI Agents

```bash
# 1. Print the compact language cheatsheet (ideal context for AI agents)
node tartlet.mjs prompt

# 2. Parse a sketch to check syntax and inspect the AST
node tartlet.mjs parse song.tartlet --json

# 3. Validate types, diagnostics, and event sanity in one pass
node tartlet.mjs validate song.tartlet --strict --sanity --cycles 8 --json

# 4. Render audio offline to stereo WAV (pure JS, zero external tools)
node tartlet.mjs render song.tartlet -o song.wav --cycles 4 --normalize --json

# 5. Render audio offline to MP3 (uses ffmpeg on PATH)
node tartlet.mjs render song.tartlet -o song.mp3 --seconds 15 --bitrate 192k --json

# 6. Generate a clickable Playground link to audition or share
node tartlet.mjs share song.tartlet
```

Pass `-` instead of `<file>` on any source command to read Tartlet source from `stdin`:

```bash
printf 'setcpm(120/4);\n$: s("bd sd hh*4");\n' | node tartlet.mjs validate - --sanity --json
```

---

## 3. Commands Overview

```text
tartlet <command> [file|-] [options]
```

| Command              | Description                                                                        | Exit Codes                          |
| :------------------- | :--------------------------------------------------------------------------------- | :---------------------------------- |
| `parse <file\|->`    | Parse source into concrete syntax tree (AST) and lexer/parser diagnostics          | `0` clean · `1` syntax err · `2` IO |
| `check <file\|->`    | Type-check & diagnose a composition (alias: `validate`)                            | `0` clean · `1` failed · `2` usage  |
| `validate <file\|->` | Alias for `check`; supports `--strict` and `--sanity` for one-shot CI/agent checks | `0` clean · `1` failed · `2` usage  |
| `render <file\|->`   | Synthesize audio offline to stereo WAV (pure JS) or MP3 (via `ffmpeg` on `PATH`)   | `0` ok · `1` errors · `2` usage/IO  |
| `sanity <file\|->`   | Compile and verify event density, silent tracks, pitch range, and piece length     | `0` ok · `1` failed · `2` usage/IO  |
| `events <file\|->`   | Query discrete musical events in rational cycle interval `[begin, end)`            | `0` ok · `2` usage/IO               |
| `ir <file\|->`       | Emit canonical encoded Music IR JSON (`encodeProgram`)                             | `0` ok · `2` usage/IO               |
| `share <file\|->`    | Encode composition into a clickable `https://tartlet.cognotik.com/#src=...` URL    | `0` ok · `2` usage/IO               |
| `prompt`             | Print registry-generated LLM system prompt (`systemPrompt()`)                      | `0` ok                              |
| `samples <subcmd>`   | Manage local WAV sample collections (`import`, `verify`, `list`)                   | `0` ok · `1` issues · `2` usage     |
| `corpus <runs-dir>`  | Classify LLM generation corpus `.json` outputs                                     | `0` ok · `2` usage/IO               |

Common flags on all commands: `-h` / `--help`, `-v` / `--version`, `-o` / `--out <path>`, and `--json` where supported.

---

## 4. Subcommand Details

### `tartlet parse <file|-> [--json] [-o <path>]`

Lex and parse `<file>` (or `stdin` with `-`) using `@tartlet/syntax`.

- Default output prints statement count, comment count, and any syntax diagnostics.
- `--json` emits `{ ok, statements, comments, diagnostics }`.
- Exits `0` if `diagnostics.length === 0`, `1` otherwise.

### `tartlet validate <file|->` / `tartlet check <file|->`

```text
tartlet validate <file|-> [--min-seconds <n>] [--all] [--strict] [--sanity] [--cycles <n>] [--json] [-o <path>]
```

Parse, type-check, and diagnose a Tartlet composition.

- `--min-seconds <n>`: Require piece duration to be at least `<n>` seconds (surfaces `W-SONG-SHORT`).
- `--all`: Include benign/informational diagnostics in the human-readable repair payload.
- `--strict`: Treat `warning`-severity diagnostics as failures (exit `1`).
- `--sanity`: Also compile and run the sanity checker over `--cycles` cycles (default `4`, max `4096`).
- `--json`: Print diagnostics JSON (or `{ ok, diagnostics, length, sanity }` when `--sanity` is set).

### `tartlet render <file|-> [-o <path>] [options]`

```text
tartlet render <file|-> [-o <path>] [--format wav|mp3] [--cycles <n>] [--seconds <n>]
  [--tail <sec>] [--sample-rate <hz>] [--bit-depth 16|24|32] [--bitrate <rate>]
  [--normalize] [--seed <str>] [--samples <dir>] [--param <name=value>] [--force] [--json]
```

Synthesize a Tartlet composition deterministically offline into stereo PCM audio using Tartlet's pure-JS DSP synthesizer (oscillators, additive timbres, synthesized drums, noise generators, ADSR envelopes, biquad filters, waveshaping, stereo reverb, and non-bypassable safety limiting).

- `-o, --out <path>`: Output file path (`.wav` or `.mp3`). Omit or pass `-` to stream raw audio bytes to `stdout`.
- `--format <wav|mp3>`: Output format. Auto-inferred from `-o` extension (`.mp3` → `mp3`, otherwise `wav`).
  - **WAV** encoding is 100% pure JavaScript (`16`-bit PCM, `24`-bit PCM, or `32`-bit IEEE float via `--bit-depth`).
  - **MP3** encoding streams the rendered WAV through `ffmpeg` (`libmp3lame`) on `PATH` without temporary files. Configure bitrate with `--bitrate` (default `192k`).
- `--cycles <n>` / `--seconds <n>`: Override rendered content duration (defaults to detected piece length, or `4` cycles for looping sketches).
- `--tail <sec>`: Release/reverb tail appended after content (default `1.0`, range `0..10`).
- `--sample-rate <hz>`: Sample rate in Hz (default `44100`, range `8000..96000`).
- `--normalize`: Peak-normalize audio to `-1 dBFS` prior to safety limiting.
- `--seed <str>`: Override the deterministic random seed.
- `--samples <dir>`: Base directory for resolving local `sample()` WAV files on disk.
- `--param <name=value>`: Override a live `param(...)` control value (repeatable).
- `--force`: Render even if `check` reports error diagnostics.
- `--json`: Print structured render metadata (`{ output, format, sampleRate, channels, durationSeconds, contentSeconds, cycles, eventCount, peak, rms, bytes, diagnostics }`) to `stdout` (requires `-o <file>`).

### `tartlet sanity <file|-> [--cycles <n>] [-o <path>]`

Compile `<file>` and run the sanity checker over `<n>` cycles (default `4`, capped at `4096`). Prints a JSON report with `ok`, `totalEvents`, `eventsPerCycle`, `silentOutputs`, `mutedOutputs`, `pitch`, `periods`, and computed piece `length`.

### `tartlet events <file|-> [begin] [end] [--json] [-o <path>]`

Compile `<file>` and query all musical events in the rational cycle interval `[begin, end)` (defaults: `0` to `1`). Prints NDJSON by default (`{ whole, part, value }` per line), or a JSON array with `--json`.

### `tartlet ir <file|-> [-o <path>]`

Compile `<file>` and print its canonical encoded Music IR (`encodeProgram`).

### `tartlet share <file|-> [--base <url>] [--json] [-o <path>]`

Encode `<file>` into a clickable Tartlet Playground URL (`https://tartlet.cognotik.com/#src=<base64url>`). Pass `--base <url>` to target a self-hosted playground, or `--json` for `{ url, bytes }`.

### `tartlet prompt [-o <path>]`

Print the registry-generated Tartlet system prompt (`systemPrompt()`) for LLM and AI-agent workflows.

### `tartlet samples <import|verify|list> <dir> [...]`

Manage local WAV sample collections:

- `tartlet samples import <dir> --into <collection> [--bank <name>] [--license <spdx>] [--root <note>]`
- `tartlet samples verify <dir>`
- `tartlet samples list <dir> [--json]`

### `tartlet corpus <runs-dir>`

Recursively walk `<runs-dir>` for `.json` files with a string `output` field, extract Tartlet code blocks, classify them, and print a JSON summary (`{ total, buckets, top }`).

---

## 5. Stream Separation & Exit Codes

- **`stdout`**: Reserved exclusively for command output (JSON, repair payloads, share URLs, system prompt, or raw audio bytes when rendering to stdout).
- **`stderr`**: All CLI usage errors, file/ffmpeg errors, and `--force` refusal diagnostics.

| Exit Code | Meaning                                                                                                                                                                      |
| :-------: | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|    `0`    | Success (clean parse/validate/check, sanity passed, render succeeded, or output emitted).                                                                                    |
|    `1`    | Domain failure (syntax errors in `parse`, error/strict-warning diagnostics in `check`/`validate`, failed `sanity`, broken source in `render`, or `samples verify` problems). |
|    `2`    | CLI usage error, missing file/argument, invalid flag, or I/O / `ffmpeg` error.                                                                                               |

---

## 6. Agent Verification Loop

Recommended closed-loop workflow for AI coding agents generating or editing Tartlet compositions:

```bash
# 1. Fetch CLI once per workspace
curl -fsSL https://tartlet.cognotik.com/tartlet.mjs -o .tartlet/tartlet.mjs

# 2. Load exact language grammar & sound vocabulary
node .tartlet/tartlet.mjs prompt

# 3. Validate & sanity-check after every edit until exit 0
node .tartlet/tartlet.mjs validate track.tartlet --strict --sanity --cycles 8 --json

# 4. Render a preview clip and verify non-silent peak/RMS in JSON metadata
node .tartlet/tartlet.mjs render track.tartlet -o preview.wav --cycles 4 --normalize --json

# 5. Produce a clickable Playground link for the human to audition
node .tartlet/tartlet.mjs share track.tartlet
```
