import {
  type Rational,
  type TimeSpan,
  ONE,
  ZERO,
  add,
  div,
  floor,
  fromFloat,
  isRational,
  isZero,
  lt,
  lte,
  max,
  mul,
  parseDecimal,
  rat,
  sect,
  sub,
  toNumber,
  toString as ratStr,
} from '@tartlet/time';
import type { MiniAtom } from '@tartlet/mini';
import type {
  Arg,
  ConstValue,
  Diagnostic,
  FunctionValue,
  LimitsConfig,
  LiveParamDecl,
  Offset,
  PatternNode,
  Program,
  Provenance,
  ScoreNode,
} from '@tartlet/ir';
import { DEFAULT_LIMITS } from '@tartlet/ir';
import {
  MAX_LSYS_GENERATIONS,
  TEXTURE_SOUNDS,
  VOCAL_SOUNDS,
  degreeToMidi,
  envAt,
  intAt,
  lsysAt,
  lsysPlan,
  noteToMidi,
  parseEnvPoints,
  parseFormLayout,
  parseLsysAxiom,
  parseLsysRules,
  parseRowForm,
  parseScale,
  parseSieve,
  permutation,
  ringRow,
  sieveHas,
} from '@tartlet/registry';
import { draw, hash64, rootSeed } from '@tartlet/random';
import {
  appLeft,
  appRight,
  arrangeSections,
  bindWindow,
  brak,
  BudgetExceeded,
  chunk,
  clipTime,
  compress,
  degradeBy,
  early,
  every,
  fast,
  fastcat,
  filterOnsets,
  fmap,
  grid,
  late,
  iter,
  lastOf,
  linger,
  palindrome,
  pattern,
  perCycle,
  phaseShift,
  ply,
  pressBy,
  pure,
  reorder,
  retrograde,
  rev,
  sampleOnset,
  segment,
  shuffle,
  signal,
  silence,
  slow,
  slowcat,
  someCyclesBy,
  stack,
  swingBy,
  truthy,
  whenCycle,
  withOnset,
  withSeed,
  within,
  zoom,
  type Event,
  type Pattern,
  type QueryState,
  type Section,
} from './pattern';
import { compileMini, euclid } from './mini';

export type ControlMap = Readonly<Record<string, unknown>>;

export interface CompileOptions {
  /** UTF-16 index in the source to Offset. Supplied by @tartlet/check's `locator`. */
  readonly locate?: (index: number) => Offset;
  readonly seed?: string;
  readonly documentId?: string;
  readonly blobIndex?: string;
}

export interface QueryResult {
  readonly events: readonly Event<ControlMap>[];
  readonly byOutput: ReadonlyMap<string, readonly Event<ControlMap>[]>;
  readonly muted: ReadonlyMap<string, Diagnostic>;
}

export interface CompiledProgram {
  readonly outputs: ReadonlyMap<string, Pattern<ControlMap>>;
  /** Output id to its label. */
  readonly labels: ReadonlyMap<string, string>;
  /** Live parameters declared by `param(...)`. */
  readonly params: readonly LiveParamDecl[];
  query(
    span: TimeSpan,
    opts: {
      provenance: boolean;
      limits?: Partial<LimitsConfig>;
      /** Live parameter values read by `param(...)` signals. */
      controls?: ReadonlyMap<string, unknown>;
    },
  ): QueryResult;
}

interface SampleValue {
  readonly s: string;
  readonly n?: number;
}

type Env = ReadonlyMap<string, Pattern<unknown>>;
type ScaleSpec = NonNullable<ReturnType<typeof parseScale>>;
const NO_ENV: Env = new Map();
const NO_PARAMS: readonly LiveParamDecl[] = [];
const EMPTY_CONTROLS: ReadonlyMap<string, unknown> = new Map();
const NONE: readonly Provenance[] = [];

const TAU = 2 * Math.PI;
const frac = (t: Rational): number => toNumber(sub(t, floor(t)));
/** Continuous signals with values in [0, 1] (X-28, TS-33). */
const SIGNALS = new Map<string, (t: Rational, st: QueryState, salt: string) => number>([
  ['sine', (t) => (Math.sin(TAU * toNumber(t)) + 1) / 2],
  ['cosine', (t) => (Math.cos(TAU * toNumber(t)) + 1) / 2],
  ['saw', (t) => frac(t)],
  ['isaw', (t) => 1 - frac(t)],
  [
    'tri',
    (t) => {
      const x = frac(t);
      return x < 0.5 ? 2 * x : 2 - 2 * x;
    },
  ],
  ['square', (t) => (frac(t) < 0.5 ? 0 : 1)],
  ['rand', (t, st, salt) => draw(st.seed, salt, 'rand', ratStr(t))],
  [
    // Smooth noise: one seeded value per cycle boundary, eased in between (TS-56).
    'perlin',
    (t, st, salt) => {
      const c = floor(t);
      const a = draw(st.seed, salt, 'perlin', ratStr(c));
      const b = draw(st.seed, salt, 'perlin', ratStr(add(c, ONE)));
      const x = frac(t);
      return a + (b - a) * x * x * (3 - 2 * x);
    },
  ],
]);
const VOCAL_SET: ReadonlySet<string> = new Set(VOCAL_SOUNDS);
const TEXTURE_SET: ReadonlySet<string> = new Set(TEXTURE_SOUNDS);
/** Shares used by the probability shorthands (TS-56). */
const SHARES: ReadonlyMap<string, number> = new Map([
  ['often', 0.75],
  ['rarely', 0.25],
  ['almostNever', 0.1],
  ['almostAlways', 0.9],
]);
/** Binary arithmetic for add, sub, mul, div and mod (TS-57). Division by zero leaves the value. */
const ARITH = new Map<string, (a: number, b: number) => number>([
  ['add', (a, b) => a + b],
  ['sub', (a, b) => a - b],
  ['mul', (a, b) => a * b],
  ['div', (a, b) => (b === 0 ? a : a / b)],
  ['mod', (a, b) => (b === 0 ? a : ((a % b) + b) % b)],
]);
const MAX_ECHO = 64;
/** Caps for the long-form transforms (docs/symphonic.md). */
const MAX_STEPS = 1024;
const MAX_VOICES = 16;
const MIDDLE_C = 60;
const INDEX_WRAP = 2 ** 31;
const wrapIndex = (j: number): number => ((j % INDEX_WRAP) + INDEX_WRAP) % INDEX_WRAP;
/** Gain multiplier on accented events (TS-59). */
const ACCENT = 1.3;
/**
 * Adds `vseed`, a counter-based draw in [0, 1), to vocal events (TS-44), and `iseed` to events
 * with interaural correlation (TS-64), and `tseed` to texture sounds and granular events (TS-73,
 * TS-75), and `dseed` to events with a spectral effect (TS-80). The audio adapter derives every
 * variation from them, so
 * it never rolls its own dice. Draws are keyed by the output, the whole's start and the sound
 * (plus the note for voices), so fragments agree.
 */
