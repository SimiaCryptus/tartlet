// Instrument panel: design custom source waveforms and multi-step waveform patterns,
// sculpt harmonics or draw freehand cycles, tweak synth patch parameters, audition live,
// and insert idiomatic Tartlet patch definitions into the editor.
import type { CustomInstrumentOption } from '@tartlet/score-editor';
import { AudioEngine, TIMBRES, formatTimbreWave, partialTable } from '@tartlet/webaudio';

export const HARMONIC_COUNT = 16;
export const CYCLE_SAMPLES = 128;
export const MAX_PATTERN_STEPS = 8;
export const INSTRUMENT_STORAGE_KEY = 'tartlet.instruments.v1';

export interface WaveformSlot {
  /** Sine-series coefficients (length HARMONIC_COUNT), index i is harmonic i + 1. */
  imag: number[];
  /** Cosine-series coefficients (length HARMONIC_COUNT), index i is harmonic i + 1. */
  real: number[];
}

export type PatternMode = 'cycle' | 'alternate';

export interface InstrumentPatch {
  name: string;
  mode: PatternMode;
  steps: WaveformSlot[];
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  lpf: number;
  lpq: number;
  fm: number;
  fmh: number;
  unison: number;
  detune: number;
  shape: number;
  room: number;
}

export interface SavedInstrument {
  readonly id: string;
  readonly name: string;
  readonly patch: InstrumentPatch;
  readonly savedAt: string;
}

export interface InstrumentStore {
  list(): readonly SavedInstrument[];
  get(id: string): SavedInstrument | undefined;
  save(patch: InstrumentPatch): SavedInstrument;
  remove(id: string): boolean;
}

export interface InstrumentOptions {
  readonly onInsertPatch: (patchCode: string, patchName: string) => void;
  readonly onLoadSketch: (source: string, title: string) => void;
  readonly onLibraryChange?: (instruments: readonly SavedInstrument[]) => void;
  readonly flash: (msg: string) => void;
}

export type PresetName =
  'sine' | 'triangle' | 'sawtooth' | 'square' | 'organ' | 'hollow' | 'bright' | 'soft' | 'reed' | 'glass';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function fmtNum(v: number, digits = 3): string {
  const rounded = Number(v.toFixed(digits));
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  return String(rounded).replace(/^(-?)0\./, '$1.');
}

/** Creates a WaveformSlot padded/truncated to HARMONIC_COUNT. */
export function makeSlot(imag: readonly number[], real?: readonly number[]): WaveformSlot {
  const im = new Array<number>(HARMONIC_COUNT).fill(0);
  const re = new Array<number>(HARMONIC_COUNT).fill(0);
  for (let i = 0; i < HARMONIC_COUNT; i++) {
    im[i] = clamp(imag[i] ?? 0, -1, 1);
    re[i] = clamp(real?.[i] ?? 0, -1, 1);
  }
  return { imag: im, real: re };
}

/** Returns a named built-in shape or Tartlet timbre as a WaveformSlot. */
export function presetSlot(name: PresetName): WaveformSlot {
  const named = TIMBRES.get(name);
  if (named) return makeSlot(named);
  const table = partialTable(name, HARMONIC_COUNT);
  if (table) {
    let peak = 0;
    for (const v of table) peak = Math.max(peak, Math.abs(v));
    const scale = peak > 0 ? 1 / peak : 1;
    return makeSlot(table.map((v) => v * scale));
  }
  return makeSlot([1]);
}

/** Evaluates one full cycle [0, 2π) of a WaveformSlot into `sampleCount` normalized samples in [-1, 1]. */
export function evalWaveformCycle(slot: WaveformSlot, sampleCount = CYCLE_SAMPLES): Float32Array<ArrayBuffer> {
  const out = new Float32Array(sampleCount);
  let peak = 0;
  for (let s = 0; s < sampleCount; s++) {
    const theta = (2 * Math.PI * s) / sampleCount;
    let sum = 0;
    for (let h = 0; h < HARMONIC_COUNT; h++) {
      const k = h + 1;
      const re = slot.real[h] ?? 0;
      const im = slot.imag[h] ?? 0;
      if (re !== 0) sum += re * Math.cos(k * theta);
      if (im !== 0) sum += im * Math.sin(k * theta);
    }
    out[s] = sum;
    peak = Math.max(peak, Math.abs(sum));
  }
  if (peak > 1e-6) {
    const inv = 1 / peak;
    for (let s = 0; s < sampleCount; s++) out[s] = (out[s] ?? 0) * inv;
  }
  return out;
}

/**
 * Computes the band-limited Fourier series (real/cosine and imag/sine coefficients)
 * of a single-cycle time-domain waveform buffer via exact DFT.
 */
