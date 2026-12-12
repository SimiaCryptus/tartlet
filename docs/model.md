# Tartlet — Synthesis, Timing & Determinism Model

This document describes the conceptual model behind Tartlet: its musical time representation, pure pattern semantics, deterministic randomness, fault isolation, and audio/DSP rendering pipeline. It is intentionally independent of UI layout and source-code organization (see [architecture.md](architecture.md) for package structure and implementation details).

---

## 1. Domain Model & Entities

A Tartlet composition is a **declarative music program** describing one or more concurrent tracks over an infinite, continuous timeline of musical **cycles**.

```mermaid
flowchart LR
    Src["Source Text<br/>(Closed DSL + Mini-Notation)"] --> Parse["Syntax & Mini AST<br/>(Offsets only, no time)"]
    Parse --> Check["Static Checker<br/>(Closed names, ranges, limits)"]
    Check --> IR["Typed Music IR<br/>(Pure serializable data)"]
    IR --> Compile["Pattern Compiler<br/>(Pure query functions)"]
    Compile --> Sched["Lookahead Scheduler<br/>(Rational → Audio seconds)"]
    Sched --> Engine["Web Audio & DSP Engine<br/>(Synth, Acoustics, Safety Chain)"]
```

Core domain entities:

- **Cycle (`Rational`)**: Exact rational musical time $t = n / d$ with $d > 0$ and $\gcd(|n|, d) = 1$. One cycle is the fundamental rhythmic period (analogous to a bar). Tempo (`cpm`, cycles per minute) maps cycles to wall-clock seconds only at the scheduler boundary.
- **TimeSpan**: A half-open interval $[b, e)$ of rational cycles where $b \le e$.
- **ControlMap**: An immutable key-value map of sound parameters (pitch/note, sound name, gain, filter cutoffs, envelope times, spatial/reverb sends, DSP preset names, vocal phonemes, etc.).
- **Event**: A scheduled musical occurrence carrying:
  - `whole`: the full logical `TimeSpan` of the event, or `null` for continuous control signals.
  - `part`: the active fragment clipped to the queried span (`part ⊆ whole` when `whole ≠ null`). An event triggers an **onset** if and only if `part.begin = whole.begin`.
  - `value`: the event's `ControlMap`.
  - `provenance`: optional source-range trace linking the event back to the exact mini-notation atom that generated it.
- **Pattern**: A pure function `QueryState → Event[]` mapping a queried `TimeSpan`, seed, live parameter map, and execution budget to the events overlapping that span.
- **Track (Output)**: An independent named or anonymous top-level pattern (`$:` or `name:`). Tracks are checked, budgeted, and muted independently.

---

## 2. Exact Rational Time & Pattern Laws

Floating-point accumulation causes subtle drift across polymeters, tuplets (e.g., `1/3`, `1/7`), and long-running loops. Tartlet keeps all musical time in **exact normalized rationals** throughout parsing, lowering, and pattern querying.

Every pattern combinator obeys four algebraic invariants:

1. **Purity**: Querying the same pattern with the same `(span, seed, controls)` always yields identical events with zero side effects.
2. **Span-Splitting**: For any $a \le m \le c$,
   $$\operatorname{query}([a, c)) \equiv \operatorname{merge}\bigl(\operatorname{query}([a, m)),\ \operatorname{query}([m, c))\bigr)$$
   This guarantees that scheduler lookahead window size never changes what music is played.
3. **Containment**: Every returned event satisfies `part ⊆ span`, and when `whole ≠ null`, `part ⊆ whole`.
4. **Rational-to-Float Boundary**: Conversion from rational cycles to floating-point audio seconds happens **once**, inside the lookahead scheduler, using the active tempo map.

---

## 3. Determinism & Seed Derivation

Tartlet bans wall-clock time (`Date.now`, `performance.now`) and ambient randomness (`Math.random`) in its core evaluation model. All stochastic choices (random selection `|`, degrade `?`, jitter, spectral phase randomization, acoustic ray directions) derive deterministically from a **hierarchical seed path**:

```text
rootSeed = hash(documentId, blobIndex, userSeed)
eventSeed = derive(rootSeed, trackId, nodeId, callSiteHash, cycleIndex)
```

Key properties:

