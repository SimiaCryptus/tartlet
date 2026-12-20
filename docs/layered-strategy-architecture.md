# Music Generation as Layered Strategies: Overarching Architecture & Engineering Standards

**Status: normative architecture standard.** This document defines the overarching architectural model for Tartlet as a **three-layer strategy platform**—**Instrument Strategies**, **Choreography Strategies**, and **Rendering Strategies**—and establishes the uniform engineering, documentation, DSL, testing, and UI standards that every strategy in every layer must meet.

It complements (and does not replace) [architecture.md](architecture.md) (the low-level compiler/runtime pipeline and package dependency graph), [model.md](model.md) (exact rational time, determinism, and safety semantics), and [packages.md](packages.md) (package API reference).

---

## 1. Architectural Thesis: Music Generation as Layered Strategies

A complete piece of music solves three distinct, orthogonal musical subproblems:

1. **Choreography Strategies** (_What happens, and when?_): Organizing musical time, pitch, rhythm, polyphony, articulation, lyrics, procedural variation, and long-form song structure.
2. **Instrument Strategies** (_What makes the sound?_): Realizing abstract musical events into audible timbres via parametric synthesis, percussion models, vocal/choir phoneme synthesis, procedural textures, per-voice resonators, or calibrated WAV samples.
3. **Rendering Strategies** (_Where and how is it heard?_): Placing voices in a spatial and psychoacoustic listening field—stereo panning, HRTF headset localization, binaural/interaural effects, and simulated listening chambers, echoes, and shared orbit buses.

In Tartlet, **every strategy in all three layers is implemented into the same closed, deterministic DSL and typed Music IR** (`@tartlet/ir`), compiled into pure rational-time queries (`@tartlet/core`), and realized through a non-bypassable audio safety chain (`@tartlet/webaudio`). However, each layer solves its own musical subproblem and must present **polished documentation and a dedicated, idiomatic UI** aligned to established musical and audio-engineering terminology.

```mermaid
flowchart TB
    subgraph L2["Layer 2: Choreography Strategies (Time, Pitch & Form)"]
        C_UI["UI: Sheet Music, Piano Roll,<br/>Procedural Preview, Song Timeline"]
        C_DSL["DSL: Mini-Notation, Pattern Algebra,<br/>User Functions, abc(), Score, song()"]
    end

    subgraph L1["Layer 1: Instrument Strategies (Sound & Timbre)"]
        I_UI["UI: Multi-Mode Instrument Studio<br/>(Harmonic, Subtractive/FM, Drums, Vocals, Samples, Body)"]
        I_DSL["DSL: s(), timbre(), FM/ADSR/LFO,<br/>syl()/vowel(), sample()/samples(), body()/cavity()"]
    end

    subgraph L3["Layer 3: Rendering Strategies (Space, Binaural & Acoustics)"]
        R_UI["UI: Rendering & Space Studio<br/>(Spatial Stage, Binaural Lab, Chamber Designer, Orbit Mixer)"]
        R_DSL["DSL: pan/azimuth/elevation/distance,<br/>binaural/itd/ild/earsplit, space('model')/delay/orbit"]
    end

    subgraph Core["Shared Deterministic Runtime"]
        IR["@tartlet/check → @tartlet/ir (Typed Music IR)<br/>+ @tartlet/registry (Single Source of Truth)"]
        Query["@tartlet/core (Pure Rational Pattern Queries)<br/>→ @tartlet/schedule (Rational → Audio Seconds)"]
        Audio["@tartlet/webaudio (Voices → Per-Voice DSP → Per-Orbit Buses)<br/>→ Non-Bypassable Master Safety Chain"]
    end

    C_UI <-->|"Edit / Preview / Bake"| C_DSL
    I_UI <-->|"Design / Audition / Emit Patch"| I_DSL
    R_UI <-->|"Stage / Audition / Emit Chain"| R_DSL

    C_DSL --> IR
    I_DSL --> IR
    R_DSL --> IR

    IR --> Query
    Query --> Audio
    Audio -.->|"Live Audition & Advisories"| I_UI
    Audio -.->|"Live Playhead & Audition"| C_UI
    Audio -.->|"Live Stage/IR Audition & Advisories"| R_UI
```

### Current Maturity Matrix

| Strategy Layer              | Musical Subproblem                                                         | Engine & DSL Maturity                                                                                                               | UI Maturity                                                                                                   | Primary Gaps to Close                                                                                                                             |
| :-------------------------- | :------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Instrument Strategies**   | Sound synthesis, timbral shaping, sample playback                          | **High** (oscillators, FM, unison, drums, vocals/choir, noise/textures/foley, body/cavity IR, STFT, WAV samples & clips)            | **Partial (1 mode)** (`instrument.ts` covers only 16-harmonic periodic synth; `clips.ts` is isolated)         | Expand UI beyond 1 parametric synth mode to cover subtractive/FM, drums, vocals, textures, resonators, and unified WAV sample banks.              |
| **Choreography Strategies** | Melody, rhythm, harmony, procedural sequences, song form                   | **High** (mini-notation, pattern algebra, user functions, `song`/`tempomap`, `@tartlet/score`, `@tartlet/abc`, `@tartlet/exchange`) | **Strong for notation; missing for procedural** (`@tartlet/score-editor` Sheet Music & Piano Roll are strong) | Add live compiled preview for procedural DSL tracks, a "Freeze / Bake to Score" import workflow, and a `song()` / section timeline view.          |
| **Rendering Strategies**    | Headset spatial audio, binaural psychoacoustics, listening chambers & echo | **High** (HRTF 3D panner, binaural/ITD/ILD/phase/earsplit, deterministic geometric/modal chamber IRs, orbit delay/reverb/cab)       | **Missing** (no panel in `apps/playground`)                                                                   | Build a dedicated Rendering & Space Studio UI (Spatial Stage, Binaural Lab, Chamber/Echo Designer, Orbit Mixer) plus headphone/pulse advisory UX. |

