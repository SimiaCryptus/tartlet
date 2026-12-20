# Layer 3: Rendering Strategies — Spatial Audio, Binaural Psychoacoustics, Acoustic Chambers & Orbit Buses

**Status: Engine, DSL, Registry, Checker & Pure Tests implemented; Playground UI missing.**

This document is the dedicated Layer 3 strategy reference for Tartlet, conforming to the overarching standards in [layered-strategy-architecture.md](layered-strategy-architecture.md). It synthesizes and aligns [binaural.md](binaural.md), [acoustic_rendering.md](acoustic_rendering.md), the bus/orbit sections of [dsp.md](dsp.md), and [model.md](model.md) §5 into a single authoritative guide covering all four pillars: **Documentation**, **DSL & Language**, **Implementation & Tests**, and **User Interface**.

| Pillar / Surface                                          | Status          | Scope & Traceability                                                                                                                                                                                                                                                                                                                                                |
| :-------------------------------------------------------- | :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Stereo & Headset 3D Spatial Audio**                  | **Implemented** | `pan`, HRTF `PannerNode` (`azimuth`, `elevation`, `distance`), `posglide`, `occlude`, distance air-absorption & wet shift (`TS-40`, `TS-70`, `TS-71`, `TS-72`).                                                                                                                                                                                                     |
| **2. Binaural & Psychoacoustic Ear Stage**                | **Implemented** | Tiers B0–B4: `binaural`, `earsh`, `itd`, `ild`, `iphase`, `earswap`, `lcutoff`/`rcutoff`, `lhcutoff`/`rhcutoff`, `icorr`, `earsplit`/`splitfreq`, `dichotic`/`dichoticq`, `isochronic`/`isodepth`, `irate`, plus static `Program.advisories` (`TS-61`, `TS-62`, `TS-64`–`TS-68`). _Deferred:_ `note`-driven dichotic pitch and continuous in-note sweeps (`TS-33`). |
| **3. Listening Chamber & Acoustic Space Rendering**       | **Implemented** | Generated `space` presets (`room`, `hall`, `plate`, `church`, `outdoor`) + early reflections (`TS-41`, `TS-69`, `TS-70`, `TS-84`); deterministic geometric/modal chamber renderer Tier A2 `space('model')` (`spaceshape`, `spacesize`, `spaceratio`, `spacemat`, `spacesrc`) with worker & LRU cache. _Proposed:_ host-supplied `ir:` responses (Tier I3, ADR-004). |
| **4. Shared Orbit Buses, Echo & Safety Chain**            | **Implemented** | `orbit` (`0–15`), `delay`/`delaytime`/`delayfeedback`, `cab` (`TS-83`), orbit `spectral`/`ssend` (`TS-79`), orbit `comp*` (`TS-87`), latency compensation (`TS-85`), and non-bypassable master safety chain (`TartletSafety`). _Deferred:_ cross-orbit sidechain ducking.                                                                                           |
| **5. Playground Rendering UI (`data-panel="rendering"`)** | **Missing**     | No Rendering & Space Studio panel exists in `apps/playground/index.html`. Only the session-level `pulse-dialog` modal and `.has-pulse` animation suppression for `I-EXT-PULSE` are implemented in `apps/playground/src/main.ts`.                                                                                                                                    |

---

## 1. Musical Subproblem & Acoustic / Psychoacoustic Taxonomy

Rendering Strategies solve the third orthogonal musical subproblem: **where and how a sound is heard**. Once Layer 2 (_Choreography Strategies_) decides _what happens and when_ and Layer 1 (_Instrument Strategies_) decides _what makes the sound_, Layer 3 sculpts the spatial, interaural, and acoustic listening field—from stereo and 3D headset placement to headphone-only psychoacoustic illusions, physically modeled listening chambers, and shared per-orbit effect buses.

### Taxonomy of Rendering Strategy Families

| Strategy Family                           | Primary Acoustic / Psychoacoustic Principle                                                                                                                   | Execution Scope                                          | Key DSL Controls                                                                                                                                                                                 |
| :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Stereo & Headset 3D Spatial Audio**  | Equal-power stereo panning; HRTF azimuth/elevation/distance cues, air absorption, position glide, and acoustic occlusion                                      | Per-voice (before ear stage)                             | `pan`, `azimuth`, `elevation`, `distance`, `posglide`, `occlude`                                                                                                                                 |
| **2. Binaural & Psychoacoustic Tricks**   | Interaural pitch/beat, ITD lateralization & Haas precedence, ILD, interaural phase, decorrelation, Huggins dichotic pitch, spectral fusion, amplitude pulsing | Per-voice (source-level two-ear & post-panner ear stage) | `binaural`, `earsh`, `itd`, `ild`, `iphase`, `earswap`, `lcutoff`/`rcutoff`, `lhcutoff`/`rhcutoff`, `icorr`, `earsplit`, `splitfreq`, `dichotic`, `dichoticq`, `isochronic`, `isodepth`, `irate` |
| **3. Listening Chamber & Acoustic Space** | Early reflections, image-source specular taps, 8-band ray-traced diffuse decay (Eyring $T_{60}$), and low-frequency standing-wave modes below Schroeder $f_s$ | Shared per-`orbit` wet send                              | `space` (presets & `'model'`), `spaceshape`, `spacesize`, `spaceratio`, `spacemat`, `spacesrc`, `room`, `size`, `spacepre`, `spacedamp`                                                          |
| **4. Shared Orbit Buses, Echo & Safety**  | Multi-track bus grouping, feedback echo, speaker cabinet convolution, shared STFT spectral send, glue compression, and non-bypassable master protection       | Shared per-`orbit` dry/wet buses → Master                | `orbit`, `delay`, `delaytime`, `delayfeedback`, `cab`, `ssend` (+ `spectral`), `comp`, `compratio`, `compknee`, `compattack`, `comprelease`                                                      |

### Canonical Rendering Signal Flow

Every voice in `@tartlet/webaudio` (`AudioEngine`) passes through a fixed, non-reorderable rendering graph before reaching the non-bypassable master safety chain:

```mermaid
flowchart LR
    subgraph Voice["Per-Voice Path (engine.ts)"]
        Src["Voice Source + Per-Voice DSP<br/>(ADSR, Filters, Body/Cavity, Curve, Spectral, Tremolo/Isochronic, Occlude)"]
        Dual{"Two-Ear Voice?<br/>(binaural / earsh / iphase /<br/>earsplit:'harmonics' / icorr<1 / dichotic)"}
        Placer["Placer + Air Absorption<br/>(StereoPanner pan OR<br/>HRTF PannerNode + airCutoff)"]
        Ear["Post-Panner Ear Stage<br/>(ILD → earsplit:'bands' →<br/>l/r LPF & HPF → ITD Delay → earswap)"]
    end

    subgraph OrbitDry["Per-Orbit Dry Path (orbit 0..15)"]
        Cab["Optional Orbit Cabinet<br/>(cab ConvolverNode)"]
        Comp["Optional Orbit Compressor<br/>(DynamicsCompressorNode)"]
    end

    subgraph OrbitWet["Per-Orbit Wet Sends (tapped pre-panner / post-occlude)"]
        Rev["Reverb Bus<br/>(space preset + earlyTaps<br/>OR space:'model' rendered IR)"]
        Del["Delay Bus<br/>(DelayNode + 5 kHz LPF + Feedback ≤ 0.95)"]
        Spec["Optional Orbit Spectral Bus<br/>(ssend → tartlet-spectral Worklet)"]
    end

    subgraph Master["Non-Bypassable Master Safety Chain"]
        Bus["Master Sum Bus"]
        MComp["Master Compressor<br/>(−14 dB, 3:1, 5 ms / 200 ms)"]
        Safe["TartletSafety Worklet<br/>(NaN/Inf Guard → DC Blocker →<br/>0.98 Brickwall Limiter → Hard Clamp)"]
        Out["AudioDestination"]
    end

    Src --> Dual
    Dual -->|"No"| Placer --> Ear
    Dual -->|"Yes (bypasses pan & HRTF)"| Ear
    Ear --> Cab --> Comp --> Bus

    Src -->|"room + distanceWet"| Rev --> Bus
    Src -->|"delay"| Del --> Bus
    Src -->|"ssend"| Spec --> Bus

    Bus --> MComp --> Safe --> Out
```