- **Reproducibility**: Given the same source text, `(documentId, blobIndex, userSeed)`, and sample bytes, event streams are bit-for-bit identical across runs.
- **Edit Stability**: Appending a new transform or editing one track does not perturb random draws in unrelated tracks or earlier nodes in the chain.
- **Audio-Side Seed Forwarding**: When an audio-side DSP stage needs randomness (e.g., procedural noise textures, spectral phase scatter, or acoustic ray tracing), core draws a deterministic per-event or per-render seed (`nseed`, `vseed`, `dseed`) and passes it as data.

---

## 4. Execution Semantics, Budgets & Fault Isolation

Because Tartlet runs untrusted or model-generated compositions inside documents:

- **Closed Expression Language**: There is no `eval`, `Function`, loops, prototype traversal, or general recursion. User-defined helper functions (`const f = (x) => ...`) must be declared before use and are lowered by bounded inline expansion — termination is guaranteed structurally.
- **Bounded Resource Budgets**:
  - **Static limits** cap source length, AST depth, IR node count, and expansion factor during checking.
  - **Per-query step & event budgets** bound runtime work inside every combinator. Exceeding the budget raises a structured `E-LIMIT-DENSITY` diagnostic and mutes only the offending track.
- **Per-Track Graceful Degradation**: Each track is checked and compiled independently. A syntax, type, or density fault mutes that track and emits structured diagnostics (with source spans and compact repair hints) while all healthy tracks continue playing uninterrupted.
- **Live Parameters**: Compositions can bind reactive variables via `param(name, default, min?, max?)`. Host updates supply a read-only `controls` map per query without re-parsing the composition.

---

## 5. Signal Processing, Acoustics & Audio Safety Model

All synthesis and signal processing live downstream of the pure core, consuming validated `ControlMap` data:

```mermaid
flowchart LR
    Ev["Scheduled Events"] --> Voice["Per-Voice Synthesis<br/>(Osc / Kit / Samples / Vocals / Noise)"]
    Voice --> VDSP["Per-Voice DSP<br/>(ADSR, Filters, Body IR, Waveshaper, Pan/Binaural)"]
    VDSP --> Orbit["Per-Orbit Bus<br/>(Reverb / Acoustic Room IR, Delay, STFT Spectral)"]
    Orbit --> Safety["Non-Bypassable Master Safety Chain<br/>(NaN/Inf Guard → Compressor → Brickwall Limiter)"]
    Safety --> Out["Audio Output"]
```

Design principles:

- **Named, Validated Designs**: Documents select filters, impulse responses, transfer curves, vocal phonemes, and room materials by closed-set names and clamped numeric parameters — never arbitrary IIR coefficients or executable DSP graphs.
- **Non-Bypassable Master Safety Chain**: Every voice and orbit sums through a fixed master safety chain (DC/NaN/Infinity guard, bounded gain staging, bus compression, and brickwall limiting). Compositions cannot bypass or disable it.
- **Deterministic Impulse Responses & Acoustic Cavity Rendering**: Instrument body resonances (`body`, `cab`) and room/cavity spaces (`space`, `cavity`) are synthesized deterministically from closed geometry/material tables using bounded ray/mode budgets, quantized parameter caching, and explicit latency reporting.
- **Explicit Latency Compensation**: Stages that introduce delay (such as linear-phase FIR filters or STFT spectral processing) declare their latency so the scheduler/adapter compensates within a fixed cap rather than drifting silently.
- **Photosensitive / Pulse Advisories**: Steady rhythmic pulsing between 3–30 Hz is detected statically and surfaced as an advisory (`I-EXT-PULSE`) so hosts can warn listeners and suppress synchronized visual flashing.

---

## 6. Trade-Offs & Non-Goals

- **No Turing-complete scripting**: Deliberately excludes arbitrary loops, mutable state, and JS execution in favor of guaranteed termination and CSP compliance without `unsafe-eval`.
- **Cross-engine bit-exact PCM is a non-goal**: Event streams and IR are bit-exact across platforms, while Web Audio floating-point rendering may differ by ULP across browser audio engines.
- **No implicit network fetches**: Core never reads files or URLs; sample banks are validated and resolved exclusively by the host within a confined origin/root.

---

## Further Reading

- [DSP Filters, Impulse Responses & Response Curves](dsp.md)
- [Acoustic Rendering of Impulse Responses](acoustic_rendering.md)
- [Symphonic & Ensemble Modeling](symphonic.md)
- [Instruments & Synthesis](instruments.md)
- [Vocal & Choir Synthesis](vocals.md)
- [Binaural & Headphone Spatialization](binaural.md)
- [Procedural Noise & Textures](noise.md)
- [System Architecture](architecture.md)