---

## 2. Cross-Layer Engineering & Documentation Standards (The Four Pillars)

No strategy is considered complete until it satisfies all four pillars below. This checklist serves as the normative **Definition of Done** for every strategy across all three layers.

### Pillar 1: Documentation Standard

1. **Domain-Aligned Terminology**: Documentation must use standard terminology from the corresponding musical or audio discipline (e.g., _subtractive/FM/additive/modal synthesis_, _keyzone & velocity layer_, _meter, tuplet, voice leading, ternary/strophic form_, _ITD/ILD, Haas precedence zone, HRTF azimuth/elevation, Schroeder frequency, Eyring $T\_{60}$_). Avoid inventing internal jargon when established terminology exists.
2. **Mandatory Document Structure**: Every strategy family document in `docs/` must include:
   - **Status Header**: Explicitly stating which tiers/controls are implemented, which are partial, and which remain proposals, with `TS-n` references.
   - **Musical Subproblem & Theory**: Concise explanation of _why_ the strategy exists and the musical/acoustic principles behind it.
   - **Constraints & Safety Envelope**: Bounded compute, gain staging, latency, determinism, and perceptual safety limits.
   - **DSL Reference Table**: Every control/function with canonical name, aliases, type/enum set, clamped range, default, unit, and whether it accepts patterned values or constants only.
   - **Idiomatic Examples**: Copy-pasteable, valid Tartlet compositions demonstrating musical use (not just isolated syntax fragments).
   - **Perceptual & Fold-Down Notes** (where applicable): Explicit notes on mono/speaker fold-down, headphone requirements, and CPU/polyphony cost units.
3. **Strict Factual Discipline**: Documentation, registry descriptions, and system prompts describe _what a control does to the signal_, never unverified medical, therapeutic, or cognitive/brainwave-entrainment claims.
4. **Synchronization Across Surfaces**: When a strategy graduates from proposal to implemented, update:
   - `docs/language.md` (complete language reference),
   - `docs/onboarding.md` (human & AI agent quick reference),
   - `docs/model.md` and `docs/format.md` (if data model or synthesis model changes),
   - `docs/traceability.md` and `spec-issues.md` (`TS-n`),
   - The playground Docs dropdown (`apps/playground/index.html`) and Cheat Sheet.

### Pillar 2: DSL & Language Standard

1. **Single Source of Truth (`@tartlet/registry`)**: Every function, control, directive, and closed enum set is registered in `@tartlet/registry` (`ENTRIES`, `OSCILLATOR_SOUNDS`, `SPECTRAL_MODES`, `SPACE_NAMES`, etc.) with a canonical name, optional compatibility aliases, category, level (`L1`/`L2`/`L3`), determinism flag, `since`, and original description.
2. **Closed, Sandbox-Safe Language**: No `eval`, `new Function`, loops, general recursion, arbitrary user coefficient arrays, custom geometry meshes, or document-initiated network fetches. Parameters are validated numbers, closed-set enum strings, notes/pitches, or host-confined relative sample paths (`@tartlet/ir`).
3. **Exact Rational Time**: All musical timing (note durations, tuplets, swings, section boundaries, pattern subdivisions) uses `@tartlet/time` `Rational`. Seconds appear only for non-musical acoustic/DSP quantities (ADSR times, `delaytime`, `glide`, `itd`, `nudge`, `spacepre`).
4. **Orthogonal Composability**:
   - Choreography strategies produce `Pattern<ControlMap>`.
   - Instrument strategies attach timbral controls or sound bindings via method chains (e.g., `const myPatch = (x) => x.s(...).lpf(...)`) or directives (`sample()`, `samples()`).
   - Rendering strategies attach spatial, binaural, or chamber controls via method chains and `orbit(n)` routing (e.g., `const myHall = (x) => x.orbit(1).space('model')...`).
   - Any Choreography output must compose cleanly with any Instrument patch and any Rendering stage without glue hacks.
5. **Diagnostics, Recovery & Advisories**:
   - Unknown/invalid parameters emit structured diagnostics (`E-*`, `W-*`, `I-*`) with UTF-16 source ranges, safe auto-fixes where possible, and per-track fault isolation (a broken track mutes itself; healthy tracks keep playing).
   - Per-orbit conflicts emit `I-DSP-ORBIT`; unsupported combinations (e.g., `body` + `cavity`) emit `W-ARG-UNSUPPORTED`.
   - Headphone-dependent effects and steady 3–30 Hz pulsing populate `Program.advisories` (`I-EXT-HEADPHONES`, `I-EXT-PULSE`) so hosts can surface safety/listening guidance before playback.
6. **Idiomatic DSL Emission**: Every UI control surface must emit clean, minimal, human-readable Tartlet source text—omitting default-valued controls so generated patches remain concise and maintainable.

### Pillar 3: Implementation & Testing Standard

1. **Package Boundary Discipline** (enforced by `eslint.config.js` and `tsconfig.core.json`):
   - **Pure Core** (`time`, `mini`, `syntax`, `ir`, `registry`, `random`, `check`, `core`, `resources`, `score`, `abc`): Zero DOM, zero Web Audio, zero `Math.random`, zero `Date.now`/`performance.now`, prototype-free maps (`Map` / `Object.create(null)`).
   - **Host & Interchange** (`samples`, `exchange`, `worker`): Pure parsers/interpreters plus host-supplied byte fetchers; never imported by `core`.
   - **Audio & DSP** (`webaudio`): Web Audio graph construction, static `AudioWorklet` sources (`blob:` URLs), pure DSP/acoustics helpers (`dsp.ts`, `acoustics.ts`) unit-tested in Node.
   - **UI** (`score-editor`, `element`, `apps/playground`): Presentation, interaction, live audition, and DSL serialization.