function withEventSeeds(pat: Pattern<ControlMap>, id: string, sampled: boolean): Pattern<ControlMap> {
  return pattern((st) =>
    pat.query(st).map((ev) => {
      const v = ev.value;
      const s = typeof v.s === 'string' ? v.s : '';
      const vocal = VOCAL_SET.has(s) || typeof v.syl === 'string';
      const ears = typeof v.icorr === 'number';
      const textured = TEXTURE_SET.has(s) || typeof v.grain === 'number';
      const spectral = typeof v.spectral === 'string' && v.spectral !== 'none';
      // Round-robin take choice for host samples is decided here, never in the adapter (TS-93).
      const rr = sampled && (s !== '' || typeof v.note === 'object');
      if (!vocal && !ears && !textured && !spectral && !rr) return ev;
      const at = ratStr((ev.whole ?? ev.part).begin);
      const out = dict();
      Object.assign(out, v);
      if (vocal) {
        const note = v.note as { value?: unknown } | undefined;
        const pitch = typeof note?.value === 'number' ? String(note.value) : '';
        out.vseed = draw(st.seed, id, 'vseed', at, pitch, s);
      }
      if (ears) out.iseed = draw(st.seed, id, 'iseed', at, s);
      if (textured) out.tseed = draw(st.seed, id, 'tseed', at, s);
      if (spectral) out.dseed = draw(st.seed, id, 'dseed', at, s);
      if (rr) out.rseed = draw(st.seed, id, 'rseed', at, s);
      return { ...ev, value: out };
    }),
  );
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !isRational(v);
}

function dict(): Record<string, unknown> {
  return Object.create(null) as Record<string, unknown>;
}

function num(v: unknown): unknown {
  return isRational(v) ? toNumber(v) : v;
}

function controlsFor(control: string, v: unknown): ControlMap {
  const out = dict();
  // An empty string marks a song section without a value (`bysec`): the control stays unset.
  if (v === '') return out;
  if (control === 's') {
    if (isObj(v) && typeof v.s === 'string') {
      out.s = v.s;
      if (typeof v.n === 'number') out.n = v.n;
    } else if (typeof v === 'string') {
      out.s = v;
    }
  } else if (control === 'note') {
    const m = typeof v === 'string' ? noteToMidi(v) : num(v);
    if (typeof m === 'number' && Number.isFinite(m)) out.note = { kind: 'midi', value: m };
  } else {
    out[control] = num(v);
  }
  return out;
}

function merge(a: unknown, b: ControlMap): ControlMap {
  const out = dict();
  if (isObj(a)) Object.assign(out, a);
  Object.assign(out, b);
  return out;
}

/**
 * Applies `g` to a plain number, to the MIDI value of a note, or else to `n` (X-21, TS-57).
 * With `noteOnly`, only notes are touched.
 */
function mapNumeric(v: unknown, g: (x: number) => number, noteOnly = false): unknown {
  if (typeof v === 'number') return g(v);
  if (isRational(v)) return g(toNumber(v));
  if (!isObj(v)) return v;
  const out = dict();
  Object.assign(out, v);
  const note = v.note as { kind?: string; value?: unknown } | undefined;
  if (note?.kind === 'midi' && typeof note.value === 'number') out.note = { kind: 'midi', value: g(note.value) };
  else if (!noteOnly && typeof v.n === 'number') out.n = g(v.n);
  return out;
}

function arith(v: unknown, x: unknown, op: (a: number, b: number) => number, noteOnly: boolean): unknown {
  return typeof x === 'number' ? mapNumeric(v, (p) => op(p, x), noteOnly) : v;
}

/** Multiplies a control (default 1) on a control map. */
function scaleControl(v: unknown, key: string, k: number): unknown {
  if (!isObj(v)) return v;
  const out = dict();
  Object.assign(out, v);
  const cur = v[key];
  out[key] = (typeof cur === 'number' ? cur : 1) * k;
  return out;
}

