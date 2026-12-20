# Layer 1: Instrument Strategies

**Status:**

- **Engine, DSL & Core Runtime — Implemented** across seven instrument strategy families:
  1. Harmonic / Periodic Wavetable Synthesis (`TS-41`, `TS-42`)
  2. Subtractive, FM, Noise & Dynamics Synthesis (`TS-41`, `TS-42`, `TS-77`, `TS-78`, `TS-86`–`TS-89`)
  3. Synthesized Drum & Percussion Kit (`TS-38`, `TS-68`)
  4. Vocal & Choir Phoneme Synthesis (`TS-43`–`TS-47`, Tiers V0–V4)
  5. Procedural Textures, Ambience, Foley, Creatures & Granular Playback (`TS-73`–`TS-76`)
  6. Per-Voice Resonators, Linear-Phase FIR & Spectral Shaping (`TS-79`–`TS-82`, `TS-85`, Acoustic Rendering Tier A1)
  7. WAV Samples, Multisample Banks & Calibrated URL Clips (`TS-90`–`TS-94`)
- **Playground UI — Partial (1 mode + isolated clips panel):** `apps/playground/src/instrument.ts` currently exposes only the 16-harmonic Periodic Wavetable Synth mode (with basic ADSR, LPF, FM, unison, shape, and room), while `apps/playground/src/clips.ts` handles URL clip calibration in a separate panel. Subtractive/FM/Noise, Drums, Vocals/Choir, Textures, Per-Voice Resonators/Spectral FX, and Bank/Manifest browsing have no dedicated UI modes yet.
- **Proposed Future Tiers (Not Implemented):** Tier 2 physical & modal waveguide/struck-bar models (`pluck`, `marimba`, `bell`, `flute`, `piano` in [instruments.md](instruments.md)), recorded vocal chops / vocoder (Tier V5 in [vocals.md](vocals.md)), extended noise-colour/pattern-noise generators ([noise.md](noise.md)), and host-supplied impulse-response recordings (Tier I3 in [dsp.md](dsp.md)).

This document is the authoritative Layer 1 specification under [layered-strategy-architecture.md](layered-strategy-architecture.md). It synthesizes and cross-links the deep-dive references in [instruments.md](instruments.md), [vocals.md](vocals.md), [noise.md](noise.md), [samples.md](samples.md), [dsp.md](dsp.md), and [acoustic_rendering.md](acoustic_rendering.md).

---

## 1. Musical Subproblem & Synthesis Taxonomy

**Musical Subproblem (_What makes the sound?_):** Realizing abstract `Event<ControlMap>` records produced by Layer 2 (Choreography Strategies) into audible, expressive, deterministic timbres—before Layer 3 (Rendering Strategies) places those voices into stereo, binaural, or simulated acoustic spaces.

In audio-synthesis terms, Tartlet's Layer 1 spans **additive/Fourier wavetable synthesis**, **subtractive and phase/frequency-modulation (FM) synthesis**, **analog-style drum synthesis**, **source-filter formant/phoneme vocal synthesis**, **stochastic/granular procedural sound design**, **convolutional modal/cavity resonance and STFT spectral processing**, and **multisampled PCM/WAV playback**.

### Strategy Family Overview

| #     | Strategy Family                                              | Excitation Source                                                                     | Primary Shaping & Resonance                                                                       | Pitched / Unpitched                         | Base Voice Cost                                                     | Engine & Package Surface                                                  | UI Status                               |
| :---- | :----------------------------------------------------------- | :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------ | :------------------------------------------ | :------------------------------------------------------------------ | :------------------------------------------------------------------------ | :-------------------------------------- |
| **1** | **Harmonic / Periodic Wavetable**                            | Band-limited `PeriodicWave` (`TIMBRES`, `h...`, `w...`)                               | ADSR, LPF/LPQ, FM, Unison, Waveshaping                                                            | Pitched                                     | 1 (+ unison/LFOs)                                                   | `@tartlet/webaudio` (`dsp.ts`, `engine.ts`)                               | **Implemented** (`instrument.ts`)       |
| **2** | **Subtractive, FM & Noise**                                  | `sine`, `triangle`, `sawtooth`, `square` (`pw`), `white`/`pink`/`brown`               | LPF+Env, HPF, EQ/Tilt, Transfer Curves (`curve`/`drive`/`bias`), `crush`, `gate`                  | Oscillators: Pitched; Noise: Unpitched      | 1 (+ unison/FM/LFOs/gate)                                           | `@tartlet/webaudio`, `@tartlet/resources`                                 | **Partial** (subset in `instrument.ts`) |
| **3** | **Drum & Percussion Kit**                                    | Synthesized pitch-swept bodies, metallic partials, filtered noise bursts              | `speed`, `penv`/`pdecay`, `mono` choke groups, `shape`/`crush`                                    | Unpitched (`E-CAP-PITCHED` on tonal ops)    | 1–2 per hit                                                         | `@tartlet/resources` (`DRUMS`), `@tartlet/webaudio`                       | **Missing**                             |
| **4** | **Vocal & Choir Phonemes**                                   | Glottal pulse wave + breath noise + fry undertone + consonant bursts                  | Parallel formant bandpass bank (`FORMANTS`), nasal bank, `ring`, `overtone`, `vglide`             | Pitched (`whisper`: unpitched breath)       | 1–2 (solo) / ~5+ (`choir`)                                          | `@tartlet/registry` (`phonemes.ts`), `@tartlet/webaudio`                  | **Missing**                             |
| **5** | **Procedural Textures, Ambience, Foley, Creatures & Grains** | Fixed-seed noise beds, micro-event schedulers, FM/pulse-train models, granular clouds | `intensity`, `density`, `grain`/`gdensity`/`gjitter`/`gpos`, `tilt`                               | Unpitched (textures) / Pitched (osc grains) | 1–2 (ambience/foley); `min(sources, ceil(size*density)+1)` (grains) | `@tartlet/resources`, `@tartlet/webaudio`                                 | **Missing**                             |
| **6** | **Per-Voice Resonators, FIR & Spectral FX**                  | Any Layer 1 source routed through per-voice DSP                                       | `body`, rendered `cavity`, linear-phase `fir`, `fshift`, `ringmod`, STFT `spectral`               | Inherits source                             | `+1..4` (FIR), `+3` (body/cavity), `+8` (STFT)                      | `@tartlet/webaudio` (`acoustics.ts`, `renders.ts`, `spectral-worklet.ts`) | **Missing**                             |
| **7** | **WAV Samples, Multisample Banks & URL Clips**               | Host-loaded normalized PCM16/PCM24/Float32 WAV buffers                                | Keyzones (`lo`/`hi`), velocity layers (`vlo`/`vhi`), `rseed` round-robin, YIN/Lanczos calibration | `note` (pitched) or `impulse` (unpitched)   | 1 per active buffer                                                 | `@tartlet/samples`, `@tartlet/webaudio`, `@tartlet/cli`                   | **Fragmented** (`clips.ts` URLs only)   |
| **8** | **Physical & Modal Models** _(Proposed)_                     | Exciters + waveguide / modal filter banks                                             | Static `AudioWorklet` resonators                                                                  | Pitched / Struck                            | TBD (proposed)                                                      | Proposed Tier 2 ([instruments.md](instruments.md))                        | **Planned**                             |