2. **Determinism & Seed Forwarding**: All randomness originates from counter-based `hash64`/`draw` in `@tartlet/random`. Audio-side variation receives explicit per-event seeds drawn in core (`vseed`, `iseed`, `tseed`, `dseed`, `rseed`) or deterministic hashes of quantized parameters (for cached IRs).
3. **Explicit Budgets, Caching & Safety**:
   - Every voice declares its polyphony cost against the 64-unit voice budget.
   - Expensive precomputations (FIR kernels, body/cavity/chamber IRs) use quantized parameter keys, bounded LRU caches, rate limits, and non-blocking fallback to nearest presets.
   - Stages introducing delay (FIR, STFT) declare explicit latency compensated within a fixed cap.
   - Every audio signal terminates in the non-bypassable master safety chain (`AudioWorklet` DC blocker, NaN/Infinity guard, compressor, brickwall limiter at 0.98).
4. **Required Test Matrix** (aligned with [testing.md](testing.md)):

| Test Kind                                       | Location                                                            | What Every Strategy Must Prove                                                                                                                         |
| :---------------------------------------------- | :------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P (Parse) / X & R (Diagnostics & Rejection)** | `packages/syntax/test`, `packages/mini/test`, `packages/check/test` | Valid syntax parses; invalid enums, out-of-range constants, hostile paths, and forbidden JS constructs produce exact diagnostic IDs and safe recovery. |
| **E (Golden Events)**                           | `packages/core/test`, `packages/conformance/fixtures`               | Hand-written rational-time expectations (never copy-pasted from runtime output) verifying event onset, duration, and `ControlMap` values.              |
| **L (Algebraic Laws)**                          | `packages/core/test/laws.test.ts`                                   | `fast-check` property tests verifying purity, span-splitting, and containment for all Choreography constructs.                                         |
| **D (Determinism & Edit Stability)**            | `packages/conformance/test`                                         | Same seed → identical events; different seed → distinct draws; appending a downstream method or editing another track never perturbs earlier draws.    |
| **Z-10 (Codec & Untrusted Input)**              | `packages/ir/test`, `packages/samples/test`, `packages/score/test`  | Round-trip JSON serialization and strict rejection of malformed/hostile IR, WAV, manifest, or Score payloads.                                          |
| **Pure DSP & Acoustics Unit Tests**             | `packages/webaudio/test`                                            | Energy normalization, filter/curve bounds, ILD clamping, acoustic $T_{60}$/mode/ray determinism, cache eviction, and latency reporting in Node.        |
| **UI & E2E Tests**                              | `apps/playground/test`, `packages/score-editor/test`, `e2e/`        | DSL serialization round-trips, mode switching, live audition wiring, advisory banners, and Playwright end-to-end flows.                                |

### Pillar 4: User Interface Standard

1. **Strategy-Mode Parity**: Every major strategy family implemented in the engine must be accessible in the playground UI—no single mode should monopolize a layer while peer engine capabilities remain code-only.
2. **The Four-Action Panel Loop**: Every strategy UI panel in `apps/playground` must support:
   - **Configure / Author**: Tactile, domain-appropriate controls using musical/acoustic units (Hz, cents, ms, dB, meters, note names, rational beats).
   - **Live Audition**: Instant sound preview routed through `AudioEngine` / `<tartlet-player>` (respecting the master safety chain and current sample library) without overwriting the user's active composition.
   - **Inspect / Sync**: Read or preview relevant state from the active composition (e.g., compiled events, loaded samples, active advisories, or orbit assignments).
   - **Emit / Insert DSL**: Generate clean, idiomatic Tartlet DSL (`const` patch, directive, score block, or orbit chain) and insert it into the code editor or load a playable reference sketch.
3. **Workspace & Accessibility Integration**: Panels register with `apps/playground/src/panels.ts` (`data-panel`, dockable/floatable/collapsible, mobile bottom-tab compatible), consume theme tokens (`tokens.css`), provide keyboard accessibility and tooltips, and surface `Program.advisories` prominently when applicable.
4. **Non-Blocking Feedback**: Long-running host operations (decoding WAV banks, rendering modeled acoustic chamber IRs) must never freeze playback or UI; show progress/fallback status clearly.

---

## 3. Layer 1: Instrument Strategies

> Dedicated layer specification: **[Instrument Strategies](instrument-strategies.md)**

**Musical Subproblem:** Transforming abstract note, percussion, vocal, or control events into rich, expressive, controllable sound sources and timbres.

### 3.1 Taxonomy of Implemented & Planned Instrument Strategies

Tartlet's runtime already implements six distinct instrument strategy families, with a seventh planned:

