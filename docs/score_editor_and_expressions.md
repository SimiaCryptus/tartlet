# Design Proposal: Sheet-Music Editor & Multi-Expression Composition Architecture

**Status: proposal.** Nothing on this page is implemented yet. This document diagnoses why the Strudel expression language is currently both **overcredited** and **limiting** in Tartlet, and recommends a concrete architecture to evolve Tartlet into a **multi-expression music composition platform** anchored by a full-featured, interactive **sheet-music editor UI** and a canonical **Score / Melody IR**.

Each change that touches `@tartlet/ir`, `@tartlet/core`, `@tartlet/registry`, or `@tartlet/check` will need corresponding `TS-n` entries in `spec-issues.md`, an ADR where grammar or IR versioning changes (`tartlet/2`), and tests following [testing.md](testing.md). UI and interchange packages (`@tartlet/score-editor`, `@tartlet/exchange`) live outside the core path.

---

## 1. Diagnosis: Why Strudel Is Overcredited and Limiting

### 1.1 Overcredited: Strudel Is Only One Front-End, Not Tartlet's Identity

Today, Tartlet's README, playground copy, and format docs describe Tartlet primarily as a runtime for _"compositions written in the Strudel language family."_ That framing obscures what Tartlet actually is.

The hardest, most valuable parts of Tartlet have **nothing to do with Strudel**:

- **Exact rational time** (`@tartlet/time`) with bigint fallback and zero floating-point drift;
- **Pure, deterministic, counter-seeded event queries** (`@tartlet/core`, `@tartlet/random`) obeying span-splitting and containment laws;
- **Prototype-free, sandbox-safe Music IR** (`@tartlet/ir`) with bounded budgets and per-track fault isolation;
- **A deep Web Audio synthesis and acoustic engine** (`@tartlet/webaudio`, `@tartlet/samples`, `@tartlet/registry`): ADSR, FM, unison, vocal/choir phoneme synthesis (`syl`), binaural/HRTF spatialization, linear-phase FIR, STFT spectral effects, deterministic acoustic cavity/room IR rendering, calibrated WAV sample banks and URL clips, and a non-bypassable master safety chain;
- **Long-form composition & live interactivity**: `song`, `tempomap`, `form`, `bysec`, `env`, live `param(...)` controls, and realtime `noteOn` / `updateVoice` / `noteOff` voice handles (already powering `apps/synth-keyboard` and `apps/theremin`).

Strudel's cycle-subdivision mini-notation is merely **one input syntax** that currently monopolizes the front end of this engine. Worse, `MiniNode` is embedded directly inside `@tartlet/ir` (TS-13), coupling the IR, playground editor, and AI assistant to a single live-coding paradigm.

### 1.2 Limiting: Where Strudel Mini-Notation Breaks Down for Melody Design

Strudel and TidalCycles mini-notation were invented for **live-coding rhythmic loops**, where subdividing a fixed cycle (`"bd*2 [~ bd] sd ~"`) is fast to type. For **melody design, harmonic writing, and structured composition**, however, mini-notation imposes severe structural friction:

| Musical Need                             | Strudel Mini-Notation Experience                                                                                                                                                   | Why It Hurts Composition & Tooling                                                                                               |
| :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| **Explicit note durations**              | Implicit subdivision: adding a note to `"c4 d4 e4"` silently shrinks every other note from `1/3` to `1/4`. Dotted rhythms require awkward `@` weights (`c4@3 d4@1`).               | Composers think in beat durations (quarter, dotted eighth, half), not cycle-fraction ratios that shift on every edit.            |
| **Ties across beats & barlines**         | No first-class tie primitive; holding a note across a cycle boundary requires `.slow()` or awkward `cat`/`arrange` workarounds.                                                    | Syncopated melodies, suspensions, and multi-bar phrases are unnatural to author and nearly impossible to read.                   |
| **Key signatures & enharmonic spelling** | `noteToMidi` collapses `F#4` and `Gb4` immediately to MIDI `66` (even though `ir.Pitch` defines a `name` variant). No key-signature context on `note(...)`.                        | Destroys diatonic spelling needed for readable sheet music, transposition, and harmonic analysis.                                |
| **Multi-voice polyphony**                | Comma-stacking `[c4 e4, g3 ~]` couples voices to the same bracket tree.                                                                                                            | Writing independent soprano/alto or piano left/right-hand rhythms on one staff becomes unreadable bracket soup.                  |
| **Expressive markings**                  | Staccato, tenuto, accents, dynamics (`pp`–`ff`), crescendos/hairpins, slurs, and fermatas must be hand-coded as parallel `.legato()`, `.velocity()`, and `.gain(env(...))` chains. | Expression is decoupled from the notes it belongs to; editing the melody desynchronizes the expression strings.                  |
| **Lyrics & vocal alignment**             | Tartlet has a rich vocal `syl(...)` engine, but syllables must be aligned in a separate mini-notation string parallel to `note(...)`.                                              | Adding or removing one melody note shifts every subsequent syllable out of sync.                                                 |
| **Visual editing & round-tripping**      | Mini-notation is a lossy, string-encoded micro-DSL.                                                                                                                                | You cannot drag a note, split a beat, add a tie, or insert a triplet in a UI and round-trip cleanly into idiomatic Strudel text. |
| **LLM melody generation**                | LLMs frequently miscount cycle subdivisions, bracket depths, and cross-track alignment in Strudel strings.                                                                         | Benchmarks show LLMs are far stronger at **ABC notation** and structured score formats for tonal melodies and lead sheets.       |