---

## 2. Constraints & Safety Envelope

Every Layer 1 strategy obeys the platform invariants defined in [model.md](model.md) and [layered-strategy-architecture.md](layered-strategy-architecture.md):

1. **Pure Core / Audio-Side Synthesis Split:** `@tartlet/core`, `@tartlet/check`, `@tartlet/registry`, and `@tartlet/resources` contain zero DOM, Web Audio, network, or `Math.random` calls. Controls are plain data (numbers, closed-set strings, or `{ kind: 'midi', value }`). All audio synthesis lives in `@tartlet/webaudio`; WAV/manifest parsing and calibration live in `@tartlet/samples`.
2. **Deterministic Per-Event Seeding:** Audio-side variation never rolls its own random numbers. `@tartlet/core` (`packages/core/src/compile.ts`) injects counter-based draws in `[0, 1)` derived from `(seed, nodeId, kind, onset, ...)`:
   - `vseed`: Vocal micro-variation—jitter, shimmer, choir voice scatter, and per-voice detune (`TS-44`).
   - `tseed`: Procedural texture micro-events (raindrops, fire crackles, bird chirps), foley hit variation, and granular cloud offsets (`TS-73`, `TS-74`, `TS-75`).
   - `dseed`: Per-voice STFT spectral processor seed (`TS-80`).
   - `rseed`: Round-robin take selection across matching multisample zones (`TS-93`).
   - _(Layer 3 note: `iseed` is injected for interaural noise correlation `icorr`, `TS-64`.)_
3. **Polyphony Cost Budget (`MAX_COST = 64`):** Every active voice in `AudioEngine` (`packages/webaudio/src/engine.ts`) declares an integer cost against the 64-unit cap:
   - Each oscillator or buffer source: **1 unit** (a 5-voice `choir` or 5-copy `unison` costs 5 source units plus LFOs).
   - Per-voice `fir`: **1** (`short`, 255 taps), **2** (`medium`, 1023 taps), or **4** (`long`, 4095 taps).
   - Per-voice `body` or rendered `cavity`: **3 units**.
   - Per-voice `gate` (`AudioWorkletNode`): **2 units**.
   - Per-voice `spectral` STFT (`AudioWorkletNode`): **8 units** (use `ssend` to share an orbit spectral bus instead; max 4 shared spectral buses).
   - Granular playback: capped at `MAX_GRAINS = 256` per note, cost `min(sources.length, ceil(size * density) + 1)`.
   - **Voice Stealing & Held-Voice Protection:** When total active cost exceeds `64`, `AudioEngine.admit()` steals the oldest non-held one-shot voices. Real-time sustained voices started via `noteOn()` (`held: true`) are never stolen by one-shots.
4. **Fixed Per-Voice Signal Order:** To guarantee predictable timbre composition, `AudioEngine.effects()` wires stages in a single canonical order (stages are omitted when inactive):
   ```mermaid
   flowchart LR
       SRC["Source<br/>(Osc / FM / Noise / Drum /<br/>Vocal / Texture / Sample)"]
       LPF["LPF + LPEnv"]
       HPF["HPF"]
       FIR["Linear-Phase FIR"]
       EQ["EQ: LowShelf → HighShelf →<br/>Peak → Band → Notch → Tilt"]
       SHIFT["FShift → RingMod"]
       DIST["Transfer Curve (drive/bias)<br/>→ Shape → Crush"]
       FORM["Formant Bank<br/>→ Overtone → Ring"]
       RES["Body / Rendered Cavity IR"]
       SPEC["Per-Voice STFT Spectral"]
       MOD["Isochronic → Tremolo"]
       OUT["Occlusion → Gate<br/>→ Layer 3 Pan / HRTF / Orbits"]
       SAFE["Non-Bypassable Master Safety<br/>(DC Blocker, NaN Guard,<br/>Compressor, 0.98 Limiter)"]

       SRC --> LPF --> HPF --> FIR --> EQ --> SHIFT --> DIST --> FORM --> RES --> SPEC --> MOD --> OUT --> SAFE
   ```
5. **Latency Compensation Cap (`LATENCY_CAP = 0.06` s):** Stages with inherent algorithmic delay—linear-phase `fir` (`(taps - 1) / (2 * sampleRate)`) and STFT `spectral` (`STFT_SIZE = 1024` samples)—report latency so playback starts the voice early up to 60 ms. Onset consonants (`LEAD_CAP = 0.06` s) similarly lead the rhythmic beat so the vowel lands on the grid.
6. **Pitched vs. Unpitched Capability Check (`E-CAP-PITCHED`):** Applying pitch/tonal transforms (`scale`, `transpose`, etc.) to a samples-only/unpitched track without `note`/`n`/`freq` emits `E-CAP-PITCHED` and mutes the offending track while healthy tracks continue playing.
7. **WAV Path Confinement & Licensing:** `sample()` and `samples()` accept only closed relative paths validated by `@tartlet/ir` (`isWavPath`, `isSoundName`)—no `..`, no absolute paths, no URL schemes in core. Bank manifests require a non-empty `license` string (and optional `consent` for vocal recordings) and 64-hex `sha256` digests per take.
8. **Non-Bypassable Master Safety Chain:** Every voice terminates in `TartletSafety` (`packages/webaudio/src/safety-worklet.ts`), a static `AudioWorklet` loaded from a `blob:` URL that applies a DC blocker (`y = x - x1 + 0.995 * y1`), NaN/Infinity reset guard, and instant-attack brickwall limiter clamped at `0.98` (below 0 dBFS).

---

## 3. Uniform Patch Convention & Sound Catalog Resolution

### Reusable Instrument Patches

Layer 1 patches are written as unary pattern transforms so they compose orthogonally with Layer 2 choreography and Layer 3 rendering:

