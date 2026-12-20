# Layer 2: Choreography Strategies

**Status: Engine & DSL implemented across all 5 strategy families; Notation UI strong (`@tartlet/score-editor`); Procedural Preview, Full Bake/Import, and Song Timeline UI planned.**

| Surface                                              | Status                   | Scope & Traceability                                                                                                                                                                                                                                                                                                                                    |
| :--------------------------------------------------- | :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Rational Time & Tempo**                            | **Implemented**          | `@tartlet/time` (`Rational`, `TimeSpan`, `TempoCurve`); exact rational arithmetic with small-integer fast path and `BigInt` promotion (ADR-002).                                                                                                                                                                                                        |
| **Explicit Notation & Score Interchange**            | **Implemented**          | `@tartlet/score` (`ScoreDocument` `tartlet-score/1`, commands, lowering, `ScoreNode`), `@tartlet/abc` (`abc(...)`), `@tartlet/exchange` (SMF Type 1 MIDI & MusicXML import/export).                                                                                                                                                                     |
| **Pattern Algebra & Mini-Notation**                  | **Implemented**          | `@tartlet/mini`, `@tartlet/syntax`, `@tartlet/core`, `@tartlet/registry` (`TS-11`, `TS-12`, `TS-14`, `TS-17`, `TS-19`, `TS-28`–`TS-30`, `TS-33`, `TS-39`, `TS-53`–`TS-60`, `TS-63`).                                                                                                                                                                    |
| **Procedural, Generative & Functional Construction** | **Implemented**          | `@tartlet/check` bounded inline expansion (`maxExpandedNodes`), `.apply(...)` (`TS-48`), seeded stochastic transforms, mathematical & symphonic generators (`ints`, `sieve`, `lsys`, `row`, `canon`, `prolation`, `converge`, `ring`, etc.), continuous signals, and live `param(...)`.                                                                 |
| **Long-Form Song & Tempo Arrangement**               | **Implemented**          | `@tartlet/check` checker-level lowering for `song(...)`, `tempomap(...)`, `.sections(...)`, `.exceptSections(...)`, `bysec(...)`, `env(..., 'section'\|'song')`, `.atStart()`, `.atEnd()`, `.variant()`, plus `form(...)` and `arrange(...)`.                                                                                                           |
| **Notation UI (Sheet Music & Piano Roll)**           | **Implemented (Strong)** | `@tartlet/score-editor` (pure SVG engraver, SVG Piano Roll, ABC & JSON views, undo/redo, built-in `SCORE_LIBRARY`, MIDI/MusicXML I/O, custom instrument picker, live audition, `Send to Tartlet Code`) wired in `apps/playground/src/main.ts`.                                                                                                          |
| **Procedural Preview, Full Bake & Song Timeline UI** | **Partial / Missing**    | A minimal v1 `Freeze Pattern → Score` hook (`freezeEventsToScore`, fixed 4 bars, 1/16 quantization, single voice) is wired in `apps/playground/src/main.ts`. **Missing**: Live Procedural Preview with provenance & seed scrubbing, configurable Bake/Import with tie-splitting & voice separation, and a `song()` / `tempomap()` Arrangement Timeline. |

This document is the dedicated Layer 2 specification under [layered-strategy-architecture.md](layered-strategy-architecture.md). It connects and synthesizes [score_editor_and_expressions.md](score_editor_and_expressions.md), [language.md](language.md), [language_extensions.md](language_extensions.md), [compotitions.md](compotitions.md), [symphonic.md](symphonic.md), [model.md](model.md), and [testing.md](testing.md).

---

## 1. Musical Subproblem & Choreography Taxonomy

**Musical Subproblem:** _What happens, and when?_ Choreography Strategies organize pitch, rhythm, meter, polyphony, articulation, dynamics, lyrics, algorithmic variation, and multi-section song form across exact rational time—completely decoupled from _what makes the sound_ (Layer 1: Instrument Strategies) and _where/how it is heard_ (Layer 3: Rendering Strategies).

### 1.1 Five Choreography Strategy Families

| Strategy Family                                  | Domain-Standard Musical Concepts                                                                                                                                | Engine & Package Surface                                                                  | Key DSL / Representation                                                                                                                                                                                    | UI Status                                                                                                                                         |
| :----------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Explicit Notation & Engraving**             | Spelled pitch (`F♯4` vs `G♭4`), clef, meter, key signature, beaming, tuplets, ties across barlines, articulations, dynamics, hairpins, lyrics                   | `@tartlet/score`, `@tartlet/abc`, `@tartlet/exchange`                                     | `abc(...)`, `ScoreDocument` JSON (`tartlet-score/1`), MIDI / MusicXML                                                                                                                                       | **Strong** (`@tartlet/score-editor` Sheet Music, Piano Roll, ABC, JSON)                                                                           |
| **2. Cycle-Subdivision Pattern Algebra**         | Rational subdivision, polymeter, rhythmic gating/masking, swing, retrograde, polyphony, tonal/modal scale-degree realization                                    | `@tartlet/mini`, `@tartlet/core`, `@tartlet/registry`                                     | Mini-notation (`"bd*2 [~ bd] sd ~"`, `<...>`, `{a,b}%n`), `stack`/`cat`/`seq`, `fast`/`slow`/`rev`/`every`/`off`/`jux`/`ply`/`struct`/`mask`/`swing`/`scale`/`transpose`                                    | **Code-only** (no live visual event preview)                                                                                                      |
| **3. Euclidean, Stochastic & Algorithmic Rules** | Bjorklund Euclidean rhythms, Bernoulli/permutation draws, integer sequences, Xenakis sieves, Lindenmayer systems, twelve-tone serialism, change-ringing, canons | `@tartlet/core`, `@tartlet/random`, `@tartlet/registry`                                   | `(k,n,r)` / `euclid`, `?` / `                                                                                                                                                                               | `/`degradeBy`/`sometimes`/`shuffle`/`scramble`/`.seed()`, `ints`, `sieve`, `lsys`, `row`/`rowform`, `canon`/`prolation`/`converge`/`phase`/`ring` | **Code-only** (no seed scrubber or visual preview) |
| **4. Functional Pattern Construction & Signals** | Reusable musical motifs/transforms, higher-order pattern combinators, continuous modulation envelopes, live performance parameters                              | `@tartlet/check` (inline expansion), `@tartlet/core`                                      | `const riff = (root) => ...`, `.apply(...)`, user methods, `run`, `sine`/`cosine`/`saw`/`isaw`/`tri`/`square`/`rand`/`irand`/`perlin`, `env`, `param`                                                       | **Code-only** (no live preview or parameter inspector)                                                                                            |
| **5. Long-Form Section & Tempo Arrangement**     | Strophic, ternary, rondo, and verse–chorus forms; section-local time; pickups & fills; primed thematic variants; rubato/accelerando/ritardando tempo curves     | `@tartlet/check` (checker lowering to `form` & `silence`), `@tartlet/time` (`TempoCurve`) | `song(...)`, `.sections(...)`, `.exceptSections(...)`, `bysec(...)`, `env(..., 'section'\|'song')`, `.atStart()`, `.atEnd()`, `.variant()`, `form(...)`, `arrange(...)`, `setcpm`/`setcps`, `tempomap(...)` | **Code-only** (no arrangement timeline strip)                                                                                                     |

### 1.2 The Dual Representation Model & Universal Interoperability

Tartlet intentionally supports **two complementary authoring paradigms** that compile into the same typed Music IR (`@tartlet/ir`) and pure query runtime (`Pattern<ControlMap>` in `@tartlet/core`):