export function samplesToSlot(samples: ArrayLike<number>, harmonics = HARMONIC_COUNT): WaveformSlot {
  const n = samples.length;
  const real = new Array<number>(harmonics).fill(0);
  const imag = new Array<number>(harmonics).fill(0);
  if (n === 0) return makeSlot([1]);
  let peak = 0;
  for (let h = 0; h < harmonics; h++) {
    const k = h + 1;
    let re = 0;
    let im = 0;
    for (let s = 0; s < n; s++) {
      const x = samples[s] ?? 0;
      const theta = (2 * Math.PI * k * s) / n;
      re += x * Math.cos(theta);
      im += x * Math.sin(theta);
    }
    re = (2 * re) / n;
    im = (2 * im) / n;
    real[h] = re;
    imag[h] = im;
    peak = Math.max(peak, Math.abs(re), Math.abs(im));
  }
  if (peak < 1e-5) return makeSlot([1]);
  const scale = 1 / peak;
  for (let h = 0; h < harmonics; h++) {
    real[h] = clamp((real[h] ?? 0) * scale, -1, 1);
    imag[h] = clamp((imag[h] ?? 0) * scale, -1, 1);
  }
  return { real, imag };
}

/** Smooths a waveform slot by applying a gentle harmonic roll-off. */
export function smoothSlot(slot: WaveformSlot): WaveformSlot {
  const imag = slot.imag.map((v, i) => v / (1 + i * 0.25));
  const real = slot.real.map((v, i) => v / (1 + i * 0.25));
  return makeSlot(imag, real);
}

/** Linearly interpolates between two waveform slots (t in [0, 1]). */
export function morphSlots(a: WaveformSlot, b: WaveformSlot, t: number): WaveformSlot {
  const u = clamp(t, 0, 1);
  const imag = a.imag.map((v, i) => v * (1 - u) + (b.imag[i] ?? 0) * u);
  const real = a.real.map((v, i) => v * (1 - u) + (b.real[i] ?? 0) * u);
  return makeSlot(imag, real);
}

/** Generates a musical random harmonic waveform with natural spectral roll-off. */
export function randomSlot(rng: () => number = Math.random): WaveformSlot {
  const imag = new Array<number>(HARMONIC_COUNT).fill(0);
  imag[0] = 0.6 + rng() * 0.4;
  for (let i = 1; i < HARMONIC_COUNT; i++) {
    const rolloff = 1 / (i + 1) ** 0.75;
    if (rng() < 0.65) {
      const sign = rng() < 0.25 ? -1 : 1;
      imag[i] = sign * rng() * rolloff;
    }
  }
  return makeSlot(imag);
}

/** Sanitizes a patch identifier so it is a valid Tartlet `const` name. */
export function sanitizePatchName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/^[^A-Za-z_]+/, '');
  return cleaned || 'mySynth';
}

/** Serializes a single WaveformSlot into its mini-notation-safe `timbre` atom. */
export function slotToTimbreAtom(slot: WaveformSlot): string {
  return formatTimbreWave(slot.imag, slot.real, 2);
}

/** Formats all waveform steps into a Tartlet `.timbre("...")` pattern string. */
export function buildTimbrePattern(steps: readonly WaveformSlot[], mode: PatternMode): string {
  const atoms = steps.map(slotToTimbreAtom);
  if (atoms.length <= 1) return atoms[0] ?? 'h1';
  const joined = atoms.join(' ');
  return mode === 'alternate' ? `<${joined}>` : joined;
}

/** Builds a clean, idiomatic Tartlet `const <name> = (x) => ...` patch definition. */
export function buildPatchSource(patch: InstrumentPatch): string {
  const name = sanitizePatchName(patch.name);
  const timbre = buildTimbrePattern(patch.steps, patch.mode);
  const chain: string[] = [`x.s("sine")`, `.timbre("${timbre}")`];
  if (patch.fm > 0) {
    chain.push(`.fm(${fmtNum(patch.fm, 2)})`);
    if (Math.abs(patch.fmh - 1) > 1e-3) chain.push(`.fmh(${fmtNum(patch.fmh, 2)})`);
  }
  if (patch.unison > 1) {
    chain.push(`.unison(${String(Math.round(patch.unison))})`);
    if (patch.detune > 0) chain.push(`.detune(${fmtNum(patch.detune, 1)})`);
  }
  chain.push(
    `.attack(${fmtNum(patch.attack, 3)})`,
    `.decay(${fmtNum(patch.decay, 2)})`,
    `.sustain(${fmtNum(patch.sustain, 2)})`,
    `.release(${fmtNum(patch.release, 2)})`,
  );
  if (patch.lpf < 18000) chain.push(`.lpf(${String(Math.round(patch.lpf))})`);
  if (patch.lpq > 1) chain.push(`.lpq(${fmtNum(patch.lpq, 1)})`);
  if (patch.shape > 0) chain.push(`.shape(${fmtNum(patch.shape, 2)})`);
  if (patch.room > 0) chain.push(`.room(${fmtNum(patch.room, 2)})`);
  return `const ${name} = (x) => ${chain.join('')}`;
}

/** Builds a full playable reference sketch showcasing the designed instrument and waveform pattern. */
export function buildReferenceSketch(patch: InstrumentPatch): string {
  const name = sanitizePatchName(patch.name);
  const def = buildPatchSource(patch);
  const multi = patch.steps.length > 1;
  const comment = multi
    ? `// Custom ${String(patch.steps.length)}-step source waveform pattern (${patch.mode})`
    : '// Custom source waveform instrument';
  return [
    'setcpm(104/4)',
    '',
    comment,
    def,
    '',
    `lead: note("<[c4 e4 g4 b4] [a3 c4 e4 g4] [f3 a3 c4 e4] [g3 b3 d4 g4]>").${name}().gain(.32)`,
    `bass: note("<c2 a1 f1 g1>").${name}().lpf(700).gain(.28)`,
    '',
  ].join('\n');
}