| Strategy Family                                         | Engine & Package Surface                                                                                                | Key DSL Controls / Directives                                                                                                                                                                                                             | Current UI Status                                                                                        |
| :------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| **1. Harmonic / Periodic Wavetable Synth**              | `@tartlet/webaudio` (`TIMBRES`, `partialTable`, `formatTimbreWave`)                                                     | `s('sine')`, `timbre(...)`, `attack/decay/sustain/release`, `lpf/lpq`, `fm/fmh`, `unison/detune`, `shape`                                                                                                                                 | **Implemented** (`apps/playground/src/instrument.ts` — the sole current mode)                            |
| **2. Subtractive, FM & Noise Synth**                    | `@tartlet/webaudio` (`engine.ts`, `dsp.ts`), `@tartlet/resources`                                                       | `sine`, `triangle`, `sawtooth`, `square`, `pw`, `white`/`pink`/`brown`, `lpenv`/`lpattack`..`lprelease`, `penv`/`pdecay`, `vib`/`vibdepth`, `trem`/`tremdepth`, `glide`/`mono`, `hpf`, EQ/shelf/peak/notch/tilt, `drive`/`curve`, `crush` | **Missing** (only a subset exposed inside Harmonic mode)                                                 |
| **3. Synthesized Drum & Percussion Kit**                | `@tartlet/resources` (`DRUMS`), `@tartlet/webaudio`                                                                     | `bd`, `sd`, `hh`, `oh`, `cp`, `rim`, `lt`, `mt`, `ht`, `cr`, `rd`, `speed`, `penv`/`pdecay`, `mono` (choke groups), `shape`/`crush`                                                                                                       | **Missing**                                                                                              |
| **4. Vocal & Choir Phoneme Synthesis**                  | `@tartlet/registry` (`parseSyllable`, `VOWELS`, `VOICE_TYPES`), `@tartlet/webaudio`                                     | `voice`, `choir`, `vowel`, `syl`, `voicetype`, `formant`, `vglide`, `ring` (`vseed`)                                                                                                                                                      | **Missing**                                                                                              |
| **5. Procedural Textures, Ambience, Foley & Creatures** | `@tartlet/resources` (`AMBIENCES`, `FOLEY`, `CREATURES`, `TEXTURE_SOUNDS`), `@tartlet/webaudio`                         | Named texture/ambience/foley/creature sounds, `grain`, `tilt` (`tseed`)                                                                                                                                                                   | **Missing**                                                                                              |
| **6. Per-Voice Resonators & Spectral Shaping**          | `@tartlet/webaudio` (`acoustics.ts`, `spectral-worklet.ts`, `gate-worklet.ts`)                                          | `body`, `cavity`/`cavsize`/`cavratio`/`material`/`cavhole`/`cavsrc`/`cavmic`/`cavmix`, `spectral`, `fshift`, `ringmod`/`ringmix`, `gate` (`dseed`)                                                                                        | **Missing**                                                                                              |
| **7. WAV Samples & Multisample Banks**                  | `@tartlet/samples` (`parseWav`, `normalize`, `parseManifest`, `planImpulse`, `planNote`, `loadSamples`), `@tartlet/cli` | `sample(name, path)`, `samples(path)`, `importClip(name, url, root?)`, `name:i` variants, `speed`, `rseed` round-robin                                                                                                                    | **Fragmented** (`apps/playground/src/clips.ts` handles URL clips only; no bank/keyzone/manifest browser) |
| **8. Physical & Modal Models** _(Planned)_              | Proposed Tier 2 (`instruments.md`)                                                                                      | `pluck`, `marimba`, `bell`, `flute`, `piano`, etc. via static worklets                                                                                                                                                                    | **Planned**                                                                                              |

### 3.2 Engineering Standards for Instrument Strategies

#### Documentation

- Consolidate the conceptual overview under a single **Instrument Strategies Guide** that cross-links the deep-dive references ([instruments.md](instruments.md), [vocals.md](vocals.md), [noise.md](noise.md), [samples.md](samples.md), and the per-voice sections of [dsp.md](dsp.md) and [acoustic_rendering.md](acoustic_rendering.md)).
- Document every sound family with: **excitation source**, **shaping/resonance stages**, **pitched vs. unpitched status** (affecting `E-CAP-PITCHED`), **polyphony cost units**, and **recommended DSL patch idioms**.
- For WAV samples, document the sample standard (peak normalization target, silence trimming, PCM 16/24-bit & float32, pitch calibration, content-hash pinning, and license/consent metadata).

#### DSL & Language

- **Uniform Patch Convention**: Reusable instrument definitions are expressed as unary pattern transforms:
  ```js
  const warmKeys = (x) => x.s('triangle').fm(1.2).fmh(2).lpf(1400).attack(0.01).release(0.35);
  lead: note('c4 e4 g4').warmKeys();
  ```