```js
const warmKeys = (x) => x.s('triangle').fm(1.2).fmh(2).lpf(1600).attack(0.01).decay(0.25).sustain(0.4).release(0.35);

melody: note('c4 e4 g4 b4').warmKeys();
```

### Sound Catalog & Fallback (`@tartlet/resources`)

`createCatalog()` resolves every `s("...")` name in three deterministic stages:

1. **Exact Match (`ok`):** Built-in `GENERAL_KIT` (34 procedural sounds, all `Apache-2.0`: 4 oscillators, 11 drums, 3 noises, 6 vocal sounds, 6 ambiences, 5 foley sounds, 3 creature/machine models) plus any host-loaded sample names (`extra`).
2. **Alias & Heuristic Fallback (`fallback`):** Over 80 explicit aliases (e.g., `kick`/`808` → `bd`, `piano`/`rhodes`/`pluck` → `triangle`, `bass`/`pad`/`supersaw` → `sawtooth`, `vox` → `voice`, `ocean` → `surf`, `motor` → `engine`) followed by regex heuristics (`HEURISTICS`). Disabled when `{ fallback: false }`.
3. **Missing (`missing`):** Unknown names fail cleanly without throwing.

---

## 4. Instrument Strategy Families

### 4.1 Family 1: Harmonic / Periodic Wavetable Synthesis

**Theory:** Band-limited additive synthesis via Web Audio `PeriodicWave`. Harmonics are specified either by a named preset in `TIMBRES` (`packages/webaudio/src/dsp.ts`), a sine-series harmonic amplitude string `h<b1>_<b2>_...`, or a full complex cosine/sine Fourier series `w<a1>_<b1>_<a2>_<b2>_...` (up to `MAX_CUSTOM_HARMONICS = 64` partials, each clamped to `[-1, 1]`). Because `timbre` is patternable, waveforms can step or alternate across notes.

**Named Timbres (`TIMBRES`):**

- `organ`: `[1, 0.8, 0, 0.6, 0, 0, 0, 0.4]` (drawbar-like octaves)
- `hollow`: `[1, 0, 0.33, 0, 0.2, 0, 0.14, 0, 0.11]` (odd harmonics, clarinet/square-like)
- `bright`: `1 / k` for `k = 1..16` (band-limited sawtooth)
- `soft`: `[1, 0.2, 0.05]` (mellow fundamental)
- `reed`: `[1, 0.5, 0.8, 0.3, 0.6, 0.2, 0.4, 0.15]` (woodwind/oboe formant contour)
- `glass`: `[1, 0, 0, 0.5, 0, 0, 0, 0, 0.25]` (sparse bell-like 1st/4th/9th partials)

#### DSL Reference

| Control  | Aliases | Type / Enum                                                                     | Clamped Range                 | Default                    | Unit         | Patternable |
| :------- | :------ | :------------------------------------------------------------------------------ | :---------------------------- | :------------------------- | :----------- | :---------- |
| `s`      | `sound` | `sample` (`sine`, `triangle`, `sawtooth`, `square`)                             | —                             | `sine` (when `note` given) | —            | Yes         |
| `timbre` | —       | `string` (`organ`, `hollow`, `bright`, `soft`, `reed`, `glass`, `h...`, `w...`) | max 64 harmonics in `[-1, 1]` | none (native waveform)     | Fourier amps | Yes         |

#### Idiomatic Example

```js
setcpm(100 / 4);

const glassKeys = (x) =>
  x
    .s('sine')
    .timbre('<glass h1_0_.45_0_.2 organ>')
    .attack(0.008)
    .decay(0.22)
    .sustain(0.35)
    .release(0.45)
    .lpf(3600)
    .unison(2)
    .detune(8);

lead: note('c4 e4 g4 b4 d5 b4 g4 e4').glassKeys().gain(0.45);
```

---

### 4.2 Family 2: Subtractive, FM, Noise & Dynamics Synthesis

**Theory:** Classic analog-style subtractive synthesis (rich oscillator or noise source → resonant low-pass with dedicated ADSR filter envelope + high-pass + multi-band EQ), 2-operator linear FM (`fm` modulation index, `fmh` harmonicity ratio), pulse-width modulation on `square` (`pw`), detuned `unison` stacking, monophonic `glide` lines, waveshaping transfer curves with gain-compensated `drive` and asymmetric `bias` (with automatic 10 Hz DC-blocking high-pass), bit-depth `crush`, configurable envelope segment curves (`envcurve`) and velocity response (`velcurve`), and a per-voice `AudioWorklet` noise `gate`.

**Built-in Noise Sources (`NOISES`):** `white` (flat spectrum), `pink` (−3 dB/octave), `brown` (−6 dB/octave), generated deterministically from fixed-seed buffers.

**Transfer Curves (`CURVE_NAMES`):** `none`, `soft`, `hard`, `tanh`, `tube`, `fold`, `rect`, `half`, `cheby2`–`cheby7` (Chebyshev polynomials turning a full-scale sine into the $n$-th harmonic). `fold` and `cheby*` use `4x` oversampling; other curves use `2x`.

#### DSL Reference