1. **Symbolic / Explicit Scores (`ScoreDocument`, `abc(...)`)** preserve _notational intent_: enharmonic spelling (`C♯4` vs `D♭4`), clefs, key/time signatures, ties across barlines, beam groups, articulations, hairpins, and syllabic lyrics. They are ideal for bar-by-bar composition, engraving, direct manipulation in Sheet Music / Piano Roll UI, and MIDI/MusicXML interchange.
2. **Procedural / Pattern Expressions (Mini-Notation, Combinators, User Functions, `song(...)`)** preserve _generative intent_: concise rhythmic rules, Euclidean/stochastic variation, functional motifs, and section-relative song structure. They are ideal for live coding, algorithmic composition, and LLM authoring.

Because both lower to `Pattern<ControlMap>`, they compose seamlessly: a melody authored in Sheet Music (`abc(...)` or `ScoreNode`) can be passed through `.every(4, rev)`, `.sections('chorus')`, `.variant(x => x.add(12))`, or any Layer 1 Instrument patch and Layer 3 Rendering stage without glue code.

```mermaid
flowchart LR
    subgraph Explicit["Explicit Notation"]
        UI["@tartlet/score-editor<br/>(Sheet Music / Piano Roll)"]
        EX["@tartlet/exchange<br/>(MIDI / MusicXML)"]
        ABC["@tartlet/abc<br/>abc(...)"]
        DOC["@tartlet/score<br/>ScoreDocument"]
        UI <--> DOC
        EX <--> DOC
        ABC <--> DOC
    end

    subgraph Procedural["Procedural & Long-Form DSL"]
        SYN["@tartlet/syntax + @tartlet/mini<br/>Mini-Notation, User Fns, song()"]
    end

    CHK["@tartlet/check<br/>Typecheck, Inline Expansion,<br/>song() & abc() Lowering"]
    IR["@tartlet/ir<br/>Typed Program & ScoreNode"]
    CORE["@tartlet/core<br/>Pure Pattern&lt;ControlMap&gt;<br/>(O(log N) Score &amp; Local Form Queries)"]
    SCHED["@tartlet/schedule<br/>TempoCurve: Rational Cycles → Seconds"]

    DOC -->|"lowerPartToScoreNode"| IR
    ABC -->|"parseAbc"| CHK
    SYN --> CHK
    CHK --> IR
    IR --> CORE
    CORE --> SCHED
    CORE -.->|"One-Way Bake (freezeEventsToScore)"| DOC
```

### 1.3 Lossless vs. Lossy Boundaries