- **Sound-Name Binding**: Kit sounds, vocal instruments, textures, and sample banks are selected through `s("<name>")` (or `s("<name>:<take>")`) so Choreography layers remain decoupled from synthesis implementation details.
- **Directive Safety**: `sample()` and `samples()` paths obey the closed relative path grammar (`@tartlet/ir`) and never allow `..` escapes, absolute paths, or arbitrary URL schemes in core.
- **Fixed Per-Voice Signal Order**: Per-voice DSP stages follow the fixed canonical order in [dsp.md](dsp.md#where-new-stages-sit) (source → LPF/HPF → EQ/shift → drive/shape/crush → vowel/formant → body/cavity IR → spectral → tremolo) so patches are predictable and comparable.

#### Implementation & Tests

- All pure waveform tables, formant tables, noise generators, WAV parsers, and sample interpreters live in DOM-free modules (`dsp.ts`, `@tartlet/samples`) with full Node unit tests.
- Every new synthesis strategy must include:
  - **Voice-cost accounting test** verifying polyphony cap and oldest-voice stealing (`realtime-voice.test.ts`).
  - **Fallback & capability test** verifying `SoundCatalog` resolution (`ok` / `fallback` / `missing`) and `E-CAP-PITCHED` enforcement.
  - **Determinism test** confirming per-event seeds (`vseed`, `tseed`, `dseed`, `rseed`) produce repeatable output.
  - **Hostile-input test** for WAV/manifest ingestion (`packages/samples/test`).
  - **Patch emission test** (`apps/playground/test/instrument.test.ts`) proving that every UI mode emits valid Tartlet DSL that passes `check()` with zero errors.

#### User Interface: Multi-Mode Instrument Studio

Evolve `apps/playground/src/instrument.ts` from a single parametric waveform designer into a **Multi-Mode Instrument Studio** with a mode selector bar and shared audition/library/emit footer:

1. **Harmonic / Wavetable Mode** _(existing)_: 16-harmonic bar editor, freehand cycle drawing, multi-step waveform pattern (`cycle`/`alternate`), ADSR, FM, unison.
2. **Subtractive / FM / Noise Mode**: Oscillator & noise source picker (`sine`, `triangle`, `sawtooth`, `square` + `pw`, `white`/`pink`/`brown`), filter envelope (`lpenv`, `lpattack`..`lprelease`), pitch envelope (`penv`/`pdecay`), LFOs (`vib`/`trem`), `mono`/`glide`, and tone/drive controls.
3. **Drum & Percussion Mode**: Pad grid for `DRUMS` kit + pitch/decay/choke (`mono`) + distortion/crush shaping, with one-click kit audition.
4. **Vocal & Choir Mode**: `voice`/`choir` selector, `voicetype` (`bass`..`child`), interactive vowel/syllable (`syl`) test strip, `formant` throat-size slider, `ring`, `vglide`, and vibrato controls.
5. **Sample & Bank Mode** _(unifying `clips.ts`)_: Browse loaded sample banks and URL clips, inspect waveform & calibration metadata (`sourceSampleRate → sampleRate`, detected Hz, root note, retune cents), view keyzones/velocity layers/takes (`planNote` / `planImpulse`), audition pitched arpeggios or impulse hits, and emit `sample(...)` / `samples(...)` / `importClip(...)` directives.
6. **Resonator & Spectral FX Tab** _(optional post-source strip shared across modes)_: Attach per-voice `body` presets, modeled `cavity` (`box`/`cylinder`/`sphere`/`tube` + `material` + `cavhole`), `fshift`/`ringmod`, or `spectral` STFT modes.
7. **Shared Studio Footer**: Live audition keyboard/trigger pads, estimated polyphony cost badge, Save to Custom Instrument Library (immediately selectable inside `@tartlet/score-editor`), **Insert Patch**, and **Load Reference Sketch**.

---

## 4. Layer 2: Choreography Strategies

> Dedicated layer specification: **[Choreography Strategies](choreography-strategies.md)**

**Musical Subproblem:** Composing, transforming, and structuring musical events across rational time—from explicit bar-by-bar notation to algorithmic pattern algebra and multi-section song arrangements.

### 4.1 Taxonomy of Choreography Strategies

| Strategy Family                             | Engine & Package Surface                                                                                                 | Key DSL / Representation                                                                                                                                    | Current UI Status                                                                                    |
| :------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| **1. Explicit Notation & Score**            | `@tartlet/score` (`ScoreDocument`, commands, lowering), `@tartlet/abc` (`abc(...)`), `@tartlet/exchange` (MIDI/MusicXML) | `abc(...)`, canonical Score JSON, MIDI/MusicXML import                                                                                                      | **Strong** (`@tartlet/score-editor`: VexFlow SVG Sheet Music + Piano Roll, live audition, undo/redo) |
| **2. Pattern Algebra & Mini-Notation**      | `@tartlet/mini`, `@tartlet/syntax`, `@tartlet/core`                                                                      | `"bd*2 [~ bd] sd ~"`, `<...>`, `(k,n,r)`, `fast`/`slow`/`rev`/`every`/`off`/`jux`/`ply`/`euclid`/`struct`/`mask`/`scale`/`transpose`                        | **Code-only** (no visual event preview)                                                              |
| **3. Procedural & Functional Construction** | `@tartlet/check` (inline expansion), `@tartlet/core`, `@tartlet/random`                                                  | User functions (`const groove = (k) => ...`), `.apply(...)`, user methods, seeded `?` / `                                                                   | `/`degradeBy`/`chooseCycle`, continuous signals, live `param(...)`                                   | **Code-only** (no preview, no seed exploration, no bake-to-score) |
| **4. Long-Form Song & Tempo Choreography**  | `@tartlet/check` (checker-level lowering to `form` & `silence`), `@tartlet/time`                                         | `song(...)`, `.sections(...)`, `.exceptSections(...)`, `bysec(...)`, `env(..., 'section'\|'song')`, `.atStart()`, `.atEnd()`, `.variant()`, `tempomap(...)` | **Code-only** (no arrangement timeline)                                                              |

### 4.2 Engineering Standards for Choreography Strategies

#### Documentation

- Maintain a unified **Choreography Strategies Guide** connecting the multi-expression score architecture ([score_editor_and_expressions.md](score_editor_and_expressions.md)), pattern language ([language.md](language.md)), user functions & stdlib ([language_extensions.md](language_extensions.md)), and long-form composition ([compotitions.md](compotitions.md), [symphonic.md](symphonic.md)).
- Clearly explain the **dual representation model**:
  - _Symbolic / Explicit Scores_ preserve notational intent (spelled pitches `F#4` vs `Gb4`, ties across barlines, time/key signatures, articulations, lyrics) for engraving and direct manipulation.
  - _Procedural / Pattern Expressions_ preserve generative intent (concise rules, Euclidean/stochastic variation, functional transforms, section-relative form) for live-coding, algorithmic composition, and LLM authoring.
- Document exact structure rules (`fmap`, `appLeft`, `appRight`, `bindWindow`) and rational-time invariants so composers and tool authors understand how rhythms combine.

#### DSL & Language

- **Universal Pattern Interoperability**: Every Choreography strategy compiles to `Pattern<ControlMap>` in `@tartlet/core`. A melody written in Sheet Music (`abc(...)` or `ScoreNode`) can be transformed with `.every(4, rev)`, `.sections('chorus')`, or `.variant(x => x.add(12))` identically to a mini-notation pattern.
- **Structural Termination**: User-defined choreography builders (`const riff = (root) => ...`) are lowered by bounded inline expansion (`maxExpandedNodes`) with declare-before-use ordering, guaranteeing termination without runtime loop detection.
- **Section-Local Time**: `song(...)` and `.sections(...)` restart each section at local cycle `0`, keeping parts decoupled from absolute bar numbers when arrangement lengths change.
- **Lossless vs. Lossy Boundary**: Explicitly specify which transforms are lossless (e.g., `ScoreDocument ↔ Score JSON ↔ ABC`) and which are one-way projections (e.g., baking a procedural pattern into a `ScoreDocument` for a finite span and seed).

#### Implementation & Tests

- **Query Locality**: Compiled scores and `form`/`song` timelines must support $O(\log N)$ span lookup without scanning from cycle `0`.
- **Algebraic Law Compliance**: Every new combinator or choreography construct must be added to `packages/core/test/laws.test.ts` (`SOURCES` or `BUILT`) and pass `fast-check` purity, span-splitting, and containment tests.
- **Procedural-to-Score Bake Tests** _(required when implementing procedural import)_:
  - Deterministic realization for `(source, trackId, span, seed)`.
  - Exact rational preservation (no float rounding drift when converting `Event<ControlMap>` into `NoteItem` onsets/durations and ties across measure boundaries).
  - Diatonic enharmonic spelling guided by target `KeySignature`.
  - Voice separation for polyphonic overlaps and rhythm quantization reporting when sub-grid micro-events are snapped.

#### User Interface: Bridging Notation and Procedural Choreography

Keep `@tartlet/score-editor` (Sheet Music + Piano Roll) as the flagship notation editor, and extend the Choreography UI with three tightly integrated capabilities:

1. **Live Procedural Preview (Read-Only Compiled View)**:
   - Allow any track in the active DSL program to be previewed visually by querying `@tartlet/worker` over a selectable cycle window (e.g., cycles `0..4`, or the current `song` section) and rendering the resulting `Event<ControlMap>[]` in a **Piano Roll / Event Grid** or **Auto-Engraved Staff Preview**.
   - Display provenance highlights (hovering/clicking a rendered note highlights the generating source range in the code editor) and a live playhead synced to `<tartlet-player>`.
   - Provide a **Seed / Param Scrubber** so composers can audition stochastic variations (`?`, `|`, `degradeBy`) and live `param(...)` values visually before committing.
2. **Import / Bake Procedural Sequence into Score ("Freeze to Score")**:
   - Provide an explicit **"Import Track to Score Editor"** action that takes a selected DSL track (or a user-defined constructor call like `arpeggio(3)`), a cycle range `[start, end)`, a seed, a target time/key signature, and an optional quantization grid, and materializes the compiled `Event<ControlMap>[]` into an editable `ScoreDocument`.
   - **Clear Provenance Semantics**: Baking is a one-way snapshot from procedural rule → explicit notes. The UI must label imported tracks clearly and optionally preserve the originating DSL expression as a comment/metadata recipe so users can re-bake or compare later, then freely edit ties, articulations, dynamics, and lyrics in the Sheet Music UI.
3. **Song & Section Arrangement Timeline**:
   - When a document declares `song(...)` or `tempomap(...)`, display a compact horizontal **Arrangement Strip** showing named sections (`intro`, `verse`, `chorus`, `chorus'`, `outro`), cycle lengths, tempo curve, per-track `.sections(...)` activity bars, and click-to-seek/loop-section controls.

---

## 5. Layer 3: Rendering Strategies

> Dedicated layer specification: **[Rendering Strategies](rendering-strategies.md)**

**Musical Subproblem:** Sculpting the acoustic and psychoacoustic presentation of the mix—3D headset localization, binaural/interaural perception experiments, and simulated physical listening chambers and echo buses.

### 5.1 Taxonomy of Rendering Strategies

| Strategy Family                                     | Engine & Package Surface                                                                 | Key DSL Controls                                                                                                                                                                                      | Current UI Status |
| :-------------------------------------------------- | :--------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------- |
| **1. Stereo & Headset 3D Spatial Audio**            | `@tartlet/webaudio` (`engine.ts` equal-power panner & HRTF `PannerNode`)                 | `pan`, `azimuth`, `elevation`, `distance`                                                                                                                                                             | **Missing**       |
| **2. Binaural Experiments & Psychoacoustic Tricks** | `@tartlet/webaudio` (`engine.ts`, `dsp.ts`), `@tartlet/check` (`Program.advisories`)     | `binaural` (Hz beat), `earsh` (cents), `itd` (ms), `ild` (dB), `iphase` (°), `earswap`, `lcutoff`/`rcutoff`, `lhcutoff`/`rhcutoff`, `icorr`, `earsplit` (`harmonics`/`bands`) + `splitfreq` (`iseed`) | **Missing**       |
| **3. Listening Chamber & Acoustic Space Rendering** | `@tartlet/webaudio` (`acoustics.ts`, `renders.ts`, `render-host.ts`, `render-worker.ts`) | `space` (presets + `'model'`), `spaceshape` (`box`/`cylinder`/`dome`/`corridor`), `spacesize`, `spaceratio`, `spacemat`, `spacesrc`, `room`, `size`, `spacepre`, `spacedamp`                          | **Missing**       |
| **4. Shared Orbit Buses & Echo / Safety Chain**     | `@tartlet/webaudio` (`engine.ts`, `safety-worklet.ts`)                                   | `orbit`, `delay`/`delaytime`/`delayfeedback`, `cab`, orbit `spectral`, orbit `compressor`; non-bypassable master safety chain                                                                         | **Missing**       |

### 5.2 Engineering Standards for Rendering Strategies

#### Documentation

- Maintain a unified **Rendering & Acoustics Reference** synthesizing [binaural.md](binaural.md), [acoustic_rendering.md](acoustic_rendering.md), the bus/orbit sections of [dsp.md](dsp.md), and [model.md](model.md) §5.
- Ground every control in clear acoustic and psychoacoustic definitions:
  - **Spatialization**: azimuth/elevation coordinate convention, HRTF distance attenuation, and dry/wet shift.
  - **Binaural & Interaural Regions**: explicitly document perceptual regimes—e.g., `itd` `< 0.7 ms` (lateralization), `1–30 ms` (Haas/precedence widening), `> 30 ms` (distinct echo); `iphase` antiphasic cancellation in mono; `ild` ±12 dB comfort cap; `earsplit` spectral fusion.
  - **Acoustic Chambers**: image-source early reflections, ray-traced 8-band diffuse tail, low-frequency standing-wave modes below the Schroeder frequency $f_s \approx 2000\sqrt{T_{60}/V}$, and Eyring decay $T_{60}$.
- Document **mono/speaker fold-down behavior** and **headphone requirements** for every binaural/spatial control, and enforce the strict **no-health-claims** rule.

#### DSL & Language

- **Per-Voice vs. Per-Orbit Separation**:
  - Per-voice spatial and ear-stage controls (`pan`, `azimuth`, `elevation`, `distance`, `binaural`, `itd`, `ild`, `iphase`, `earsh`, `earswap`, `lcutoff`/`rcutoff`, `icorr`, `earsplit`) attach to individual events and may be patterned per onset.
  - Shared acoustic environment controls (`space`, `spaceshape`, `spacesize`, `spaceratio`, `spacemat`, `spacesrc`, `room`, `size`, `spacepre`, `spacedamp`, `delay*`, `cab`) operate per `orbit`. Disagreement between tracks on the same `orbit` emits `I-DSP-ORBIT`.
- **Static Geometry & Materials**: Chamber geometry (`spaceshape`) and absorption/scattering materials (`spacemat`) come from closed static sets; `spacesrc` is constant-only so patterned controls cannot trigger unbounded ray-trace renders.
- **Reusable Stage Helpers**: Encourage idiomatic `const` stage helpers in DSL output:
  ```js
  const stoneHall = (x) => x.orbit(1).space('model').spaceshape('box').spacesize(24).spacemat('stone').room(0.45);
  ```
- **Static Advisories**: The checker computes `Program.advisories` (`headphones`, `pulse`) deterministically so hosts can display headphone indicators and photosensitive/pulse warnings without executing audio.

#### Implementation & Tests

- **Deterministic Offline/Worker IR Synthesis**: All chamber IRs are rendered deterministically in `acoustics.ts` / `render-worker.ts` using fixed ray/reflection/mode caps, quantized cache keys, bounded LRU eviction (8 per-orbit, 32 per-voice), and non-blocking fallback to nearest preset while rendering.
- **Gain & Resonance Safety**: Every rendered IR is DC-removed, trimmed at −60 dB or length cap (10 s per orbit, 100 ms per voice), and normalized to unit energy; low-absorption materials (`metal`, `glass`) floor low-band $\alpha$ and cap per-mode energy. Feedback delay is clamped below `0.95`.
- **Test Requirements**:
  - `packages/webaudio/test/acoustics.test.ts`: Determinism across repeated renders, unit-energy normalization, length/mode caps, material absorption monotonicity (e.g., `carpet` decays faster than `stone`), and LRU cache behavior.
  - `packages/webaudio/test/dsp.test.ts`: ILD/ITD clamping, per-ear filter stability, `earsplit` band crossover, and safety worklet NaN/ceiling enforcement.
  - `packages/check/test`: `I-DSP-ORBIT` conflict detection, constant-only enforcement on `spacesrc`, and `Program.advisories` accuracy for headphones and pulse rates.
  - `apps/playground/test`: Rendering Studio DSL emission tests verifying valid `check()` output for Spatial, Binaural, and Chamber presets.

#### User Interface: Rendering & Space Studio _(New Panel)_

Add a dedicated dockable panel (`data-panel="rendering"`, title **"Space & Audio"** or **"Rendering"**) in `apps/playground` structured into four focused tabs plus a persistent advisory header:

1. **Advisory & Monitoring Bar (Persistent Header)**:
   - Displays live badges from `Program.advisories` (**Headphones Recommended**, **Pulse Rate Advisory**) and a **Monitor Mode** toggle (`Stereo / Headphones` vs. `Mono Fold-Down Check`) so composers can immediately hear how binaural/antiphasic tricks behave on speakers.
2. **Headset Spatial Stage Tab**:
   - Interactive top-down 2D polar stage (azimuth `−180°..+180°`, radius `distance`) paired with an elevation arc (`−90°..+90°`) and stereo `pan` fallback.
   - Dragging a source puck updates controls and auditions a test impulse/tone through HRTF in real time.
3. **Binaural & Psychoacoustics Lab Tab**:
   - Dual-channel (Left / Right ear) schematic displaying:
     - Pitch & Beat: `binaural` (Hz) and `earsh` (cents) with live beat-rate readout.
     - Time & Level: `itd` slider (`−40..+40 ms`) visually segmented into **Localization (< 0.7 ms)**, **Haas Widening (1–30 ms)**, and **Echo (> 30 ms)** zones; `ild` (`−12..+12 dB`); `iphase` (`0–180°`); `earswap`.
     - Spectral & Noise: `lcutoff`/`rcutoff`, `lhcutoff`/`rhcutoff`, `icorr` (correlation meter), and `earsplit` (`none` / `harmonics` / `bands` + `splitfreq`).
   - Built-in **Psychoacoustic Experiment Presets** (e.g., _Binaural Beat Pad_, _Haas Widener_, _Spectral Fusion Harmonics_, _Wandering Ear Filter_, _Antiphasic Diffuse Drone_) with one-click audition and DSL insertion.
4. **Listening Chamber & Echo Designer Tab**:
   - Interactive room schematic for `space('model')`: select `spaceshape` (`box`, `cylinder`, `dome`, `corridor`), `spacesize` (2–100 m), `spaceratio`, `spacemat` (`concrete`, `stone`, `brick`, `plaster`, `wood`, `glass`, `carpet`, `curtain`, `snow`), and `spacesrc` position.
   - Displays computed acoustic telemetry (room dimensions, estimated Eyring $T_{60}$, Schroeder frequency $f_s$) and a rendered **IR Decay Envelope / Waveform Preview** alongside `room`, `size`, `spacepre`, `spacedamp`, and `delay` (`delaytime`, `delayfeedback`) echo controls.
   - Includes an **"Audition Impulse / Clap / Note in Chamber"** button so users hear the room immediately without modifying their track.
5. **Orbit Bus Mixer Tab**:
   - Summarizes active `orbit` buses (`0`, `1`, `2`, …) detected in the current program, showing each orbit's chamber/reverb, delay, cabinet, and spectral settings, flagging any `I-DSP-ORBIT` mismatches, and displaying a read-only master safety chain status indicator (Compressor + 0.98 Brickwall Limiter active).
6. **DSL Emission**: Every tab emits either an inline chain (`.azimuth(45).distance(3)...`) or a reusable `const <stageName> = (x) => ...` helper into the code editor.

---

## 6. Cross-Layer Composition Example

When all three layers follow these standards, a single Tartlet document separates concerns cleanly while remaining 100% deterministic, sandbox-safe, and editable by both humans and UI studios:

```js
setcpm(96 / 4);
song('intro@4 verse@8 chorus@8 outro@4', 'once');

// --- Layer 1: Instrument Strategies (emitted by Instrument Studio) ---
const glassLead = (x) => x.s('sine').timbre('h1 h3:.45 h5:.2').fm(0.8).fmh(2).attack(0.01).release(0.45).lpf(3200);
const choirPad = (x) => x.s('choir').voicetype('alto').vowel('<ah oo>').attack(0.3).release(0.9).gain(0.28);

// --- Layer 3: Rendering Strategies (emitted by Rendering & Space Studio) ---
const stoneHall = (x) => x.orbit(1).space('model').spaceshape('box').spacesize(22).spacemat('stone').room(0.45);
const wideHeadset = (x) => x.azimuth('<-35 35>').distance(2.5).itd(8).earsplit('harmonics');

// --- Layer 2: Choreography Strategies (Score / ABC + Procedural Patterns) ---
const melody = abc('K:Dm\nL:1/8\n| D2 F A d2 c A | G2 F E D4 |');
const pulse = s('bd*2 [~ bd] sd ~, hh*8').every(4, (x) => x.ply(2));

// --- Composition Assembly ---
drums: pulse.exceptSections('intro outro').gain(0.75);
lead: melody.glassLead().wideHeadset().stoneHall().sections('verse chorus');
pad: note('<[d3,f3,a3] [c3,e3,g3]>').choirPad().stoneHall().sections('intro chorus outro');
```

Notice how:

- Changing `glassLead` in the Instrument Studio never alters the melody's rational timing or the hall's acoustics.
- Baking or editing `melody` in the Sheet Music Editor never breaks the synth patch or spatial stage.
- Switching `stoneHall` from `stone` to `wood` in the Chamber Designer never perturbs pattern seeds or instrument patches.

---

## 7. Governance & Prioritized Implementation Roadmap

### Strategy Readiness Gate

Before marking any strategy or UI mode complete:

1. **Spec & Registry**: `TS-n` recorded in `spec-issues.md` (and ADR if invariants/IR version change); `@tartlet/registry` updated.
2. **Docs**: Strategy doc updated with status header, parameter table, theory, safety/fold-down notes, and links from `docs/language.md` and `docs/onboarding.md`.
3. **Implementation & Tests**: Pure core/DSP split preserved (`pnpm check` passes); required `P`/`E`/`L`/`D`/`Z-10`/DSP/UI tests added and passing.
4. **UI**: Accessible from `apps/playground`, supports live audition and idiomatic DSL emission, and covered by unit + Playwright E2E tests.

### Recommended Delivery Phases

1. **Phase 1 — Close the Rendering UI Gap (Highest Priority)**
   - Build the `Rendering & Space Studio` panel (`apps/playground/src/rendering.ts` + `index.html`) covering Spatial Stage, Binaural Lab, Listening Chamber/Echo Designer, Orbit Mixer, and `Program.advisories` banner.
   - Add unit tests for DSL emission and Playwright E2E coverage.
2. **Phase 2 — Expand Instrument Studio Beyond 1 Parametric Mode**
   - Refactor `apps/playground/src/instrument.ts` into a tabbed Multi-Mode Instrument Studio (Harmonic, Subtractive/FM/Noise, Drums, Vocals/Choir, Unified Samples/Clips, and Per-Voice Resonator/Spectral strip).
   - Integrate `@tartlet/samples` manifest/keyzone inspection alongside `clips.ts` URL calibration.
3. **Phase 3 — Bridge Procedural & Notation Choreography in UI**
   - Add **Live Procedural Preview** (compiled `Pattern<ControlMap>` → read-only Piano Roll/Staff with provenance hover and seed scrubber).
   - Implement deterministic **Freeze / Bake Procedural Track to Score** (`Event<ControlMap>[] → ScoreDocument`) with quantization, key-signature spelling, and rational-time tests.
   - Add a **Song & Section Arrangement Timeline** for `song(...)` and `tempomap(...)`.
4. **Phase 4 — Documentation Consolidation & Parity Audit**
   - Align `docs/README.md`, `docs/language.md`, and `docs/onboarding.md` around the three-layer strategy taxonomy so humans and AI agents navigate Instrument, Choreography, and Rendering capabilities with identical terminology.