/** Inserts or replaces `const <name> = (x) => ...` cleanly in an existing Tartlet sketch. */
export function upsertPatchInSource(source: string, patchCode: string, patchName: string): string {
  const name = sanitizePatchName(patchName);
  const lines = source.split('\n');
  const matcher = new RegExp(`^const\\s+${name}\\s*=`);
  const existing = lines.findIndex((l) => matcher.test(l.trimStart()));
  if (existing >= 0) {
    lines[existing] = patchCode;
    return lines.join('\n');
  }
  const setcpmIdx = lines.findIndex((l) => /^\s*setcpm\s*\(/.test(l));
  if (setcpmIdx >= 0) {
    lines.splice(setcpmIdx + 1, 0, '', patchCode);
    return lines.join('\n');
  }
  return source.trim() ? `${patchCode}\n\n${source}` : `${patchCode}\n`;
}

export function defaultPatch(): InstrumentPatch {
  return {
    name: 'mySynth',
    mode: 'cycle',
    steps: [presetSlot('organ')],
    attack: 0.01,
    decay: 0.35,
    sustain: 0.55,
    release: 0.35,
    lpf: 4800,
    lpq: 1.5,
    fm: 0,
    fmh: 2,
    unison: 1,
    detune: 12,
    shape: 0,
    room: 0.25,
  };
}

/** Deep-clones an InstrumentPatch so editing does not mutate saved copies. */
export function clonePatch(patch: InstrumentPatch): InstrumentPatch {
  return {
    ...patch,
    steps: patch.steps.map((s) => makeSlot(s.imag, s.real)),
  };
}

/** Builds WebAudio ControlMap overrides for live auditioning a patch at `midi`. */
export function patchToAuditionControls(patch: InstrumentPatch, midi: number, stepIndex = 0): Record<string, unknown> {
  const slot = patch.steps[stepIndex % Math.max(1, patch.steps.length)] ?? presetSlot('sine');
  const c: Record<string, unknown> = {
    s: 'sine',
    note: { kind: 'midi', value: midi },
    timbre: slotToTimbreAtom(slot),
    attack: patch.attack,
    decay: patch.decay,
    sustain: patch.sustain,
    release: patch.release,
    gain: 0.45,
  };
  if (patch.lpf < 18000) c.cutoff = patch.lpf;
  if (patch.lpq > 1) c.resonance = patch.lpq;
  if (patch.fm > 0) {
    c.fm = patch.fm;
    c.fmh = patch.fmh;
  }
  if (patch.unison > 1) {
    c.unison = Math.round(patch.unison);
    c.detune = patch.detune;
  }
  if (patch.shape > 0) c.shape = patch.shape;
  if (patch.room > 0) c.room = patch.room;
  return c;
}

/** Converts a saved user instrument into an option for the Sheet Music Composer. */
export function savedToCustomInstrument(saved: SavedInstrument): CustomInstrumentOption {
  const fnName = sanitizePatchName(saved.patch.name);
  return {
    id: saved.id,
    name: saved.name,
    fnName,
    patchSource: buildPatchSource(saved.patch),
  };
}

function readNum(v: unknown, fallback: number, lo: number, hi: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
}

function normalizePatch(raw: unknown): InstrumentPatch | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const def = defaultPatch();
  const rawSteps = Array.isArray(r.steps) ? r.steps : [];
  const steps: WaveformSlot[] = [];
  for (const s of rawSteps.slice(0, MAX_PATTERN_STEPS)) {
    if (typeof s !== 'object' || s === null) continue;
    const sr = s as Record<string, unknown>;
    const im = Array.isArray(sr.imag) ? sr.imag.map((x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)) : [];
    const re = Array.isArray(sr.real) ? sr.real.map((x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)) : [];
    if (im.length > 0 || re.length > 0) steps.push(makeSlot(im, re));
  }
  if (steps.length === 0) steps.push(presetSlot('organ'));
  return {
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 40) : def.name,
    mode: r.mode === 'alternate' ? 'alternate' : 'cycle',
    steps,
    attack: readNum(r.attack, def.attack, 0.001, 5),
    decay: readNum(r.decay, def.decay, 0.01, 10),
    sustain: readNum(r.sustain, def.sustain, 0, 1),
    release: readNum(r.release, def.release, 0.01, 10),
    lpf: readNum(r.lpf, def.lpf, 50, 20000),
    lpq: readNum(r.lpq, def.lpq, 0.5, 30),
    fm: readNum(r.fm, def.fm, 0, 50),
    fmh: readNum(r.fmh, def.fmh, 0.1, 16),
    unison: Math.round(readNum(r.unison, def.unison, 1, 16)),
    detune: readNum(r.detune, def.detune, 0, 100),
    shape: readNum(r.shape, def.shape, 0, 1),
    room: readNum(r.room, def.room, 0, 1),
  };
}