| Conversion                                                       | Fidelity                         | What Is Preserved / Lost                                                                                                                                                                                                                                 |
| :--------------------------------------------------------------- | :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ScoreDocument ↔ Score JSON` (`encodeScore` / `decodeScore`)     | **Lossless**                     | All pitches, enharmonic spelling, tuplets, exact `[n, d]` rationals, ties, slurs, articulations, dynamics, hairpins, lyrics, and per-note `controls`.                                                                                                    |
| `ScoreDocument ↔ ABC` (`printAbc` / `parseAbc`)                  | **Near-Lossless**                | Preserves spelled pitches, key/time signatures, clefs, tuplets, ties, dynamics, articulations, lyrics, and multi-part structure. Custom Tartlet `fxChain` strings and non-ABC metadata are carried in surrounding DSL wrappers (`scoreToTartletSource`). |
| `ScoreDocument → ScoreNode` (`lowerPartToScoreNode`)             | **One-Way Execution Projection** | Resolves ties into single sustained spans, flattens dynamics/hairpins/articulations into `velocity`/`legato`, converts `SpelledPitch` to MIDI, and sorts events by onset for $O(\log N)$ playback queries.                                               |
| `Pattern<ControlMap> → ScoreDocument` (Procedural Bake / Freeze) | **One-Way Snapshot**             | Materializes a procedural rule over a finite span `[start, end)` and fixed `seed` into explicit `NoteItem`s. Generative rules (`?`, `every`, `ints`, signals) are frozen into concrete notes; optional quantization snaps sub-grid micro-events.         |
| `ScoreDocument ↔ MIDI` (`@tartlet/exchange`)                     | **Lossy**                        | Quantizes exact rationals to integer PPQ ticks (default `ppq = 480`, reporting `roundedOnsets` and `maxTickError`); drops enharmonic spelling, articulations, and lyrics.                                                                                |
| `ScoreDocument ↔ MusicXML` (`@tartlet/exchange`)                 | **High-Fidelity Interchange**    | Preserves parts, measures, divisions, spelled pitches, ties, dynamics, and lyrics within the supported MusicXML subset.                                                                                                                                  |

---

## 2. Constraints & Invariants

All Choreography Strategies obey strict mathematical, computational, and determinism invariants enforced across `@tartlet/time`, `@tartlet/check`, `@tartlet/ir`, `@tartlet/core`, and `@tartlet/random`.

### 2.1 Exact Rational Time & Tempo Mapping

- **Rational Cycles (`@tartlet/time/src/rational.ts`)**: Every musical timestamp, duration, tuplet ratio, swing shift, and section boundary is represented as a normalized `Rational { n, d }` with $d > 0$ and $\gcd(|n|, d) = 1$. Values within $|n|, d \le 2^{31} - 1$ use a zero-allocation small-integer fast path and transparently promote to `BigInt` before overflow. Decimal literals are parsed exactly (`parseDecimal("0.25") = 1/4`).
- **Float Boundaries Only at Host Edges**: `fromFloat(x, maxDen)` (continued fractions) is restricted to host seek/scheduler boundaries. Non-musical acoustic/DSP quantities (`attack`, `release`, `delaytime`, `glide`, `itd`, `nudge`) remain in seconds.
- **Exact Tempo Curve Integration (`@tartlet/time/src/tempo.ts`)**: Patterns remain pure functions of rational cycles. When `tempomap(...)` specifies piecewise-linear `cycle:cpm` points, `tempoCurve(map, base)` integrates $\Delta t = \int_x^y \frac{1}{\text{cps}(c)}\,dc$ analytically ($\frac{y - x}{a}$ on constant segments and $\frac{1}{k}\ln\frac{\text{rate}(y)}{\text{rate}(x)}$ on linear ramps with slope $k$) and provides its exact inverse `cycle(seconds)` for scrubbing and duration reporting.

### 2.2 Algebraic Pattern Laws

Every `Pattern<T>` is a pure function `query(state: QueryState): Event<T>[]`, where each `Event<T>` carries:

- `whole: TimeSpan | null` — the event's full musical extent (`null` for continuous signals),
- `part: TimeSpan` — the fragment of `whole` intersecting the queried span,
- `value: T` — the control map or scalar value,
- `provenance: readonly Provenance[]` — optional source ranges (allocated only when `state.provenance` is `true`).

All Choreography combinators and transforms must satisfy three laws (verified via `fast-check` in [laws.test.ts](../packages/core/test/laws.test.ts)):

1. **Purity**: Querying the same pattern with the same `QueryState` always returns identical events; queries never mutate shared state or consult wall-clock time / `Math.random`.
2. **Containment**: For every returned event `e` from querying `[a, c)`, $a \le e.\text{part.begin} < e.\text{part.end} \le c$.
3. **Span-Splitting (Additivity)**: For any $a \le t \le c$, querying `[a, c)` equals the union of querying `[a, t)` and `[t, c)` after merging adjacent fragments that share the same `whole` and `value`.

### 2.3 Structure Combination Rules

When combining two patterns, Tartlet uses five explicit structure rules in `packages/core/src/pattern.ts` (`TS-12`, `TS-33`, `TS-59`):

| Primitive                       | Whose `whole` Survives       | `part` Computation                         | Used By                                                                                         |
| :------------------------------ | :--------------------------- | :----------------------------------------- | :---------------------------------------------------------------------------------------------- |
| `fmap(pat, f)`                  | `pat`'s `whole`              | `pat`'s `part`                             | Pure value transforms (`invert`, `rowform`, arithmetic)                                         |
| `appLeft(recv, arg, f, keep?)`  | **Receiver's `whole`**       | `sect(r.part, x.part)`                     | Control methods (`.gain(...)`, `.lpf(...)`, `.add(...)`), `.mask(...)`, `segment`               |
| `appRight(recv, arg, f, keep?)` | **Argument's `whole`**       | `sect(x.part, r.part)`                     | `.struct(...)`, `.euclid(...)`                                                                  |
| `bindWindow(arg, f)`            | Inner `f(a.value)`'s `whole` | Queried within `a.part`                    | Patterned time transforms (`fast("<2 4>")`, `slow`, `ply`, mini `*`, `/`, `(k,n,r)`, `{...}%s`) |
| `sampleOnset(recv, arg, f)`     | **Receiver's `whole`**       | `recv`'s `part` (sampled at `whole.begin`) | `.accent(...)`, `.scale(pattern)` onset sampling                                                |

### 2.4 Bounded Compute & Structural Termination

- **No Loops or General Recursion**: User-defined functions (`const groove = (k) => ...`) require declare-before-use ordering and are lowered at check time by bounded inline expansion capped at `DEFAULT_LIMITS.maxExpandedNodes` (`10_000`). Exceeding the cap emits `E-LIMIT-EXPAND` and mutes only the offending track.
- **Query Budgets**: Every query decrements `QueryState.budget.steps` and `QueryState.budget.events`, throwing `BudgetExceeded` before runaway density can stall audio scheduling.
- **Static Size Caps**:
  - `MAX_PLY = 1024` (caps `ply`, `iter`, `chunk`, `segment`, `swingBy`, `shuffle`, `linger`, `ints`, `sieve`, `sequence`, `additive`, `subtractive`, `permute`).
  - `song(...)` and `form(...)`: maximum `256` sections (including expanded repeats); exceeding emits `E-ARG-GRAMMAR`.
  - `lsys(...)`: maximum `16` generations and check-time expansion growth check (`E-LIMIT-GROWTH`).
  - `ScoreDocument` / `lowerPartToScoreNode`: `maxMeasures = 1024`, `maxScoreEvents = 32_768` (`E-SCORE-LIMIT`); JSON codec denominator ceiling $10^9$ (`ScoreCodecError`).
  - `tempomap(...)`: CPS clamped to `[0.001, 100]` (`W-RANGE`).

### 2.5 Query Locality & $O(\log N)$ Score Queries

- **Score Queries (`compileScoreNode` in `packages/core/src/compile.ts`)**: `ScoreNode.events` are sorted by `(begin, end)` with a precomputed `prefixMaxEnd` array. Each query binary-searches for the first event with `ev.begin >= localEnd` in $O(\log N)$ time and scans backward only while `prefixMaxEnd[i] > localBegin`, returning overlapping notes (including long ties) without scanning from cycle `0`.
- **Section-Local Time (`arrangeSections`)**: Both `form(...)` and lowered `song(...)` compute the intersecting section(s) for `st.span` directly via rational division (`floor(div(begin, total))` when looping), restarting each section at local cycle `0` and clipping wholes to section boundaries.

### 2.6 Determinism & Edit-Stable Seed Paths

All choreography randomness originates from `@tartlet/random`'s stateless 64-bit structural hash `hash64(...parts)` (length-prefixed FNV/Murmur mix) and 52-bit uniform `draw(...parts)` in $[0, 1)$:

- `rootSeed(documentId, blobIndex, userSeed)` seeds the program.
- `.seed('name')` replaces `QueryState.seed` for its subtree (`TS-28`).
- Every stochastic operator salts its draws with its owning IR node ID and local offset (e.g., `${salt}?${at}` for mini `?`, `${salt}|${at}` for mini `|`, cycle index `c` for `chooseCycle`/`someCyclesBy`/`shuffle`, and event `whole.begin` for `degradeBy`) so fragments of the same event always receive the same decision, and appending a downstream method or editing another track never perturbs earlier draws.

---

## 3. Choreography Strategy Families: Reference & Idioms

### 3.1 Explicit Notation, Engraving & Score Interchange

#### Data Model (`@tartlet/score`)

A `ScoreDocument` (`schemaVersion: 'tartlet-score/1'`) contains `defaultTempoBpm`, `parts[]`, and `hairpins[]`. Each `Part` holds a `PartInstrument` (`sound`, optional `controls`, optional `fxChain`) and one or more `Staff` objects (`clef`: `treble`, `bass`, `alto`, `tenor`, `percussion`, `treble-8vb`), each containing `Measure[]` with optional mid-score `timeSignature`, `keySignature` (`fifths: -7..+7`, 7 diatonic modes), `clef`, `tempoBpm`, repeats/voltas, and polyphonic `Voice[]` of `NoteItem | RestItem`.

- **Pitch Spelling**: `SpelledPitch` stores `{ letter: 'C'..'B', accidental: -2..+2, octave, cents?, showAccidental? }`, preserving enharmonic spelling independently of MIDI conversion (`spelledToMidi` / `midiToSpelled`).
- **Duration**: Exact whole-note rational (`1/4` = quarter, `3/16` = dotted 8th, `1/12` = 8th triplet), computed via `computeDuration(baseDuration, dots, tuplet)`. Quarter-note BPM converts to Tartlet CPS via `bpmToCps(bpm) = bpm / 240`.
- **Expressive Lowering (`lowerPartToScoreNode`)**:
  - **Ties**: Matching `(voiceKey, pitch)` notes with `tieStart`/`tieEnd` merge into a single continuous `ScoreEventIR` spanning across barlines.
  - **Dynamics**: `ppp` (`0.18`), `pp` (`0.28`), `p` (`0.40`), `mp` (`0.54`), `mf` (`0.68`), `f` (`0.82`), `ff` (`0.92`), `fff` (`1.00`).
  - **Articulations**: `staccato` (`legato: 0.45`), `staccatissimo` (`legato: 0.25`), `tenuto` (`legato: 0.98`), `accent` (`velocity × 1.25`), `marcato` (`velocity × 1.35`, `legato: 0.65`).
  - **Hairpins**: Linearly interpolate `velocity` across event onsets between `startItemId` and `endItemId`.
  - **Lyrics**: Map `LyricSpec` (`text`, `phoneme`, `melisma`) into `syl` controls (`'_'` for melisma), integrating directly with Layer 1 vocal synthesis.

#### DSL & Interchange Surface

| Construct / API                                   | Package                           | Signature / Parameters                                               | Notes                                                                                                                                                                                                             |
| :------------------------------------------------ | :-------------------------------- | :------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `abc(notation, part?)`                            | `@tartlet/abc` → `@tartlet/check` | `notation`: constant string; `part`: constant int `1..32` (optional) | Parses ABC headers (`M:`, `L:`, `K:`, `Q:`, `V:`), notes, chords `[CEG]`, tuplets `(3`, ties `-`, dynamics `!mf!`, articulations, and `w:` lyrics into a `ScoreNode`. Emits `E-ABC-SYNTAX` / `W-ABC-UNSUPPORTED`. |
| `encodeScore` / `decodeScore`                     | `@tartlet/score`                  | `ScoreDocument ↔ JSON string`                                        | Rejects prototype keys (`__proto__`, `constructor`, `prototype`), invalid enums, and denominators $> 10^9$.                                                                                                       |
| `exportScoreToMidi` / `importMidiToScore`         | `@tartlet/exchange`               | `ScoreDocument ↔ Uint8Array` (SMF Type 1)                            | Default `ppq = 480`; reports `roundedOnsets` and `maxTickError` on export.                                                                                                                                        |
| `exportScoreToMusicXml` / `importMusicXmlToScore` | `@tartlet/exchange`               | `ScoreDocument ↔ XML string`                                         | Multi-part MusicXML interchange preserving spelled pitches, ties, and lyrics.                                                                                                                                     |

#### Idiomatic Example (Explicit ABC Notation + Layer 1/3 Composition)

```js
setcpm(108 / 4);

const celloPatch = (x) => x.s('sawtooth').lpf(1200).attack(0.04).release(0.3).room(0.4);

const theme = abc(`
M:3/4
L:1/8
K:Dm clef=bass
| D,2 F, A, D2- | D C B, A, G,2 | A,2 !mf! C E G F | E4 z2 |
`);

cello: theme.celloPatch().every(4, (x) => x.transpose(12));
```

---

### 3.2 Cycle-Subdivision Pattern Algebra & Mini-Notation

#### Mini-Notation Syntax (`@tartlet/mini`)

| Syntax           | AST Node / Op            | Musical Meaning                                                                                                                      |
| :--------------- | :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| `a b c`          | `seq` (`timecat`)        | Divides the cycle equally among steps.                                                                                               |
| `~`              | `rest` (`silence`)       | Silent step occupying its rhythmic weight.                                                                                           |
| `[a b]`          | nested `seq`             | Subdivides a single step into a nested sequence (tuplet/subdivision).                                                                |
| `a, b`           | `stack`                  | Simultaneous polyphonic layers within the same span.                                                                                 |
| `<a b c>`        | `alt` (`slowcat`)        | Alternates one item per cycle; nested alternations advance (`TS-14`).                                                                |
| `{a b c, d e}%n` | `poly`                   | Polymeter: aligns steps across layers of different lengths against `n` steps per cycle (default: first layer's step count, `TS-29`). |
| `a*n` / `a/n`    | `fast` / `slow`          | Speeds up or slows down the step by rational (or patterned!) factor `n`.                                                             |
| `a@w`            | `weight`                 | Assigns relative rhythmic weight `w` (elongation) inside `timecat`.                                                                  |
| `a!n`            | `replicate`              | Repeats the step `n` times at its current weight without subdividing.                                                                |
| `a(k,n,r)`       | `euclid`                 | Bjorklund Euclidean rhythm of `k` hits over `n` steps rotated by `r` (`TS-19`); `k`, `n`, `r` may themselves be mini-patterns.       |
| `a?` / `a?p`     | `degrade`                | Drops events with seeded probability `p` (default `0.5`, `TS-17`).                                                                   |
| `a \| b`         | `choice` (`chooseCycle`) | Picks one branch per cycle by seeded draw (`TS-30`).                                                                                 |
| `a b . c d e`    | dot-grouped `seq`        | Shorthand for `[a b] [c d e]` without brackets.                                                                                      |

#### Core Combinators, Time Transforms & Tonal Reference (`@tartlet/registry`)

| Canonical Name                        | Aliases   | Params (`P` = patternable, `C` = constant)             | Level / Det.   | Musical Behavior                                                                                                                                                       |
| :------------------------------------ | :-------- | :----------------------------------------------------- | :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stack`                               | —         | `...layers` (`P`)                                      | L2 / pure      | Simultaneous polyphonic layering (constructor or method).                                                                                                              |
| `cat`                                 | `slowcat` | `...items` (`P`)                                       | L2 / pure      | One pattern per cycle, in turn.                                                                                                                                        |
| `seq`                                 | `fastcat` | `...items` (`P`)                                       | L2 / pure      | Squeezes all items into every cycle, in order.                                                                                                                         |
| `silence`                             | —         | —                                                      | L2 / pure      | Empty pattern with no events.                                                                                                                                          |
| `fast` / `slow`                       | —         | `factor` (`P`)                                         | L2 / pure      | Compresses or stretches time by rational `factor`.                                                                                                                     |
| `early` / `late`                      | —         | `cycles` (`P`)                                         | L2 / pure      | Shifts pattern earlier or later by `cycles`.                                                                                                                           |
| `rev`                                 | —         | —                                                      | L2 / pure      | Reflects each cycle about its midpoint (retrograde per cycle).                                                                                                         |
| `every`                               | `firstOf` | `n` (`C`), `f` (`fn`)                                  | L2 / pure      | Applies `f` on cycle `0, n, 2n, …`.                                                                                                                                    |
| `lastOf`                              | —         | `n` (`C`), `f` (`fn`)                                  | L3 / pure      | Applies `f` on the last cycle of each group of `n`.                                                                                                                    |
| `off`                                 | —         | `cycles` (`P`), `f` (`fn`)                             | L2 / pure      | Stacks a copy shifted later by `cycles` with `f` applied.                                                                                                              |
| `jux`                                 | —         | `f` (`fn`)                                             | L2 / pure      | Original panned left, `f(pat)` panned right.                                                                                                                           |
| `superimpose`                         | —         | `f` (`fn`)                                             | L3 / pure      | Stacks original with `f(pat)` at the same time.                                                                                                                        |
| `echo`                                | —         | `times` (`C`), `time` (`C`), `feedback` (`C`, `[0,1]`) | L3 / pure      | Symbolic rhythmic echo: stacks `times` delayed, attenuated copies.                                                                                                     |
| `ply`                                 | —         | `factor` (`P`)                                         | L2 / pure      | Repeats each event `factor` times within its own `whole`.                                                                                                              |
| `struct`                              | —         | `rhythm` (`P`)                                         | L2 / pure      | Imposes `rhythm`'s truthy wholes onto receiver values (`appRight`).                                                                                                    |
| `mask`                                | —         | `rhythm` (`P`)                                         | L2 / pure      | Gates receiver events where `rhythm` is truthy (`appLeft`).                                                                                                            |
| `accent`                              | —         | `rhythm` (`P`)                                         | L3 / pure      | Boosts loudness of events whose onset falls on a truthy `rhythm` step (`sampleOnset`).                                                                                 |
| `iter` / `iterBack`                   | —         | `n` (`C`)                                              | L2 / pure      | Rotates cycle start by $1/n$ forward or backward each cycle (`TS-39`).                                                                                                 |
| `palindrome`                          | —         | —                                                      | L2 / pure      | Alternates forward (even cycles) and `rev` (odd cycles).                                                                                                               |
| `within`                              | —         | `begin` (`C`), `end` (`C`), `f` (`fn`)                 | L3 / pure      | Applies `f` only to `[begin, end)` of each cycle (`TS-54`).                                                                                                            |
| `chunk` / `chunkBack`                 | —         | `n` (`C`), `f` (`fn`)                                  | L3 / pure      | Applies `f` to a rotating $1/n$ slice each cycle.                                                                                                                      |
| `zoom` / `compress`                   | —         | `begin` (`C`), `end` (`C`)                             | L3 / pure      | `zoom` stretches `[begin, end)` to fill the cycle; `compress` squeezes the cycle into `[begin, end)`.                                                                  |
| `fastGap` / `linger`                  | —         | `factor` (`C`) / `fraction` (`C`, `[0,1]`)             | L3 / pure      | `fastGap` speeds up then rests; `linger` repeats the opening fraction to fill the cycle.                                                                               |
| `segment`                             | —         | `n` (`C`)                                              | L3 / pure      | Samples a pattern or continuous signal on an `n`-step grid per cycle.                                                                                                  |
| `hurry`                               | —         | `factor` (`P`)                                         | L3 / pure      | Speeds up both rhythm (`fast`) and sample playback `speed`.                                                                                                            |
| `swing` / `swingBy`                   | —         | `n` (`C`) / `amount` (`C`), `n` (`C`)                  | L3 / pure      | Delays the second half of each of `n` slices per cycle (`swing` = `1/3`, `TS-63`).                                                                                     |
| `brak`                                | —         | —                                                      | L3 / pure      | On odd cycles, compresses the cycle into `[1/4, 3/4)` for a syncopated break.                                                                                          |
| `press` / `pressBy`                   | —         | — / `amount` (`P`, `[0,1]`)                            | L3 / pure      | Delays each event's onset by a fraction of its own duration (`press` = `1/2`).                                                                                         |
| `note` / `n` / `freq`                 | —         | `note` / `number` (`P`)                                | L2 / pure      | Pitch controls: note names (`c3`, `f#4`, `bb2` — bare letter = octave 3, `TS-11`), scale degrees/sample index, or Hz.                                                  |
| `scale`                               | —         | `name` (`P`, `Root:scale`)                             | L2 / pure      | Maps `n` degrees to MIDI notes across 24 built-in scales (case/space/hyphen-insensitive, `TS-60`). Supports patterned modulation (e.g. `.scale('<D:minor F:major>')`). |
| `transpose` / `octave`                | —         | `semitones` (`P`) / `octaves` (`P`)                    | L2 / L3 / pure | Transposes notes by semitones or octaves.                                                                                                                              |
| `add` / `sub` / `mul` / `div` / `mod` | —         | `amount` (`P`)                                         | L2 / L3 / pure | Arithmetic on notes, degrees, or numeric patterns.                                                                                                                     |
| `round` / `floor` / `ceil`            | —         | —                                                      | L3 / pure      | Integer rounding for numeric/degree patterns.                                                                                                                          |
| `range` / `toBipolar` / `fromBipolar` | —         | `min` (`C`), `max` (`C`) / —                           | L2 / L3 / pure | Rescales `[0, 1]` signals to `[min, max]` or `[-1, 1]`.                                                                                                                |

**Built-in Scales (`@tartlet/registry/src/tonal.ts`)**: `major` (`ionian`), `minor` (`aeolian`), `dorian`, `phrygian`, `lydian`, `mixolydian`, `locrian`, `harmonic minor`, `melodic minor`, `major pentatonic`, `minor pentatonic`, `blues`, `chromatic`, `whole tone`, `augmented`, `diminished`, `phrygian dominant`, `lydian dominant`, `hungarian minor`, `hirajoshi`, `in sen`, `egyptian`.

#### Idiomatic Example (Polymeter, Scale Modulation & Swing)

```js
setcpm(112 / 4);

drums: s('bd*2 [~ bd] sd ~, hh*8')
  .swing(4)
  .every(4, (x) => x.chunk(4, (y) => y.fast(2)));
arp: n('{0 2 4 6, 0 3 5}%8')
  .scale('<D:dorian G:mixolydian>')
  .s('triangle')
  .off(1 / 8, (x) => x.add(7).gain(0.45))
  .lpf(1800);
```

---

### 3.3 Euclidean, Stochastic & Algorithmic Generative Rules

Tartlet provides deterministic algorithmic generators—all query-local (no mutable state accumulated from cycle `0`) and bounded by `MAX_PLY` / `QueryBudget`.

| Canonical Name                                      | Category              | Params (`P` = patternable, `C` = constant)                                                          | Level / Det.     | Musical Behavior                                                                                                                                         |
| :-------------------------------------------------- | :-------------------- | :-------------------------------------------------------------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `euclid`                                            | transform             | `k` (`C`), `n` (`C`), `rotation?` (`C`)                                                             | L2 / pure        | Bjorklund distribution of `k` onsets over `n` steps (`appRight`).                                                                                        |
| `degrade` / `degradeBy` / `undegradeBy`             | transform             | — / `amount` (`P`, `[0,1]`)                                                                         | L2 / L3 / seeded | Drops (or keeps) events by seeded draw keyed on `whole.begin`.                                                                                           |
| `sometimes` / `sometimesBy`                         | transform             | — / `amount` (`C`, `[0,1]`), `f` (`fn`)                                                             | L2 / seeded      | Applies `f` to a seeded share of events (`sometimes` = `0.5`).                                                                                           |
| `often` / `rarely` / `almostNever` / `almostAlways` | transform             | `f` (`fn`)                                                                                          | L3 / seeded      | Shorthand probabilities (`0.75`, `0.25`, `0.1`, `0.9`) for `sometimesBy`.                                                                                |
| `someCycles` / `someCyclesBy`                       | transform             | — / `amount` (`C`, `[0,1]`), `f` (`fn`)                                                             | L3 / seeded      | Decides once per cycle whether to apply `f` to the whole cycle.                                                                                          |
| `shuffle` / `scramble`                              | transform             | `n` (`C`)                                                                                           | L3 / seeded      | Permutes `n` slices per cycle (`shuffle` without replacement; `scramble` with replacement).                                                              |
| `seed`                                              | transform             | `value` (`C`, string)                                                                               | L2 / seeded      | Pins all stochastic draws in the subtree to a named seed scope (`TS-28`).                                                                                |
| `ints`                                              | generator             | `name` (`C`), `steps?` (`C`, `1..1024`), `a?` (`C`), `b?` (`C`)                                     | L3 / pure        | Deterministic integer sequence: `ruler`, `thuemorse`, `norgard` (infinity series), `fib`, `sturm`, `vdc` (Van der Corput), `prime`, `collatz`, `digits`. |
| `sieve`                                             | generator             | `expr` (`C`), `steps` (`C`, `1..1024`)                                                              | L3 / pure        | Xenakis residue-class sieve (`m@r`, union `\|`, intersection `&`, complement `-`) yielding a boolean pattern for `.struct`/`.mask`.                      |
| `lsys`                                              | generator             | `axiom` (`C`), `rules` (`C`), `generations` (`C`, `0..16`), `cycles?` (`C`)                         | L3 / pure        | Deterministic L-system string rewriter spread over `cycles`.                                                                                             |
| `row` / `rowform`                                   | generator / transform | `pitches` (`P`) / `form` (`P`, e.g. `'P0'`, `'I5'`, `'R3'`, `'RI7'`)                                | L3 / pure        | Twelve-tone pitch-class rows (`0..11`) and serial transformations.                                                                                       |
| `invert` / `retro`                                  | transform             | `axis?` (`C`) / `cycles?` (`C`)                                                                     | L3 / pure        | Pitch inversion around `axis` and multi-cycle retrograde windows.                                                                                        |
| `sequence` / `canon`                                | transform             | `step` (`C`), `copies` (`C`, `1..1024`) / `voices` (`C`, `1..16`), `delay` (`C`), `interval?` (`C`) | L3 / pure        | Melodic transposition sequences and stacked imitative canons.                                                                                            |
| `prolation` / `converge`                            | transform             | `r1..r6` (`C`) / `at` (`C`), `r1..r6` (`C`)                                                         | L3 / pure        | Mensuration canons (stacked speed ratios) and tempo canons converging at cycle `at`.                                                                     |
| `phase`                                             | transform             | `step` (`C`)                                                                                        | L3 / pure        | Reich-style cycle-by-cycle phase drift (`c · step mod 1`).                                                                                               |
| `additive` / `subtractive`                          | transform             | `n` (`C`, `1..1024`)                                                                                | L3 / pure        | Glass-style additive/subtractive process over `n` slices per cycle.                                                                                      |
| `permute` / `ring`                                  | transform             | `n` (`C`, `2..1024`), `k` (`P`) / `method` (`C`, `'plainhunt'`), `bells` (`C`, `3..16`)             | L3 / pure        | Indexed slice permutations and campanology change-ringing rows.                                                                                          |

#### Idiomatic Example (Nørgård Infinity Series + Xenakis Sieve + Canon)

```js
setcpm(104 / 4);

const motif = ints('norgard', 8).mod(7).scale('C:lydian').s('triangle');

melody: motif
  .struct(sieve('3@0 | 5@0', 8))
  .canon(2, 1 / 4, 4)
  .gain(0.6);
perc: s('rim')
  .euclid(5, 16, 2)
  .sometimesBy(0.25, (x) => x.ply(2))
  .seed('take-a')
  .gain(0.5);
```

---

### 3.4 Functional Pattern Construction & Continuous Signals

#### User-Defined Choreography Builders (`@tartlet/check`)

Composers can factor motifs, rhythmic templates, and instrument/stage chains into pure `const` values and arrow functions (`const name = (a, b) => ...`). Functions are invoked either directly (`riff(2)`) or in method chains via `.apply(fn, ...args)` or user method syntax (`.myTransform(...)`, `TS-48`). All calls are lowered by bounded inline expansion (`maxExpandedNodes = 10_000`) with declare-before-use scope, guaranteeing termination and preserving exact edit-stable node IDs.

#### Continuous Signals, `run`, and Live Host `param`

| Canonical Name                                        | Category  | Params                                                      | Level / Det.     | Behavior                                                                                                                                          |
| :---------------------------------------------------- | :-------- | :---------------------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| `run`                                                 | constant  | `n` (`C`)                                                   | L3 / pure        | Discrete pattern `0 .. n-1` spread evenly across each cycle.                                                                                      |
| `sine` / `cosine` / `saw` / `isaw` / `tri` / `square` | signal    | —                                                           | L2 / pure        | Continuous `[0, 1]` waveforms sampled at receiver event onsets (`whole: null`, `TS-33`).                                                          |
| `rand` / `irand` / `perlin`                           | signal    | — / `n` (`C`) / —                                           | L2 / L3 / seeded | Seeded continuous `[0, 1)` random, integer `[0, n)` random, and smooth Perlin drift.                                                              |
| `env`                                                 | generator | `points` (`C`), `cycles` (`C` or `'section'` \| `'song'`)   | L3 / pure        | Piecewise-linear breakpoint envelope (e.g. `env('300 2400@3 800', 8)`).                                                                           |
| `param`                                               | signal    | `name` (`C`), `fallback?` (`C`), `min?` (`C`), `max?` (`C`) | L2 / pure        | Reads a live host-supplied control value (e.g., playground slider/MIDI CC) clamped to `[min, max]`, falling back deterministically to `fallback`. |

#### Idiomatic Example (Higher-Order Builder + Continuous Signals + Live `param`)

```js
setcpm(118 / 4);

const arpeggiate = (pat, rootScale) =>
  pat
    .scale(rootScale)
    .s('sawtooth')
    .lpf(sine.slow(8).range(400, param('brightness', 2600, 600, 8000)))
    .release(0.25);

lead: run(8).mod(5).apply(arpeggiate, 'A:minor').gain(0.55);
```

---

### 3.5 Long-Form Song & Tempo Choreography

Long-form composition features (`song`, `.sections`, `.exceptSections`, `bysec`, `.atStart`, `.atEnd`, `.variant`, `env(..., 'section'|'song')`, `tempomap`) are **checker-level sugar** in `packages/check/src/check.ts` that lower directly to `form`, `silence`, and constant nodes in `@tartlet/ir`. Every section restarts at **local cycle `0`**, so editing a section's duration in `song(...)` automatically realigns all tracks without renumbering bars.

| Canonical Name                                              | Kind      | Params (`C` = constant, `fn` = transform)      | Level | Behavior & Diagnostics                                                                                                                                                          |
| :---------------------------------------------------------- | :-------- | :--------------------------------------------- | :---- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `setcps` / `setcpm`                                         | directive | `cps` / `cpm` (`C`)                            | L2    | Sets base tempo in cycles/sec or cycles/min.                                                                                                                                    |
| `tempomap`                                                  | directive | `points` (`C`, e.g. `'0:25 92:25 100:15'`)     | L3    | Piecewise-linear `cycle:cpm` curve; repeated cycle makes an instant step. Emits `I-TEMPO-OVERRIDE`, `W-RANGE`, `E-ARG-GRAMMAR`.                                                 |
| `song`                                                      | directive | `layout` (`C`), `mode?` (`'loop'` \| `'once'`) | L3    | Declares named sections (`[a-z][a-z0-9_]*`, optional primes `'`, optional `@len`, max 256 sections). Emits `I-SONG-LENGTH`, `W-SONG-UNUSED`, `W-SONG-SHORT`, `E-NAME-DUP`.      |
| `form`                                                      | generator | `layout` (`C`), `...parts`                     | L3    | Standalone section form (`"A@16 B@8 A'@16"`); primed letters receive distinct `.seed("'")` scopes.                                                                              |
| `arrange`                                                   | generator | `cycles, part, ...`                            | L3    | Positional `(cycles, pattern)` pairs lowered to `arrangeSections`.                                                                                                              |
| `sections` / `exceptSections`                               | method    | `names` (`C`, space-separated)                 | L3    | Plays track only in (or everywhere except) listed sections. Base name (`verse`) matches primed (`verse'`); primed matches only exact prime. Unknown names emit `E-ARG-MISSING`. |
| `atStart` / `atEnd`                                         | method    | `cycles` (`C`), `f` (`fn`)                     | L3    | Applies `f` during the first or last `cycles` of every song section (pickups, fills).                                                                                           |
| `variant`                                                   | method    | `f1, f2?, ... f6?` (`fn`)                      | L3    | Applies `f1` in single-primed sections (`chorus'`), `f2` in double-primed (`chorus''`), etc.                                                                                    |
| `bysec`                                                     | generator | `map` (`C`, e.g. `'verse:.6 *:.9'`)            | L3    | Constant value per section with optional `*` default; works with numeric controls and `.scale(...)`.                                                                            |
| `once` / `during` / `enter` / `exit` / `fadein` / `fadeout` | method    | cycle bounds (`C`) & optional `f` (`fn`)       | L3    | Explicit cycle-window gating, one-shot playback, and linear gain fades.                                                                                                         |
| `label`                                                     | method    | `name` (`C`)                                   | L2    | Attaches a stable track name for mixers, diagnostics, and diffs.                                                                                                                |

#### Idiomatic Example (Full Multi-Section Arrangement with Cross-Layer Composition)

```js
setcpm(100 / 4);
song("intro@4 verse@8 chorus@8 verse'@8 chorus'@8 outro@4", 'once');
tempomap('0:25 36:25 40:16');

// Layer 1 (Instrument) & Layer 3 (Rendering) reusable helpers
const warmPad = (x) => x.s('choir').voicetype('alto').vowel('<ah oo>').attack(0.25).release(0.8);
const hall = (x) => x.orbit(1).space('model').spaceshape('box').spacesize(20).spacemat('stone').room(0.4);

// Layer 2 (Choreography): explicit ABC + procedural patterns + song form
const hook = abc('M:4/4\nL:1/8\nK:Dm\n| D2 F A d2 c A | G2 F E D4 |');
const bassline = note('<d2 d2 f2 c2>').s('sawtooth');

drums: s('bd*2 sd, hh*8')
  .gain(bysec('verse:.6 *:.85'))
  .exceptSections('intro outro')
  .atEnd(1, (x) => x.ply(2));
bass: bassline.lpf(env('300 2200', 'section')).exceptSections('intro');
lead: hook
  .s('triangle')
  .sections('chorus')
  .variant((x) => x.transpose(12))
  .hall();
pad: note('<[d3,f3,a3] [c3,e3,g3]>').warmPad().gain(env('0 0.35@3 0.1', 'song')).sections('intro chorus outro').hall();
```

---

## 4. Implementation & Test Architecture

### 4.1 Package & File Map

| Layer           | Package                 | Key Source Files                                                            | Responsibility                                                                                                                |
| :-------------- | :---------------------- | :-------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **Pure Core**   | `@tartlet/time`         | `rational.ts`, `span.ts`, `tempo.ts`, `json.ts`                             | Exact `Rational`, `TimeSpan`, `TempoCurve`, `[n, d]` JSON codec                                                               |
| **Pure Core**   | `@tartlet/random`       | `index.ts`                                                                  | Stateless `hash64`, `rootSeed`, 52-bit `draw`                                                                                 |
| **Pure Core**   | `@tartlet/mini`         | `lexer.ts`, `parser.ts`, `ast.ts`                                           | Mini-notation lexer, parser, and AST                                                                                          |
| **Pure Core**   | `@tartlet/syntax`       | `lexer.ts`, `parser.ts`, `lines.ts`, `tree.ts`                              | Closed Tartlet expression & directive parser                                                                                  |
| **Pure Core**   | `@tartlet/registry`     | `registry.ts`, `tonal.ts`, `symphonic.ts`                                   | Single source of truth for all choreography entries, 24 scales, layout/sieve/lsys parsers                                     |
| **Pure Core**   | `@tartlet/ir`           | `index.ts`, `codec.ts`                                                      | Typed `Program`, `PatternNode`, `ScoreNode`, `ScoreEventIR`, `DEFAULT_LIMITS`                                                 |
| **Pure Core**   | `@tartlet/check`        | `check.ts`, `repair.ts`                                                     | Typechecking, user-function inline expansion, `song`/`tempomap`/`bysec`/`abc` lowering, diagnostics                           |
| **Pure Core**   | `@tartlet/core`         | `pattern.ts`, `mini.ts`, `compile.ts`, `sanity.ts`                          | Pattern algebra, Bjorklund `euclid`, `compileScoreNode` ($O(\log N)$), `arrangeSections`                                      |
| **Pure Core**   | `@tartlet/score`        | `types.ts`, `pitch.ts`, `commands.ts`, `lower.ts`, `codec.ts`, `library.ts` | `ScoreDocument`, immutable edit commands, `ScoreHistory`, lowering, `freezeEventsToScore`, JSON codec, built-in score library |
| **Pure Core**   | `@tartlet/abc`          | `parse.ts`, `print.ts`                                                      | Bidirectional ABC parser and printer                                                                                          |
| **Interchange** | `@tartlet/exchange`     | `midi.ts`, `musicxml.ts`                                                    | Pure SMF Type 1 MIDI and MusicXML import/export                                                                               |
| **UI**          | `@tartlet/score-editor` | `editor.ts`, `engraver.ts`, `pianoroll.ts`, `tooltips.ts`                   | Zero-dependency pure SVG Sheet Music engraver, SVG Piano Roll, ABC/JSON editors, `scoreToTartletSource`                       |
| **UI Host**     | `apps/playground`       | `src/main.ts`, `src/panels.ts`                                              | Mounts `@tartlet/score-editor`, wires audition, playback, `Send to Tartlet Code`, and v1 `onRequestFreeze`                    |

### 4.2 Current Test Coverage Matrix

| Test Kind                            | Existing Test Files                                                                                                                                                                                                                                                                           | What Is Verified Today                                                                                                                                                                                                                    |
| :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rational & Tempo**                 | `packages/time/test/rational.test.ts`, `tempo.test.ts`                                                                                                                                                                                                                                        | Exact arithmetic, `BigInt` promotion, `parseDecimal`, `TempoCurve` integral & inverse `cycle(seconds)`.                                                                                                                                   |
| **P (Parse)**                        | `packages/mini/test/parse.test.ts`, `packages/syntax/test/parse.test.ts`                                                                                                                                                                                                                      | Mini-notation grammar, closed expression syntax, user functions, directives.                                                                                                                                                              |
| **X & R (Diagnostics & Rejection)**  | `packages/check/test/reject.test.ts`, `abc.test.ts`, `realtime-params.test.ts`                                                                                                                                                                                                                | `E-LIMIT-EXPAND`, `E-NAME-DUP`, `E-ARG-MISSING`, `E-ARG-SCALE`, `E-ARG-GRAMMAR`, `E-ABC-SYNTAX`, `I-SONG-LENGTH`, `W-SONG-UNUSED`, `W-RANGE`, forbidden JS constructs.                                                                    |
| **E (Golden Events)**                | `packages/core/test/mini-rows.test.ts`, `mini-t1.test.ts`, `mini-t2.test.ts`, `realtime-params.test.ts`; `packages/conformance/test/expr*.test.ts`, `functions.test.ts`, `library.test.ts`, `song.test.ts`, `song-p2p5.test.ts`, `song-p6p7.test.ts`, `symphonic.test.ts`, `fixtures.test.ts` | Hand-written rational-time event expectations for mini-notation, combinators, stdlib transforms, user functions, symphonic generators, and `song()`/`tempomap()`.                                                                         |
| **L (Algebraic Laws)**               | `packages/core/test/laws.test.ts`                                                                                                                                                                                                                                                             | `fast-check` property tests verifying purity, span-splitting, and containment over 15 `SOURCES` and 23 `BUILT` transforms (including `arrangeSections`, `phaseShift`, `grid`, `swingBy`, `shuffle`, `within`, `chunk`, `zoom`, `linger`). |
| **D (Determinism & Edit Stability)** | `packages/conformance/test/expr-t1.test.ts`, `expr-t2.test.ts`; `packages/random/test/random.test.ts`                                                                                                                                                                                         | Same seed → identical events; distinct seeds → distinct draws; downstream edits or sibling track edits never perturb earlier draws.                                                                                                       |
| **Z-10 (Codec & Interchange)**       | `packages/ir/test/codec.test.ts`; `packages/score/test/score.test.ts`; `packages/abc/test/abc.test.ts`; `packages/exchange/test/exchange.test.ts`                                                                                                                                             | Round-trip JSON/ABC/MIDI/MusicXML serialization and strict rejection of prototype pollution, invalid enums, and oversized denominators.                                                                                                   |
| **Registry & Tonal**                 | `packages/registry/test/registry.test.ts`, `layout.test.ts`, `symphonic.test.ts`, `tonal-realtime.test.ts`                                                                                                                                                                                    | Registry uniqueness, layout/sieve/lsys parsers, scale/pitch conversion.                                                                                                                                                                   |

### 4.3 Required Tests for Upcoming Procedural-to-Score Bake & UI Work

Before marking the upgraded Procedural-to-Score Bake workflow or Choreography UI panels complete, add:

1. **Bake Determinism & Exact Rational Preservation (`packages/score/test/bake.test.ts`)**:
   - Identical `(source, trackId, span, seed)` yields bit-identical `ScoreDocument` JSON.
   - Exact rational onsets/durations (triplets `1/12`, dotted values `3/8`, compound meters) convert into `NoteItem`s without float drift when exact mode is selected, and split cleanly across measure boundaries with `tieStart`/`tieEnd`.
2. **Enharmonic Spelling & Voice Separation (`packages/score/test/bake.test.ts`)**:
   - Diatonic pitch spelling follows the target `KeySignature` (e.g., `B♭4` in `F major` / `D minor`, `A♯4` in `B major`).
   - Overlapping polyphonic notes with staggered durations separate into distinct `Voice`s rather than dropping or truncating notes.
   - Sub-grid micro-events report exact quantization statistics (`snappedCount`, `maxShiftCycles`) when quantized.
3. **Score Editor & Choreography UI Tests (`packages/score-editor/test/`, `apps/playground/test/`, `e2e/`)**:
   - Unit tests for `scoreToTartletSource` round-trip validity through `check()`.
   - Unit tests for Live Procedural Preview rendering, provenance range mapping, and Arrangement Timeline section geometry.
   - Playwright E2E flow covering: authoring in DSL → previewing compiled events → baking to Score Editor → editing notes/ties → emitting back to Tartlet `abc(...)` with zero check errors.

---

## 5. User Interface Architecture & Roadmap

### 5.1 Current Implemented UI: `@tartlet/score-editor`

Tartlet already ships a strong, zero-dependency notation editor in `packages/score-editor/` mounted in `apps/playground/src/main.ts`:

- **Four Synchronized Views (`ScoreViewMode`)**:
  - **Sheet Music (`engraver.ts`)**: Custom pure SVG engraver supporting clefs, key/time signatures, noteheads, stems, beams, accidentals, dots, ties, articulations, dynamics, lyrics, and clickable layout hit-testing (`LayoutIndex`).
  - **Piano Roll (`pianoroll.ts`)**: Interactive SVG piano roll (`C2`–`C6`, MIDI `36..84`) synchronized with the active part and playhead.
  - **ABC View** & **Score JSON View**: Direct inspect/edit views synced through `@tartlet/abc` and `@tartlet/score` codecs.
- **Direct Manipulation & Workflow**:
  - Duration palette (`32nd`..`Whole`, keyboard shortcuts `1`–`6`), key/time signature presets, chord building, respelling, dots, ties, articulations, dynamics, lyrics, and full undo/redo (`ScoreHistory`).
  - Built-in `SCORE_LIBRARY` starter pieces and MIDI / MusicXML import & export (`@tartlet/exchange`).
  - **Cross-Layer Integration**: Custom instruments saved in Instrument Studio (`CustomInstrumentOption`) appear directly in the part instrument selector; **Live Audition** (`onAudition`) triggers notes through `<tartlet-player>`; **Play Score** (`onPlayScore`) and **Send to Tartlet Code** (`onSendToCode`) emit clean `abc(...)` Tartlet DSL (`scoreToTartletSource`).
  - **Initial v1 Freeze Hook (`onRequestFreeze`)**: Currently queries cycles `[0, 4)` of the compiled program and calls `freezeEventsToScore` with hardcoded 4 measures, 1/16 quantization, single voice, and no measure-boundary tie splitting.

### 5.2 Target Choreography UI Roadmap (Bridging Procedural & Notation)

Following Pillar 4 (the Four-Action Panel Loop: **Configure/Author → Live Audition → Inspect/Sync → Emit/Insert DSL**) in [layered-strategy-architecture.md](layered-strategy-architecture.md#pillar-4-user-interface-standard), three tightly integrated extensions close the Choreography UI gap:

#### 1. Live Procedural Preview (Read-Only Compiled View)

- **Goal**: Give procedural DSL tracks (mini-notation, Euclidean/stochastic rules, user functions) the same immediate visual clarity that explicit scores enjoy.
- **Design**:
  - Query `@tartlet/worker` over a selectable cycle window (e.g., `0..4`, `4..8`, or the active `song` section) with `provenance: true`.
  - Render the resulting `Event<ControlMap>[]` in a read-only **Piano Roll / Rhythm Grid** (with an optional **Auto-Engraved Staff Preview** toggle for pitched tracks).
  - **Provenance Highlighting**: Hovering or clicking a rendered event highlights the generating UTF-16 source range in `code-editor.ts`; a live playhead tracks `<tartlet-player>`.
  - **Seed & `param(...)` Scrubber**: Allow composers to step through named seeds (`.seed(...)`) and scrub live `param(...)` controls while watching stochastic patterns (`?`, `|`, `degradeBy`, `shuffle`) update deterministically in real time.

#### 2. Configurable Freeze / Bake Procedural Sequence to Score ("Import Track to Score Editor")

- **Goal**: Upgrade the v1 4-bar `onRequestFreeze` button into a full, predictable bridge from procedural rules to explicit bar-by-bar engraving.
- **Design**:
  - **Import Dialog**: Select source track (or user-function call), cycle range `[start, end)`, seed, target `TimeSignature` / `KeySignature` / `ClefKind`, and quantization mode (`Exact Rational` vs. grid `1/8`, `1/12`, `1/16`, `1/32`).
  - **Engine Upgrade (`freezeEventsToScore`)**: Preserve exact rational durations where representable, split notes crossing barlines into tied `NoteItem`s (`tieStart`/`tieEnd`), separate overlapping polyphonic notes into distinct `Voice`s, spell pitches diatonically against the target `KeySignature`, and display a concise quantization drift report if any micro-events were snapped.
  - **Explicit One-Way Provenance**: Label baked parts clearly (e.g., `Baked from lead [0..8) @ seed "take-a"`) and optionally preserve the originating DSL expression as a recipe comment so composers can re-bake or compare later while freely editing articulations, ties, dynamics, and lyrics in Sheet Music.

#### 3. Song & Section Arrangement Timeline

- **Goal**: Make long-form `song(...)` and `tempomap(...)` compositions visually navigable without counting cycles by hand.
- **Design**:
  - When `Program.settings.song` or `tempomap` is present, display a compact horizontal **Arrangement Strip** dockable above or beside the editor/score panel.
  - Render proportional blocks for each named section (`intro`, `verse`, `chorus`, `chorus'`, `outro`) with cycle counts and computed wall-clock duration from `I-SONG-LENGTH`.
  - Overlay the `tempomap` CPM curve (using `TempoCurve`) and per-track activity lanes showing `.sections(...)` / `.exceptSections(...)` coverage (and highlighting any `W-SONG-UNUSED` gaps).
  - Support **click-to-seek** to any section boundary and **one-click section loop** for focused editing and auditioning.

---

## 6. Related Documentation

- [layered-strategy-architecture.md](layered-strategy-architecture.md) — Overarching three-layer strategy model and Four Pillars engineering standards.
- [score_editor_and_expressions.md](score_editor_and_expressions.md) — Deep dive into the multi-expression score architecture and `@tartlet/score-editor`.
- [language.md](language.md) — Complete Tartlet DSL and mini-notation reference.
- [language_extensions.md](language_extensions.md) — User-defined functions, `.apply(...)`, and standard-library transforms (`TS-48`, `TS-53`–`TS-60`).
- [compotitions.md](compotitions.md) — Guide to `song(...)`, `.sections(...)`, `bysec(...)`, `.atStart()`/`.atEnd()`, `.variant()`, and `tempomap(...)`.
- [symphonic.md](symphonic.md) — Long-form `form(...)`, mathematical generators (`ints`, `sieve`, `lsys`, `row`), and contrapuntal/minimalist transforms.
- [model.md](model.md) — Exact rational time, determinism, and safety semantics.
- [testing.md](testing.md) — Test matrix (`P`/`E`/`L`/`D`/`X`/`R`/`Z-10`) and golden-expectation rules.