function constValue(c: ConstValue): unknown {
  return c.v;
}

function constNum(a: Arg | undefined): number | null {
  return a?.kind === 'const' && a.value.t === 'num' ? toNumber(a.value.v) : null;
}

function constRat(a: Arg | undefined): Rational | null {
  return a?.kind === 'const' && a.value.t === 'num' ? a.value.v : null;
}
function constStr(a: Arg | undefined): string | null {
  return a?.kind === 'const' && a.value.t === 'str' ? a.value.v : null;
}
/** Mirrors around `axis`: zero for degrees and numbers, middle C for notes by default (docs/symphonic.md). */
function invertValue(v: unknown, axis: number | null): unknown {
  const note = isObj(v) ? (v.note as { kind?: string } | undefined) : undefined;
  const k = axis ?? (note?.kind === 'midi' ? MIDDLE_C : 0);
  return mapNumeric(v, (x) => {
    const y = 2 * k - x;
    return y === 0 ? 0 : y;
  });
}
const mod12 = (x: number): number => ((x % 12) + 12) % 12;
/** A rational written by the checker as `n` or `n/d`. */
function ratText(s: string): Rational | null {
  const i = s.indexOf('/');
  if (i < 0) return parseDecimal(s);
  const n = parseDecimal(s.slice(0, i));
  const d = parseDecimal(s.slice(i + 1));
  return n && d && !isZero(d) ? div(n, d) : null;
}

function compileScoreNode(n: ScoreNode, loopOverride?: boolean): Pattern<ControlMap> {
  const events = [...n.events].sort((a, b) =>
    lt(a.begin, b.begin) ? -1 : lt(b.begin, a.begin) ? 1 : lt(a.end, b.end) ? -1 : lt(b.end, a.end) ? 1 : 0,
  );
  if (events.length === 0 || lte(n.totalCycles, ZERO)) return silence();
  const prefixMaxEnd: Rational[] = [];
  let runningMax = ZERO;
  for (const ev of events) {
    if (lt(runningMax, ev.end)) runningMax = ev.end;
    prefixMaxEnd.push(runningMax);
  }
  const period = n.totalCycles;
  const looping = loopOverride ?? n.loop;

  const queryLocal = (iterStart: Rational, win: TimeSpan, st: QueryState, out: Event<ControlMap>[]): void => {
    const localBegin = sub(win.begin, iterStart);
    const localEnd = sub(win.end, iterStart);
    // Binary search for the first index with ev.begin >= localEnd
    let lo = 0;
    let hi = events.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const ev = events[mid];
      if (ev && lt(ev.begin, localEnd)) lo = mid + 1;
      else hi = mid;
    }
    const upper = lo;
    // Scan backwards from upper - 1 while prefixMaxEnd[i] > localBegin
    const matched: number[] = [];
    for (let i = upper - 1; i >= 0; i--) {
      if (--st.budget.steps < 0) throw new BudgetExceeded('steps');
      const maxEnd = prefixMaxEnd[i];
      if (!maxEnd || lte(maxEnd, localBegin)) break;
      const ev = events[i];
      if (ev && lt(localBegin, ev.end)) matched.push(i);
    }
    matched.reverse();
    for (const idx of matched) {
      const ev = events[idx];
      if (!ev) continue;
      if (--st.budget.events < 0) throw new BudgetExceeded('events');
      const whole: TimeSpan = { begin: add(iterStart, ev.begin), end: add(iterStart, ev.end) };
      const part = sect(whole, win);
      if (!part) continue;
      const val = Object.create(null) as Record<string, unknown>;
      if (ev.controls) {
        for (const [k, v] of Object.entries(ev.controls)) val[k] = v;
      }
      if (ev.midi !== undefined) val.note = { kind: 'midi', value: ev.midi };
      if (ev.sound !== undefined) val.s = ev.sound;
      const prov: readonly Provenance[] = st.provenance
        ? [{ node: ev.itemId ?? n.id, range: n.range, role: 'origin' }]
        : NONE;
      out.push({ whole, part, value: val, provenance: prov });
    }
  };

  return pattern<ControlMap>((st) => {
    if (--st.budget.steps < 0) throw new BudgetExceeded('steps');
    if (lte(st.span.end, st.span.begin)) return [];
    const out: Event<ControlMap>[] = [];
    if (!looping) {
      const spanEnd = max(period, runningMax);
      const win = sect(st.span, { begin: ZERO, end: spanEnd });
      if (win) queryLocal(ZERO, win, st, out);
      return out;
    }
    let k = floor(div(st.span.begin, period));
    while (lt(mul(k, period), st.span.end)) {
      if (--st.budget.steps < 0) throw new BudgetExceeded('steps');
      const iterStart = mul(k, period);
      const iterEnd = add(iterStart, period);
      const win = sect(st.span, { begin: iterStart, end: iterEnd });
      if (win) queryLocal(iterStart, win, st, out);
      k = add(k, ONE);
    }
    return out;
  });
}