Notice two critical routing invariants verified in `packages/webaudio/src/engine.ts`:

1. **Two-ear voices bypass `pan` and HRTF**: If an event uses `binaural`, `earsh`, `iphase`, `earsplit("harmonics")`, `icorr < 1`, or `dichotic > 0`, it already owns a dedicated stereo image and connects directly to `earStage(...)`, skipping `placer(...)` and `air(...)`.
2. **Wet sends tap post-`occlude`, pre-placement/cabinet**: Reverb, early reflections, delay, and orbit spectral sends tap `post` (after `occlude`, so muffled sounds stay muffled in the room, and before `cab`, so speaker cabinets shape only the dry path).

---

## 2. Constraints, Perceptual Safety & Fold-Down Envelope

Every Layer 3 control obeys the core Tartlet invariants (pure core, closed sandbox-safe DSL, rational musical time, deterministic seeds, zero network fetches) plus rendering-specific safety and perceptual rules.

### 2.1 Strict Factual Discipline (No Health Claims)

Documentation, registry descriptions, playground presets, and AI system prompts must describe **only what a control does to the audio signal** (e.g., _"detunes the left ear down and right ear up by half the beat rate"_). Never make unverified medical, therapeutic, cognitive, sleep, focus, relaxation, or brainwave-entrainment claims.

### 2.2 Perceptual Safety, Hearing Protection & Static Advisories

1. **ILD Comfort Cap (`±12 dB`)**: Sustained extreme ear imbalance is fatiguing and can mislead listeners about their hearing. `ild` is clamped to `[-12, 12]` dB (`MAX_ILD = 12`) and normalized to constant total power ($g_L^2 + g_R^2 = 2$). Use `pan` for hard left/right placement.
2. **Photosensitive / Steady-Pulse Advisories (`3–30 Hz`)**: Rhythmic pulsing between 3 and 30 Hz can, rarely, trigger discomfort or seizures in susceptible individuals—especially if paired with synchronized visual flashing.
   - `@tartlet/check` scans every track statically for `PULSE_CONTROLS` (`binaural`, `isochronic`, `irate`) with constant rates in `PULSE_RANGE = [3, 30]` Hz and emits `I-EXT-PULSE` (info, hidden from repair payloads).
   - Hosts must **never** flash, pulse, or animate UI elements in sync with 3–30 Hz rates. The playground adds `.has-pulse` to the document root whenever `I-EXT-PULSE` is present, honors `prefers-reduced-motion`, and gates playback behind a once-per-session confirmation modal (`#pulse-dialog`, persisted in session state via `tartlet.pulse-ack`).
3. **Static `Program.advisories` Contract (`TS-61`)**:
   - `@tartlet/check` populates `Program.advisories?: readonly Advisory[]` (defined in `packages/ir/src/index.ts` and validated as untrusted data by `packages/ir/src/codec.ts`):
     ```ts
     export interface Advisory {
       readonly output: string;
       readonly headphones: boolean;
       readonly pulse?: readonly [number, number]; // [minHz, maxHz] of constant pulse rates
     }
     ```
   - `headphones: true` is set whenever a track uses any control in `HEADPHONE_CONTROLS` (`binaural`, `azimuth`, `elevation`, `distance`, `earsh`, `itd`, `ild`, `iphase`, `earswap`, `lcutoff`, `rcutoff`, `lhcutoff`, `rhcutoff`, `icorr`, `earsplit`, `dichotic`, `irate`) and emits `I-EXT-HEADPHONES`. Note that `isochronic` sets `pulse` without requiring `headphones: true` because amplitude pulsing is audible on speakers.
4. **Mono / Speaker Fold-Down Discipline**:
   - Headphone effects are **documented, not blocked**, when they fold down poorly in mono or on speakers.
   - Constant `iphase >= 150°` (`MONO_PHASE = 150`) emits `I-EXT-MONO` to warn that left and right channels largely cancel when summed to mono.
   - Every DSL table below specifies its explicit **Mono / Speaker Fold-Down** behavior.

### 2.3 Bounded Acoustic Rendering, Static Geometry & Caching

