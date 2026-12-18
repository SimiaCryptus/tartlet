# Tartlet

**A deterministic, sandbox-safe music composition and synthesis runtime.**

Tartlet compiles multiple forms of musical expression—an interactive **Sheet-Music Editor** and
**Piano Roll** (`@tartlet/score-editor`), **ABC notation** (`@tartlet/abc`, `abc(...)`),
canonical **Score JSON** (`@tartlet/score`), **MIDI / MusicXML** (`@tartlet/exchange`), and
**Strudel-compatible pattern expressions** (`@tartlet/syntax` / `@tartlet/mini`)—into a single
typed Music IR (`@tartlet/ir`) and pure pattern queries over exact rational time. It never
evaluates source text as JavaScript.

It was built so that compositions written by language models can live safely inside documents.
The first host is the Markdown2 renderer. Tartlet does not depend on it.

```js
setcpm(92 / 4);

$: s('bd*2 [~ bd] sd ~, hh*8').gain(0.8);
$: note('<d2 d2 f2 c2>').s('sawtooth').lpf(600).release(0.2);
$: n('<0 2 4 6>').scale('D:minor').s('triangle').room(0.4).slow(2);
```

## Why Tartlet

- **Nothing is executed.** No `eval`, `new Function` or string timers anywhere. Lint enforces
  this, and so does the playground's CSP, which has no `unsafe-eval`.
- **Deterministic.** The same document, blob and seed always produce the same events. Random
  choices come from explicit seed paths, never from `Math.random`.
- **Exact time.** Musical time is rational. It becomes floating-point seconds only at the
  scheduler.
- **Graceful degradation.** A broken track is muted. The other tracks keep playing. Diagnostics
  carry precise ranges, a muting effect, optional safe fixes and a compact repair payload for
  models.
- **Embeddable.** The core path (`time → mini → syntax → check → core`) has no DOM or Web Audio
  dependency. It runs in Node, Deno, workers and browsers.
- **Safe audio.** A master-bus limiter and a NaN/Infinity guard sit beneath every composition.
  Documents cannot bypass them.
- **Apache-2.0, clean-room.** See [`CLEAN_ROOM.md`](CLEAN_ROOM.md).

## Status

Pre-release. The phases are defined in [`plan.md`](plan.md).

- **T0 (vertical spike):** complete. The playground plays the `idea.md` §13.1 example.
- **T1 (real front end):** implemented. This includes the full expression parser, the checker,
  the IR codec and validation, seeds, limits, the worker host and the CLI with its corpus
  harness. The cross-model regeneration check for `mini` is pending.
- **T2 (coverage drive):** mostly implemented. This includes the T2 transforms, polymeter,
  random choice, signals, `.seed()`, `.label()`, the resource catalog and the synthesized
  general kit. Still pending: oracle specifications, `@tartlet/embed`, the repair benchmark
  and growing the kit.
- **T3 (projections and sound):** in progress. Implemented: the audio quality pass (ADSR,
  filters, per-orbit reverb and delay, sample playback) and these Tartlet extensions:
  - user-defined functions and a standard library of transforms;
  - synthesis controls, voices and choirs that sing syllables;
  - headphone and binaural controls, space presets and procedural textures;
  - frequency-domain, impulse-response and response-curve DSP;
  - host-supplied WAV samples and banks, with a CLI importer;
  - live `param(...)` variable controls, realtime note injection and continuous voice modulation.

  Not yet: the piano roll, Web MIDI, offline-render tests and the mixer UI.

Open interpretation questions are tracked in [`spec-issues.md`](spec-issues.md) (TS-1 to
TS-94 so far).

## Quick start

Requirements: Node ≥ 22 and pnpm 9 (`corepack enable`).

```sh
pnpm install
pnpm test                      # unit, conformance and property tests
pnpm --filter playground dev   # open the playground
pnpm check                     # full quality gate: format, lint, typecheck, test, build
```

## Using it from code

```ts
import { check, locator } from '@tartlet/check';
import { compile } from '@tartlet/core';
import { rat } from '@tartlet/time';

const source = '$: s("bd*4")\n$: note("<c3 e3>").s("triangle")';
const result = check(source, { documentId: 'doc-1', blobIndex: '0' });
const program = compile(result.program, { locate: locator(source), documentId: 'doc-1', blobIndex: '0' });
const controls = new Map([['cutoff', 900]]);
const { events } = program.query({ begin: rat(0), end: rat(1) }, { provenance: true, controls });
```

Compositions can declare live variables with `param(name, defaultValue, min?, max?)` (for
example `lpf(param('cutoff', 800, 100, 4000))`) and receive updated values per query via
`controls`, `Evaluator.setParams`, or `<tartlet-player>`.

To use it in a page:

```html
<tartlet-player document-id="doc-1" blob-index="0">$: s("bd*4, hh*8")</tartlet-player>
<script type="module">
  import { defineTartletPlayer } from '@tartlet/element';
  defineTartletPlayer();
</script>
```