### 1.3 Recommendation in One Sentence

**Promote Tartlet from a "Strudel runtime" to a syntax-agnostic, multi-expression music platform**, introducing a first-class **Score / Melody IR (`@tartlet/score`)**, a full-featured **interactive sheet-music editor (`@tartlet/score-editor`)**, and **multiple co-equal expression front-ends** (Sheet Music UI, Piano Roll / Step Grid, ABC Notation, Score JSON, MusicXML/MIDI interchange, and Strudel Pattern Expressions) that all compile to the same deterministic `@tartlet/core` event stream and can compose with one another.

---

## 2. Target Architecture: Multi-Expression Pipeline

Instead of forcing every musical idea through `@tartlet/syntax` → `@tartlet/mini`, Tartlet separates **authoring representations** from **canonical Music IR** and **deterministic playback**:

```mermaid
flowchart TB
    subgraph Authoring["Authoring & Expression Front-Ends (Polyglot)"]
        UI_Sheet["Sheet-Music Editor UI<br/>(VexFlow 5 SVG + SMuFL)"]
        UI_Roll["Piano Roll & Drum Grid UI<br/>(Velocity, Nudge, Automation)"]
        Lang_ABC["ABC Notation<br/>(@tartlet/abc)"]
        Lang_ScoreJSON["Canonical Score JSON<br/>(.tartlet.score.json)"]
        Lang_Strudel["Strudel Pattern DSL<br/>(@tartlet/syntax + @tartlet/mini)"]
        IO_Exchange["MusicXML / MIDI Import<br/>(@tartlet/exchange)"]
    end

    subgraph ScoreLayer["Canonical Melody & Score Layer (@tartlet/score)"]
        ScoreDoc["ScoreDocument<br/>(Immutable, Rational Time, Spelled Pitches,<br/>Measures, Voices, Ties, Articulations, Lyrics)"]
        Cmd["Command / Patch Engine<br/>(Undo/Redo, Quantize, Voice Validation)"]
    end

    subgraph CorePipeline["Deterministic Runtime (Pure Core → Audio)"]
        Check["@tartlet/check<br/>(Validation, Budgets, Diagnostics)"]
        IR["@tartlet/ir (tartlet/2)<br/>(PatternNode + ScoreNode + Controls)"]
        Core["@tartlet/core<br/>(Pure Query Functions, O(log N) Score Query)"]
        Sched["@tartlet/schedule<br/>(Lookahead Rational → Audio Seconds)"]
        Audio["@tartlet/webaudio<br/>(Synth, Vocals, Acoustics, Samples, Safety Chain)"]
    end

    UI_Sheet <-->|"Bidirectional Commands"| Cmd
    UI_Roll <-->|"Bidirectional Commands"| Cmd
    Lang_ABC <-->|"Parse / Print"| ScoreDoc
    Lang_ScoreJSON <-->|"Encode / Decode"| ScoreDoc
    IO_Exchange -->|"Import"| ScoreDoc
    Cmd <--> ScoreDoc

    ScoreDoc -->|"Lower / Embed"| Check
    Lang_Strudel -->|"Parse"| Check
    Check --> IR
    IR --> Core
    Core --> Sched
    Sched --> Audio
    UI_Sheet -.->|"Live Audition (noteOn) & Playhead"| Audio
```

### Sacred Invariants Preserved

Every architectural rule in [architecture.md](architecture.md) and [model.md](model.md) remains intact:

1. **Exact rational time everywhere.** Every note onset, duration, tuplet ratio, and measure length in `ScoreDocument` uses `@tartlet/time` `Rational`. Floating-point seconds appear only in `@tartlet/schedule`.
2. **Core stays pure and DOM-free.** `@tartlet/score` and `@tartlet/abc` compile under `tsconfig.core.json` (no DOM, no `Math.random`, no `Date.now`, no `eval`, prototype-free maps).
3. **Query locality ($O(\log N)$).** Querying a compiled `ScoreNode` over span `[a, b)` binary-searches measure offsets and event spans directly — never replaying from cycle `0`. Span-splitting and containment laws (`laws.test.ts`) hold identically for scores and patterns.
4. **Composability across paradigms.** A melody authored in the Sheet-Music Editor or in ABC notation is a first-class `Pattern<ControlMap>` inside Tartlet: it can be routed through `.s('voice')`, `.space('model')`, `.every(4, invert)`, `.canon(2, 1/2, 7)`, or placed inside a `song(...)` timeline alongside Strudel drum tracks.
5. **Non-bypassable safety & budgets.** Scores enforce static caps (`maxMeasures`, `maxScoreEvents`, `maxVoicesPerStaff`) and share the master limiter and polyphony budget.

---

## 3. Part 1: Canonical Score & Melody Data Model (`@tartlet/score`)

To support a real sheet-music editor without losing notation fidelity, Tartlet needs a dedicated, pure, immutable score model that captures **both musical semantics (for playback)** and **notational spelling (for engraving)** — without storing pixel coordinates or font metrics.

### 3.1 Core Data Types