| Control                                            | Aliases      | Type / Enum         | Clamped Range                             | Default                           | Unit                | Patternable |
| :------------------------------------------------- | :----------- | :------------------ | :---------------------------------------- | :-------------------------------- | :------------------ | :---------- |
| `pw`                                               | —            | `number`            | `[0.01, 0.99]` (reg `[0, 1]`)             | `0.5`                             | duty cycle          | Yes         |
| `fm`                                               | `fmi`        | `number`            | `[0, 50]`                                 | `0`                               | mod index           | Yes         |
| `fmh`                                              | —            | `number`            | `[0, 16]`                                 | `1`                               | ratio               | Yes         |
| `unison`                                           | —            | `number`            | `[1, 16]`                                 | `1`                               | voices              | Yes         |
| `detune`                                           | —            | `number`            | `[0, 100]`                                | `12` (osc)                        | cents spread        | Yes         |
| `attack` / `decay` / `sustain` / `release`         | —            | `number`            | `>= 0` (`sustain` `[0, 1]`)               | synth defaults                    | s / ratio           | Yes         |
| `envcurve`                                         | —            | `lin`, `exp`, `log` | closed enum                               | `lin`                             | curve               | Yes         |
| `velcurve`                                         | —            | `number`            | `[0.25, 4]`                               | `1`                               | exponent            | Yes         |
| `cutoff`                                           | `lpf`        | `number`            | `[20, 20000]`                             | off (`300` if `lpenv != 0`)       | Hz                  | Yes         |
| `resonance`                                        | `lpq`        | `number`            | `[0.0001, 20]` (reg `[0, 30]`)            | `0.7`                             | Q                   | Yes         |
| `lpenv`                                            | —            | `number`            | `[-8, 8]`                                 | `0`                               | octaves             | Yes         |
| `lpattack` / `lpdecay` / `lpsustain` / `lprelease` | —            | `number`            | `[0, 10]` (`lpsustain` `[0, 1]`)          | `0.005` / `0.2` / `0` / `release` | s / ratio           | Yes         |
| `hcutoff`                                          | `hpf`        | `number`            | `[20, 20000]`                             | off                               | Hz                  | Yes         |
| `penv` / `pdecay`                                  | —            | `number`            | `[-48, 48]` / `[0, 5]`                    | `0` / `0.1`                       | semitones / s       | Yes         |
| `vib` / `vibdepth`                                 | `vibrato`    | `number`            | `[0, 30]` / `[0, 12]`                     | `0` / `0.2`                       | Hz / semitones      | Yes         |
| `trem` / `tremdepth`                               | `tremolo`    | `number`            | `[0, 30]` / `[0, 1]`                      | `0` / `0.5`                       | Hz / depth          | Yes         |
| `mono` / `glide`                                   | `portamento` | `number`            | `[0, 64]` / `[0, 5]`                      | off / `0`                         | line ID / s         | Yes         |
| `lowshelf` / `lsfreq`                              | —            | `number`            | `[-18, 12]` / `[20, 20000]`               | `0` / `200`                       | dB / Hz             | Yes         |
| `highshelf` / `hsfreq`                             | —            | `number`            | `[-18, 12]` / `[20, 20000]`               | `0` / `4000`                      | dB / Hz             | Yes         |
| `peak` / `peakfreq` / `peakq`                      | —            | `number`            | `[-18, 12]` / `[20, 20000]` / `[0.1, 18]` | `0` / `1000` / `1`                | dB / Hz / Q         | Yes         |
| `bandf` / `bandq`                                  | —            | `number`            | `[20, 20000]` / `[0.1, 30]`               | off / `1`                         | Hz / Q              | Yes         |
| `notch` / `notchq`                                 | —            | `number`            | `[20, 20000]` / `[0.1, 30]`               | off / `4`                         | Hz / Q              | Yes         |
| `tilt`                                             | —            | `number`            | `[-6, 6]`                                 | `0`                               | dB/oct around 1 kHz | Yes         |
| `curve`                                            | —            | `CURVE_NAMES`       | closed enum                               | `none`                            | transfer curve      | Yes         |
| `drive` / `bias` / `curvemix`                      | —            | `number`            | `[0, 24]` / `[-0.5, 0.5]` / `[0, 1]`      | `0` / `0` / `1`                   | dB / offset / mix   | Yes         |
| `shape` / `crush`                                  | —            | `number`            | `[0, 1]` / `[1, 16]`                      | `0` / off                         | amount / bits       | Yes         |
| `gate` / `gaterelease`                             | —            | `number`            | `[-90, 0]` / `[0.005, 1]`                 | off / `0.1`                       | dBFS / s            | Yes         |

#### Idiomatic Example

```js
setcpm(118 / 4);

const acidBass = (x) =>
  x
    .s('sawtooth')
    .mono(1)
    .glide(0.06)
    .lpf(280)
    .lpq(10)
    .lpenv(3.5)
    .lpdecay(0.18)
    .curve('tube')
    .drive(9)
    .envcurve('exp')
    .gain(0.5);

bass: note('a1 a1 c2 a1 g1 a1 d2 c2').acidBass();
```

---

### 4.3 Family 3: Synthesized Drum & Percussion Kit

**Theory:** Eleven procedurally synthesized percussion instruments (`DRUMS` in `@tartlet/resources` and `@tartlet/registry`, all `Apache-2.0`, zero external sample dependencies):

- **Membranophones:** `bd` (pitch-swept sine/triangle kick), `sd` (toned body + band-passed noise snare), `lt` / `mt` / `ht` (low/mid/high pitch-swept toms).
- **Idiophones / Cymbals:** `hh` (closed hi-hat), `oh` (open hi-hat), `cr` (crash cymbal), `rd` (ride cymbal), `cp` (multi-burst handclap), `rim` (short resonant rimshot).

**Pitched Capability Rule:** Drum kit sounds are unpitched (`s(...)`). Combining them with tonal operations like `.scale(...)` or `.transpose(...)` without a pitch control triggers `E-CAP-PITCHED`. Tuning and character are shaped with `speed`, `penv`/`pdecay`, `lpf`/`hpf`, `shape`/`crush`, and `mono(n)` for realistic hi-hat choke groups (`hh` cutting `oh`).

#### Idiomatic Example

```js
setcpm(124 / 4);

kick: s('bd*4').curve('soft').drive(4).gain(0.85);
snare: s('~ sd ~ sd').hpf(180).shape(0.15).gain(0.75);
hats: s('[hh hh oh hh]*2').mono(2).hpf(6000).gain(0.45);
```

---

### 4.4 Family 4: Vocal & Choir Phoneme Synthesis

**Theory:** Source-filter vocal synthesis (Tiers V0–V4, `TS-43`–`TS-47`, documented in depth in [vocals.md](vocals.md)). A periodic glottal wave (`glottalWave`) mixed with breath noise and optional octave-down `fry` excites a parallel bank of bandpass formant filters (`FORMANTS`, `nasalBank`) scaled by `voicetype` (`bass`, `tenor`, `alto`, `soprano`, `child`) and `formant` throat-size shift.

- **Vocal Sound Names (`VOCAL_SOUNDS`):** `voice`, `aah`, `ooh` (defaults to vowel `oo`), `hum`, `whisper` (unvoiced breath source), and `choir` (defaults to `unison = 5`, `detune = 14`¢, `scatter = 0.025` s, `width = 0.6`, with independent unsynchronized vibrato per singer).
- **Closed Phonetic Singing Alphabet (`packages/registry/src/phonemes.ts`):** Pure ASCII, never routed to any OS speech API.
  - **14 Canonical Vowels (`VOWELS`):** `a`, `e`, `i`, `o`, `u`, `ae`, `ah`, `aw`, `eh`, `er`, `ih`, `oh`, `oo`, `uh` (aliases: `ee`→`i`, `ou`/`ue`→`oo`, `ai`→`e`, `oa`→`oh`).
  - **20 Consonants (`CONSONANTS`):** `p`, `t`, `k`, `b`, `d`, `g`, `f`, `s`, `sh`, `h`, `v`, `z`, `th`, `m`, `n`, `ng`, `l`, `r`, `w`, `y`.
  - **Syllable Grammar (`parseSyllable`):** `onset? vowel ('_' vowel)* coda?`, max 2 consonants per cluster, max 16 characters; `_` holds the previous vowel; `_`-joined vowels glide into diphthongs/triphthongs across the note. Onset consonants lead the beat by up to `LEAD_CAP = 0.06` s so the vowel aligns with the rhythmic onset.