/** Parses serialized saved instruments from storage JSON safely. */
export function parseSavedInstruments(raw: string | null): SavedInstrument[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SavedInstrument[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue;
      const r = item as Record<string, unknown>;
      const patch = normalizePatch(r.patch);
      if (!patch) continue;
      const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : sanitizePatchName(patch.name);
      const id =
        typeof r.id === 'string' && r.id.startsWith('custom:') ? r.id : `custom:${sanitizePatchName(patch.name)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const savedAt = typeof r.savedAt === 'string' ? r.savedAt : new Date().toISOString();
      out.push({ id, name, patch, savedAt });
    }
    return out;
  } catch {
    return [];
  }
}

/** Creates a persistent user library store backed by localStorage (or an injected Storage). */
export function createInstrumentStore(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
  key = INSTRUMENT_STORAGE_KEY,
): InstrumentStore {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  let items: SavedInstrument[] = [];
  try {
    items = parseSavedInstruments(store?.getItem(key) ?? null);
  } catch {
    items = [];
  }

  const persist = (): void => {
    try {
      store?.setItem(key, JSON.stringify(items));
    } catch {
      // storage unavailable; keep in-memory list
    }
  };

  return {
    list: () => items,
    get: (id) => items.find((x) => x.id === id),
    save: (patch) => {
      const fnName = sanitizePatchName(patch.name);
      const displayName = patch.name.trim() || fnName;
      const id = `custom:${fnName}`;
      const entry: SavedInstrument = {
        id,
        name: displayName,
        patch: clonePatch({ ...patch, name: displayName }),
        savedAt: new Date().toISOString(),
      };
      const idx = items.findIndex((x) => x.id === id);
      if (idx >= 0) items = [...items.slice(0, idx), entry, ...items.slice(idx + 1)];
      else items = [entry, ...items];
      persist();
      return entry;
    },
    remove: (id) => {
      const next = items.filter((x) => x.id !== id);
      if (next.length === items.length) return false;
      items = next;
      persist();
      return true;
    },
  };
}

// ---- DOM & canvas controller

function el(id: string): HTMLElement {
  const e = document.getElementById(id);
  if (!e) throw new Error(`missing #${id}`);
  return e;
}

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

const KEYBOARD_NOTES: readonly { midi: number; label: string; black: boolean }[] = [
  { midi: 60, label: 'C4', black: false },
  { midi: 61, label: 'C#', black: true },
  { midi: 62, label: 'D4', black: false },
  { midi: 63, label: 'D#', black: true },
  { midi: 64, label: 'E4', black: false },
  { midi: 65, label: 'F4', black: false },
  { midi: 66, label: 'F#', black: true },
  { midi: 67, label: 'G4', black: false },
  { midi: 68, label: 'G#', black: true },
  { midi: 69, label: 'A4', black: false },
  { midi: 70, label: 'A#', black: true },
  { midi: 71, label: 'B4', black: false },
  { midi: 72, label: 'C5', black: false },
];

export interface InstrumentHandle {
  redraw(): void;
  savedInstruments(): readonly SavedInstrument[];
  findSaved(id: string): SavedInstrument | undefined;
}

export function initInstrument(opts: InstrumentOptions): InstrumentHandle {
  const store = createInstrumentStore();
  const state: InstrumentPatch = defaultPatch();
  let activeStep = 0;

  const waveCanvas = el('inst-wave') as HTMLCanvasElement;
  const harmCanvas = el('inst-harmonics') as HTMLCanvasElement;
  const stepsEl = el('inst-steps');
  const modeSelect = el('inst-mode') as HTMLSelectElement;
  const nameInput = el('inst-name') as HTMLInputElement;
  const codeEl = el('inst-code');
  const keyboardEl = el('inst-keyboard');
  const libCountEl = el('inst-lib-count');
  const libListEl = el('inst-lib-list');
  const libEmptyEl = el('inst-lib-empty');

  const addStepBtn = el('inst-step-add') as HTMLButtonElement;
  const dupStepBtn = el('inst-step-dup') as HTMLButtonElement;
  const morphStepBtn = el('inst-step-morph') as HTMLButtonElement;
  const delStepBtn = el('inst-step-del') as HTMLButtonElement;

  const playNoteBtn = el('inst-play-note') as HTMLButtonElement;
  const playArpBtn = el('inst-play-arp') as HTMLButtonElement;
  const playPatBtn = el('inst-play-pattern') as HTMLButtonElement;

  const saveBtn = el('inst-save') as HTMLButtonElement;
  const insertBtn = el('inst-insert') as HTMLButtonElement;
  const sketchBtn = el('inst-sketch') as HTMLButtonElement;
  const copyBtn = el('inst-copy') as HTMLButtonElement;

  const currentSlot = (): WaveformSlot => {
    const slot = state.steps[activeStep];
    if (slot) return slot;
    activeStep = 0;
    const first = state.steps[0];
    if (first) return first;
    const fallback = presetSlot('sine');
    state.steps.push(fallback);
    return fallback;
  };

  // ---- canvas drawing helpers

  function sizeCanvas(canvas: HTMLCanvasElement): { w: number; h: number; ctx: CanvasRenderingContext2D } | null {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width));
    const h = Math.max(60, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h, ctx };
  }

  function drawWaveform(): void {
    const sized = sizeCanvas(waveCanvas);
    if (!sized) return;
    const { w, h, ctx } = sized;
    const accent = cssVar('--accent', '#e8505b');
    const accent2 = cssVar('--accent-2', '#f9a26c');
    const border = cssVar('--border-strong', 'rgba(128,128,128,0.3)');
    const muted = cssVar('--muted', '#888');

    ctx.clearRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.35;
    for (let i = 1; i < 4; i++) {
      const gx = (w * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    // Zero-crossing axis
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const samples = evalWaveformCycle(currentSlot(), CYCLE_SAMPLES);
    const padY = 10;
    const amp = h / 2 - padY;

    // Filled area under curve
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, accent2);

    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    for (let i = 0; i <= CYCLE_SAMPLES; i++) {
      const x = (i / CYCLE_SAMPLES) * w;
      const y = h / 2 - (samples[i % CYCLE_SAMPLES] ?? 0) * amp;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h / 2);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.14;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Main waveform stroke
    ctx.beginPath();
    for (let i = 0; i <= CYCLE_SAMPLES; i++) {
      const x = (i / CYCLE_SAMPLES) * w;
      const y = h / 2 - (samples[i % CYCLE_SAMPLES] ?? 0) * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Subtle hint label
    ctx.fillStyle = muted;
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('draw cycle', w - 6, h - 5);
  }

  function drawHarmonics(): void {
    const sized = sizeCanvas(harmCanvas);
    if (!sized) return;
    const { w, h, ctx } = sized;
    const accent = cssVar('--accent', '#e8505b');
    const accent3 = cssVar('--accent-3', '#7c5cff');
    const border = cssVar('--border-strong', 'rgba(128,128,128,0.3)');
    const muted = cssVar('--muted', '#888');

    ctx.clearRect(0, 0, w, h);

    const labelH = 14;
    const plotH = h - labelH - 4;
    const midY = 4 + plotH / 2;

    // Zero line
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    const slot = currentSlot();
    const colW = w / HARMONIC_COUNT;
    const gap = Math.max(2, Math.round(colW * 0.18));

    for (let i = 0; i < HARMONIC_COUNT; i++) {
      const val = slot.imag[i] ?? 0;
      const re = slot.real[i] ?? 0;
      const x = i * colW + gap / 2;
      const bw = Math.max(4, colW - gap);

      // Background track
      ctx.fillStyle = border;
      ctx.globalAlpha = 0.18;
      ctx.fillRect(x, 4, bw, plotH);
      ctx.globalAlpha = 1;

      // Cosine indicator (if drawn freehand with non-zero phase)
      if (Math.abs(re) > 0.02) {
        const rh = Math.abs(re) * (plotH / 2);
        const ry = re >= 0 ? midY - rh : midY;
        ctx.fillStyle = accent3;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(x, ry, bw, rh);
        ctx.globalAlpha = 1;
      }

      // Sine harmonic bar
      const bh = Math.abs(val) * (plotH / 2);
      const by = val >= 0 ? midY - bh : midY;
      ctx.fillStyle = val >= 0 ? accent : accent3;
      ctx.fillRect(x, by, bw, Math.max(bh, Math.abs(val) > 0.005 ? 1.5 : 0));

      // Harmonic number label
      if (i % 2 === 0 || colW >= 18) {
        ctx.fillStyle = muted;
        ctx.font = '9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(i + 1), x + bw / 2, h - 2);
      }
    }
  }

  function drawThumb(canvas: HTMLCanvasElement, slot: WaveformSlot): void {
    const w = 52;
    const h = 26;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const samples = evalWaveformCycle(slot, 48);
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const x = (i / 48) * w;
      const y = h / 2 - (samples[i % 48] ?? 0) * (h / 2 - 3);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = cssVar('--accent', '#e8505b');
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  function renderSteps(): void {
    stepsEl.replaceChildren(
      ...state.steps.map((slot, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = idx === activeStep ? 'inst-step active' : 'inst-step';
        btn.setAttribute('aria-pressed', String(idx === activeStep));
        btn.title = `Step ${String(idx + 1)}: ${slotToTimbreAtom(slot)}`;

        const num = document.createElement('span');
        num.className = 'inst-step-num';
        num.textContent = String(idx + 1);

        const thumb = document.createElement('canvas');
        thumb.className = 'inst-step-thumb';
        drawThumb(thumb, slot);

        btn.append(num, thumb);
        btn.addEventListener('click', () => {
          activeStep = idx;
          syncAll();
        });
        return btn;
      }),
    );
    addStepBtn.disabled = state.steps.length >= MAX_PATTERN_STEPS;
    dupStepBtn.disabled = state.steps.length >= MAX_PATTERN_STEPS;
    morphStepBtn.disabled = state.steps.length < 2 || state.steps.length >= MAX_PATTERN_STEPS;
    delStepBtn.disabled = state.steps.length <= 1;
    modeSelect.disabled = state.steps.length <= 1;
  }

  function updateCodePreview(): void {
    codeEl.textContent = buildPatchSource(state);
  }

  function syncAll(): void {
    drawWaveform();
    drawHarmonics();
    renderSteps();
    updateCodePreview();
  }

  // ---- freehand waveform drawing on waveCanvas

  let drawingWave = false;
  let drawBuf = new Float32Array(CYCLE_SAMPLES);
  let lastIdx = -1;
  let lastVal = 0;

  function wavePoint(e: PointerEvent): { idx: number; val: number } {
    const rect = waveCanvas.getBoundingClientRect();
    const x = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 0.9999);
    const y = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    const idx = Math.floor(x * CYCLE_SAMPLES);
    const val = clamp((0.5 - y) * 2.15, -1, 1);
    return { idx, val };
  }

  function applyDrawPoint(idx: number, val: number): void {
    if (lastIdx >= 0 && lastIdx !== idx) {
      const lo = Math.min(lastIdx, idx);
      const hi = Math.max(lastIdx, idx);
      const vLo = lastIdx < idx ? lastVal : val;
      const vHi = lastIdx < idx ? val : lastVal;
      const span = hi - lo;
      for (let i = lo; i <= hi; i++) {
        const t = span > 0 ? (i - lo) / span : 0;
        drawBuf[i] = vLo + (vHi - vLo) * t;
      }
    } else {
      drawBuf[idx] = val;
    }
    lastIdx = idx;
    lastVal = val;
    state.steps[activeStep] = samplesToSlot(drawBuf, HARMONIC_COUNT);
    syncAll();
  }

  waveCanvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    waveCanvas.setPointerCapture(e.pointerId);
    drawingWave = true;
    drawBuf = evalWaveformCycle(currentSlot(), CYCLE_SAMPLES);
    lastIdx = -1;
    const pt = wavePoint(e);
    applyDrawPoint(pt.idx, pt.val);
  });
  waveCanvas.addEventListener('pointermove', (e) => {
    if (!drawingWave) return;
    const pt = wavePoint(e);
    applyDrawPoint(pt.idx, pt.val);
  });
  const stopWaveDraw = (): void => {
    drawingWave = false;
    lastIdx = -1;
  };
  waveCanvas.addEventListener('pointerup', stopWaveDraw);
  waveCanvas.addEventListener('pointercancel', stopWaveDraw);

  // ---- harmonic drawbars interaction

  let draggingHarm = false;

  function applyHarmonicPoint(e: PointerEvent): void {
    const rect = harmCanvas.getBoundingClientRect();
    const x = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 0.9999);
    const labelH = 14;
    const plotH = Math.max(10, rect.height - labelH - 4);
    const yRel = clamp((e.clientY - rect.top - 4) / plotH, 0, 1);
    const idx = Math.floor(x * HARMONIC_COUNT);
    const raw = (0.5 - yRel) * 2;
    const val = Math.abs(raw) < 0.06 ? 0 : clamp(Number(raw.toFixed(2)), -1, 1);
    const slot = currentSlot();
    slot.imag[idx] = val;
    slot.real[idx] = 0;
    syncAll();
  }

  harmCanvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    harmCanvas.setPointerCapture(e.pointerId);
    draggingHarm = true;
    applyHarmonicPoint(e);
  });
  harmCanvas.addEventListener('pointermove', (e) => {
    if (!draggingHarm) return;
    applyHarmonicPoint(e);
  });
  const stopHarmDrag = (): void => {
    draggingHarm = false;
  };
  harmCanvas.addEventListener('pointerup', stopHarmDrag);
  harmCanvas.addEventListener('pointercancel', stopHarmDrag);
  harmCanvas.addEventListener('dblclick', (e) => {
    const rect = harmCanvas.getBoundingClientRect();
    const idx = Math.floor(clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 0.9999) * HARMONIC_COUNT);
    const slot = currentSlot();
    slot.imag[idx] = 0;
    slot.real[idx] = 0;
    syncAll();
  });

  // ---- shape preset buttons

  document.querySelectorAll<HTMLButtonElement>('[data-inst-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.instPreset ?? '';
      if (p === 'random') {
        state.steps[activeStep] = randomSlot();
      } else if (p === 'smooth') {
        state.steps[activeStep] = smoothSlot(currentSlot());
      } else {
        state.steps[activeStep] = presetSlot(p as PresetName);
      }
      syncAll();
    });
  });

  // ---- waveform pattern step actions

  addStepBtn.addEventListener('click', () => {
    if (state.steps.length >= MAX_PATTERN_STEPS) return;
    state.steps.push(randomSlot());
    activeStep = state.steps.length - 1;
    syncAll();
  });
  dupStepBtn.addEventListener('click', () => {
    if (state.steps.length >= MAX_PATTERN_STEPS) return;
    const cur = currentSlot();
    state.steps.splice(activeStep + 1, 0, makeSlot(cur.imag, cur.real));
    activeStep += 1;
    syncAll();
  });
  morphStepBtn.addEventListener('click', () => {
    if (state.steps.length < 2 || state.steps.length >= MAX_PATTERN_STEPS) return;
    const a = currentSlot();
    const b = state.steps[(activeStep + 1) % state.steps.length] ?? a;
    state.steps.splice(activeStep + 1, 0, morphSlots(a, b, 0.5));
    activeStep += 1;
    syncAll();
  });
  delStepBtn.addEventListener('click', () => {
    if (state.steps.length <= 1) return;
    state.steps.splice(activeStep, 1);
    activeStep = Math.min(activeStep, state.steps.length - 1);
    syncAll();
  });

  modeSelect.addEventListener('change', () => {
    state.mode = modeSelect.value === 'alternate' ? 'alternate' : 'cycle';
    updateCodePreview();
  });

  nameInput.value = state.name;
  nameInput.addEventListener('input', () => {
    state.name = nameInput.value;
    updateCodePreview();
  });

  // ---- numeric synth parameter sliders

  type NumericParam =
    'attack' | 'decay' | 'sustain' | 'release' | 'lpf' | 'lpq' | 'fm' | 'fmh' | 'unison' | 'detune' | 'shape' | 'room';

  const paramBindings: readonly { id: string; key: NumericParam; format: (v: number) => string }[] = [
    { id: 'inst-attack', key: 'attack', format: (v) => `${fmtNum(v, 3)}s` },
    { id: 'inst-decay', key: 'decay', format: (v) => `${fmtNum(v, 2)}s` },
    { id: 'inst-sustain', key: 'sustain', format: (v) => fmtNum(v, 2) },
    { id: 'inst-release', key: 'release', format: (v) => `${fmtNum(v, 2)}s` },
    { id: 'inst-lpf', key: 'lpf', format: (v) => (v >= 18000 ? 'Open' : `${String(Math.round(v))} Hz`) },
    { id: 'inst-lpq', key: 'lpq', format: (v) => fmtNum(v, 1) },
    { id: 'inst-fm', key: 'fm', format: (v) => fmtNum(v, 2) },
    { id: 'inst-fmh', key: 'fmh', format: (v) => fmtNum(v, 2) },
    { id: 'inst-unison', key: 'unison', format: (v) => String(Math.round(v)) },
    { id: 'inst-detune', key: 'detune', format: (v) => `${String(Math.round(v))}¢` },
    { id: 'inst-shape', key: 'shape', format: (v) => fmtNum(v, 2) },
    { id: 'inst-room', key: 'room', format: (v) => fmtNum(v, 2) },
  ];

  const paramEls = paramBindings.map((b) => {
    const input = el(b.id) as HTMLInputElement;
    const out = el(`${b.id}-val`);
    input.value = String(state[b.key]);
    out.textContent = b.format(state[b.key]);
    input.addEventListener('input', () => {
      const val = Number(input.value);
      if (!Number.isFinite(val)) return;
      state[b.key] = val;
      out.textContent = b.format(val);
      updateCodePreview();
    });
    return { ...b, input, out };
  });

  function loadPatchIntoDesigner(patch: InstrumentPatch): void {
    const cloned = clonePatch(patch);
    state.name = cloned.name;
    state.mode = cloned.mode;
    state.steps = cloned.steps;
    state.attack = cloned.attack;
    state.decay = cloned.decay;
    state.sustain = cloned.sustain;
    state.release = cloned.release;
    state.lpf = cloned.lpf;
    state.lpq = cloned.lpq;
    state.fm = cloned.fm;
    state.fmh = cloned.fmh;
    state.unison = cloned.unison;
    state.detune = cloned.detune;
    state.shape = cloned.shape;
    state.room = cloned.room;
    activeStep = 0;
    nameInput.value = state.name;
    modeSelect.value = state.mode;
    for (const p of paramEls) {
      p.input.value = String(state[p.key]);
      p.out.textContent = p.format(state[p.key]);
    }
    syncAll();
  }

  // ---- live auditioning via AudioEngine

  let auditionEngine: AudioEngine | undefined;

  async function ensureEngine(): Promise<AudioEngine> {
    auditionEngine ??= await AudioEngine.create();
    if (auditionEngine.ctx.state === 'suspended') await auditionEngine.ctx.resume();
    return auditionEngine;
  }

  function controlsForSlot(slot: WaveformSlot, midi: number): Record<string, unknown> {
    const c: Record<string, unknown> = {
      s: 'sine',
      note: { kind: 'midi', value: midi },
      timbre: slotToTimbreAtom(slot),
      attack: state.attack,
      decay: state.decay,
      sustain: state.sustain,
      release: state.release,
      gain: 0.45,
    };
    if (state.lpf < 18000) c.cutoff = state.lpf;
    if (state.lpq > 1) c.resonance = state.lpq;
    if (state.fm > 0) {
      c.fm = state.fm;
      c.fmh = state.fmh;
    }
    if (state.unison > 1) {
      c.unison = Math.round(state.unison);
      c.detune = state.detune;
    }
    if (state.shape > 0) c.shape = state.shape;
    if (state.room > 0) c.room = state.room;
    return c;
  }

  async function auditionNote(midi: number, slot: WaveformSlot = currentSlot(), dur = 0.45): Promise<void> {
    try {
      const engine = await ensureEngine();
      const t0 = engine.ctx.currentTime + 0.015;
      engine.play(controlsForSlot(slot, midi), t0, dur);
    } catch (e) {
      console.warn(e);
      opts.flash('Audio is unavailable here');
    }
  }

  async function auditionSequence(notes: readonly number[], stepGap: number, usePatternSteps: boolean): Promise<void> {
    try {
      const engine = await ensureEngine();
      const t0 = engine.ctx.currentTime + 0.02;
      notes.forEach((midi, i) => {
        const slot = (usePatternSteps ? state.steps[i % state.steps.length] : undefined) ?? currentSlot();
        engine.play(controlsForSlot(slot, midi), t0 + i * stepGap, stepGap * 0.9);
      });
    } catch (e) {
      console.warn(e);
      opts.flash('Audio is unavailable here');
    }
  }

  playNoteBtn.addEventListener('click', () => {
    void auditionNote(60);
  });
  playArpBtn.addEventListener('click', () => {
    void auditionSequence([60, 64, 67, 72], 0.18, true);
  });
  playPatBtn.addEventListener('click', () => {
    const count = Math.max(4, state.steps.length);
    const scale = [60, 62, 64, 67, 69, 72, 67, 64];
    const notes = Array.from({ length: count }, (_, i) => scale[i % scale.length] ?? 60);
    void auditionSequence(notes, 0.22, true);
  });

  // Mini 1-octave keyboard
  keyboardEl.replaceChildren(
    ...KEYBOARD_NOTES.map((k) => {
      const key = document.createElement('button');
      key.type = 'button';
      key.className = k.black ? 'inst-key black' : 'inst-key white';
      key.textContent = k.black ? '' : k.label;
      key.title = k.label;
      key.setAttribute('aria-label', `Play ${k.label}`);
      key.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        key.classList.add('pressed');
        void auditionNote(k.midi, currentSlot(), 0.5);
      });
      const release = (): void => {
        key.classList.remove('pressed');
      };
      key.addEventListener('pointerup', release);
      key.addEventListener('pointerleave', release);
      key.addEventListener('pointercancel', release);
      return key;
    }),
  );

  // ---- persistent user instrument library

  async function auditionSaved(saved: SavedInstrument): Promise<void> {
    try {
      const engine = await ensureEngine();
      const t0 = engine.ctx.currentTime + 0.02;
      const notes = [60, 64, 67, 72];
      notes.forEach((midi, i) => {
        engine.play(patchToAuditionControls(saved.patch, midi, i), t0 + i * 0.16, 0.28);
      });
    } catch (e) {
      console.warn(e);
      opts.flash('Audio is unavailable here');
    }
  }

  function renderLibrary(): void {
    const items = store.list();
    libCountEl.textContent = `${String(items.length)} saved`;
    libEmptyEl.hidden = items.length > 0;
    libListEl.replaceChildren(
      ...items.map((item) => {
        const li = document.createElement('li');
        li.className = 'inst-lib-item';

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'inst-lib-main';
        loadBtn.title = `Load "${item.name}" into designer`;

        const thumb = document.createElement('canvas');
        thumb.className = 'inst-step-thumb';
        drawThumb(thumb, item.patch.steps[0] ?? presetSlot('sine'));

        const meta = document.createElement('span');
        meta.className = 'inst-lib-meta';
        const title = document.createElement('strong');
        title.textContent = item.name;
        const sub = document.createElement('small');
        const n = item.patch.steps.length;
        sub.textContent = `${String(n)} wave${n === 1 ? '' : 's'} · .${sanitizePatchName(item.patch.name)}()`;
        meta.append(title, sub);

        loadBtn.append(thumb, meta);
        loadBtn.addEventListener('click', () => {
          loadPatchIntoDesigner(item.patch);
          opts.flash(`Loaded "${item.name}"`);
        });

        const actions = document.createElement('div');
        actions.className = 'inst-lib-actions';

        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.textContent = '▶';
        playBtn.title = `Audition "${item.name}"`;
        playBtn.setAttribute('aria-label', `Audition ${item.name}`);
        playBtn.addEventListener('click', () => {
          void auditionSaved(item);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'library-delete';
        delBtn.textContent = '×';
        delBtn.title = `Delete "${item.name}" from library`;
        delBtn.setAttribute('aria-label', `Delete ${item.name}`);
        delBtn.addEventListener('click', () => {
          if (store.remove(item.id)) {
            renderLibrary();
            opts.onLibraryChange?.(store.list());
            opts.flash(`Removed "${item.name}"`);
          }
        });

        actions.append(playBtn, delBtn);
        li.append(loadBtn, actions);
        return li;
      }),
    );
  }

  saveBtn.addEventListener('click', () => {
    const saved = store.save(state);
    renderLibrary();
    opts.onLibraryChange?.(store.list());
    opts.flash(`Saved "${saved.name}" — available in Sheet Music`);
  });

  // ---- editor integration buttons

  insertBtn.addEventListener('click', () => {
    const cleanName = sanitizePatchName(state.name);
    opts.onInsertPatch(buildPatchSource(state), cleanName);
  });

  sketchBtn.addEventListener('click', () => {
    const cleanName = sanitizePatchName(state.name);
    opts.onLoadSketch(buildReferenceSketch(state), `${cleanName} sketch`);
  });

  copyBtn.addEventListener('click', () => {
    const code = buildPatchSource(state);
    navigator.clipboard.writeText(code).then(
      () => {
        opts.flash('Instrument patch copied');
      },
      () => {
        opts.flash('Copy failed');
      },
    );
  });

  // Redraw canvases on resize so HiDPI stays crisp when panels are docked/resized
  const ro = new ResizeObserver(() => {
    drawWaveform();
    drawHarmonics();
  });
  ro.observe(waveCanvas);
  ro.observe(harmCanvas);

  syncAll();
  renderLibrary();

  return {
    redraw: () => {
      syncAll();
      renderLibrary();
    },
    savedInstruments: () => store.list(),
    findSaved: (id) => store.get(id),
  };
}