```ts
import type { Rational } from '@tartlet/time';

export type ScoreId = string; // deterministic/stable element id for hit-testing & diffs

export interface SpelledPitch {
  readonly letter: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
  /** Semitone alteration: -2 (bb), -1 (b), 0 (natural), +1 (#), +2 (x). */
  readonly accidental: -2 | -1 | 0 | 1 | 2;
  /** Scientific pitch octave (C4 = middle C = MIDI 60). */
  readonly octave: number;
  /** Optional microtonal offset in cents (-50..50) for expressive/non-12TET work. */
  readonly cents?: number;
  /** Force explicit cautionary/courtesy accidental in engraving. */
  readonly showAccidental?: boolean;
}

export type ClefKind = 'treble' | 'bass' | 'alto' | 'tenor' | 'percussion' | 'treble-8vb';

export interface TimeSignature {
  readonly beats: number; // e.g. 4, 3, 6, 7
  readonly beatUnit: number; // power of 2: 2, 4, 8, 16
  /** Optional grouping for asymmetric meters (e.g. [2, 2, 3] for 7/8). */
  readonly beamGroups?: readonly number[];
}

export interface KeySignature {
  /** Circle of fifths: -7 (Cb) to +7 (C#). */
  readonly fifths: number;
  readonly mode: 'major' | 'minor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'locrian';
}

export type Articulation =
  | 'staccato' // legato ≈ 0.45
  | 'staccatissimo' // legato ≈ 0.25
  | 'tenuto' // legato ≈ 0.98
  | 'accent' // velocity × 1.25
  | 'marcato' // velocity × 1.35, legato ≈ 0.65
  | 'fermata'; // optional playback stretch or advisory

export type DynamicMark = 'ppp' | 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff' | 'fff';

export interface TupletSpec {
  readonly actual: number; // e.g. 3 (notes played)
  readonly normal: number; // e.g. 2 (in the time of 2)
  readonly groupId: ScoreId;
}

export interface NoteItem {
  readonly id: ScoreId;
  readonly kind: 'note';
  readonly pitches: readonly SpelledPitch[]; // 1 for single note, >1 for chord
  /** Exact rational duration in whole-note units (quarter = 1/4, dotted eighth = 3/16, 8th triplet = 1/12). */
  readonly duration: Rational;
  /** Display base value before dots/tuplet (e.g. 1/4, 1/8) for lossless engraving. */
  readonly baseDuration: Rational;
  readonly dots: 0 | 1 | 2;
  readonly tuplet?: TupletSpec;
  readonly tieStart?: boolean;
  readonly tieEnd?: boolean;
  readonly slurStart?: readonly ScoreId[];
  readonly slurEnd?: readonly ScoreId[];
  readonly articulations?: readonly Articulation[];
  readonly dynamic?: DynamicMark;
  /** Optional vocal lyric/syllable wired directly to Tartlet's `syl` control! */
  readonly lyric?: {
    readonly text: string; // Display lyric ("hel-", "lo")
    readonly phoneme?: string; // Explicit Tartlet `syl` override ("heh", "loh")
    readonly melisma?: boolean; // Holds previous vowel (`_`)
  };
  /** Optional explicit per-note Tartlet control overrides (velocity, nudge, pan, lpf, etc.). */
  readonly controls?: ReadonlyMap<string, number | string>;
}

export interface RestItem {
  readonly id: ScoreId;
  readonly kind: 'rest';
  readonly duration: Rational;
  readonly baseDuration: Rational;
  readonly dots: 0 | 1 | 2;
  readonly tuplet?: TupletSpec;
  readonly wholeMeasure?: boolean;
}

export type VoiceItem = NoteItem | RestItem;

export interface Voice {
  readonly id: ScoreId;
  readonly stemDirection?: 'auto' | 'up' | 'down';
  readonly items: readonly VoiceItem[];
}

export interface Measure {
  readonly id: ScoreId;
  readonly timeSignature?: TimeSignature; // only present when changing
  readonly keySignature?: KeySignature; // only present when changing
  readonly clef?: ClefKind; // only present when changing
  readonly tempoBpm?: Rational; // quarter-note BPM change
  readonly repeatStart?: boolean;
  readonly repeatEnd?: number; // repeat count (default 2)
  readonly volta?: readonly number[]; // 1st/2nd endings
  readonly rehearsalMark?: string; // e.g. "A", "Chorus"
  readonly voices: readonly Voice[];
}

export interface Staff {
  readonly id: ScoreId;
  readonly clef: ClefKind;
  readonly measures: readonly Measure[];
}

export interface Part {
  readonly id: ScoreId;
  readonly name: string; // e.g. "Lead Vocal", "Piano", "Cello"
  /** Tartlet sound/instrument chain applied to this part (e.g. sound, voice, sample bank, DSP presets). */
  readonly instrument: {
    readonly sound: string; // e.g. "triangle", "voice", "rhodes"
    readonly controls?: ReadonlyMap<string, number | string>;
    /** Optional Tartlet transform expression string applied after score lowering (e.g. ".room(0.4).space('hall')"). */
    readonly fxChain?: string;
  };
  readonly staves: readonly Staff[]; // 1 for melody, 2 for grand staff (piano)
  readonly muted?: boolean;
  readonly solo?: boolean;
}

export interface Hairpin {
  readonly id: ScoreId;
  readonly partId: ScoreId;
  readonly staffIndex: number;
  readonly kind: 'crescendo' | 'decrescendo';
  readonly startItemId: ScoreId;
  readonly endItemId: ScoreId;
  readonly targetDynamic?: DynamicMark;
}

export interface ScoreDocument {
  readonly schemaVersion: 'tartlet-score/1';
  readonly title?: string;
  readonly composer?: string;
  readonly defaultTempoBpm: Rational;
  readonly parts: readonly Part[];
  readonly hairpins: readonly Hairpin[];
}
```

### 3.2 Musical Time Mapping: Measures to Tartlet Cycles