- **Talkbox & Overtone Singing:** `talk` blends the formant bank onto any non-vocal instrument (e.g., sawtooth or guitar); `overtone` (`4`–`16`) adds a high-Q (`Q = 40`, `+20 dB`) peaking resonance on a single harmonic; `ring` adds a singer's formant peak near `2800 Hz * scale`.

#### DSL Reference

| Control              | Type / Enum                                 | Clamped Range                   | Default                                 | Unit                            | Patternable |
| :------------------- | :------------------------------------------ | :------------------------------ | :-------------------------------------- | :------------------------------ | :---------- |
| `voicetype`          | `bass`, `tenor`, `alto`, `soprano`, `child` | closed enum                     | `tenor`                                 | —                               | Yes         |
| `vowel`              | `VOWELS` (+ aliases)                        | closed enum (unknown → `ah`)    | `ah` (`oo` for `ooh`)                   | —                               | Yes         |
| `syl`                | phonetic syllable (`parseSyllable`)         | `<= 16` chars, `<= 2` C/cluster | off                                     | —                               | Yes         |
| `formant`            | `number`                                    | `[-12, 12]`                     | `0`                                     | semitones                       | Yes         |
| `vglide`             | `number`                                    | `[0, 5]`                        | `0`                                     | s                               | Yes         |
| `ring`               | `number`                                    | `[0, 1]`                        | `0`                                     | amount (`+0..10 dB` @ ~2.8 kHz) | Yes         |
| `breath`             | `number`                                    | `[0, 1]`                        | voice default                           | mix                             | Yes         |
| `effort`             | `number`                                    | `[0, 1]`                        | event `velocity`                        | brightness/breath               | Yes         |
| `jitter` / `shimmer` | `number`                                    | `[0, 1]` / `[0, 1]`             | voice default                           | pitch/amp wobble                | Yes         |
| `scoop`              | `number`                                    | `[-12, 0]`                      | `0`                                     | semitones                       | Yes         |
| `vibdel`             | `number`                                    | `[0, 2]`                        | `0`                                     | s                               | Yes         |
| `fry`                | `number`                                    | `[0, 1]`                        | `0`                                     | sub-octave roughness            | Yes         |
| `scatter` / `width`  | `number`                                    | `[0, 0.06]` / `[0, 1]`          | `0` (`0.025` choir) / `0` (`0.6` choir) | s / stereo spread               | Yes         |
| `talk`               | `number`                                    | `[0, 1]`                        | `0` (non-voice) / `1` (voice)           | formant wet mix                 | Yes         |
| `overtone`           | `number`                                    | `[4, 16]`                       | off                                     | harmonic #                      | Yes         |

#### Idiomatic Example

```js
setcpm(84 / 4);

const chamberChoir = (x) =>
  x
    .s('choir')
    .voicetype('alto')
    .syl('la lu mi_a _')
    .ring(0.35)
    .vib(5.2)
    .vibdepth(0.18)
    .vibdel(0.25)
    .attack(0.18)
    .release(0.6);

vocals: note('<[d3,a3,f4] [c3,g3,e4] [bb2,f3,d4] [a2,e3,c#4]>').chamberChoir().gain(0.4);
```

---

### 4.5 Family 5: Procedural Textures, Ambience, Foley, Creatures & Granular Synthesis

**Theory:** Deterministic environmental sound design and granular synthesis (`TS-73`–`TS-76`) driven by `tseed` from `@tartlet/core`:

- **Ambiences (`AMBIENCES`, `TS-73`):** `rain`, `wind`, `fire`, `stream`, `surf`, `crowd` — layered filtered fixed-seed noise beds modulated by smooth curves (`swellCurve`, `smoothCurve`) and seeded micro-event bursts (`microEvents` for drops, crackles, gusts).
- **Foley One-Shots (`FOLEY`, `TS-74`):** `drip`, `click`, `tick`, `creak`, `step` — short deterministic physical-analogy impacts/friction bursts; `speed` scales pitch/rate and `tseed` varies each hit slightly.
- **Creature & Machine Models (`CREATURES`, `TS-76`):** `bird` (FM chirps), `insect` (amplitude-modulated pulse/noise bands), `engine` (harmonic pulse-train rumble).
- **Granular Playback (`TS-75`):** Setting `grain` on any oscillator or noise sound slices playback into overlapping windowed grains (`MAX_GRAINS = 256` per note), with timing and read-position wander driven by `tseed`.

#### DSL Reference

| Control     | Type     | Clamped Range | Default       | Unit            | Patternable |
| :---------- | :------- | :------------ | :------------ | :-------------- | :---------- |
| `intensity` | `number` | `[0, 1]`      | `0.5`         | strength        | Yes         |
| `density`   | `number` | `[0.1, 200]`  | model default | events/s        | Yes         |
| `grain`     | `number` | `[5, 500]`    | off           | ms              | Yes         |
| `gdensity`  | `number` | `[1, 200]`    | `20`          | grains/s        | Yes         |
| `gjitter`   | `number` | `[0, 1]`      | `0`           | wander          | Yes         |
| `gpos`      | `number` | `[0, 1]`      | `0`           | source position | Yes         |

#### Idiomatic Example

```js
setcpm(72 / 4);

rainBed: s('rain').intensity(0.6).density(45).tilt(-1.5).gain(0.35);
granPad: note('d3 f3 a3 c4').s('sawtooth').grain(80).gdensity(28).gjitter(0.4).lpf(1800).gain(0.3);
foley: s('drip ~ ~ step ~ tick ~ ~').speed('<1 1.2 0.85>').gain(0.4);
```

---

### 4.6 Family 6: Per-Voice Resonators, Linear-Phase FIR & Spectral Shaping

**Theory:** Post-source timbral sculpting applied per voice (`TS-77`–`TS-82`, `TS-85`, and Acoustic Rendering Tier A1 in [dsp.md](dsp.md) and [acoustic_rendering.md](acoustic_rendering.md)):