export function compile(program: Program, opts?: CompileOptions): CompiledProgram {
  const locate = opts?.locate ?? ((i: number): Offset => ({ line: 0, col: i, byte: i }));
  const bindings = new Map(program.bindings.map((b) => [b.id, b] as const));
  const refCache = new Map<string, Pattern<unknown>>();
  const inProgress = new Set<string>();
  /** Forms and the same forms played once, for `.once()`. */
  const onceOf = new WeakMap<Pattern<unknown>, Pattern<unknown>>();
  const root = rootSeed(opts?.documentId ?? '', opts?.blobIndex ?? '', opts?.seed ?? program.settings.seed);

  const atomValue = (atom: MiniAtom, kind: string): unknown => {
    switch (kind) {
      case 'note':
        return noteToMidi(atom.text) ?? undefined;
      case 'sample':
        return atom.index === undefined ? { s: atom.text } : ({ s: atom.text, n: atom.index } satisfies SampleValue);
      case 'number':
        return parseDecimal(atom.text) ?? undefined;
      default:
        return atom.text;
    }
  };

  const argPattern = (a: Arg, prov: readonly Provenance[], env: Env): Pattern<unknown> =>
    a.kind === 'const' ? pure(constValue(a.value), prov) : a.kind === 'pattern' ? node(a.node, env) : silence();

  function node(n: PatternNode, env: Env): Pattern<unknown> {
    switch (n.kind) {
      case 'mini':
        return compileMini<unknown>(
          n.ast,
          (atom) => {
            const v = atomValue(atom, n.valueKind);
            if (v === undefined) return silence();
            const prov: Provenance[] = [
              {
                node: n.id,
                range: { start: locate(n.textOffset + atom.range[0]), end: locate(n.textOffset + atom.range[1]) },
                role: 'origin',
              },
            ];
            return pure(v, prov);
          },
          n.id,
        );
      case 'pure':
        return pure(constValue(n.value), [{ node: n.id, range: n.range, role: 'origin' }]);
      case 'signal': {
        const f = SIGNALS.get(n.fn);
        return f ? signal((t, st) => f(t, st, n.id)) : silence();
      }
      case 'param':
        return signal((_t, st) => {
          const raw = st.controls.get(n.name);
          let v =
            typeof raw === 'number'
              ? raw
              : isRational(raw)
                ? toNumber(raw)
                : typeof raw === 'string' && raw.trim() !== ''
                  ? Number(raw)
                  : n.defaultValue;
          if (!Number.isFinite(v)) v = n.defaultValue;
          if (n.min !== undefined && v < n.min) v = n.min;
          if (n.max !== undefined && v > n.max) v = n.max;
          return v;
        });
      case 'score': {
        const p = compileScoreNode(n);
        if (n.loop) onceOf.set(p, compileScoreNode(n, false));
        return p;
      }
      case 'silence':
      case 'error':
        return silence();
      case 'ref': {
        const bound = env.get(n.binding);
        if (bound) return bound;
        const cached = refCache.get(n.binding);
        if (cached) return cached;
        const b = bindings.get(n.binding);
        if (!b || inProgress.has(n.binding)) return silence();
        inProgress.add(n.binding);
        const p = node(b.expr, NO_ENV);
        inProgress.delete(n.binding);
        refCache.set(n.binding, p);
        return p;
      }
      case 'combine': {
        const kids = n.children.map((c) => node(c, env));
        if (n.op === 'stack') return stack(kids);
        if (n.op === 'slowcat') return slowcat(kids);
        if (n.op === 'fastcat') return fastcat(kids);
        return silence();
      }
      case 'transform':
        if (n.fn === 'form') return formNode(n, env);
        return transform(n.fn, node(n.target, env), n.args, env, n.id);
      case 'control': {
        if (n.value.kind === 'const') {
          // A constant never splits receiver events (TS-34).
          const c = controlsFor(n.control, constValue(n.value.value));
          return n.target === null
            ? pure(c, [{ node: n.id, range: n.range, role: 'control' }])
            : fmap(node(n.target, env), (v) => merge(v, c));
        }
        const ctl = fmap(argPattern(n.value, [{ node: n.id, range: n.range, role: 'control' }], env), (v) =>
          controlsFor(n.control, v),
        );
        return n.target === null ? ctl : appLeft(node(n.target, env), ctl, merge);
      }
    }
  }
  /** `form(layout, ...parts)`: sections with local time and seeded variants (docs/symphonic.md). */
  function formNode(n: Extract<PatternNode, { kind: 'transform' }>, env: Env): Pattern<unknown> {
    const layout = constStr(n.args[0]);
    const parsed = layout === null ? null : parseFormLayout(layout, { numbered: true });
    if (!parsed || 'error' in parsed) return silence();
    const parts = n.target.kind === 'combine' ? n.target.children.map((c) => node(c, env)) : [];
    let start = ZERO;
    const sections: Section<unknown>[] = parsed.sections.map((s) => {
      const base = parts[s.part] ?? silence();
      const pat = s.primes > 0 ? withSeed(hash64(root, 'seed', "'".repeat(s.primes)), base) : base;
      const sec = { pat, start, len: s.len };
      start = add(start, s.len);
      return sec;
    });
    const loop = arrangeSections(sections);
    onceOf.set(loop, arrangeSections(sections, true));
    return loop;
  }

  function applyFn(fv: FunctionValue, target: Pattern<unknown>, env: Env, id: string): Pattern<unknown> {
    if (fv.kind === 'ref') return transform(fv.fn, target, fv.args, env, id);
    const inner = new Map(env);
    inner.set(`param:${fv.param}`, target);
    return node(fv.body, inner);
  }

  function numArg(a: Arg | undefined, env: Env, apply: (r: Rational) => Pattern<unknown>): Pattern<unknown> | null {
    if (!a) return null;
    if (a.kind === 'const') return a.value.t === 'num' ? apply(a.value.v) : null;
    if (a.kind === 'pattern') {
      return bindWindow(node(a.node, env), (v) =>
        isRational(v) ? apply(v) : typeof v === 'number' && Number.isFinite(v) ? apply(fromFloat(v)) : silence(),
      );
    }
    return null;
  }

  function transform(
    fn: string,
    target: Pattern<unknown>,
    args: readonly Arg[],
    env: Env,
    id: string,
  ): Pattern<unknown> {
    const a = args[0];
    const fid = `${id}:f`;
    const sometimes = (amount: number, f: FunctionValue): Pattern<unknown> =>
      stack([degradeBy(amount, target, id), applyFn(f, degradeBy(amount, target, id, true), env, fid)]);
    switch (fn) {
      case 'fast':
        return numArg(a, env, (r) => fast(r, target)) ?? target;
      case 'slow':
        return numArg(a, env, (r) => (isZero(r) ? silence() : slow(r, target))) ?? target;
      case 'late':
        return numArg(a, env, (r) => late(r, target)) ?? target;
      case 'early':
        return numArg(a, env, (r) => early(r, target)) ?? target;
      case 'rev':
        return rev(target);
      case 'degradeBy':
        return numArg(a, env, (r) => degradeBy(toNumber(r), target, id)) ?? target;
      case 'undegradeBy':
        return numArg(a, env, (r) => degradeBy(toNumber(r), target, id, true)) ?? target;
      case 'degrade':
        return degradeBy(0.5, target, id);
      case 'sometimesBy': {
        const amount = constNum(a);
        const f = args[1];
        if (amount === null || f?.kind !== 'function') return target;
        return sometimes(amount, f.fn);
      }
      case 'sometimes':
        return a?.kind === 'function' ? sometimes(0.5, a.fn) : target;
      case 'often':
      case 'rarely':
      case 'almostNever':
      case 'almostAlways':
        return a?.kind === 'function' ? sometimes(SHARES.get(fn) ?? 0.5, a.fn) : target;
      case 'always':
        return a?.kind === 'function' ? applyFn(a.fn, target, env, fid) : target;
      case 'never':
        return target;
      case 'someCyclesBy':
      case 'someCycles': {
        const amount = fn === 'someCycles' ? 0.5 : constNum(a);
        const f = fn === 'someCycles' ? a : args[1];
        if (amount === null || f?.kind !== 'function') return target;
        return someCyclesBy(amount, (p) => applyFn(f.fn, p, env, fid), target, id);
      }
      case 'shuffle':
      case 'scramble': {
        const n = constNum(a);
        return n === null ? target : shuffle(Math.floor(n), target, id, fn === 'scramble');
      }
      case 'every': {
        const n = constNum(a);
        const f = args[1];
        if (n === null || f?.kind !== 'function') return target;
        return every(Math.floor(n), (p) => applyFn(f.fn, p, env, fid), target);
      }
      case 'lastOf': {
        const n = constNum(a);
        const f = args[1];
        if (n === null || f?.kind !== 'function') return target;
        return lastOf(Math.floor(n), (p) => applyFn(f.fn, p, env, fid), target);
      }
      case 'within': {
        const b = constRat(a);
        const e = constRat(args[1]);
        const f = args[2];
        if (b === null || e === null || f?.kind !== 'function') return target;
        return within(b, e, (p) => applyFn(f.fn, p, env, fid), target);
      }
      case 'chunk':
      case 'chunkBack': {
        const n = constNum(a);
        const f = args[1];
        if (n === null || f?.kind !== 'function') return target;
        return chunk(Math.floor(n), (p) => applyFn(f.fn, p, env, fid), target, fn === 'chunkBack');
      }
      case 'superimpose':
        return a?.kind === 'function' ? stack([target, applyFn(a.fn, target, env, fid)]) : target;
      case 'echo': {
        const times = constNum(a);
        const time = constRat(args[1]);
        const fb = constNum(args[2]);
        if (times === null || time === null || fb === null) return target;
        const k = Math.min(Math.floor(times), MAX_ECHO);
        if (k < 1) return target;
        const copies: Pattern<unknown>[] = [target];
        for (let i = 1; i < k; i++) {
          const g = fb ** i;
          copies.push(fmap(late(mul(time, rat(i)), target), (v) => scaleControl(v, 'gain', g)));
        }
        return stack(copies);
      }
      case 'zoom': {
        const b = constRat(a);
        const e = constRat(args[1]);
        return b === null || e === null ? target : zoom(b, e, target);
      }
      case 'compress': {
        const b = constRat(a);
        const e = constRat(args[1]);
        if (b === null || e === null || lt(b, ZERO) || lt(ONE, e) || !lt(b, e)) return target;
        return compress(target, b, e);
      }
      case 'fastGap': {
        const r = constRat(a);
        if (r === null || lt(r, ONE)) return target;
        return compress(target, ZERO, div(ONE, r));
      }
      case 'linger': {
        const r = constRat(a);
        return r === null ? target : linger(r, target);
      }
      case 'segment': {
        const n = constNum(a);
        return n === null ? target : segment(Math.floor(n), target);
      }
      case 'hurry':
        return (
          numArg(a, env, (r) => {
            const k = toNumber(r);
            return fmap(fast(r, target), (v) => scaleControl(v, 'speed', k));
          }) ?? target
        );
      case 'swingBy': {
        const amount = constRat(a);
        const n = constNum(args[1]);
        return amount === null || n === null ? target : swingBy(amount, Math.floor(n), target);
      }
      case 'swing': {
        const n = constNum(a);
        return n === null ? target : swingBy(rat(1, 3), Math.floor(n), target);
      }
      case 'brak':
        return brak(target);
      case 'press':
        return pressBy(rat(1, 2), target);
      case 'pressBy':
        return numArg(a, env, (r) => pressBy(r, target)) ?? target;
      case 'iter':
      case 'iterBack': {
        // TS-39: n is a constant, like every (TS-20).
        const n = constNum(a);
        if (n === null) return target;
        return iter(Math.floor(n), target, fn === 'iterBack');
      }
      case 'palindrome':
        return palindrome(target);
      case 'off': {
        // TS-37: provisional until the oracle spec for off lands.
        const f = args[1];
        if (f?.kind !== 'function') return target;
        return numArg(a, env, (r) => stack([target, applyFn(f.fn, late(r, target), env, fid)])) ?? target;
      }
      case 'jux': {
        if (a?.kind !== 'function') return target;
        const panned = (p: Pattern<unknown>, v: number): Pattern<unknown> =>
          fmap(p, (x) => merge(x, controlsFor('pan', v)));
        return stack([panned(target, 0), panned(applyFn(a.fn, target, env, fid), 1)]);
      }
      case 'ply':
        return numArg(a, env, (r) => ply(r, target)) ?? target;
      case 'struct':
        return a ? appRight(target, argPattern(a, NONE, env), (v) => v, truthy) : target;
      case 'mask':
        return a ? appLeft(target, argPattern(a, NONE, env), (v) => v, truthy) : target;
      case 'accent':
        // TS-59: sampled at each event's onset, so rests in the rhythm never drop events.
        return a
          ? sampleOnset(target, argPattern(a, NONE, env), (v, x) =>
              x !== undefined && truthy(x) ? scaleControl(v, 'gain', ACCENT) : v,
            )
          : target;
      case 'euclid': {
        const k = constNum(a);
        const n = constNum(args[1]);
        const r = constNum(args[2]) ?? 0;
        if (k === null || n === null) return target;
        return appRight(target, euclid(pure(true), Math.floor(k), Math.floor(n), Math.floor(r)), (v) => v); // TS-32
      }
      case 'add':
      case 'sub':
      case 'mul':
      case 'div':
      case 'mod':
      case 'transpose':
      case 'octave': {
        if (!a) return target;
        const noteOnly = fn === 'transpose' || fn === 'octave';
        const op = ARITH.get(noteOnly ? 'add' : fn);
        if (!op) return target;
        const k = fn === 'octave' ? 12 : 1;
        const by = (x: unknown): unknown => {
          const y = num(x);
          return typeof y === 'number' ? y * k : y;
        };
        if (a.kind === 'const') {
          const x = by(constValue(a.value));
          return fmap(target, (v) => arith(v, x, op, noteOnly));
        }
        return appLeft(target, argPattern(a, NONE, env), (v, x) => arith(v, by(x), op, noteOnly));
      }
      case 'round':
        return fmap(target, (v) => mapNumeric(v, (x) => Math.round(x)));
      case 'floor':
        return fmap(target, (v) => mapNumeric(v, (x) => Math.floor(x)));
      case 'ceil':
        return fmap(target, (v) => mapNumeric(v, (x) => Math.ceil(x)));
      case 'toBipolar':
      case 'fromBipolar':
        return fmap(target, (v) => {
          const x = num(v);
          if (typeof x !== 'number') return v;
          return fn === 'toBipolar' ? x * 2 - 1 : (x + 1) / 2;
        });
      case 'irand': {
        // TS-58: irand(n) is lowered onto the rand signal.
        const n = constNum(a);
        if (n === null || n < 1) return target;
        const m = Math.floor(n);
        return fmap(target, (v) => {
          const x = num(v);
          return typeof x === 'number' ? Math.min(m - 1, Math.floor(x * m)) : v;
        });
      }
      case 'range': {
        const lo = constNum(a);
        const hi = constNum(args[1]);
        if (lo === null || hi === null) return target;
        return fmap(target, (v) => {
          const x = num(v);
          return typeof x === 'number' ? lo + x * (hi - lo) : v;
        });
      }
      case 'seed': {
        if (a?.kind !== 'const') return target;
        const v = a.value;
        const s = v.t === 'num' ? ratStr(v.v) : String(v.v);
        return withSeed(hash64(root, 'seed', s), target); // TS-28
      }
      case 'label':
        return target;
      case 'scale': {
        if (!a) return target;
        const toScale = (v: unknown, sc: ScaleSpec | null): unknown => {
          if (!sc || !isObj(v) || typeof v.n !== 'number') return v;
          const out = dict();
          Object.assign(out, v);
          delete out.n;
          out.note = { kind: 'midi', value: degreeToMidi(v.n, sc) };
          return out;
        };
        if (a.kind === 'const') {
          if (a.value.t !== 'str') return target;
          const sc = parseScale(a.value.v);
          return sc ? fmap(target, (v) => toScale(v, sc)) : target;
        }
        // A patterned scale is read at each event's onset (docs/long_compositions.md P2).
        const cache = new Map<string, ScaleSpec | null>();
        const lookup = (x: unknown): ScaleSpec | null => {
          if (typeof x !== 'string') return null;
          let sc = cache.get(x);
          if (sc === undefined) {
            sc = parseScale(x);
            cache.set(x, sc);
          }
          return sc;
        };
        return sampleOnset(target, argPattern(a, NONE, env), (v, x) => toScale(v, lookup(x)));
      }
      // ---- long-form transforms and generators (docs/symphonic.md)
      case 'once': {
        const whole = onceOf.get(target);
        if (whole) return whole;
        const c = constRat(a);
        return clipTime(target, null, c !== null && lt(ZERO, c) ? c : ONE);
      }
      case 'inWindows': {
        // Song section edges and variants, lowered by the checker (docs/long_compositions.md).
        const text = constStr(a);
        const f = args[1];
        const period = constRat(args[2]) ?? ZERO;
        if (text === null || f?.kind !== 'function') return target;
        const nums = text
          .split(/\s+/)
          .filter((x) => x !== '')
          .map(ratText);
        if (nums.length % 2 !== 0 || nums.length > 2 * MAX_STEPS) return target;
        const windows: (readonly [Rational, Rational])[] = [];
        for (let i = 0; i + 1 < nums.length; i += 2) {
          const b = nums[i];
          const e = nums[i + 1];
          if (!b || !e) return target;
          windows.push([b, e]);
        }
        const looped = lt(ZERO, period);
        const inside = (t: Rational): boolean => {
          const x = looped ? sub(t, mul(floor(div(t, period)), period)) : t;
          return windows.some(([b, e]) => lte(b, x) && lt(x, e));
        };
        return stack([filterOnsets(applyFn(f.fn, target, env, fid), inside), filterOnsets(target, (t) => !inside(t))]);
      }
      case 'during': {
        const b = constNum(a);
        const e = constNum(args[1]);
        const f = args[2];
        const period = constNum(args[3]);
        if (b === null || e === null || f?.kind !== 'function') return target;
        const p = period !== null && period > 0 ? period : 0;
        return whenCycle(
          (c) => {
            const k = toNumber(c);
            const m = p > 0 ? ((k % p) + p) % p : k;
            return m >= b && m < e;
          },
          (q) => applyFn(f.fn, q, env, fid),
          target,
        );
      }
      case 'enter': {
        const c = constRat(a);
        return c === null ? target : clipTime(target, c, null);
      }
      case 'exit': {
        const c = constRat(a);
        return c === null ? target : clipTime(target, null, c);
      }
      case 'fadein': {
        const k = constNum(a);
        if (k === null || k <= 0) return target;
        return withOnset(target, (v, t) => scaleControl(v, 'gain', Math.min(1, Math.max(0, toNumber(t) / k))));
      }
      case 'fadeout': {
        const k = constNum(a);
        const start = constNum(args[1]);
        if (k === null || start === null || k <= 0) return target;
        return withOnset(target, (v, t) =>
          scaleControl(v, 'gain', Math.min(1, Math.max(0, 1 - (toNumber(t) - start) / k))),
        );
      }
      case 'invert': {
        const axis = constNum(a);
        return fmap(target, (v) => invertValue(v, axis));
      }
      case 'retro':
        return retrograde(constRat(a) ?? ONE, target);
      case 'sequence': {
        const step = constNum(a);
        const copies = constNum(args[1]);
        if (step === null || copies === null) return target;
        const m = Math.min(MAX_STEPS, Math.max(1, Math.floor(copies)));
        return withOnset(target, (v, t) => {
          const c = toNumber(floor(t));
          const i = ((c % m) + m) % m;
          return i === 0 ? v : mapNumeric(v, (x) => x + step * i);
        });
      }
      case 'canon': {
        const voices = constNum(a);
        const delay = constRat(args[1]);
        const interval = constNum(args[2]) ?? 0;
        if (voices === null || delay === null) return target;
        const k = Math.min(MAX_VOICES, Math.max(1, Math.floor(voices)));
        const copies: Pattern<unknown>[] = [];
        for (let i = 0; i < k; i++) {
          const shifted = late(mul(delay, rat(i)), target);
          copies.push(
            interval === 0 || i === 0 ? shifted : fmap(shifted, (v) => mapNumeric(v, (x) => x + interval * i)),
          );
        }
        return stack(copies);
      }
      case 'prolation': {
        const copies = args
          .slice(0, MAX_VOICES)
          .map((x) => constRat(x))
          .filter((r): r is Rational => r !== null && lt(ZERO, r))
          .map((r) => fast(r, target));
        return copies.length === 0 ? target : stack(copies);
      }
      case 'fragment': {
        const r = constRat(a);
        return r === null ? target : linger(r, target);
      }
      case 'augment':
        return numArg(a, env, (r) => (isZero(r) ? silence() : slow(r, target))) ?? target;
      case 'phase': {
        const r = constRat(a);
        return r === null ? target : phaseShift(r, target);
      }
      case 'additive':
      case 'subtractive': {
        const n0 = constNum(a);
        if (n0 === null) return target;
        const n = Math.floor(n0);
        if (n < 1 || n > MAX_STEPS) return target;
        const zooms = new Map<number, Pattern<unknown>>();
        return perCycle((c) => {
          const i = ((c % n) + n) % n;
          const k = fn === 'additive' ? i + 1 : n - i;
          let z = zooms.get(k);
          if (!z) {
            z = zoom(ZERO, rat(k, n), target);
            zooms.set(k, z);
          }
          return z;
        });
      }
      case 'converge': {
        const point = constRat(a);
        if (point === null) return target;
        const copies = args
          .slice(1, 1 + MAX_VOICES)
          .map((x) => constRat(x))
          .filter((r): r is Rational => r !== null && lt(ZERO, r))
          .map((r) => early(div(mul(point, sub(ONE, r)), r), fast(r, target)));
        return copies.length === 0 ? target : stack(copies);
      }
      case 'permute': {
        const n0 = constNum(a);
        if (n0 === null) return target;
        const n = Math.floor(n0);
        if (n < 2 || n > MAX_STEPS) return target;
        return (
          numArg(args[1], env, (k) => {
            const order = permutation(n, toNumber(k));
            return reorder(n, () => order, target);
          }) ?? target
        );
      }
      case 'ringing': {
        const method = constStr(a);
        const bells = constNum(args[1]);
        if (method === null || bells === null) return target;
        const b = Math.floor(bells);
        if (ringRow(method, b, 0) === null) return target;
        return reorder(b, (_st, c) => (ringRow(method, b, toNumber(c)) ?? []).map((x) => x - 1), target);
      }
      case 'rowform': {
        if (!a) return target;
        return bindWindow(argPattern(a, NONE, env), (v) => {
          const form = typeof v === 'string' ? parseRowForm(v) : null;
          if (!form) return target;
          const base = form.retro ? rev(target) : target;
          return fmap(base, (x) => mapNumeric(x, (p) => (form.invert ? mod12(form.t - p) : mod12(p + form.t))));
        });
      }
      case 'env': {
        const text = constStr(a);
        const cycles = constRat(args[1]);
        const parsed = text === null ? null : parseEnvPoints(text);
        if (!parsed || 'error' in parsed || cycles === null || !lt(ZERO, cycles)) return silence();
        const pts = parsed.points;
        return signal((t) => envAt(pts, frac(div(t, cycles))));
      }
      case 'ints': {
        const name = constStr(a);
        if (name === null) return silence();
        const steps = Math.floor(constNum(args[1]) ?? 1);
        if (steps < 1 || steps > MAX_STEPS) return silence();
        const pa = constNum(args[2]) ?? undefined;
        const pb = constNum(args[3]) ?? undefined;
        return grid(rat(1, steps), (j) => intAt(name, wrapIndex(j), pa, pb));
      }
      case 'sieve': {
        const text = constStr(a);
        const steps = constNum(args[1]);
        const parsed = text === null ? null : parseSieve(text);
        if (!parsed || 'error' in parsed || steps === null) return silence();
        const k = Math.floor(steps);
        if (k < 1 || k > MAX_STEPS) return silence();
        const sv = parsed.sieve;
        return grid(rat(1, k), (j) => (sieveHas(sv, j) ? true : undefined));
      }
      case 'lsys': {
        const ax = constStr(a);
        const rules = constStr(args[1]);
        const gens = constNum(args[2]);
        const cycles = constRat(args[3]) ?? ONE;
        if (ax === null || rules === null || gens === null || !lt(ZERO, cycles)) return silence();
        const pa = parseLsysAxiom(ax);
        const pr = parseLsysRules(rules);
        if ('error' in pa || 'error' in pr) return silence();
        const plan = lsysPlan(pa.atoms, pr.rules, Math.max(0, Math.min(MAX_LSYS_GENERATIONS, Math.floor(gens))));
        if (!plan || plan.total <= 0) return silence();
        const total = plan.total;
        return grid(div(cycles, rat(total)), (j) => {
          const sym = lsysAt(plan, ((j % total) + total) % total);
          const v = parseDecimal(sym);
          return v ? toNumber(v) : sym;
        });
      }
      default:
        return target;
    }
  }

  const outputs = new Map<string, Pattern<ControlMap>>();
  const labels = new Map<string, string>();
  const ranges = new Map<string, PatternNode['range']>();
  const sampled = program.resources.some((r) => r.kind === 'wav' || r.kind === 'bank' || r.kind === 'clip');
  for (const o of program.outputs) {
    if (o.status !== 'ok') continue;
    outputs.set(o.id, withEventSeeds(node(o.expr, NO_ENV) as Pattern<ControlMap>, o.id, sampled));
    labels.set(o.id, o.label ?? o.id);
    ranges.set(o.id, o.expr.range);
  }

  return {
    outputs,
    labels,
    params: program.params ?? NO_PARAMS,
    query(span, q) {
      const limits = { ...DEFAULT_LIMITS, ...q.limits };
      const controls = q.controls ?? EMPTY_CONTROLS;
      const events: Event<ControlMap>[] = [];
      const byOutput = new Map<string, readonly Event<ControlMap>[]>();
      const muted = new Map<string, Diagnostic>();
      for (const [id, pat] of outputs) {
        const mute = (msg: string): void => {
          const range = ranges.get(id) ?? { start: locate(0), end: locate(0) };
          muted.set(id, {
            id: 'E-LIMIT-DENSITY',
            severity: 'error',
            message: msg,
            range,
            effect: 'output-muted',
            output: labels.get(id) ?? id,
          });
        };
        try {
          const evs = pat.query({
            span,
            seed: root,
            controls,
            provenance: q.provenance,
            budget: { steps: limits.maxEvalSteps, events: limits.maxEventsPerWindow },
          });
          if (evs.length > limits.maxEventsPerWindow) {
            mute(`More than ${String(limits.maxEventsPerWindow)} events in one window. Track muted.`);
            continue;
          }
          byOutput.set(id, evs);
          events.push(...evs);
        } catch (e) {
          if (!(e instanceof BudgetExceeded)) throw e;
          mute('This track needs too much work per window. Track muted.');
        }
      }
      return { events, byOutput, muted };
    },
  };
}