Tartlet's core engine measures time in **cycles** (`Rational`). A clean, exact convention connects scores to cycles:

- **1 measure = 1 cycle** when all measures share the same time signature, OR more generally **1 whole-note = 1 cycle** (so a `4/4` measure spans `[0, 1)`, a `3/4` measure spans `[0, 3/4)`, and a `6/8` measure spans `[0, 3/4)`).
- **Recommended default: 1 whole-note = 1 cycle (`wholeNotePerCycle = 1`)** for scores with mixed meters. Under this mapping:
  - A quarter note is always `1/4` cycle regardless of whether the measure is `3/4`, `4/4`, or `5/4`.
  - Tempo `BPM` (quarter notes per minute) maps cleanly to `cps = BPM / 240` (exact rational: 120 BPM = `1/2` cps, matching Strudel's `setcpm(120 / 4)`!).
  - Mixed-meter transitions (`4/4` → `3/4` → `7/8`) preserve constant beat pulse automatically without tempo hacks.
  - A `ScoreNode` in `@tartlet/ir` carries its total rational length `totalCycles`, so it can either loop or play `.once()` and integrate seamlessly with `song(...)`, `form(...)`, and `tempomap(...)`.

### 3.3 Expressive Lowering: Ties, Articulations, Dynamics, and Lyrics

When `@tartlet/score` lowers a `Part` to `@tartlet/ir` / `@tartlet/core` events:

- **Ties (`tieStart` → `tieEnd`)**: Consecutive tied notes of the same pitch are merged into a **single `Event`** whose `whole` spans from the first onset to the final tied note's end — no re-attack across beats or barlines.
- **Slurs**: Increase effective `legato` (e.g. `1.0` with gentle overlap or `mono` + `glide` when enabled on monophonic patches).
- **Articulations**: Map deterministically to existing Tartlet controls (`staccato` → `legato: 0.45`, `accent` → `velocity *= 1.25`, `tenuto` → `legato: 0.98`), overridden cleanly if the user sets explicit per-note `controls`.
- **Dynamics & Hairpins**: Map `ppp..fff` to a calibrated velocity curve (`0.18..1.0`) and interpolate linearly across hairpin spans using exact rational progress `t ∈ [0, 1]`.
- **Lyrics → Tartlet `syl`**: Because lyrics live _on the `NoteItem`_, vocal parts automatically emit `syl` (and `_` for melismas) synchronized with exact note onsets and durations. Editing the melody never desynchronizes the lyrics.
- **IR Integration (`ScoreNode`)**: Rather than exploding a 64-bar score into thousands of nested `CombineNode`s (`timecat`/`stack`), add a compact `ScoreNode` to `@tartlet/ir` (`tartlet/2`) containing a flat, sorted array of resolved `ScoreEvent`s per part (with `begin: Rational`, `end: Rational`, `midi: number`, `controls`, and `itemId` provenance). Compiling `ScoreNode` into a `Pattern<ControlMap>` uses binary search on `begin`/`end`, guaranteeing $O(\log N + k)$ query time and full compatibility with every existing Tartlet transform (`.fast`, `.rev`, `.transpose`, `.invert`, `.canon`, `.every`, etc.).

---

## 4. Part 2: Multiple Forms of Expression (Polyglot Front-Ends)

Different musical tasks want different notations. Forcing melodies into Strudel is just as wrong as forcing Euclidean polyrhythms into 5-line staff notation. Tartlet should support **multiple first-class forms of expression** that interoperate cleanly:

| Expression Form                              | Best For                                                                                                   | Sync with `ScoreDocument`                    | LLM Friendliness                                  | Role in Tartlet                                                      |
| :------------------------------------------- | :--------------------------------------------------------------------------------------------------------- | :------------------------------------------- | :------------------------------------------------ | :------------------------------------------------------------------- |
| **1. Sheet-Music Editor UI**                 | Melodies, harmonies, rhythms, ties, dynamics, lyrics, sight-reading, classical/jazz/choral/pop authoring   | **Canonical (Bidirectional)**                | Indirect (edits canonical model)                  | Primary visual melody & score workbench                              |
| **2. Piano Roll & Step Grid UI**             | Velocities, micro-timing (`nudge`), control curves (`lpf`, `gain`), drum kits, non-staff users             | **Canonical (Bidirectional)**                | Indirect                                          | Complementary direct-manipulation view synchronized with Sheet Music |
| **3. ABC Notation (`@tartlet/abc`)**         | Fast text melody entry, lead sheets, folk/pop/classical themes, LLM composition, Markdown embedding        | **Bidirectional (Parse ↔ Print)**            | **Excellent** (compact, huge pre-training corpus) | Primary text notation for melodies; embeddable via `abc(...)`        |
| **4. Canonical Score JSON**                  | Lossless persistence, albums, version control diffs, programmatic generation, `<tartlet-player>` embedding | **Native (1:1)**                             | Good (with JSON Schema)                           | Machine-readable, lossless score interchange format                  |
| **5. MusicXML & MIDI (`@tartlet/exchange`)** | Importing/exporting to MuseScore, Dorico, Sibelius, Finale, Logic, Ableton                                 | **Import / Export**                          | Poor raw; great via tools                         | Ecosystem interoperability                                           |
| **6. Strudel Pattern DSL**                   | Live-coding loops, Euclidean rhythms, polymeters, generative transforms, sound design chains               | **Composable** (wraps or layers with scores) | Good for loops/FX                                 | Right-sized as Tartlet's _algorithmic & rhythmic pattern_ language   |

### 4.1 ABC Notation Front-End (`@tartlet/abc`)

ABC notation is uniquely suited as Tartlet's **primary textual melody language** alongside Strudel:

- **Explicit durations & barlines**: `| C2 D E | F3/2 G/ A2 |` — adding a note does not mutate neighboring durations.
- **Native musical context**: Headers declare meter (`M:4/4`), default note length (`L:1/8`), key (`K:Dmin`), tempo (`Q:1/4=108`), multiple voices (`V:1`, `V:2`), chord symbols (`"Dm7"`), ties (`-`), slurs (`(...)`), tuplets (`(3ABC`), dynamics (`!mf!`, `!<(! ... !<)!`), articulations (`.C` staccato), and aligned lyrics (`w: Hel-lo world`).
- **Proven LLM strength**: Models like ChatMusician and general frontier LLMs generate far more coherent, singable, harmonically grounded melodies in ABC than in Strudel mini-notation, using a fraction of the tokens of MusicXML.
- **Two usage modes**:
  1. **Standalone ABC document** (in the playground or `<tartlet-player lang="abc">`): parses directly to `ScoreDocument` → playable and editable in the Sheet-Music Editor immediately.
  2. **Embedded inside a Tartlet composition**:
     ```js
     setcpm(108 / 4);
     song('intro@4 verse@8 chorus@8', 'once');

     const melody = abc(`
       M:4/4
       L:1/8
       K:Dmin
       | d2 f a g2 f e | d3 c A4 |
       w: Night falls soft-ly o-ver the hills
     `);

     lead: melody.s('voice').voicetype('alto').space('hall').sections('verse chorus');
     drums: s('bd(3,8), [~ sd]*2, hh*8?0.15').gain(0.75).sections('chorus');
     ```
     Notice how cleanly this bridges both worlds: **ABC (or the Sheet-Music Editor) authors the melody and lyrics**, while **Tartlet's expression chain handles synthesis, vocals, acoustics, song form, and rhythmic accompaniment**.

### 4.2 Piano Roll & Step/Drum Grid UI

A Sheet-Music Editor alone is not ideal for every track:

- Percussion tracks (`bd`, `sd`, `hh`, `cp`) and micro-timed grooves are faster to edit on a **Step / Drum Grid**.
- Fine-grained velocity sculpting, overlapping synth pads, and continuous parameter lanes (`lpf`, `gain`, `pan`) are faster on a **Piano Roll**.

Because both the Sheet-Music Editor and the Piano Roll operate on the **same `ScoreDocument` + Command Engine**, switching a track between Staff View and Piano Roll View is instant and lossless — moving a note in the Piano Roll updates its pitch/duration on the staff (preserving or smartly updating enharmonic spelling from the active key signature).

### 4.3 Hybrid Composition & "Code ↔ Score" Ergonomics

A key design pitfall in multi-view editors is trying to force arbitrary algorithmic code (like `n(ints('norgard', 8)).every(4, rev)`) into an editable staff. Be explicit about the boundary:

- **Score-backed tracks** (authored via Sheet Music, Piano Roll, ABC, or Score JSON) are **fully editable** in all visual views and can attach a **Tartlet FX / Transform chain** (instrument, filters, reverb, `.every(...)`, `.sections(...)`).
- **Algorithmic / Strudel tracks** (authored in Strudel DSL) render in the Sheet-Music / Piano Roll panel as **read-only live-transcribed preview tracks** (computed from querying the compiled pattern over the visible measure window, with an explicit _"Freeze to Editable Score"_ action that materializes N measures of events into a `ScoreDocument` for manual refinement!).

This gives composers an extraordinary workflow: **generate a motif or groove algorithmically with Strudel / `ints` / `lsys` → freeze 8 bars into the Sheet-Music Editor → refine the melody, ties, dynamics, and lyrics by hand → route back through Tartlet's vocal & acoustic engine.**

---

## 5. Part 3: Full-On Sheet-Music Editor UI (`@tartlet/score-editor`)

### 5.1 Engraving Engine Evaluation & Recommendation

| Engine               | Language          | License                                               | Engraving Quality                                                                                    | Interactive Editing Fit                                                                                              | Bundle / Runtime                                          |
| :------------------- | :---------------- | :---------------------------------------------------- | :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------- |
| **VexFlow 5**        | Native TypeScript | **MIT** (Apache-2.0 compatible)                       | High; full SMuFL / Bravura font support, automatic beaming, accidental spacing, tuplets, multi-voice | **Best** — fine-grained object API + SVG output lets us own state, hit-testing, and incremental measure re-rendering | Pure JS/TS + Bravura WOFF2 (~300 KB); CSP-safe, zero WASM |
| **Verovio**          | C++ (WASM)        | **GNU LGPL v3** (copyleft friction for modifications) | Publication-grade (MEI/MusicXML reflow)                                                              | Moderate — batch MEI→SVG rendering; editing requires round-tripping MEI XML through WASM                             | ~3–5 MB WASM bundle                                       |
| **abcjs**            | JavaScript        | **MIT**                                               | Good for single-staff folk/lead sheets; weaker on multi-staff / complex polyphony                    | Limited — tightly coupled to ABC text string as state                                                                | Small pure JS                                             |
| **Custom SMuFL SVG** | TypeScript        | Apache-2.0                                            | High effort (months to match beaming, collision avoidance, ledger lines, slurs)                      | Full control, but massive engineering cost before first usable release                                               | Minimal                                                   |

**Recommendation: VexFlow 5 (MIT, native TypeScript, SVG backend) + SMuFL Bravura (SIL OFL 1.1)**, isolated behind a thin internal adapter (`@tartlet/score-editor/src/engraver.ts`).

Why this is the sweet spot for Tartlet:

- **License & Clean-Room Safety:** MIT + SIL OFL 1.1 are fully compatible with Tartlet's Apache-2.0 license and clean-room rules.
- **CSP & Zero-Eval:** VexFlow 5 renders pure SVG DOM nodes with no `eval` or `unsafe-inline` scripts.
- **Own the Model, Rent the Engraving Math:** Tartlet owns `ScoreDocument`, commands, undo/redo, selection, hit-testing, and audio playback. VexFlow is strictly a stateless projection `Measure[] → SVG + LayoutBoxMap`.

### 5.2 Layout, Spatial Hit-Testing & Editing Architecture

Standard DOM click handlers on SVG notation fail because bounding boxes of slurs, stems, beams, and ledger lines overlap. `@tartlet/score-editor` should implement a **dual-layer hit-testing architecture**:

1. **Deterministic Engraving Pass:**
   - Wait for `document.fonts.load('1em Bravura')` before measuring.
   - Render measures in horizontal scrolling (galley/ribbon view) or wrapped page-system view.
   - During rendering, record a `LayoutIndex`: a flat spatial table mapping every rendered `Measure`, `Staff`, `VoiceItem`, `Notehead` (with exact staff-line Y coordinates), `Accidental`, and `InsertionSlot` (rational beat positions between/over notes) to SVG coordinates.
2. **Coordinate Transform & Spatial Query:**
   - Convert pointer `(clientX, clientY)` to SVG coordinates via `svg.getScreenCTM().inverse()`.
   - Resolve `(measureIndex, staffIndex)` from Y-bands, then query the measure's `LayoutIndex` to distinguish:
     - clicking a **notehead** (select / drag pitch vertically with diatonic step snapping & live audio audition),
     - clicking an **empty beat slot** (insert note/rest at the exact rational beat with a translucent **ghost notehead + ledger lines** preview following the cursor),
     - dragging a **marquee** (multi-note selection for transpose, copy/paste, delete, slur, hairpin, or dynamic assignment).
3. **Incremental Re-Rendering:**
   - Editing a single measure re-engraves only the affected system/measure (keeping interactions < 16 ms even on 100+ bar scores).

### 5.3 Editing UX: Dual-Mode (Mouse/Touch + Keyboard-First)

Serious notation editors (MuseScore, Dorico, Flat.io) succeed because beginners can click-and-drag while experienced users can enter melodies at typing speed without touching the mouse.

#### Keyboard-First Note Entry Mode (Toggle with `N`)

- **Duration palette:** `1` (64th), `2` (32nd), `3` (16th), `4` (eighth), `5` (quarter), `6` (half), `7` (whole); `.` toggles dotted; `Ctrl+3` / `Ctrl+5` enters tuplet mode.
- **Pitch entry:** `A`–`G` inserts a note at the cursor (choosing the octave closest to the previous note, or configurable absolute octave); `Shift+A..G` stacks a chord tone on the current beat; `R` or `0` inserts a rest.
- **Alterations & Octave:** `↑`/`↓` moves diatonically (respecting key signature), `Alt+↑`/`Alt+↓` moves chromatically (auto-updating accidentals), `Ctrl+↑`/`Ctrl+↓` shifts octave, `+`/`-`/`=` sets sharp/flat/natural.
- **Phrasing & Expression:** `T` toggles tie to next note, `S` adds slur across selection, `Ctrl+L` opens inline lyric/syllable popover directly beneath the notehead (with live Tartlet `syl` phoneme validation!).
- **Navigation & Transport:** `←`/`→` steps through items, `Space` plays/pauses from the selected measure, `Shift+Space` auditions the current chord/note.

#### Direct Manipulation (Mouse / Touch)

- **Ghost note cursor** tracks staff lines/spaces and snaps to the active duration grid, showing ledger lines and key-signature-aware pitch name (`F#4`) in a subtle tooltip.
- **Vertical drag** shifts pitch with immediate single-note audition via `player.noteOn(...)` / `player.noteOff(...)` (reusing Tartlet's existing realtime voice API!).
- **Right-click / Inspector** adjusts articulations, dynamics, hairpins, clef/key/time changes, rehearsal marks, and per-part Tartlet instrument & DSP controls.

#### Optional Live Input

- **Web MIDI step-input & real-time capture** (guarded behind feature detection, zero core dependency): press a chord on a MIDI keyboard to enter it at the cursor in step mode, or record against a metronome click with configurable rational quantization (`1/8`, `1/16`, `1/12` triplets).

### 5.4 Playback Synchronization & Provenance

- **Playhead cursor:** Subscribes to `@tartlet/schedule`'s rational position and interpolates smoothly across the current measure's beat X-anchors (using `requestAnimationFrame`).
- **Active note highlighting:** Uses Tartlet's event `provenance` (`itemId`) to highlight sounding noteheads in real time (respecting reduced-motion preferences and `I-EXT-PULSE` advisories).
- **Loop region & solo/mute:** Drag across measure headers to loop bars `[m1, m2)` during melody refinement; per-part mute/solo buttons toggle tracks without recompiling the whole score.

### 5.5 Playground Integration

In `apps/playground`, the existing dockable panel system (`apps/playground/src/panels.ts`) already supports modular panels. We recommend:

1. **Add a `Score` panel (`data-panel="score"`)** as a first-class workspace view alongside `Editor` (Code) and `Player`, with view tabs inside the Score panel: **`Sheet Music` | `Piano Roll` | `ABC`**.
2. **Track / Part Drawer:** Shows all parts in the current composition, clearly badging each as **Score** (editable in Sheet Music / Piano Roll / ABC) or **Pattern** (Strudel code, with a one-click _"Freeze to Score"_ button).
3. **Unified Instrument & FX Strip:** Lets composers assign any Tartlet synth, vocal (`voice`/`choir`), drum kit, calibrated URL clip, or WAV sample bank to a Score part, and tweak `gain`, `pan`, `lpf`, `room`, `space`, and `param(...)` sliders visually without writing code.
4. **AI Assistant Upgrade (`apps/playground/src/assistant.ts`):** Offer a mode selector (**Melody / Score (ABC)** vs. **Pattern / Groove (Strudel)** vs. **Full Hybrid Song**). When generating melodies, the assistant outputs ABC or Score JSON, which immediately populates the Sheet-Music Editor for human refinement.

---

## 6. Part 4: Repositioning & De-Overcrediting Strudel

Alongside technical changes, Tartlet's messaging and docs should accurately reflect its architecture:

- **`README.md` & `apps/playground/index.html`:**
  - Change tagline from _"plays compositions written in the Strudel language family"_ to:
    > **Tartlet — A deterministic, sandbox-safe music composition & synthesis runtime.** Author melodies in an interactive sheet-music editor, piano roll, ABC notation, or Strudel pattern expressions — all compiled to exact rational time and rendered through Tartlet's Web Audio, vocal, and acoustic engine.
- **Documentation hierarchy (`docs/`):**
  - Keep Strudel documented as _one_ front-end (`docs/expressions-strudel.md` or a clearly scoped section of `docs/language.md`), alongside `docs/expressions-abc.md`, `docs/score-format.md`, and `docs/sheet-music-editor.md`.
- **Album catalog (`albums/`):**
  - Extend `album-schema.ts` (backward-compatibly) so a sketch can store `source` (Tartlet/Strudel), `abc` (ABC notation), `score` (`ScoreDocument` JSON), or a hybrid bundle — allowing existing Strudel albums to keep working unchanged while new melodic/choral/chamber albums showcase the Sheet-Music Editor.

---

## 7. Part 5: Package Graph, Limits, Diagnostics & Testing

### 7.1 New Packages & `eslint.config.js` Dependency Edges

All new core-path packages preserve the strict acyclic graph in [architecture.md](architecture.md#dependency-graph):

```text
score        ← time, ir, registry          (pure, DOM-free, tsconfig.core.json)
abc          ← time, score, ir             (pure, DOM-free, tsconfig.core.json)
exchange     ← time, score, core, ir       (tooling-level: MusicXML & SMF MIDI import/export)
score-editor ← score, abc, time, registry, element   (browser UI: VexFlow 5 + SMuFL + <tartlet-score-editor>)
```

Existing core packages (`time`, `mini`, `syntax`, `random`, `schedule`, `webaudio`) gain **zero** new UI or notation dependencies. `ir` adds `ScoreNode` (versioned as `tartlet/2`, with full backward-compatible decoding of `tartlet/1`), and `core` adds a pure `compileScore` query function.

### 7.2 Static Limits & Safety

Add to `LimitsConfig` in `@tartlet/ir`:

- `maxMeasures`: `1024`
- `maxParts`: `32`
- `maxVoicesPerStaff`: `4`
- `maxScoreEvents`: `32_768`

Untrusted Score JSON and ABC strings are decoded with the same prototype-pollution guards (`__proto__`, `constructor`, `prototype` rejected) and bounded rational denominators (`10^9`) as `tartlet/1` IR.

### 7.3 Proposed Diagnostics

| ID                          | Severity | Meaning                                                                                                                               |
| :-------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| `E-SCORE-SCHEMA`            | error    | Malformed Score JSON or unsupported `schemaVersion`.                                                                                  |
| `E-SCORE-LIMIT`             | error    | Score exceeds `maxMeasures`, `maxParts`, or `maxScoreEvents`.                                                                         |
| `W-SCORE-MEASURE-OVERFLOW`  | warning  | Voice item durations exceed the measure's time signature (clipped or flagged visually in red in the editor, without muting playback). |
| `W-SCORE-MEASURE-UNDERFLOW` | warning  | Incomplete measure (auto-padded with invisible/courtesy rest during playback).                                                        |
| `E-ABC-SYNTAX`              | error    | Malformed ABC header, pitch, duration, or tuplet, with exact `SourceRange` and repair hint.                                           |
| `W-ABC-UNSUPPORTED`         | warning  | Unrecognized ABC decoration/directive (ignored cleanly; track still plays).                                                           |

### 7.4 Testing Strategy

- **Unit & Property Tests (`@tartlet/score`):**
  - Exact rational duration arithmetic across dotted notes, tuplets (`3:2`, `5:4`, `7:4`), and mixed meters (`4/4`, `3/4`, `6/8`, `7/8`).
  - Tie merging across beats and barlines produces a single event with exact `[onset, finalEnd)` `whole`.
  - Pattern laws (`laws.test.ts`): `ScoreNode` passes purity, span-splitting, and containment under `fast-check` across arbitrary query splits.
  - Undo/redo inverse property: applying any command sequence and undoing restores byte-identical `ScoreDocument`.
- **Round-Trip Tests (`@tartlet/abc`):**
  - `parseAbc(printAbc(score))` preserves pitches, enharmonic spellings, durations, ties, key/time signatures, and lyrics for canonical single- and multi-voice scores.
- **Interchange Tests (`@tartlet/exchange`):**
  - Hand-written MIDI and MusicXML fixtures verify pitch, rational tick rounding reports (explicit, never silent), velocity, and tempo maps.
- **Browser E2E Tests (`e2e/`):**
  - Playwright tests mount `<tartlet-score-editor>`, insert notes via both keyboard (`N`, `5`, `C`, `D`, `E`) and pointer click/drag, verify SVG glyph rendering, verify playhead advancement and non-silent audio output, and verify bidirectional sync with the ABC tab and Piano Roll.

---

## 8. Part 6: Phased Implementation Roadmap

### Phase 1 — Canonical Score Model & `ScoreNode` Runtime (Foundation)

1. Create `@tartlet/score` with `ScoreDocument`, `SpelledPitch`, measure/voice validation, tie/articulation/dynamic/lyric lowering, and immutable editing commands + undo/redo stack.
2. Extend `@tartlet/ir` (`tartlet/2`, backward-compatible with `tartlet/1`) with `ScoreNode`, and add $O(\log N)$ `compileScore` to `@tartlet/core`.
3. Add property tests (`laws.test.ts` coverage for `ScoreNode`) and static limits.

### Phase 2 — ABC Notation Front-End & Hybrid Embedding

1. Create `@tartlet/abc` (pure lexer/parser/printer with exact `SourceRange` diagnostics).
2. Add `abc("...")` constructor to `@tartlet/registry` / `@tartlet/check` so ABC melodies can be written standalone or embedded inside Tartlet scripts and piped into `.s('voice')`, `.space(...)`, `.canon(...)`, and `song(...)`.
3. Update the playground AI assistant to support ABC melody generation.

### Phase 3 — Interactive Sheet-Music Editor UI (`@tartlet/score-editor`)

1. Build `@tartlet/score-editor` on VexFlow 5 (SVG) + Bravura SMuFL font with the `LayoutIndex` spatial hit-testing layer.
2. Implement mouse/touch direct manipulation (ghost note preview, pitch drag + live `AudioEngine.noteOn` audition, marquee selection) and keyboard-first note entry (`1`–`7`, `A`–`G`, `R`, `.`, `T`, `Ctrl+L` lyrics).
3. Wire playhead tracking, active-note provenance highlighting, measure loop regions, and the Part/Instrument/DSP inspector.
4. Integrate the dockable `Score` panel into `apps/playground` with live bidirectional sync to the ABC view.

### Phase 4 — Piano Roll, Drum Grid & Hybrid "Freeze to Score"

1. Add synchronized Piano Roll and Step/Drum Grid views over the same `ScoreDocument` Command Engine (supporting velocity bars, micro-timing `nudge`, and control automation lanes).
2. Add live read-only staff preview for Strudel/algorithmic tracks with a one-click _"Freeze N bars to Editable Score"_ workflow.
3. Add optional Web MIDI step-input and quantized recording.

### Phase 5 — Ecosystem Interchange & Repositioning

1. Create `@tartlet/exchange` for MusicXML and Standard MIDI File (SMF Type 1) import/export (incorporating the MIDI export spec from [claudes_ideas.md](claudes_ideas.md#21-midi-export)).
2. Update `README.md`, `apps/playground/index.html`, `docs/`, and album schemas to position Tartlet as a multi-expression composition & synthesis runtime, and ship starter melodic/choral/chamber albums built with the Sheet-Music Editor.

---

## 9. Open Questions (For ADRs / `TS-n` Resolution)

1. **Cycle convention for mixed-meter scores:** Should `1 cycle = 1 whole note` (cleanest for mixed meters and `BPM / 240` tempo) or `1 cycle = 1 measure` (matches Strudel's `setcpm(bpm / 4)` mental model in 4/4, but shifts pulse in 3/4 unless tempo is scaled)? Recommendation: `1 cycle = 1 whole note` internally, with explicit measure-boundary metadata for UI and `song(...)` alignment.
2. **Embedded Score JSON vs. ABC inside `.tartlet` text files:** For single-file `.tartlet` documents, ABC (`abc(\`...\`)`) is human-readable and diff-friendly, whereas full multi-staff scores with hairpins and custom per-note controls are losslessly represented in `.tartlet.score.json`(or a multi-file/JSON project bundle). Should`.tartlet` documents support referencing an inline or companion score block?
3. **VexFlow 5 bundle & offline PWA caching:** Bravura WOFF2 + VexFlow 5 should be bundled locally inside `apps/playground` (never fetched from a CDN) to preserve Tartlet's 100% local-first, offline PWA and strict CSP guarantees.
4. **Auto-respelling vs. user-pinned accidentals:** When a user transposes a melody or changes key signature in the Sheet-Music Editor, should notes automatically respell to match the new key signature unless the user explicitly pinned `showAccidental`? Recommendation: yes, with an explicit "Respell Enharmonically (`J`)" command for manual override.
5. **Drum staff mapping:** For percussion tracks, should the Sheet-Music Editor offer a 5-line GM percussion clef mapped to Tartlet's kit (`bd`, `sd`, `hh`, `oh`, `cp`, `rim`, `lt`, `mt`, `ht`, `cr`, `rd`), or default percussion parts directly to the Step/Drum Grid view with staff view as an opt-in? Recommendation: default percussion parts to Step/Drum Grid, with optional 5-line percussion staff toggle.