1. **Linear-Phase FIR (`fir`, `TS-81`):** Windowed-sinc filters (`lowpass`, `highpass`, `bandpass`, `bandstop`) using a Kaiser window ($\beta = 6$, ~63 dB stop-band attenuation) at odd tap lengths (`short = 255`, `medium = 1023`, `long = 4095`). Preserves transient phase; latency is compensated up to 60 ms; LRU-cached (`MAX_FIR_KERNELS = 32`).
2. **Frequency Shifting & Ring Modulation (`fshift`, `ringmod`, `TS-78`):** `fshift` uses a Hilbert analytic phase-shifter pair to shift every partial by a constant Hz offset (turning harmonic tones inharmonic/bell-like); `ringmod` multiplies the voice by a sine oscillator for sum/difference sidebands.
3. **Generated Resonant Bodies (`body`, `TS-82`):** Convolves the voice with a deterministic modal impulse response (`BODY_MAX_SECONDS = 0.1` s): `box`, `guitar`, `violin`, `tube`, `can`, `phone`, `radio`, `megaphone`. Scaled in pitch/size via `bodysize`.
4. **Physically Rendered Cavities (`cavity`, Acoustic Rendering Tier A1):** Replaces `body` (combining both emits `W-ARG-UNSUPPORTED`; `cavity` wins). Synthesizes an impulse response (`CAVITY_MAX_SECONDS = 0.1` s) from analytical standing-wave modes, Helmholtz air resonance (`cavhole`), and material wall absorption (`spruce`, `maple`, `wood`, `metal`, `glass`, `plastic`, `skin`, `felt`) for `box`, `cylinder`, `sphere`, or `tube`. Rendered off-thread in `render-worker.ts` (rate-limited to `MAX_RENDER_STARTS = 3`/s, LRU cache of `32` voice IRs), with instant non-blocking fallback to the nearest preset/cached response while rendering. `cavsrc` and `cavmic` are **constant-only** (`W-ARG-UNSUPPORTED` if patterned).
5. **STFT Spectral Processing (`spectral`, `TS-79`, `TS-80`):** Static `AudioWorklet` (`tartlet-spectral`, `STFT_SIZE = 1024`, `STFT_HOP = 256`) supporting `freeze`, `blur`, `gate`, `robot`, `whisper`, `comb`, and `shift`. Costs **8 voice units** per voice unless routed to a shared orbit bus via `ssend`.

#### DSL Reference

| Control                                            | Type / Enum                                                                              | Clamped Range                                                 | Default                         | Unit                          | Patternable       |
| :------------------------------------------------- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------ | :------------------------------ | :---------------------------- | :---------------- |
| `fir` / `firlen`                                   | `FIR_DESIGNS` / `short`, `medium`, `long`                                                | closed enums                                                  | `none` / `medium`               | —                             | Yes               |
| `firfreq` / `firwidth`                             | `number`                                                                                 | `[20, 20000]` / `[0.1, 4]`                                    | `1000` / `1`                    | Hz / octaves                  | Yes               |
| `fshift`                                           | `number`                                                                                 | `[-2000, 2000]`                                               | `0`                             | Hz                            | Yes               |
| `ringmod` / `ringmix`                              | `number`                                                                                 | `[0, 4000]` / `[0, 1]`                                        | `0` / `1`                       | Hz / mix                      | Yes               |
| `body` / `bodysize` / `bodymix`                    | `BODY_NAMES` / `number` / `number`                                                       | `[0.25, 4]` / `[0, 1]`                                        | `none` / `1` / `1`              | scale / mix                   | Yes               |
| `cavity` / `material`                              | `CAVITY_NAMES` / `MATERIAL_NAMES`                                                        | closed enums                                                  | `none` / `spruce`               | —                             | Yes               |
| `cavsize` / `cavratio` / `cavhole` / `cavmix`      | `number`                                                                                 | `[0.05, 2]` / `[0.1, 1]` / `[0, 1]` / `[0, 1]`                | `0.4` / `0.5` / `0` / `1`       | m / ratio / share / mix       | Yes               |
| `cavsrc` / `cavmic`                                | `number`                                                                                 | `[0, 1]` / `[0, 1]`                                           | `0.25` / `0.75`                 | normalized pos                | **Constant only** |
| `spectral`                                         | `SPECTRAL_MODES` (`none`, `freeze`, `blur`, `gate`, `robot`, `whisper`, `comb`, `shift`) | closed enum                                                   | `none`                          | —                             | Yes               |
| `samount` / `sgate` / `scomb` / `sshift` / `ssend` | `number`                                                                                 | `[0, 1]` / `[-90, 0]` / `[20, 2000]` / `[-24, 24]` / `[0, 1]` | `1` / `-40` / `110` / `0` / `0` | mix / dBFS / Hz / semi / send | Yes               |

#### Idiomatic Example

```js
setcpm(92 / 4);

const spruceBoxPluck = (x) =>
  x
    .s('triangle')
    .attack(0.002)
    .decay(0.28)
    .sustain(0)
    .cavity('box')
    .cavsize(0.45)
    .cavratio(0.6)
    .material('spruce')
    .cavhole(0.15)
    .cavsrc(0.3)
    .cavmic(0.75)
    .cavmix(0.85);

pluck: note('e3 b3 e4 g#4 b4 g#4 e4 b3').spruceBoxPluck().gain(0.55);
```

---

### 4.7 Family 7: WAV Samples, Multisample Banks & Calibrated URL Clips

**Theory:** Host-loaded PCM audio playback (`TS-90`–`TS-94`, [samples.md](samples.md)) split cleanly between pure parsing/planning in `@tartlet/samples` and host-supplied byte fetching.

1. **The Sample Standard (`packages/samples/src/normalize.ts` & `wav.ts`):**
   - **Formats:** Uncompressed RIFF/WAVE only—PCM 16-bit, PCM 24-bit, or IEEE Float 32-bit, mono or stereo, 8 kHz–192 kHz, hard cap `MAX_WAV_BYTES = 64 MiB`.
   - **Normalization:** DC offset removed (`<= 0.005`), leading silence below `SILENCE = 0.001` (−60 dBFS) trimmed (`<= 1 ms`), peak normalized to `PEAK_TARGET = -1 dBFS` (`±0.5 dB`), duration capped at `30 s` (`impulse`) or `120 s` (`note`).
2. **Bank Manifests (`packages/samples/src/manifest.ts`):**
   - Version `1`, prototype-free JSON validation (`__proto__`, `constructor`, `prototype` rejected), max `1024` entries, max `128` takes per entry.
   - Each entry declares `name`, `kind` (`impulse` | `note`), `takes` (`file`, 64-hex `sha256`, `root`, `lo`–`hi` MIDI keyzone, `vlo`–`vhi` velocity layer), optional `loop: { start, end }`, mandatory `license`, optional `consent`, and optional `gm` percussion note.