`<tartlet-player>` also exposes realtime parameter and voice APIs for interactive hosts:

- `setParam(name, value)` / `setParams(params)` and `params`: update live `param(...)` overrides
  and forward them to the evaluator, scheduler and active live voices.
- `noteOn(id, controls)`, `updateVoice(id, controls, glideSeconds?)`, `noteOff(id)` and
  `releaseAll()`: start, continuously modulate and release sustained voices through the safety
  chain (complementing `AudioEngine.noteOn` / `VoiceHandle` and `Scheduler.inject` for one-shot
  event injection).

## Documentation

- [End-user overview (portal README)](COGNOTIK.md): non-technical introduction, playground walkthrough,
  use cases, and offline/privacy summary
- [Onboarding reference (humans & AI agents)](docs/onboarding.md): zero-install standalone CLI
  (`https://tartlet.cognotik.com/tartlet.mjs`), standalone browser runtime
  (`https://tartlet.cognotik.com/tartlet-player.mjs`), composition repair loop, and hosted docs
  (`https://tartlet.cognotik.com/onboarding.md`)
- [Model & synthesis specification](docs/model.md): exact rational time, determinism, budgets,
  DSP, and acoustic rendering model
- [Data & file format specification](docs/format.md): composition DSL, mini-notation, Music IR,
  albums, and WAV sample manifests
- [Getting started](docs/getting-started.md): setup, scripts, the CLI, Deno and deployment
- [Architecture](docs/architecture.md): pipeline, layer contracts, time, seeds and the
  dependency graph
- [Package reference](docs/packages.md): what each `@tartlet/*` package exports
- [Language reference](docs/language.md): mini-notation and every supported function and control
- [Diagnostics](docs/diagnostics.md): every diagnostic id and the recovery policy
- [Testing](docs/testing.md): test kinds, fixtures, property tests and the corpus harness
- [Embedding](docs/embedding.md): `<tartlet-player>`, samples, evaluators, theming, CSP, and
  [standalone embed demo](examples/embed.html)
- [Contributing](CONTRIBUTING.md): the clean-room rules, adding functions and DCO sign-off
- [Instructions for AI agents](AGENTS.md): the rules and conventions in one checklist
- Extension design notes: [instruments](docs/instruments.md), [vocals](docs/vocals.md),
  [binaural](docs/binaural.md), [DSP](docs/dsp.md), [acoustic rendering](docs/acoustic_rendering.md),
  [symphonic](docs/symphonic.md), [noise](docs/noise.md),
  [samples](docs/samples.md), [language extensions](docs/language_extensions.md),
  [sheet-music editor & multi-expression architecture](docs/score_editor_and_expressions.md),
  [genetics](docs/genetics.md) and [more ideas](docs/claudes_ideas.md)
- [Design document](idea.md) and [project plan](plan.md)
- [ADRs](docs/adr/) and [traceability](docs/traceability.md)

## Repository map

- `packages/`: the runtime libraries, shipped as TypeScript source (`exports` points at
  `src/index.ts`)
- `albums/`: the bundled album catalog (`manifest.json`, `<album>.json` metadata, and dedicated
  `<album>/<sketch>.tartlet` composition files)
- `apps/playground/`: the Vite demo app, deployed to S3 and CloudFront by `deploy.sh`
- `apps/sfx-demo/`: a compact page that adds Tartlet sound effects to button presses, mouse
  clicks and typing (`pnpm --filter sfx-demo dev`)
- `apps/synth-keyboard/`: an interactive polyphonic synth keyboard demo using `<tartlet-player>`
  live `noteOn`/`noteOff` voice control and `param(...)` variables (`pnpm --filter synth-keyboard dev`)
- `apps/theremin/`: a continuous-pitch theremin demo using live voice modulation (`updateVoice` /
  `VoiceHandle`), tonal pitch helpers (`freqToMidi`, `quantizeMidi`) and `param(...)` controls
  (`pnpm --filter theremin dev`)
- `examples/embed.html`: minimal standalone HTML page demonstrating multi-instance `<tartlet-player>`
  embedding, live parameters, events, and theme switching
- `collection/`: the optional shared sample collection, served as `/samples/` next to the
  playground (see [docs/samples.md](docs/samples.md))
- `corpus/`: prompt generation and model-output collection for coverage measurement
- `oracle/`: neutral behavioural specifications written by the oracle analyst (empty so far)
- `clean-room-log/`: one provenance entry per implementation session
- `e2e/`: Playwright tests for the playground
- `terraform/`: hosting infrastructure for the playground
- `docs/`: developer documentation, design notes and ADRs

## License and disclaimer

Licensed under Apache-2.0. Every commit carries a DCO sign-off (`git commit -s`).

"Strudel" is named only to describe language compatibility. Tartlet is not affiliated with or
endorsed by the Strudel project. Tartlet contains no Strudel, TidalCycles or SuperDirt code.
Source and issues: https://github.com/SimiaCryptus/tartlet