1. **Closed Analytic Shapes & Published Material Tables**: Chamber geometry (`SPACE_SHAPES`: `box`, `cylinder`, `dome`, `corridor`) and wall absorption/scattering (`SPACE_MATERIALS`: `concrete`, `stone`, `brick`, `plaster`, `wood`, `glass`, `carpet`, `curtain`, `snow`) are static tables in `packages/webaudio/src/acoustics.ts` sourced from Vorländer (_Auralization_), Cox & D'Antonio (_Acoustic Absorbers and Diffusers_), and Fletcher & Rossing (_The Physics of Musical Instruments_). No arbitrary meshes, wall tables, or URL fetches exist.
2. **Constant-Only Spatial Positions**: `spacesrc` (and Layer 1's `cavsrc`, `cavmic`) are enforced as constant-only in `@tartlet/check` (`CONST_ONLY`) so patterned positions cannot trigger unbounded IR renders. Patterning them emits `W-ARG-UNSUPPORTED` and falls back to the default (`0.3`).
3. **Strict Compile-Time & Runtime Compute Caps** (`packages/webaudio/src/acoustics.ts` & `renders.ts`):
   - `MAX_RAYS = 4096`, `MAX_ORDER = 64`, `IMAGE_ORDER = 3`, `MAX_MODES = 64`, `MODE_SEARCH = 16`, `BIN_SECONDS = 0.001` (1 ms bins), `SPACE_MAX_SECONDS = 10` s (100 ms for per-voice cavities).
   - Total work is provably bounded by `acousticWorkCap(samples)` regardless of parameter values.
   - **Determinism**: Ray directions and diffuse tail noise use counter-based `counterDraw(seed, stream, counter)` seeded from FNV-1a `hashString("tartlet-acoustic\0" + acousticKey(p))`. Identical quantized parameters yield byte-identical Float32 IRs on a given JS engine.
   - **Resonant Peak & NaN Protection**: Mode decays floor wall absorption at `MIN_ALPHA = 0.01`, no single mode may exceed `MODE_SHARE = 0.25` of total response energy, and every IR undergoes DC removal, −60 dB tail trimming with a 5 ms raised-cosine fade, unit-energy normalization ($\sum x[i]^2 = 1$), and finite-sample checks (`safeRender`).
   - **Quantization, LRU Cache, Rate Limit & Non-Blocking Fallback**:
     - `quantiseAcoustic` snaps `spacesize` to quarter-octave steps and `spaceratio`/`spacesrc` to `1/8` steps.
     - `AcousticRenders` keeps an LRU cache of **8** per-orbit renders (and **32** per-voice cavity renders) and enforces `MAX_RENDER_STARTS = 3` render starts per second.
     - Renders execute off the audio thread in `render-worker.ts` (falling back to main-thread `setTimeout` slices if workers are refused or fail). Playback **never blocks**: until the exact render finishes, the engine substitutes the nearest cached render of the same shape/material or the closest generated preset (`spaceFallback`: `dome` → `church`, `size < 8` → `room`, `< 30` → `hall`, else `church`) and increments `engine.renderSubstitutions`.

### 2.4 Latency Compensation & Non-Bypassable Master Safety Chain

- **Explicit Latency Compensation (`TS-85`)**: Per-voice `fir` (`short` 127 samples / ~2.6 ms, `medium` 511 / ~10.7 ms, `long` 2047 / ~42.6 ms at 48 kHz) and per-voice `spectral` (1024 samples / ~21.3 ms) start early up to `LATENCY_CAP = 0.06` s (60 ms), emitting `I-DSP-LATENCY`. Shared orbit bus stages (`cab`, `ssend`) are **not** latency-compensated; their short delay acts as a wet/bus pre-delay.
- **Delay Feedback Cap**: While the registry allows `delayfeedback` up to `0.98`, `@tartlet/webaudio` clamps feedback gain to `[0, 0.95]` and places a 5 kHz low-pass filter inside the feedback loop so echoes cannot run away.
- **Non-Bypassable Master Safety Chain** (`engine.ts`, `safety-worklet.ts`):
  - Every voice and orbit bus sums into `AudioEngine.input` → master `DynamicsCompressorNode` (`threshold: -14 dB`, `ratio: 3`, `attack: 0.005 s`, `release: 0.2 s`) → static `AudioWorkletNode('tartlet-safety')` loaded from a `blob:` URL (ADR-003).
  - `TartletSafety` runs per-sample: (1) replaces any non-finite (`NaN`/`Infinity`) sample with `0` and resets filter state; (2) DC blocker $y[n] = x[n] - x[n-1] + 0.995\,y[n-1]$; (3) linked multi-channel brickwall limiter with instant attack and 80 ms exponential release at `CEILING = 0.98`; (4) final hard clamp to `[-0.98, +0.98]`. Compositions have no API to bypass or alter this chain.

### 2.5 Per-Orbit Bus Conflict Diagnostics (`I-DSP-ORBIT`)

Controls targeting shared orbit buses (`space('model')` + `spaceshape`/`spacesize`/`spaceratio`/`spacemat`/`spacesrc`, and `comp` + `compratio`/`compknee`/`compattack`/`comprelease`) apply once per `orbit` (`0–15`). At runtime, the **latest onset wins**. When two tracks on the same `orbit` specify different constant compressor settings or different constant space models, `@tartlet/check` emits `I-DSP-ORBIT` (info) so composers can separate them onto distinct orbits.

---

## 3. Strategy Family 1: Stereo & Headset 3D Spatial Audio

### Acoustic & Psychoacoustic Model

- **Equal-Power Stereo Panning (`pan`)**: Default placement when none of `azimuth`, `elevation`, or `distance` is set. Maps `0` (hard left) through `0.5` (center) to `1` (hard right) onto Web Audio `StereoPannerNode.pan` in `[-1, +1]`.
- **3D HRTF Placement (`azimuth`, `elevation`, `distance`)**: Setting any of these three switches the voice's placer to a `PannerNode` with `panningModel = 'HRTF'`, `distanceModel = 'inverse'`, `refDistance = 1`, `maxDistance = 50`, `rolloffFactor = 1`.
  - **Coordinate convention**: Listener sits at the origin facing $-z$ with $+y$ up:
    $$x = d \sin(\text{az}) \cos(\text{el}), \qquad y = d \sin(\text{el}), \qquad z = -d \cos(\text{az}) \cos(\text{el})$$
    so `azimuth(0)` is straight ahead, `+90` is right, `-90` is left, and `±180` is directly behind; `elevation(+90)` is overhead.
  - **Distance cues (`TS-70`)**: Beyond `distance = 1`, the dry signal passes through a gentle low-pass air-absorption filter (`airCutoff(d) = clamp(20000 * d^-0.65, 1200, 20000)` Hz, $Q = 0.5$), and the orbit reverb send automatically receives extra wet level (`distanceWet(d) = min(0.5, 0.5 * ln(d) / ln(50))`, rising from `0` at $d=1$ to `0.5` at $d=50$).
  - **Position glide (`posglide`, `TS-71`)**: Consecutive notes sharing the same `(orbit, sound)` key ramp linearly from the previous 3D position over `posglide` seconds (default `0.05` s, disabled if the gap exceeds 2 s), preventing abrupt HRTF jumps during spatial sweeps.
- **Acoustic Occlusion (`occlude`, `TS-72`)**: Models a sound behind a wall or obstacle by inserting a gain reduction (`1 - 0.5 * o`) and a low-pass filter (`20000 * 0.02^o` Hz, from 20 kHz down to 400 Hz) immediately before `post`, so both dry output and orbit sends hear the muffled signal.

### DSL Reference — Spatial Audio

| Control     | Level | Type / Range         | Default | Unit                      | Patternable | Mono / Speaker Fold-Down                                                                                                          |
| :---------- | :---: | :------------------- | :------ | :------------------------ | :---------: | :-------------------------------------------------------------------------------------------------------------------------------- |
| `pan`       |  L2   | number `[0, 1]`      | `0.5`   | normalized (`0`=L, `1`=R) |     Yes     | Equal-power sum to center; clean in mono.                                                                                         |
| `azimuth`   |  L2   | number `[-180, 180]` | `0`     | degrees                   |     Yes     | **Headphones (`I-EXT-HEADPHONES`)**. Front/back & pinna HRTF cues collapse on speakers; mild comb coloration in mono.             |
| `elevation` |  L2   | number `[-90, 90]`   | `0`     | degrees                   |     Yes     | **Headphones (`I-EXT-HEADPHONES`)**. Vertical pinna notches vanish on speakers and sound like subtle EQ in mono.                  |
| `distance`  |  L2   | number `[0.5, 50]`   | `1`     | meters (ref = 1)          |     Yes     | **Headphones (`I-EXT-HEADPHONES`)**. Attenuation, air-absorption LPF, and reverb wet shift still translate well to speakers/mono. |
| `posglide`  |  L3   | number `[0, 2]`      | `0.05`  | seconds                   |     Yes     | Smooths HRTF coordinate transitions; no extra mono artifact beyond HRTF.                                                          |
| `occlude`   |  L3   | number `[0, 1]`      | `0`     | normalized                |     Yes     | Gain + LPF attenuation; translates identically to speakers and mono.                                                              |

### Idiomatic Example — Orbiting Bell & Occluded Horizon Pad

```js
setcpm(72 / 4);

const orbitingBell = (x) =>
  x
    .azimuth(saw.range(-180, 180).slow(8))
    .elevation(sine.range(-25, 45).slow(6))
    .distance(sine.range(1.2, 6).slow(8))
    .posglide(0.18);

const behindWall = (x) => x.occlude(0.65).distance(8).azimuth(-45);

bell: n('0 4 7 9 7 4')
  .scale('D:dorian')
  .s('sine')
  .fm(1.8)
  .fmh(2.76)
  .decay(0.6)
  .sustain(0)
  .release(0.8)
  .orbitingBell()
  .room(0.25)
  .gain(0.24);

pad: note('<[d3,f3,a3] [c3,e3,g3]>')
  .slow(2)
  .s('triangle')
  .timbre('soft')
  .attack(1)
  .sustain(1)
  .release(1.5)
  .behindWall()
  .space('hall')
  .room(0.4)
  .gain(0.22);
```

---

## 4. Strategy Family 2: Binaural Experiments & Psychoacoustic Tricks

### Psychoacoustic Regimes

Layer 3 treats the left and right ears as independent channels, exposing seven well-established auditory phenomena (detailed in [binaural.md](binaural.md) and demonstrated in `albums/binaural.json`):

1. **Binaural Beats (`binaural`, `irate`) & Interaural Pitch Shift (`earsh`)**:
   - `binaural(f)` lowers the left oscillator by $f/2$ Hz and raises the right by $f/2$ Hz, producing a constant-rate beat regardless of note pitch. `irate(r)` adds a slow interaural phase rotation (in Hz) onto the beat rate for oscillator voices.
   - `earsh(c)` detunes the left ear down by $c/2$ cents and right up by $c/2$ cents, yielding a pitch-proportional beat at small values (`2–8` cents) and wide stereo chorus at larger values (`15–40` cents).
2. **Interaural Time Difference (`itd`, `-40..+40 ms`)**: Positive values delay the **left** ear (leaning the sound **right**). Three distinct psychoacoustic zones govern `itd`:
   - **Lateralization (`|itd| < 0.7 ms`)**: Within the natural human interaural delay range; moves the perceived image smoothly across the head.
   - **Haas / Precedence Widening (`1–30 ms`)**: The brain localizes the sound to the leading ear while perceiving increased stereo width and spaciousness.
   - **Distinct Echo (`> 30 ms`)**: The delayed ear separates into an audible slapback echo (for longer rhythmic echoes, use the shared `delay` bus).
3. **Interaural Level Difference (`ild`, `-12..+12 dB`) & Ear Hopping (`earswap`)**:
   - `ild` shifts level between ears (positive = louder right) while preserving total power ($g_L^2 + g_R^2 = 2$).
   - `earswap(1)` flips left and right at the end of `earStage`; patterned (`"0 1 0 1"`), it creates rhythmic ear hops.
4. **Interaural Phase (`iphase`, `0–180°`)**: Delays the right oscillator by $\theta / (360 f_0)$ seconds. Near `0°`, the tone sits tightly centered; near `180°` (antiphasic), it feels diffuse and "around/inside" the head—and nearly cancels in mono (`I-EXT-MONO` at `>= 150°`).
5. **Per-Ear Filtering (`lcutoff`/`rcutoff`, `lhcutoff`/`rhcutoff`)**: Independent 2nd-order Butterworth ($Q = 0.7$) low-pass and high-pass filters per ear. Sweeping `lcutoff` and `rcutoff` in opposition makes perceived brightness drift across the head with zero level panning.
6. **Interaural Correlation (`icorr`, `0–1`) & Huggins Dichotic Pitch (`dichotic`, `dichoticq`)**:
   - On noise voices (`white`, `pink`, `brown`), `icorr` crossfades between a shared noise bed (`1`, centered point) and independent seeded per-ear beds (`0`, wide enveloping wash), using core-drawn `iseed` for determinism.
   - `dichotic(f)` feeds identical noise to both ears and applies a biquad `allpass` filter at frequency `f` with narrowness `dichoticq` to one ear only. Each ear alone hears flat-magnitude noise; binaural comparison produces a faint perceived pitch at `f` (effect strength varies across listeners).
7. **Spectral Fusion (`earsplit`, `splitfreq`) & Isochronic Pulsing (`isochronic`, `isodepth`)**:
   - `earsplit("harmonics")` splits an oscillator's non-zero partials alternately between left and right ears (`TS-65`); `earsplit("bands")` applies a cascaded 4th-order Linkwitz–Riley crossover (`2 × Butterworth` per side) at `splitfreq`, sending lows left and highs right. Both fuse into a unified timbre on headphones and reconstruct flatly in mono.
   - `isochronic(f)` amplitude-modulates the voice with a softened square LFO (`isodepth` default `1`), providing a speaker-audible rhythmic pulse comparison.

### DSL Reference — Binaural & Interaural Controls

| Control                | Level | Type / Range                           | Default | Unit            | Voice Constraint (`W-ARG-UNSUPPORTED`)                                                  | Patternable | Advisories & Mono / Speaker Fold-Down                                                                                                             |
| :--------------------- | :---: | :------------------------------------- | :------ | :-------------- | :-------------------------------------------------------------------------------------- | :---------: | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| `binaural`             |  L2   | number `[0, 40]`                       | `0`     | Hz              | Oscillator voices                                                                       |     Yes     | `I-EXT-HEADPHONES`; `I-EXT-PULSE` if constant in `3–30` Hz. Mono/speakers: acoustic amplitude beating (audible AM) instead of pure binaural beat. |
| `earsh`                |  L3   | number `[-100, 100]`                   | `0`     | cents           | Oscillator voices                                                                       |     Yes     | `I-EXT-HEADPHONES`. Mono/speakers: audible detuned chorus / pitch-dependent beating.                                                              |
| `itd`                  |  L3   | number `[-40, 40]`                     | `0`     | ms              | Any voice                                                                               |     Yes     | `I-EXT-HEADPHONES`. Mono: comb filtering (notches at $(2k+1)/(2\cdot                                                                              | \text{itd} | )$). |
| `ild`                  |  L3   | number `[-12, 12]`                     | `0`     | dB              | Any voice                                                                               |     Yes     | `I-EXT-HEADPHONES`. Mono: sums cleanly with preserved loudness; lateral bias disappears.                                                          |
| `iphase`               |  L3   | number `[0, 180]`                      | `0`     | degrees         | Oscillator only (`W-ARG-UNSUPPORTED` on noise/drums)                                    |     Yes     | `I-EXT-HEADPHONES`; `I-EXT-MONO` if constant `>= 150°`. Mono: severe phase cancellation (near silence at `180°`).                                 |
| `earswap`              |  L3   | number `[0, 1]`                        | `0`     | bool (`>= 0.5`) | Any voice                                                                               |     Yes     | `I-EXT-HEADPHONES`. Mono: no audible effect (L+R is commutative).                                                                                 |
| `lcutoff`, `rcutoff`   |  L3   | number `[20, 20000]`                   | off     | Hz              | Any voice                                                                               |     Yes     | `I-EXT-HEADPHONES`. Mono: averages left/right spectra; wandering brightness collapses to static EQ.                                               |
| `lhcutoff`, `rhcutoff` |  L3   | number `[20, 20000]`                   | off     | Hz              | Any voice                                                                               |     Yes     | `I-EXT-HEADPHONES`. Mono: averages left/right high-pass spectra.                                                                                  |
| `icorr`                |  L3   | number `[0, 1]`                        | `1`     | correlation     | Noise only (`W-ARG-UNSUPPORTED` on oscillators)                                         |     Yes     | `I-EXT-HEADPHONES`. Mono: independent noise beds sum to plain mono noise (~3 dB lower at `icorr = 0`).                                            |
| `earsplit`             |  L3   | enum: `none`, `harmonics`, `bands`     | `none`  | mode            | `harmonics`: osc only (`W-ARG-UNSUPPORTED` on noise/drums); unknown mode → `W-ARG-MODE` |     Yes     | `I-EXT-HEADPHONES`. Mono: **fuses completely** (Linkwitz–Riley `bands` sums flat; `harmonics` recombines all partials).                           |
| `splitfreq`            |  L3   | number `[100, 8000]`                   | `1000`  | Hz              | Requires `earsplit("bands")`                                                            |     Yes     | Crossover for `earsplit("bands")`; flat sum in mono.                                                                                              |
| `dichotic`             |  L3   | number `[0, 2000]` (`0` or `100–2000`) | `0`     | Hz              | Noise only (`W-ARG-UNSUPPORTED` on oscillators)                                         |     Yes     | `I-EXT-HEADPHONES`. Mono/speakers: Huggins pitch disappears; allpass sum creates a faint notch in mono.                                           |
| `dichoticq`            |  L3   | number `[1, 50]`                       | `10`    | Q factor        | Noise with `dichotic > 0`                                                               |     Yes     | Controls band narrowness of Huggins pitch.                                                                                                        |
| `isochronic`           |  L3   | number `[0, 40]`                       | `0`     | Hz              | Any voice                                                                               |     Yes     | `I-EXT-PULSE` if constant in `3–30` Hz (no `headphones` flag). **Speaker-compatible**; identical in mono.                                         |
| `isodepth`             |  L3   | number `[0, 1]`                        | `1`     | depth           | Any voice with `isochronic > 0`                                                         |     Yes     | Scales isochronic AM depth; identical in mono.                                                                                                    |
| `irate`                |  L3   | number `[0, 10]`                       | `0`     | Hz              | Oscillator only (`W-ARG-UNSUPPORTED` on noise/drums)                                    |     Yes     | `I-EXT-HEADPHONES`; `I-EXT-PULSE` if constant in `3–30` Hz. Mono: audible slow AM beating.                                                        |

### Idiomatic Example — Haas Widener, Spectral Fusion & Wandering Ear Filter

```js
setcpm(84 / 4);

// Reusable Layer 3 ear-stage helpers
const haasPluck = (x) => x.itd(10).ild(3);
const splitPad = (x) => x.earsplit('harmonics').earsh(6);
const wanderAir = (x) => x.icorr(0.25).lcutoff(saw.range(500, 4200).slow(8)).rcutoff(isaw.range(500, 4200).slow(8));

pluck: n('0 2 4 7 4 2')
  .scale('E:minor')
  .s('triangle')
  .timbre('bright')
  .decay(0.25)
  .sustain(0)
  .release(0.3)
  .haasPluck()
  .gain(0.26);

pad: note('<[e3,g3,b3] [c3,e3,g3]>')
  .slow(2)
  .s('sawtooth')
  .lpf(1800)
  .attack(0.6)
  .sustain(1)
  .release(1.2)
  .splitPad()
  .gain(0.16);

bed: s('pink').slow(4).attack(0.5).sustain(1).release(0.5).wanderAir().gain(0.12);
```

_(Note on mono fold-down: `splitPad` reconstructs cleanly in mono, `haasPluck` introduces mild comb coloration at 10 ms, and `wanderAir` collapses to a steady filtered pink bed.)_

---

## 5. Strategy Family 3: Listening Chamber & Acoustic Space Rendering

Tartlet provides two complementary ways to place an `orbit` in a reverberant space: **fast generated presets** (`room`, `hall`, `plate`, `church`, `outdoor`) and **physically modeled listening chambers** (`space("model")`).

### 5.1 Generated Space Presets (`SPACES` & `earlyTaps`)

Defined in `packages/webaudio/src/dsp.ts`, each preset generates a deterministic stereo exponentially decaying noise IR with progressive low-pass damping, paired with a separate multi-tap early-reflection bus (`earlyTaps`, tapped at `room * 0.6`):

| `space` Preset | Base + Span (`size 0..1`)                 |    Default Predelay    |           Default Damping           | Density  | Bus Wet Gain | Character                                  |
| :------------- | :---------------------------------------- | :--------------------: | :---------------------------------: | :------: | :----------: | :----------------------------------------- |
| `room`         | `0.3–1.5 s`                               |         `4 ms`         |               `0.60`                |  `1.0`   |    `0.50`    | Tight domestic room, warm decay            |
| `hall`         | `1.2–4.0 s`                               |        `20 ms`         |               `0.40`                |  `1.0`   |    `0.50`    | Concert hall tail with clear pre-delay     |
| `plate`        | `0.8–3.0 s`                               |         `0 ms`         |               `0.15`                |  `1.0`   |    `0.55`    | Instant, bright metallic plate reverb      |
| `church`       | `2.5–7.0 s`                               |        `40 ms`         |               `0.55`                |  `1.0`   |    `0.45`    | Long cathedral bloom with wide pre-delay   |
| `outdoor`      | `0.15–0.75 s`                             |        `10 ms`         |               `0.80`                |  `0.08`  |    `0.35`    | Sparse, dark exterior slapbacks            |
| `model`        | Computed from room physics (up to `10 s`) | `0 ms` (or `spacepre`) | Material + ISO air (or `spacedamp`) | Physical |    `0.50`    | Deterministic geometric + modal chamber IR |

`spacepre` (`0–200 ms`, quantized in 10 ms steps) and `spacedamp` (`0–1`, quantized in 0.1 steps) reshape the tail of both presets and `space("model")` (`shapeTail`).

### 5.2 Modeled Listening Chamber Pipeline (`space("model")`)

Implemented in pure Node-testable TypeScript (`packages/webaudio/src/acoustics.ts`, `render-worker.ts`):

1. **Analytic Geometry (`geometry`)**: Computes volume $V$, surface area $S$, and wall normals for `box`, `corridor` (box with $L_y = L_z = 0.3 \cdot L_x \cdot \text{ratio}$), `cylinder`, and `dome` (hemisphere).
2. **8-Band Material & ISO 9613-1 Air Absorption**: Evaluates octave bands at `[63, 125, 250, 500, 1000, 2000, 4000, 8000]` Hz using published $\alpha$ and scattering tables (`MATERIALS`) plus air absorption at 20 °C / 50% RH (`AIR_ABSORPTION`).
3. **Eyring Decay & Schroeder Crossover**:
   $$T_{60} = \frac{0.161\,V}{-S \ln(1 - \bar{\alpha}) + 4 m V}, \qquad f_s \approx 2000\sqrt{\frac{T_{60,\text{mid}}}{V}}$$
   Above $f_s$, geometric rays dominate; below $f_s$, standing-wave modes dominate.
4. **Exact Early Reflections (`imageSources`)**: For `box`/`corridor`, computes exact specular image-source taps up to order `IMAGE_ORDER = 3` (delay $= d / 343\text{ m/s}$, per-band wall & air loss). For `cylinder` and `dome`, early reflections come directly from the ray tracer.
5. **Ray-Traced Diffuse Tail (`traceRays`)**: Traces `MAX_RAYS = 4096` deterministic rays up to `MAX_ORDER = 64` bounces, branching specular vs. Lambertian diffuse reflections by material `scatter`, accumulating energy into `1 ms` bins per band, and extending beyond the order cap at the Eyring rate.
6. **Analytic Low-Frequency Modes (`modes`)**: Synthesizes up to `MAX_MODES = 64` decaying sinusoidal modes below $f_s$ (exact box eigenfrequencies $f_{l,m,n} = \frac{c}{2}\sqrt{(l/L_x)^2+(m/L_y)^2+(n/L_z)^2}$; Bessel derivative zeros $J'_m$ for `cylinder` and spherical Bessel zeros $j'_l$ for `dome`), crossfaded smoothly with the diffuse tail around $f_s$.
7. **Finish & Normalization**: Removes DC, trims at −60 dB below peak (capped at `10 s`), applies a 5 ms cosine fade, normalizes to unit energy, and verifies all samples are finite.

### DSL Reference — Chamber & Space Controls

| Control      | Level | Type / Range                                                                                | Default            | Unit          |    Patternable    | Notes & Diagnostics                                                                                    |
| :----------- | :---: | :------------------------------------------------------------------------------------------ | :----------------- | :------------ | :---------------: | :----------------------------------------------------------------------------------------------------- |
| `space`      |  L3   | enum: `room`, `hall`, `plate`, `church`, `outdoor`, `model`                                 | _(generic reverb)_ | preset / mode |        Yes        | Unknown value → `W-ARG-MODE`. `model` emits `I-DSP-RENDER` (info) and `I-DSP-ORBIT` on orbit conflict. |
| `room`       |  L2   | number `[0, 1]` _(compat: `reverb`)_                                                        | `0`                | send gain     |        Yes        | Reverb send level (plus `distanceWet` when 3D-placed).                                                 |
| `size`       |  L2   | number `[0, 1]`                                                                             | `0.3`              | normalized    |        Yes        | Scales preset duration or trims modeled tail (`0.5 + step/10` up to `1.0`).                            |
| `spacepre`   |  L3   | number `[0, 200]`                                                                           | preset / `0`       | ms            |        Yes        | Pre-delay before reverb tail (`W-ARG-UNSUPPORTED` without `space`).                                    |
| `spacedamp`  |  L3   | number `[0, 1]`                                                                             | preset / `0`       | normalized    |        Yes        | Additional high-frequency tail darkening (`W-ARG-UNSUPPORTED` without `space`).                        |
| `spaceshape` |  L3   | enum: `box`, `cylinder`, `dome`, `corridor`                                                 | `box`              | shape         |        Yes        | Requires `space("model")` (`W-ARG-UNSUPPORTED` otherwise; unknown → `W-ARG-MODE`).                     |
| `spacesize`  |  L3   | number `[2, 100]`                                                                           | `15`               | meters        |        Yes        | Largest interior dimension; quantized to quarter-octave steps in cache.                                |
| `spaceratio` |  L3   | number `[0.1, 1]`                                                                           | `0.6`              | aspect ratio  |        Yes        | Ratio of smaller dimensions to `spacesize`; quantized to `1/8` steps.                                  |
| `spacemat`   |  L3   | enum: `concrete`, `stone`, `brick`, `plaster`, `wood`, `glass`, `carpet`, `curtain`, `snow` | `plaster`          | material      |        Yes        | Controls 8-band absorption & scattering; unknown → `W-ARG-MODE`.                                       |
| `spacesrc`   |  L3   | number `[0, 1]`                                                                             | `0.3`              | share of size | **Constant only** | Source-to-listener distance share (`CONST_ONLY`; patterned value → `W-ARG-UNSUPPORTED`).               |

_(Note: Modeled space IRs are mono-convolved per orbit and fold down cleanly on speakers and mono without phase cancellation.)_

### Idiomatic Example — Reusable Modeled Stone Hall

```js
setcpm(88 / 4);

const stoneHall = (x) =>
  x
    .orbit(1)
    .space('model')
    .spaceshape('dome')
    .spacesize(28)
    .spaceratio(0.75)
    .spacemat('stone')
    .spacesrc(0.45)
    .spacepre(25)
    .room(0.5);

const dryRoom = (x) => x.orbit(0).space('room').size(0.25).room(0.18);

drums: s('bd ~ [~ bd] ~, ~ cp ~ cp, hh*8').dryRoom().gain(0.65);
choir: note('<[d3,a3,d4] [c3,g3,c4] [bb2,f3,d4] [a2,e3,c#4]>')
  .slow(2)
  .s('choir')
  .voicetype('alto')
  .vowel('<ah oo eh ah>')
  .attack(0.6)
  .sustain(1)
  .release(1.4)
  .stoneHall()
  .gain(0.28);
```

---

## 6. Strategy Family 4: Shared Orbit Buses, Echo & Master Safety Chain

### Architecture of Per-Orbit Buses

Orbits (`orbit(0)` through `orbit(15)`) partition a composition into independent shared mixing buses so heavy stages are paid once per group rather than per voice:

- **Reverb & Early Reflections** (`MAX_REVERBS = 8` active convolver buses): Shared per `(orbit, space/modelKey, sizeStep, preStep, dampStep)`.
- **Feedback Delay Bus** (`delayBus(orbit)`): `DelayNode` (up to `2 s`), feedback `GainNode` clamped to `[0, 0.95]`, 5 kHz low-pass damping filter inside the loop, wet return gain `0.7`.
- **Speaker Cabinet Bus** (`cab`, `MAX_CAB_BUSES = 8`, `TS-83`): Sits in the **dry path** after placement and ear stage (`none`, `small`, `open`, `closed`, `combo`, `stack`). Ideal for taming harsh harmonic content from `curve`/`drive` without colouring wet reverb sends.
- **Orbit Compressor Bus** (`comp`, `MAX_COMP_BUSES = 8`, `TS-87`): Native `DynamicsCompressorNode` on the orbit's dry path before the master bus. Latest onset updates threshold/ratio/knee/attack/release; differing constant settings across tracks on the same orbit emit `I-DSP-ORBIT`.
- **Orbit Spectral Bus** (`ssend`, `MAX_SPECTRAL_BUSES = 4`, `TS-79`): Shares a single 1024-sample STFT `tartlet-spectral` worklet across an orbit (instead of paying 8 polyphony cost units per voice).

### DSL Reference — Orbit Buses & Echo

| Control         | Level | Type / Range                                                       | Default | Unit       | Patternable | Notes & Diagnostics                                                                                                                                    |
| :-------------- | :---: | :----------------------------------------------------------------- | :------ | :--------- | :---------: | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `orbit`         |  L2   | number `[0, 15]` (rounded)                                         | `0`     | bus index  |     Yes     | Routes dry (`cab`, `comp`) and wet (`space`, `delay`, `ssend`) stages to bus `n`.                                                                      |
| `delay`         |  L2   | number `[0, 1]`                                                    | `0`     | send gain  |     Yes     | Send level to orbit echo bus.                                                                                                                          |
| `delaytime`     |  L2   | number `[0.01, 2]`                                                 | `0.25`  | seconds    |     Yes     | Echo delay time on the orbit bus.                                                                                                                      |
| `delayfeedback` |  L2   | number `[0, 0.98]` _(compat: `feedback`; adapter clamps `≤ 0.95`)_ | `0.5`   | gain       |     Yes     | Feedback into 5 kHz damped delay loop.                                                                                                                 |
| `cab`           |  L3   | enum: `none`, `small`, `open`, `closed`, `combo`, `stack`          | `none`  | cabinet IR |     Yes     | Shared dry-path speaker cabinet IR (`W-ARG-MODE` on unknown value). Uncompensated latency.                                                             |
| `ssend`         |  L3   | number `[0, 1]`                                                    | `0`     | send gain  |     Yes     | Send to shared orbit `spectral` worklet (`none`, `freeze`, `blur`, `gate`, `robot`, `whisper`, `comb`, `shift`). Uncompensated (~21 ms) wet pre-delay. |
| `comp`          |  L3   | number `[-60, 0]` (`0` = off)                                      | `0`     | dB         |     Yes     | Orbit dry-path compressor threshold (`I-DSP-ORBIT` on track disagreement).                                                                             |
| `compratio`     |  L3   | number `[1, 20]`                                                   | `4`     | ratio      |     Yes     | Orbit compressor ratio above threshold.                                                                                                                |
| `compknee`      |  L3   | number `[0, 40]`                                                   | `6`     | dB         |     Yes     | Orbit compressor soft-knee width.                                                                                                                      |
| `compattack`    |  L3   | number `[0, 1]`                                                    | `0.003` | seconds    |     Yes     | Orbit compressor attack time.                                                                                                                          |
| `comprelease`   |  L3   | number `[0, 1]`                                                    | `0.25`  | seconds    |     Yes     | Orbit compressor release time.                                                                                                                         |

### Idiomatic Example — Multi-Orbit Bus Staging (Glued Drums, Cabinet Lead, Dub Echo)

```js
setcpm(110 / 4);

const drumBus = (x) => x.orbit(0).comp(-18).compratio(4).compattack(0.005).comprelease(0.15);
const ampLead = (x) => x.orbit(1).curve('tube').drive(12).cab('combo').delay(0.35).delaytime(0.27).delayfeedback(0.45);
const hallPad = (x) => x.orbit(2).space('hall').size(0.6).room(0.5);

drums: s('bd ~ [~ bd] ~, ~ sd ~ sd, hh*8').drumBus().gain(0.75);
lead: n('0 3 5 7 5 3')
  .scale('A:minor')
  .s('sawtooth')
  .lpf(2200)
  .decay(0.25)
  .sustain(0.2)
  .release(0.2)
  .ampLead()
  .gain(0.32);
pad: note('<[a2,c3,e3] [f2,a2,c3]>').slow(2).s('triangle').attack(0.8).sustain(1).release(1.2).hallPad().gain(0.22);
```

---

## 7. Implementation & Test Architecture

### Package & Module Map

| Package / App       | Key Files                                                                                                                                  | Layer 3 Responsibilities                                                                                                                                                                                                                                 |
| :------------------ | :----------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@tartlet/registry` | `src/registry.ts`, `src/dsp.ts`, `src/sounds.ts`                                                                                           | Single source of truth for all rendering controls, ranges, `SPACE_NAMES`, `SPACE_SHAPES`, `SPACE_MATERIALS`, `CAB_NAMES`, `SPECTRAL_MODES`.                                                                                                              |
| `@tartlet/ir`       | `src/index.ts`, `src/codec.ts`                                                                                                             | Typed `Advisory` interface (`{ output, headphones, pulse?: [min, max] }`) on `Program` with untrusted JSON codec validation.                                                                                                                             |
| `@tartlet/check`    | `src/check.ts`                                                                                                                             | Static validation of enums (`W-ARG-MODE`), voice-kind/owner compatibility (`W-ARG-UNSUPPORTED`), `CONST_ONLY` (`spacesrc`), `I-DSP-ORBIT`, `I-DSP-RENDER`, `I-DSP-LATENCY`, `I-EXT-HEADPHONES`, `I-EXT-PULSE`, `I-EXT-MONO`, and `Program.advisories`.   |
| `@tartlet/webaudio` | `src/engine.ts`, `src/dsp.ts`, `src/acoustics.ts`, `src/renders.ts`, `src/render-host.ts`, `src/render-worker.ts`, `src/safety-worklet.ts` | HRTF/stereo placer, air absorption, occlusion, two-ear voices, post-panner `earStage`, orbit reverb/delay/cab/comp/spectral buses, deterministic geometric/modal IR renderer, worker + LRU cache + fallback, and non-bypassable `TartletSafety` worklet. |
| `apps/playground`   | `index.html`, `src/main.ts`, `src/panels.ts`                                                                                               | Dockable panel manager (`initPanels`); currently implements only `#pulse-dialog` and `.has-pulse` for `I-EXT-PULSE`. **No Rendering panel yet.**                                                                                                         |

### Test Coverage & Known Gaps

| Test Suite                                  | Location                                                                                                                                                                 | What Is Currently Verified                                                                                                                                                                                                                                                                                                                                                                                    |
| :------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Pure Acoustics & Render Cache (Node)**    | `packages/webaudio/test/acoustics.test.ts`                                                                                                                               | Material/shape registry parity with citations; exact image-source delays ($d/343$); box eigenmodes (1 m cube = 171.5 Hz); Helmholtz formula; lossless ray conservation ($\alpha=0$); diffuse-box Eyring $T_{60}$; material decay monotonicity (`felt < metal`, `carpet < concrete`); unit energy, length caps, finiteness, byte-repeatability, `acousticWorkCap`; LRU cache & `MAX_RENDER_STARTS` rate limit. |
| **Pure DSP & Space Helpers (Node)**         | `packages/webaudio/test/dsp.test.ts`                                                                                                                                     | `spaceImpulse`, `spaceSeconds`, `earlyTaps`, `airCutoff`, `distanceWet`, `occlusion`, `cabResponse`, STFT spectral kernel reconstruction, and curve/filter bounds.                                                                                                                                                                                                                                            |
| **Safety Worklet & Voice Lifecycle (Node)** | `packages/webaudio/test/realtime-voice.test.ts`                                                                                                                          | `TartletSafety` multi-channel NaN/Inf recovery, DC blocking, and `0.98` ceiling enforcement; real-time voice stealing and budget accounting.                                                                                                                                                                                                                                                                  |
| **Checker, Advisories & Conformance**       | `packages/conformance/test/binaural.test.ts`, `headphones.test.ts`, `acoustics.test.ts`, `shapers.test.ts`, `environment.test.ts`, `impulse.test.ts`, `spectral.test.ts` | Golden events, `I-EXT-HEADPHONES`, `I-EXT-PULSE`, `I-EXT-MONO`, `Program.advisories` IR codec round-trip, `W-ARG-UNSUPPORTED` (voice kinds, `body`+`cavity`, patterned `cavsrc`/`spacesrc`), `W-ARG-MODE`, `I-DSP-RENDER`, and `I-DSP-ORBIT` (compressor & space model conflicts).                                                                                                                            |

**Remaining Test Gaps to Close:**

1. **Browser `OfflineAudioContext` Acoustic & Binaural Property Tests** (`e2e/`): Cross-correlation peak at requested `itd`, L/R fundamental delta for `earsh`, ILD power conservation, mono cancellation at `iphase(180)`, `icorr` coherence drop, Huggins `dichotic` phase peak, `earsplit` mono reconstruction, and chamber spectral centroid shifts.
2. **Rendering Studio UI & DSL Emission Tests** (`apps/playground/test/rendering.test.ts`): Unit tests verifying that Spatial, Binaural, Chamber, and Orbit controls emit minimal, default-omitting Tartlet DSL that passes `check()` with zero errors.
3. **Playwright E2E Studio Flow** (`e2e/`): Opening `data-panel="rendering"`, verifying advisory badges and mono fold-down toggle, auditioning a chamber impulse, and inserting a `const` stage helper into the editor.

---

## 8. User Interface Architecture & Roadmap: Rendering & Space Studio

To close Tartlet's largest Layer 3 gap and satisfy Pillar 4 (_Strategy-Mode Parity_ and the _Four-Action Panel Loop_), add a dedicated dockable panel **`data-panel="rendering"`** (**"Rendering & Space"**) in `apps/playground/index.html` and `apps/playground/src/rendering.ts`, registered with `apps/playground/src/panels.ts` (supporting dock left/right/center/bottom, float, collapse, `localStorage` layout persistence, mobile bottom-tab navigation, and `tokens.css` theming).

### 8.1 Persistent Header: Advisory & Mono Fold-Down Bar

Always visible at the top of the panel, synchronized with `player.program?.advisories` and `player.diagnostics`:

- **Headphones Recommended Badge**: Lights up whenever any output has `advisory.headphones === true` (`I-EXT-HEADPHONES`), listing affected track labels.
- **Pulse Rate Advisory Badge**: Displays constant pulse ranges (`advisory.pulse`: e.g., `binaural: 5–5 Hz`) when `I-EXT-PULSE` is active, linking to the session acknowledgment state without any flashing/pulsing CSS.
- **Mono Cancellation Indicator**: Surfaces `I-EXT-MONO` warnings when `iphase >= 150°` is detected.
- **Monitor Mode Toggle (`Stereo / Headphones` vs. `Mono Fold-Down Check`)**: Routes audition (and optionally player preview gain-sum) through a temporary L+R mono summer (`0.5 * L + 0.5 * R`) so composers can immediately verify how `iphase`, `itd`, `earsplit`, and `dichotic` patches translate to speakers or single-ear listening.

### 8.2 Tab 1 — Headset Spatial Stage

- **2D Polar Stage Canvas (Top-Down)**: Listener icon at center facing `-z` (top); draggable source puck controls `azimuth` (`-180°..+180°`) and log-scaled radial `distance` (`0.5–50 m`). Visualizes the automatic `airCutoff` darkening and `distanceWet` halo as radius grows.
- **Elevation Arc (`-90°..+90°`)**: Vertical side-view slider beside the polar stage.
- **Stereo Fallback & Motion Controls**: Toggle between **3D HRTF** and **Stereo `pan` (`0..1`)**, plus sliders for `posglide` (`0–2 s`) and `occlude` (`0–1`).
- **Live Audition**: Dragging the puck or clicking **Audition Pulse / Ping** triggers a short test tone or click through `AudioEngine` HRTF in real time without altering the user's code.

### 8.3 Tab 2 — Binaural & Psychoacoustics Lab

Organized as a dual-channel (**Left Ear / Right Ear**) interactive schematic:

- **Pitch & Beat Strip**: `binaural` (`0–40 Hz`), `earsh` (`-100..+100 cents`), `irate` (`0–10 Hz`), and speaker-compatible `isochronic` (`0–40 Hz`) + `isodepth` (`0–1`) with a live computed beat-rate readout and `3–30 Hz` safety-zone shading.
- **Time, Level & Phase Strip**:
  - `itd` slider (`-40..+40 ms`) visually segmented into three labeled psychoacoustic bands: **Lateralization (`< 0.7 ms`)**, **Haas Widening (`1–30 ms`)**, and **Echo (`> 30 ms`)**.
  - `ild` slider (`-12..+12 dB`) with equal-power L/R dB meters showing the ±12 dB comfort cap.
  - `iphase` dial (`0–180°`) with a live mono-sum attenuation readout (highlighting `>= 150°` cancellation) and `earswap` toggle.
- **Spectral & Noise Strip**: `lcutoff`/`rcutoff` and `lhcutoff`/`rhcutoff` dual filter sliders, `icorr` (`0–1`) correlation meter, `earsplit` selector (`none` / `harmonics` / `bands` + `splitfreq` `100–8000 Hz`), and `dichotic` (`0 / 100–2000 Hz`) + `dichoticq` (`1–50`).
- **Built-In Psychoacoustic Experiment Presets** (mirroring `albums/binaural.json`, strictly factual descriptions, zero health claims): _Binaural Beat vs. Isochronic Pulse_, _Haas Precedence Widener_, _Spectral Fusion (`earsplit`)_, _Wandering Ear Filter_, _Antiphasic Diffuse Drone (Mono Test)_, and _Decorrelated Pink Wash_.

### 8.4 Tab 3 — Listening Chamber & Echo Designer

- **Mode Selector**: Toggle between **Generated Presets** (`room`, `hall`, `plate`, `church`, `outdoor`) and **Modeled Chamber** (`space('model')`).
- **Interactive Chamber Schematic**: Shape picker (`box`, `cylinder`, `dome`, `corridor`), `spacesize` (`2–100 m`), `spaceratio` (`0.1–1`), `spacemat` swatch grid (`concrete` through `snow`, showing absorption brightness), and draggable static `spacesrc` (`0–1`) distance marker.
- **Acoustic Telemetry & IR Preview**:
  - Computes and displays exact dimensions ($L_x \times L_y \times L_z$), volume $V$, estimated mid-band **Eyring $T\_{60}$**, and **Schroeder frequency $f_s$** immediately via pure `acoustics.ts` helpers (`geometry`, `acousticDecays`).
  - Renders an **IR Waveform & Decay Envelope Preview** asynchronously via `AcousticRenders` / `render-worker.ts`, showing non-blocking _"Rendering chamber IR… (using fallback preset)"_ status when a new quantized key is computing.
- **Tail & Echo Controls**: `room` (`0–1`), `size` (`0–1`), `spacepre` (`0–200 ms`), `spacedamp` (`0–1`), plus orbit echo (`delay`, `delaytime`, `delayfeedback` capped at `0.95`).
- **Live Chamber Audition**: **"Audition Impulse / Clap / Note in Chamber"** buttons trigger a dry click, clap (`cp`), or sustained chord through the modeled space immediately.

### 8.5 Tab 4 — Orbit Bus Mixer

- **Active Orbit Inspector (`0..15`)**: Reads the compiled `Program` from the active composition and renders one strip per used `orbit`, summarizing assigned tracks, `space` / `model` settings, `delay*`, `cab`, `ssend` spectral mode, and `comp*` compressor parameters.
- **Conflict Highlighting**: Flags any orbit carrying an `I-DSP-ORBIT` diagnostic with an inline explanation (_"last onset wins"_) and a one-click suggestion to move a conflicting track to the next free orbit.
- **Master Safety Chain Readout**: Read-only status strip confirming **Master Compressor (−14 dB, 3:1) + TartletSafety Worklet (DC Blocker, NaN Guard, 0.98 Brickwall Limiter): Active & Non-Bypassable**.

### 8.6 Idiomatic DSL Emission & Implementation Roadmap

Every tab shares a unified studio footer implementing the Four-Action Panel Loop:

- **Minimal DSL Output**: Omits all default-valued controls (e.g., `azimuth(0)`, `distance(1)`, `ild(0)`, `spacemat('plaster')`).
- **Two Emission Formats**:
  1. **Insert Inline Chain** at cursor: `.azimuth(45).distance(2.5).itd(8)`
  2. **Insert Reusable Helper**:
     ```js
     const stoneDome = (x) => x.orbit(1).space('model').spaceshape('dome').spacesize(28).spacemat('stone').room(0.5);
     ```
- **Load Reference Sketch**: Loads a complete, valid multi-track sketch demonstrating the active tab's settings.

**Delivery Checklist (Phase 1 of [layered-strategy-architecture.md](layered-strategy-architecture.md#recommended-delivery-phases)):**

1. Add `data-panel="rendering"` markup to `apps/playground/index.html` and wire `initRenderingPanel(...)` in `apps/playground/src/main.ts` alongside `panels.ts`.
2. Implement pure DSL formatter & acoustic telemetry helpers (`apps/playground/src/rendering-dsl.ts`) with Node unit tests (`apps/playground/test/rendering.test.ts`) proving `check()` passes with zero errors for every tab and preset.
3. Wire live audition (HRTF ping, binaural tone/noise, chamber clap/note, mono fold-down toggle) through `AudioEngine` / `<tartlet-player>`.
4. Add Playwright E2E coverage verifying panel docking, advisory badge sync, chamber IR preview, and DSL insertion.

---

## Further Reading

- [Overarching Layered Strategy Architecture](layered-strategy-architecture.md)
- [Binaural & Headphone Extensions (Tiers B0–B4)](binaural.md)
- [Acoustic Rendering of Impulse Responses (Tiers A0–A2)](acoustic_rendering.md)
- [DSP Filters, Impulse Responses & Response Curves](dsp.md)
- [Synthesis, Timing & Determinism Model](model.md)