3. **Pure Interpreters (`packages/samples/src/interpret.ts`):**
   - `planImpulse(count, { n, speed })`: Selects take `n mod count`, playback rate `clamp(|speed|, 0.125, 8)`.
   - `planNote(zones, { note, velocity, speed, rseed })`: Matches takes whose `[lo, hi]` and `[vlo, vhi]` contain `(note, velocity)` (falling back to nearest `root`, ties to lower root), selects deterministically via `rseed`, and transposes by `clamp(note - root, -24, +24)` semitones (`MAX_TRANSPOSE = 24`).
4. **Runtime Clip Calibration (`packages/samples/src/calibrate.ts`):**
   - For `importClip(name, url, root?)`, runs pure-Node YIN pitch estimation (`50–2000 Hz`, `YIN_THRESHOLD = 0.15`, `MIN_CLARITY = 0.75`), classifies pitched (`note`) vs. unpitched (`impulse`), normalizes to −1 dBFS, and resamples via Lanczos-3 (`LANCZOS_A = 3`) to `48000 Hz` tuned to concert pitch ($A_4 = 440\text{ Hz}$) or an explicit `targetRoot`.

#### DSL Directives

| Directive                      | Parameters                                               | Level | Safety / Host Rule                                                                      |
| :----------------------------- | :------------------------------------------------------- | :---- | :-------------------------------------------------------------------------------------- |
| `samples(bank)`                | `bank: string` (constant)                                | `L2`  | Declares a sample bank; host resolves relative to its configured collection.            |
| `sample(name, path)`           | `name: string`, `path: string` (constants)               | `L3`  | Binds a relative `.wav` path (`isWavPath`) to `name`; core never fetches.               |
| `importClip(name, url, root?)` | `name: string`, `url: string`, `root?: note` (constants) | `L3`  | Host fetches, decodes (WAV or browser `decodeAudioData` fallback), resamples & retunes. |

#### Idiomatic Example

```js
setcpm(110 / 4);
importClip('kalimba', './clips/detuned-kalimba.wav');
sample('snare_hit', 'kits/acoustic/snare_01.wav');

kal: note('c4 e4 g4 a4 g4 e4').s('kalimba').gain(0.7);
perc: s('bd ~ snare_hit ~').gain(0.8);
```

---

### 4.8 Family 8: Physical & Modal Models _(Proposed — Not Implemented)_

Tracked as **Tier 2** in [instruments.md](instruments.md), **Tier V5** in [vocals.md](vocals.md), and **Tier I3** in [dsp.md](dsp.md). Planned additions include:

- **Waveguide & Modal Worklets:** `pluck` (Karplus-Strong), `marimba` / `bell` (inharmonic modal banks), `flute` (jet-delay waveguide), and `piano` (coupled-string/hammer model) implemented as static `AudioWorklet`s with explicit voice-cost budgets.
- **Extended Noise & Vocoder:** Coloured/filtered pattern-rate and audio-rate noise primitives ([noise.md](noise.md)), plus channel vocoder and consented recorded vocal chops ([vocals.md](vocals.md)).
- **Host-Supplied IR Recordings (Tier I3):** Real captured body/space WAV IRs loaded under the same manifest/hash/license rules as `@tartlet/samples`.

---

## 5. Implementation & Test Architecture

### Package & Module Map

| Layer / Role                  | Package                           | Key Source Files                                                                      | Responsibility                                                                                                                    |
| :---------------------------- | :-------------------------------- | :------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------- |
| **Single Source of Truth**    | `@tartlet/registry`               | `registry.ts`, `sounds.ts`, `dsp.ts`, `phonemes.ts`                                   | Control definitions, ranges, aliases, sound enums, DSP enums, ASCII singing alphabet.                                             |
| **Sound Catalog & Fallback**  | `@tartlet/resources`              | `index.ts`                                                                            | `GENERAL_KIT` license manifest, `ALIASES`, `HEURISTICS`, `createCatalog()`.                                                       |
| **Static Checking & Seeds**   | `@tartlet/check`, `@tartlet/core` | `check/src/check.ts`, `core/src/compile.ts`                                           | `E-CAP-PITCHED`, `W-ARG-UNSUPPORTED` (const-only `cavsrc`/`cavmic`, `body`+`cavity`), `vseed`/`tseed`/`dseed`/`rseed` injection.  |
| **Pure DSP & Acoustics**      | `@tartlet/webaudio`               | `dsp.ts`, `acoustics.ts`, `renders.ts`, `render-worker.ts`                            | `TIMBRES`, `FORMANTS`, `BODY_SPECS`, FIR Kaiser kernels, STFT kernel, transfer curves, cavity mode/Helmholtz renderer, LRU cache. |
| **Audio Engine & Worklets**   | `@tartlet/webaudio`               | `engine.ts`, `spectral-worklet.ts`, `gate-worklet.ts`, `safety-worklet.ts`            | Voice synthesis, fixed signal chain, `MAX_COST = 64` voice admission/stealing, `noteOn`/`VoiceHandle`, master safety chain.       |
| **WAV Samples & Calibration** | `@tartlet/samples`                | `wav.ts`, `normalize.ts`, `manifest.ts`, `interpret.ts`, `calibrate.ts`, `library.ts` | RIFF/WAVE parser/encoder, sample standard, untrusted manifest validation, `planImpulse`/`planNote`, YIN + Lanczos-3 calibration.  |
| **Playground UI**             | `apps/playground`                 | `instrument.ts`, `clips.ts`                                                           | 16-harmonic Periodic Wavetable designer + `InstrumentStore` (`localStorage`); separate URL clip importer.                         |

### Current Test Coverage vs. Gaps

| Test Suite                        | Location                                                                        | Verified Today                                                                                                                                                                                    | Remaining Gaps to Close                                                                                                                        |
| :-------------------------------- | :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pure DSP Unit Tests**           | `packages/webaudio/test/dsp.test.ts`                                            | `TIMBRES`/`timbreWave`, formants, FIR Kaiser kernels, transfer curves, STFT block processing, noise buffers, envelope curves.                                                                     | —                                                                                                                                              |
| **Acoustics & Cavity Tests**      | `packages/webaudio/test/acoustics.test.ts`                                      | Registry parity, analytical box modes & Helmholtz frequency, material absorption monotonicity, unit-energy & work-cap bounds, LRU cache & rate limit.                                             | —                                                                                                                                              |
| **Realtime Voice & Safety Tests** | `packages/webaudio/test/realtime-voice.test.ts`                                 | Two-phase ADSR, `smoothParam`, multi-channel `TartletSafety` NaN/ceiling recovery, `noteOn`/`update`/`noteOff`, `admit()` held-voice protection under `MAX_COST`.                                 | Explicit per-strategy voice-cost accounting tests covering `choir`, `spectral` (+8), `body`/`cavity` (+3), `fir` (+1..4), and `gate` (+2).     |
| **Sample & Calibration Tests**    | `packages/samples/test/*.test.ts` (`wav`, `samples`, `calibrate`, `open-clips`) | Hostile WAV/manifest rejection (`Z-10`), normalization determinism, `planImpulse`/`planNote`, YIN pitch detection (within 2¢), Lanczos-3 resampling, hosted open-clip license/calibration checks. | —                                                                                                                                              |
| **Resource Catalog Tests**        | `packages/resources/test/resources.test.ts`                                     | Registry/resource list parity and fallback resolution.                                                                                                                                            | —                                                                                                                                              |
| **UI & Patch Emission Tests**     | `apps/playground/test/instrument.test.ts`                                       | DFT round-trip, slot morph/smooth, `timbre` pattern emission, `check()`/`compile()` zero-error verification, `InstrumentStore` persistence, `@tartlet/score-editor` custom instrument lowering.   | No unit or Playwright E2E tests yet for Subtractive/FM, Drum, Vocal, Texture, Resonator, or unified Bank/Clip UI modes (pending UI expansion). |

---

## 6. User Interface Architecture & Roadmap

### 6.1 Current State

1. **Harmonic Wavetable Designer (`apps/playground/src/instrument.ts`):**
   - Supports **1 mode only**: a 16-harmonic bar editor and 128-sample freehand cycle canvas (with exact DFT `samplesToSlot` / `evalWaveformCycle`), up to `8` waveform pattern steps (`cycle` or `alternate`), and a fixed synth strip (`attack`, `decay`, `sustain`, `release`, `lpf`, `lpq`, `fm`, `fmh`, `unison`, `detune`, `shape`, `room`).
   - Persists custom patches in `localStorage` (`tartlet.instruments.v1`) via `createInstrumentStore()`.
   - Integrates with `@tartlet/score-editor` via `savedToCustomInstrument()`: saved patches appear in the Score Editor's instrument picker (`custom:<name>`) and lower to `const <name> = (x) => ...` + `.<name>()` in `scoreToTartletSource()`.
2. **Isolated Clips Panel (`apps/playground/src/clips.ts`):**
   - Imports URL audio clips via `player.importClip()`, displays calibration telemetry (`sourceSampleRate → sampleRate Hz`, detected Hz, root note, retune cents), auditions a C-major arpeggio (`note`) or single hit (`impulse`), and inserts `importClip(...)` directives.
   - Does not browse loaded `samples(...)` bank manifests, keyzones, velocity layers, or `sample(...)` bindings.

### 6.2 Target Architecture: Multi-Mode Instrument Studio

To achieve **Strategy-Mode Parity** (Pillar 4 of [layered-strategy-architecture.md](layered-strategy-architecture.md)), `apps/playground/src/instrument.ts` will evolve into a tabbed **Multi-Mode Instrument Studio** (`data-panel="instrument"`) unifying `clips.ts` and following the **Four-Action Panel Loop** (_Configure → Live Audition → Inspect/Sync → Emit/Insert DSL_):

1. **Mode Selector Bar:**
   - **Harmonic / Wavetable** _(existing)_: 16-harmonic bars, freehand cycle drawing, multi-step `timbre` patterns, morph/smooth tools.
   - **Subtractive / FM / Noise**: Source picker (`sine`, `triangle`, `sawtooth`, `square` + `pw`, `white`/`pink`/`brown`), filter envelope (`lpenv`, `lpattack`..`lprelease`), pitch envelope (`penv`/`pdecay`), LFOs (`vib`/`trem`), `mono`/`glide`, `envcurve`/`velcurve`, EQ/tilt, and transfer-curve `curve`/`drive`/`bias` + `crush`.
   - **Drum & Percussion Kit**: 11-pad `DRUMS` trigger grid (`bd`..`rd`) with per-pad `speed`, `penv`/`pdecay`, choke group (`mono`), and saturation/bitcrush shaping.
   - **Vocal & Choir**: `VOCAL_SOUNDS` picker (`voice`, `aah`, `ooh`, `hum`, `whisper`, `choir`), `voicetype` selector, interactive vowel & `syl` phonetic tester (with live `parseSyllable` validation), `formant` throat-size slider, `ring`, `breath`, `effort`, `fry`, `scoop`, `vglide`, `scatter`/`width`, and `overtone`.
   - **Textures & Granular**: `AMBIENCES`, `FOLEY`, and `CREATURES` browser with `intensity`/`density` controls, plus a Granular Cloud mode (`grain`, `gdensity`, `gjitter`, `gpos`) for oscillators and noise.
   - **Samples & Banks** _(unifying `clips.ts`)_: Unified browser for loaded `samples(...)` manifests, `sample(...)` bindings, and `importClip(...)` URLs; displays waveform preview, calibration telemetry, keyzone/velocity map (`planNote`), take list (`planImpulse`), license/consent badges, and directive emission.
2. **Shared Post-Source Resonator & Spectral FX Strip (Collapsible):**
   - Optional per-voice `body` preset (`bodysize`, `bodymix`), rendered `cavity` designer (`box`/`cylinder`/`sphere`/`tube`, `material`, `cavsize`, `cavratio`, `cavhole`, `cavsrc`, `cavmic`, `cavmix`), `fir` linear-phase filter, `fshift`/`ringmod`, `spectral` STFT mode, and `gate`.
3. **Shared Studio Footer:**
   - **Live Audition:** Velocity-sensitive mini keyboard / drum trigger pads routed through `AudioEngine` (respecting the master safety chain and active `SampleLibrary`).
   - **Polyphony Cost Badge:** Real-time readout of estimated voice cost (e.g., `6 / 64 units`) including unison, choir, body/cavity, FIR, gate, and STFT costs, with a hint to use `ssend` when per-voice `spectral` (+8) is enabled.
   - **Custom Library & Score Integration:** Save/update patches in `InstrumentStore` so any mode—not just Harmonic Wavetable—is immediately selectable inside `@tartlet/score-editor`.
   - **Idiomatic DSL Emission:** **Insert Patch** (`const <name> = (x) => ...` omitting default-valued controls) and **Load Reference Sketch**, verified by automated `check()` + `compile()` tests in `apps/playground/test/instrument.test.ts`.
