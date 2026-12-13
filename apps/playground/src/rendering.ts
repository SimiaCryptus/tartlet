// Rendering & Space Studio: Layer 3 spatial audio, binaural psychoacoustics,
// physically modeled listening chambers, and shared orbit bus inspection.
import type { Diagnostic, Program } from '@tartlet/ir';
import { SPACE_MATERIALS, SPACE_SHAPES } from '@tartlet/registry';
import { AIR_ABSORPTION, AudioEngine, MATERIALS, airCutoff, distanceWet, eyring, geometry } from '@tartlet/webaudio';

export type SpatialMode = 'pan' | 'hrtf';
export type EarSplitMode = 'none' | 'harmonics' | 'bands';
export type SpaceMode = 'preset' | 'model';
export type SpacePreset = 'room' | 'hall' | 'plate' | 'church' | 'outdoor';
export type SpaceShape = 'box' | 'cylinder' | 'dome' | 'corridor';
export type SpaceMaterial =
  'concrete' | 'stone' | 'brick' | 'plaster' | 'wood' | 'glass' | 'carpet' | 'curtain' | 'snow';
export type RenderingTab = 'spatial' | 'binaural' | 'chamber' | 'mixer';
export type ItdZone = 'center' | 'localization' | 'haas' | 'echo';

export const SPACE_PRESETS: readonly SpacePreset[] = ['room', 'hall', 'plate', 'church', 'outdoor'];

export interface SpatialState {
  mode: SpatialMode;
  pan: number;
  azimuth: number;
  elevation: number;
  distance: number;
  posglide: number;
  occlude: number;
}

export interface BinauralState {
  binaural: number;
  earsh: number;
  itd: number;
  ild: number;
  iphase: number;
  earswap: boolean;
  lcutoff: number;
  rcutoff: number;
  icorr: number;
  earsplit: EarSplitMode;
  splitfreq: number;
}

export interface ChamberState {
  orbit: number;
  spaceMode: SpaceMode;
  spacePreset: SpacePreset;
  spaceshape: SpaceShape;
  spacesize: number;
  spaceratio: number;
  spacemat: SpaceMaterial;
  spacesrc: number;
  room: number;
  size: number;
  spacepre: number;
  spacedamp: number;
  delay: number;
  delaytime: number;
  delayfeedback: number;
}

export interface RenderingState {
  name: string;
  activeTab: RenderingTab;
  monitorMono: boolean;
  spatial: SpatialState;
  binaural: BinauralState;
  chamber: ChamberState;
}

export interface BinauralPreset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly state: Partial<BinauralState>;
}

export interface ChamberPreset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly state: Partial<ChamberState>;
}

export interface ChamberMetrics {
  readonly lx: number;
  readonly ly: number;
  readonly lz: number;
  readonly volumeM3: number;
  readonly surfaceAreaM2: number;
  readonly meanAlpha: number;
  readonly eyringT60: number;
  readonly schroederHz: number;
}

export interface PulseRangeInfo {
  readonly output: string;
  readonly minHz: number;
  readonly maxHz: number;
}

export interface OrbitConflictInfo {
  readonly id: string;
  readonly output?: string;
  readonly message: string;
}

export interface ProgramRenderingSummary {
  readonly headphonesOutputs: readonly string[];
  readonly pulseRanges: readonly PulseRangeInfo[];
  readonly orbitConflicts: readonly OrbitConflictInfo[];
  readonly monoWarnings: readonly string[];
  readonly outputCount: number;
}

export interface RenderingOptions {
  onInsertPatch(code: string, name: string): void;
  onInsertInline(chain: string): void;
  onLoadSketch(source: string, title: string): void;
  flash(msg: string): void;
}

export interface RenderingHandle {
  syncProgram(program: Program | null, diagnostics: readonly Diagnostic[]): void;
  redraw(): void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function fmtNum(v: number, digits = 2): string {
  const rounded = Number(v.toFixed(digits));
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  return String(rounded).replace(/^(-?)0\./, '$1.');
}

/** Sanitizes a stage helper name so it is a valid Tartlet `const` identifier. */
export function sanitizeStageName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/^[^A-Za-z_]+/, '');
  return cleaned || 'spaceStage';
}

export function defaultSpatialState(): SpatialState {
  return {
    mode: 'hrtf',
    pan: 0.5,
    azimuth: 35,
    elevation: 10,
    distance: 2.5,
    posglide: 0.05,
    occlude: 0,
  };
}

export function defaultBinauralState(): BinauralState {
  return {
    binaural: 0,
    earsh: 0,
    itd: 0,
    ild: 0,
    iphase: 0,
    earswap: false,
    lcutoff: 20000,
    rcutoff: 20000,
    icorr: 1,
    earsplit: 'none',
    splitfreq: 1000,
  };
}

export function defaultChamberState(): ChamberState {
  return {
    orbit: 0,
    spaceMode: 'model',
    spacePreset: 'hall',
    spaceshape: 'box',
    spacesize: 18,
    spaceratio: 0.65,
    spacemat: 'wood',
    spacesrc: 0.3,
    room: 0.4,
    size: 0.5,
    spacepre: 15,
    spacedamp: 0,
    delay: 0,
    delaytime: 0.25,
    delayfeedback: 0.5,
  };
}

export function defaultRenderingState(): RenderingState {
  return {
    name: 'spaceStage',
    activeTab: 'spatial',
    monitorMono: false,
    spatial: defaultSpatialState(),
    binaural: defaultBinauralState(),
    chamber: defaultChamberState(),
  };
}

/** Five factual psychoacoustic binaural experiment presets (no health claims). */
export const BINAURAL_PRESETS: readonly BinauralPreset[] = [
  {
    id: 'binaural-beat-pad',
    label: 'Binaural Beat Pad',
    description: 'Detunes left oscillator down by 3 Hz and right up by 3 Hz for a steady 6 Hz interaural beat.',
    state: { binaural: 6 },
  },
  {
    id: 'haas-widener',
    label: 'Haas Widener',
    description: 'Delays the left ear by 10 ms with +3 dB right bias for precedence-effect stereo width.',
    state: { itd: 10, ild: 3 },
  },
  {
    id: 'spectral-fusion-harmonics',
    label: 'Spectral Fusion Harmonics',
    description: 'Alternates odd and even partials between ears with 6 cents interaural detune; sums flat in mono.',
    state: { earsplit: 'harmonics', earsh: 6 },
  },
  {
    id: 'wandering-ear-filter',
    label: 'Wandering Ear Filter',
    description: 'Applies asymmetric low-pass cutoffs (900 Hz left, 4800 Hz right) for brightness lateralization.',
    state: { lcutoff: 900, rcutoff: 4800, ild: -2 },
  },
  {
    id: 'antiphasic-diffuse-drone',
    label: 'Antiphasic Diffuse Drone',
    description: 'Offsets right oscillator phase by 180° with 4 cents spread; cancels strongly when folded to mono.',
    state: { iphase: 180, earsh: 4 },
  },
];

/** Four physically modeled acoustic chamber presets. */
export const CHAMBER_PRESETS: readonly ChamberPreset[] = [
  {
    id: 'stone-cathedral',
    label: 'Stone Cathedral',
    description: 'Large 36 m stone dome with long Eyring decay and 30 ms pre-delay.',
    state: {
      spaceMode: 'model',
      spaceshape: 'dome',
      spacesize: 36,
      spaceratio: 0.75,
      spacemat: 'stone',
      spacesrc: 0.45,
      room: 0.55,
      size: 0.75,
      spacepre: 30,
      spacedamp: 0.1,
      delay: 0,
    },
  },
  {
    id: 'wood-recital-hall',
    label: 'Wood Recital Hall',
    description: 'Warm 22 m timber box with balanced mid-band absorption and clear early reflections.',
    state: {
      spaceMode: 'model',
      spaceshape: 'box',
      spacesize: 22,
      spaceratio: 0.65,
      spacemat: 'wood',
      spacesrc: 0.35,
      room: 0.42,
      size: 0.55,
      spacepre: 18,
      spacedamp: 0.15,
      delay: 0,
    },
  },
  {
    id: 'concrete-corridor',
    label: 'Concrete Corridor',
    description: 'Narrow 24 m reflective concrete hallway with subtle slapback echo.',
    state: {
      spaceMode: 'model',
      spaceshape: 'corridor',
      spacesize: 24,
      spaceratio: 0.5,
      spacemat: 'concrete',
      spacesrc: 0.5,
      room: 0.48,
      size: 0.6,
      spacepre: 10,
      spacedamp: 0,
      delay: 0.22,
      delaytime: 0.18,
      delayfeedback: 0.35,
    },
  },
  {
    id: 'carpeted-studio',
    label: 'Carpeted Studio',
    description: 'Compact 6 m damped room with high mid/high absorption and tight decay.',
    state: {
      spaceMode: 'model',
      spaceshape: 'box',
      spacesize: 6,
      spaceratio: 0.7,
      spacemat: 'carpet',
      spacesrc: 0.25,
      room: 0.2,
      size: 0.25,
      spacepre: 0,
      spacedamp: 0.25,
      delay: 0,
    },
  },
];

/** Classifies an interaural time difference (in milliseconds) into its psychoacoustic regime. */
export function itdZoneLabel(itdMs: number): ItdZone {
  const abs = Math.abs(itdMs);
  if (abs < 0.05) return 'center';
  if (abs <= 0.7) return 'localization';
  if (abs <= 30) return 'haas';
  return 'echo';
}

/** Computes exact analytic geometry, Eyring T60 (mid-band), and Schroeder frequency for a chamber. */
export function computeChamberMetrics(chamber: ChamberState): ChamberMetrics {
  const g = geometry(chamber.spaceshape, chamber.spacesize, chamber.spaceratio, 0);
  const mat = MATERIALS.get(chamber.spacemat) ?? MATERIALS.get('plaster');
  const a500 = Math.max(mat?.alpha[3] ?? 0.02, 0.01);
  const a1000 = Math.max(mat?.alpha[4] ?? 0.03, 0.01);
  const meanAlpha = (a500 + a1000) / 2;
  const t500 = eyring(g.volume, g.surface, a500, AIR_ABSORPTION[3] ?? 0);
  const t1000 = eyring(g.volume, g.surface, a1000, AIR_ABSORPTION[4] ?? 0);
  const eyringT60 = (t500 + t1000) / 2;
  const schroederHz = g.volume > 0 ? 2000 * Math.sqrt(eyringT60 / g.volume) : 0;
  return {
    lx: g.lx,
    ly: g.ly,
    lz: g.lz,
    volumeM3: g.volume,
    surfaceAreaM2: g.surface,
    meanAlpha,
    eyringT60,
    schroederHz,
  };
}

/** Emits minimal spatial DSL chain, omitting all default-valued controls. */
export function buildSpatialChain(s: SpatialState): string {
  const parts: string[] = [];
  if (s.mode === 'pan') {
    if (Math.abs(s.pan - 0.5) > 1e-3) parts.push(`.pan(${fmtNum(clamp(s.pan, 0, 1), 2)})`);
  } else {
    if (Math.abs(s.azimuth) > 0.05) parts.push(`.azimuth(${fmtNum(clamp(s.azimuth, -180, 180), 1)})`);
    if (Math.abs(s.elevation) > 0.05) parts.push(`.elevation(${fmtNum(clamp(s.elevation, -90, 90), 1)})`);
    if (Math.abs(s.distance - 1) > 1e-2) parts.push(`.distance(${fmtNum(clamp(s.distance, 0.5, 50), 2)})`);
    if (Math.abs(s.posglide - 0.05) > 1e-3) parts.push(`.posglide(${fmtNum(clamp(s.posglide, 0, 2), 2)})`);
  }
  if (s.occlude > 1e-3) parts.push(`.occlude(${fmtNum(clamp(s.occlude, 0, 1), 2)})`);
  return parts.join('');
}

/** Emits minimal binaural & ear-stage DSL chain, omitting all default-valued controls. */
export function buildBinauralChain(b: BinauralState): string {
  const parts: string[] = [];
  if (b.binaural > 1e-3) parts.push(`.binaural(${fmtNum(clamp(b.binaural, 0, 40), 2)})`);
  if (Math.abs(b.earsh) > 1e-2) parts.push(`.earsh(${fmtNum(clamp(b.earsh, -100, 100), 1)})`);
  if (Math.abs(b.itd) > 1e-2) parts.push(`.itd(${fmtNum(clamp(b.itd, -40, 40), 2)})`);
  if (Math.abs(b.ild) > 1e-2) parts.push(`.ild(${fmtNum(clamp(b.ild, -12, 12), 1)})`);
  if (b.iphase > 0.05) parts.push(`.iphase(${fmtNum(clamp(b.iphase, 0, 180), 1)})`);
  if (b.earswap) parts.push('.earswap(1)');
  if (b.lcutoff < 19950) parts.push(`.lcutoff(${String(Math.round(clamp(b.lcutoff, 20, 20000)))})`);
  if (b.rcutoff < 19950) parts.push(`.rcutoff(${String(Math.round(clamp(b.rcutoff, 20, 20000)))})`);
  if (b.icorr < 0.999) parts.push(`.icorr(${fmtNum(clamp(b.icorr, 0, 1), 2)})`);
  if (b.earsplit !== 'none') {
    parts.push(`.earsplit("${b.earsplit}")`);
    if (b.earsplit === 'bands' && Math.abs(b.splitfreq - 1000) > 1) {
      parts.push(`.splitfreq(${String(Math.round(clamp(b.splitfreq, 100, 8000)))})`);
    }
  }
  return parts.join('');
}

/** Emits minimal chamber, reverb & orbit echo DSL chain, omitting all default-valued controls. */
export function buildChamberChain(c: ChamberState): string {
  const parts: string[] = [];
  const orbit = Math.round(clamp(c.orbit, 0, 15));
  if (orbit > 0) parts.push(`.orbit(${String(orbit)})`);

  if (c.spaceMode === 'model') {
    parts.push('.space("model")');
    if (c.spaceshape !== 'box') parts.push(`.spaceshape("${c.spaceshape}")`);
    if (Math.abs(c.spacesize - 15) > 0.05) parts.push(`.spacesize(${fmtNum(clamp(c.spacesize, 2, 100), 1)})`);
    if (Math.abs(c.spaceratio - 0.6) > 1e-2) parts.push(`.spaceratio(${fmtNum(clamp(c.spaceratio, 0.1, 1), 2)})`);
    if (c.spacemat !== 'plaster') parts.push(`.spacemat("${c.spacemat}")`);
    if (Math.abs(c.spacesrc - 0.3) > 1e-2) parts.push(`.spacesrc(${fmtNum(clamp(c.spacesrc, 0, 1), 2)})`);
  } else {
    parts.push(`.space("${c.spacePreset}")`);
  }

  if (c.room > 1e-3) parts.push(`.room(${fmtNum(clamp(c.room, 0, 1), 2)})`);
  if (Math.abs(c.size - 0.3) > 1e-2) parts.push(`.size(${fmtNum(clamp(c.size, 0, 1), 2)})`);
  if (c.spacepre > 0.5) parts.push(`.spacepre(${String(Math.round(clamp(c.spacepre, 0, 200)))})`);
  if (c.spacedamp > 1e-2) parts.push(`.spacedamp(${fmtNum(clamp(c.spacedamp, 0, 1), 2)})`);

  if (c.delay > 1e-3) {
    parts.push(`.delay(${fmtNum(clamp(c.delay, 0, 1), 2)})`);
    if (Math.abs(c.delaytime - 0.25) > 1e-3) parts.push(`.delaytime(${fmtNum(clamp(c.delaytime, 0.01, 2), 3)})`);
    if (Math.abs(c.delayfeedback - 0.5) > 1e-2) {
      parts.push(`.delayfeedback(${fmtNum(clamp(c.delayfeedback, 0, 0.95), 2)})`);
    }
  }
  return parts.join('');
}

/** Returns the active chain for the current tab. */
export function buildActiveChain(state: RenderingState): string {
  switch (state.activeTab) {
    case 'spatial':
      return buildSpatialChain(state.spatial);
    case 'binaural':
      return buildBinauralChain(state.binaural);
    case 'chamber':
      return buildChamberChain(state.chamber);
    case 'mixer':
      return `${buildSpatialChain(state.spatial)}${buildChamberChain(state.chamber)}`;
  }
}

/** Emits an idiomatic reusable stage helper `const <name> = (x) => x...`. */
export function buildRenderingPatch(state: RenderingState): string {
  const name = sanitizeStageName(state.name);
  const chain = buildActiveChain(state);
  return `const ${name} = (x) => x${chain}`;
}

function usesNoiseOnlyBinaural(b: BinauralState): boolean {
  const hasOscOnly = b.binaural > 1e-3 || Math.abs(b.earsh) > 1e-2 || b.iphase > 0.05 || b.earsplit === 'harmonics';
  return b.icorr < 0.999 && !hasOscOnly;
}

/** Emits a complete playable Tartlet sketch demonstrating the active tab's configuration. */
export function buildRenderingSketch(state: RenderingState): string {
  const name = sanitizeStageName(state.name);
  const patch = buildRenderingPatch(state);

  switch (state.activeTab) {
    case 'spatial':
      return [
        'setcpm(84/4)',
        '',
        '// Spatial stage helper',
        patch,
        '',
        `bell: n("0 4 7 9 7 4").scale("D:dorian").s("sine").fm(1.6).fmh(2.76).decay(.5).sustain(0).release(.6).${name}().room(.25).gain(.28)`,
        'bed: note("<[d3,a3] [c3,g3]>").slow(2).s("triangle").attack(.6).sustain(1).release(1).lpf(1200).gain(.16)',
        '',
      ].join('\n');

    case 'binaural': {
      const noiseVoice = usesNoiseOnlyBinaural(state.binaural);
      const track = noiseVoice
        ? `wash: s("pink").slow(2).attack(.4).sustain(1).release(.6).${name}().gain(.18)`
        : `ear: note("<[d3,a3,d4] [c3,g3,c4]>").slow(2).s("sine").attack(.4).sustain(1).release(.8).${name}().gain(.24)`;
      return ['setcpm(72/4)', '', '// Binaural ear-stage helper', patch, '', track, ''].join('\n');
    }

    case 'chamber':
      return [
        'setcpm(88/4)',
        '',
        '// Listening chamber helper',
        patch,
        '',
        `chords: note("<[d3,f3,a3,d4] [c3,e3,g3,c4] [bb2,d3,f3,bb3] [a2,c#3,e3,a3]>").slow(2).s("triangle").attack(.3).sustain(.8).release(1).${name}().gain(.24)`,
        `pulse: s("~ cp ~ ~").${name}().gain(.35)`,
        '',
      ].join('\n');

    case 'mixer':
      return [
        'setcpm(96/4)',
        '',
        '// Combined spatial and chamber stage helper',
        patch,
        '',
        `lead: n("0 2 4 7 4 2").scale("E:minor").s("triangle").decay(.35).sustain(.1).release(.4).${name}().gain(.28)`,
        'bass: note("<e2 c2 d2 b1>").slow(2).s("sine").lpf(420).gain(.26)',
        '',
      ].join('\n');
  }
}

/** Extracts headphone advisories, pulse rate ranges, orbit conflicts, and output count from a Program. */
export function analyzeProgramRendering(
  program: Program | null,
  diagnostics: readonly Diagnostic[],
): ProgramRenderingSummary {
  const advisories = program?.advisories ?? [];
  const headphonesOutputs: string[] = [];
  const seenHp = new Set<string>();
  const pulseRanges: PulseRangeInfo[] = [];

  for (const adv of advisories) {
    if (adv.headphones && !seenHp.has(adv.output)) {
      seenHp.add(adv.output);
      headphonesOutputs.push(adv.output);
    }
    if (adv.pulse) {
      pulseRanges.push({
        output: adv.output,
        minHz: adv.pulse[0],
        maxHz: adv.pulse[1],
      });
    }
  }

  const orbitConflicts: OrbitConflictInfo[] = [];
  const monoWarnings: string[] = [];
  for (const d of diagnostics) {
    if (d.id === 'I-DSP-ORBIT') {
      orbitConflicts.push(
        d.output !== undefined ? { id: d.id, output: d.output, message: d.message } : { id: d.id, message: d.message },
      );
    } else if (d.id === 'I-EXT-MONO') {
      monoWarnings.push(d.message);
    }
  }

  return {
    headphonesOutputs,
    pulseRanges,
    orbitConflicts,
    monoWarnings,
    outputCount: program?.outputs.length ?? 0,
  };
}

/** Inserts or replaces `const <patchName> = ...` cleanly in an existing Tartlet sketch. */
export function upsertStageInSource(source: string, patchCode: string, patchName: string): string {
  const name = sanitizeStageName(patchName);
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

// ---- UI helpers

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function sizeCanvas(canvas: HTMLCanvasElement): { w: number; h: number; ctx: CanvasRenderingContext2D } | null {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(140, Math.round(rect.width));
  const h = Math.max(100, Math.round(rect.height));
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

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

interface SliderControl {
  readonly row: HTMLElement;
  readonly input: HTMLInputElement;
  readonly valueEl: HTMLElement;
  sync(value: number): void;
}

function makeSlider(opts: {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}): SliderControl {
  const row = el('div', 'rnd-field');
  const head = el('div', 'rnd-field-head');
  const label = el('label', 'rnd-label', opts.label);
  label.htmlFor = opts.id;
  const valueEl = el('span', 'rnd-val', opts.format(opts.value));
  head.append(label, valueEl);

  const input = el('input', 'rnd-range');
  input.type = 'range';
  input.id = opts.id;
  input.min = String(opts.min);
  input.max = String(opts.max);
  input.step = String(opts.step);
  input.value = String(opts.value);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    if (!Number.isFinite(v)) return;
    valueEl.textContent = opts.format(v);
    opts.onChange(v);
  });

  row.append(head, input);
  return {
    row,
    input,
    valueEl,
    sync(v: number) {
      input.value = String(v);
      valueEl.textContent = opts.format(v);
    },
  };
}

/** Interactive Rendering & Space Studio UI controller. */
export function initRendering(root: HTMLElement, opts: RenderingOptions): RenderingHandle {
  const state: RenderingState = defaultRenderingState();
  let summary: ProgramRenderingSummary = {
    headphonesOutputs: [],
    pulseRanges: [],
    orbitConflicts: [],
    monoWarnings: [],
    outputCount: 0,
  };

  root.replaceChildren();
  const wrap = el('div', 'rnd-studio');

  // ---- 1. Persistent Advisory & Monitor Bar
  const bar = el('div', 'rnd-bar');
  const badges = el('div', 'rnd-badges');
  const hpBadge = el('span', 'rnd-badge rnd-badge-hp', 'Headphones: Off');
  hpBadge.setAttribute('role', 'status');
  const pulseBadge = el('span', 'rnd-badge rnd-badge-pulse', 'Pulse: None');
  pulseBadge.setAttribute('role', 'status');
  const monoBadge = el('span', 'rnd-badge rnd-badge-mono', 'Mono: Clean');
  monoBadge.setAttribute('role', 'status');
  badges.append(hpBadge, pulseBadge, monoBadge);

  const monitorBtn = el('button', 'btn btn-sm rnd-monitor-btn', 'Monitor: Stereo');
  monitorBtn.type = 'button';
  monitorBtn.setAttribute('aria-pressed', 'false');
  monitorBtn.title = 'Toggle stereo vs. mono fold-down monitoring for auditioning';
  bar.append(badges, monitorBtn);

  // ---- 2. Tab Navigation
  const tabDefs: readonly { id: RenderingTab; label: string }[] = [
    { id: 'spatial', label: 'Spatial' },
    { id: 'binaural', label: 'Binaural' },
    { id: 'chamber', label: 'Chamber' },
    { id: 'mixer', label: 'Orbits' },
  ];
  const tabList = el('div', 'rnd-tabs');
  tabList.setAttribute('role', 'tablist');

  const tabButtons = new Map<RenderingTab, HTMLButtonElement>();
  const tabPanels = new Map<RenderingTab, HTMLElement>();

  for (const def of tabDefs) {
    const btn = el('button', 'rnd-tab', def.label);
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.id = `rnd-tab-${def.id}`;
    btn.setAttribute('aria-controls', `rnd-panel-${def.id}`);
    btn.setAttribute('aria-selected', def.id === state.activeTab ? 'true' : 'false');
    if (def.id === state.activeTab) btn.classList.add('active');
    tabButtons.set(def.id, btn);
    tabList.append(btn);

    const panel = el('div', 'rnd-tabpanel');
    panel.id = `rnd-panel-${def.id}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', btn.id);
    panel.hidden = def.id !== state.activeTab;
    tabPanels.set(def.id, panel);
  }

  // ---- 3. Live Audition Engine (lazy-created on user gesture)
  let auditionEngine: AudioEngine | undefined;

  function applyMonitorChannels(engine: AudioEngine): void {
    try {
      const dest = engine.ctx.destination;
      if (state.monitorMono) {
        dest.channelCountMode = 'explicit';
        dest.channelCount = 1;
      } else {
        dest.channelCountMode = 'explicit';
        dest.channelCount = Math.min(2, dest.maxChannelCount || 2);
      }
    } catch {
      // Some browser environments lock destination channelCount
    }
  }

  async function ensureEngine(): Promise<AudioEngine> {
    auditionEngine ??= await AudioEngine.create();
    if (auditionEngine.ctx.state === 'suspended') await auditionEngine.ctx.resume();
    applyMonitorChannels(auditionEngine);
    return auditionEngine;
  }

  monitorBtn.addEventListener('click', () => {
    state.monitorMono = !state.monitorMono;
    monitorBtn.textContent = state.monitorMono ? 'Monitor: Mono Fold-Down' : 'Monitor: Stereo';
    monitorBtn.setAttribute('aria-pressed', state.monitorMono ? 'true' : 'false');
    monitorBtn.classList.toggle('active', state.monitorMono);
    if (auditionEngine) applyMonitorChannels(auditionEngine);
  });

  // ---- 4. Tab 1: Spatial Stage
  const spatialPanel = tabPanels.get('spatial');
  const radarCanvas = el('canvas', 'rnd-radar');
  radarCanvas.setAttribute('aria-label', '2D polar spatial radar for azimuth and distance');
  radarCanvas.width = 240;
  radarCanvas.height = 240;

  const spatialModeWrap = el('div', 'rnd-seg');
  const hrtfModeBtn = el('button', 'rnd-seg-btn active', '3D HRTF');
  hrtfModeBtn.type = 'button';
  const panModeBtn = el('button', 'rnd-seg-btn', 'Stereo Pan');
  panModeBtn.type = 'button';
  spatialModeWrap.append(hrtfModeBtn, panModeBtn);

  const spatialReadout = el('div', 'rnd-readout');

  const panSlider = makeSlider({
    id: 'rnd-pan',
    label: 'Pan (0 L · 0.5 C · 1 R)',
    min: 0,
    max: 1,
    step: 0.01,
    value: state.spatial.pan,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.spatial.pan = v;
      syncUI();
    },
  });
  const azSlider = makeSlider({
    id: 'rnd-azimuth',
    label: 'Azimuth',
    min: -180,
    max: 180,
    step: 1,
    value: state.spatial.azimuth,
    format: (v) => `${String(Math.round(v))}°`,
    onChange: (v) => {
      state.spatial.azimuth = v;
      syncUI();
    },
  });
  const elSlider = makeSlider({
    id: 'rnd-elevation',
    label: 'Elevation',
    min: -90,
    max: 90,
    step: 1,
    value: state.spatial.elevation,
    format: (v) => `${String(Math.round(v))}°`,
    onChange: (v) => {
      state.spatial.elevation = v;
      syncUI();
    },
  });
  const distSlider = makeSlider({
    id: 'rnd-distance',
    label: 'Distance',
    min: 0.5,
    max: 50,
    step: 0.1,
    value: state.spatial.distance,
    format: (v) => `${fmtNum(v, 1)} m`,
    onChange: (v) => {
      state.spatial.distance = v;
      syncUI();
    },
  });
  const glideSlider = makeSlider({
    id: 'rnd-posglide',
    label: 'Position Glide',
    min: 0,
    max: 2,
    step: 0.01,
    value: state.spatial.posglide,
    format: (v) => `${fmtNum(v, 2)} s`,
    onChange: (v) => {
      state.spatial.posglide = v;
      syncUI();
    },
  });
  const occludeSlider = makeSlider({
    id: 'rnd-occlude',
    label: 'Occlusion',
    min: 0,
    max: 1,
    step: 0.01,
    value: state.spatial.occlude,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.spatial.occlude = v;
      syncUI();
    },
  });

  const auditionSpatialBtn = el('button', 'btn btn-sm', 'Audition Spatial Tone');
  auditionSpatialBtn.type = 'button';
  auditionSpatialBtn.addEventListener('click', () => {
    void (async () => {
      try {
        const engine = await ensureEngine();
        const t0 = engine.ctx.currentTime + 0.015;
        const c: Record<string, unknown> = {
          s: 'sine',
          note: { kind: 'midi', value: 64 },
          fm: 1.4,
          fmh: 2.76,
          attack: 0.01,
          decay: 0.45,
          sustain: 0.1,
          release: 0.5,
          room: 0.2,
          gain: 0.45,
        };
        if (state.spatial.mode === 'pan') {
          c.pan = state.spatial.pan;
        } else {
          c.azimuth = state.spatial.azimuth;
          c.elevation = state.spatial.elevation;
          c.distance = state.spatial.distance;
          c.posglide = state.spatial.posglide;
        }
        if (state.spatial.occlude > 0) c.occlude = state.spatial.occlude;
        engine.play(c, t0, 0.55);
      } catch (e) {
        console.warn(e);
        opts.flash('Audio is unavailable here');
      }
    })();
  });

  const spatialControls = el('div', 'rnd-controls');
  spatialControls.append(
    spatialModeWrap,
    panSlider.row,
    azSlider.row,
    elSlider.row,
    distSlider.row,
    glideSlider.row,
    occludeSlider.row,
    spatialReadout,
    auditionSpatialBtn,
  );
  const spatialGrid = el('div', 'rnd-spatial-grid');
  spatialGrid.append(radarCanvas, spatialControls);
  spatialPanel?.append(spatialGrid);

  hrtfModeBtn.addEventListener('click', () => {
    state.spatial.mode = 'hrtf';
    syncUI();
  });
  panModeBtn.addEventListener('click', () => {
    state.spatial.mode = 'pan';
    syncUI();
  });

  // Polar radar pointer interaction (click & drag for azimuth + log-scaled distance)
  let draggingRadar = false;
  function updateRadarFromPointer(ev: PointerEvent): void {
    const rect = radarCanvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const maxR = Math.max(20, Math.min(cx, cy) - 16);
    const dx = ev.clientX - rect.left - cx;
    const dy = ev.clientY - rect.top - cy;
    // Top (-y) is azimuth 0°, right (+x) is +90°, left (-x) is -90°, bottom (+y) is ±180°
    const azDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const normR = clamp(Math.hypot(dx, dy) / maxR, 0, 1);
    const dist = 0.5 * 100 ** normR; // log map [0, 1] -> [0.5, 50] m
    state.spatial.mode = 'hrtf';
    state.spatial.azimuth = Math.round(clamp(azDeg, -180, 180));
    state.spatial.distance = Number(clamp(dist, 0.5, 50).toFixed(2));
    syncUI();
  }
  radarCanvas.addEventListener('pointerdown', (e) => {
    draggingRadar = true;
    radarCanvas.setPointerCapture(e.pointerId);
    updateRadarFromPointer(e);
  });
  radarCanvas.addEventListener('pointermove', (e) => {
    if (!draggingRadar) return;
    updateRadarFromPointer(e);
  });
  const endRadarDrag = (): void => {
    draggingRadar = false;
  };
  radarCanvas.addEventListener('pointerup', endRadarDrag);
  radarCanvas.addEventListener('pointercancel', endRadarDrag);

  function drawRadar(): void {
    const sized = sizeCanvas(radarCanvas);
    if (!sized) return;
    const { w, h, ctx } = sized;
    const accent = cssVar('--accent', '#e8505b');
    const accent2 = cssVar('--accent-2', '#f9a26c');
    const border = cssVar('--border-strong', 'rgba(128,128,128,0.35)');
    const muted = cssVar('--muted', '#888');
    const fg = cssVar('--fg', '#eaeaea');

    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.max(24, Math.min(cx, cy) - 18);

    // Distance rings: 1 m, 5 m, 20 m, 50 m
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    for (const d of [1, 5, 20, 50]) {
      const r = (Math.log(d / 0.5) / Math.log(100)) * maxR;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - maxR, cy);
    ctx.lineTo(cx + maxR, cy);
    ctx.moveTo(cx, cy - maxR);
    ctx.lineTo(cx, cy + maxR);
    ctx.stroke();

    // Cardinal labels
    ctx.fillStyle = muted;
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('0° Front', cx, cy - maxR - 5);
    ctx.fillText('180°', cx, cy + maxR + 12);
    ctx.textAlign = 'left';
    ctx.fillText('+90°', cx + maxR - 22, cy - 4);
    ctx.textAlign = 'right';
    ctx.fillText('-90°', cx - maxR + 22, cy - 4);

    // Listener head icon at center
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9);
    ctx.lineTo(cx - 4, cy - 4);
    ctx.lineTo(cx + 4, cy - 4);
    ctx.closePath();
    ctx.fill();

    // Source puck position
    let px = cx;
    let py = cy;
    if (state.spatial.mode === 'pan') {
      px = cx + (state.spatial.pan * 2 - 1) * maxR * 0.75;
      py = cy - maxR * 0.25;
    } else {
      const rad = (state.spatial.azimuth * Math.PI) / 180;
      const normR = clamp(Math.log(clamp(state.spatial.distance, 0.5, 50) / 0.5) / Math.log(100), 0, 1);
      px = cx + Math.sin(rad) * normR * maxR;
      py = cy - Math.cos(rad) * normR * maxR;
    }

    // Wet halo proportional to distanceWet
    const wet = distanceWet(state.spatial.distance);
    if (state.spatial.mode === 'hrtf' && wet > 0.01) {
      ctx.fillStyle = accent2;
      ctx.globalAlpha = 0.2;
      ctx.beginPath();
      ctx.arc(px, py, 10 + wet * 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Line from listener to source
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.stroke();

    // Source puck
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---- 5. Tab 2: Binaural & Psychoacoustics Lab
  const binauralPanel = tabPanels.get('binaural');
  const binPresetsWrap = el('div', 'rnd-chips');
  for (const preset of BINAURAL_PRESETS) {
    const chip = el('button', 'rnd-chip', preset.label);
    chip.type = 'button';
    chip.title = preset.description;
    chip.addEventListener('click', () => {
      Object.assign(state.binaural, defaultBinauralState(), preset.state);
      syncUI();
      opts.flash(`Loaded "${preset.label}"`);
    });
    binPresetsWrap.append(chip);
  }

  const itdZoneBadge = el('span', 'rnd-zone-badge', 'center');

  const binBeatSlider = makeSlider({
    id: 'rnd-binaural',
    label: 'Binaural Beat',
    min: 0,
    max: 40,
    step: 0.5,
    value: state.binaural.binaural,
    format: (v) => (v > 0 ? `${fmtNum(v, 1)} Hz` : 'Off'),
    onChange: (v) => {
      state.binaural.binaural = v;
      syncUI();
    },
  });
  const earshSlider = makeSlider({
    id: 'rnd-earsh',
    label: 'Interaural Detune (earsh)',
    min: -100,
    max: 100,
    step: 1,
    value: state.binaural.earsh,
    format: (v) => `${String(Math.round(v))}¢`,
    onChange: (v) => {
      state.binaural.earsh = v;
      syncUI();
    },
  });
  const itdSlider = makeSlider({
    id: 'rnd-itd',
    label: 'ITD (Interaural Delay)',
    min: -40,
    max: 40,
    step: 0.1,
    value: state.binaural.itd,
    format: (v) => `${fmtNum(v, 1)} ms`,
    onChange: (v) => {
      state.binaural.itd = v;
      syncUI();
    },
  });
  itdSlider.row.querySelector('.rnd-field-head')?.append(itdZoneBadge);

  const ildSlider = makeSlider({
    id: 'rnd-ild',
    label: 'ILD (±12 dB cap)',
    min: -12,
    max: 12,
    step: 0.5,
    value: state.binaural.ild,
    format: (v) => `${v > 0 ? '+' : ''}${fmtNum(v, 1)} dB`,
    onChange: (v) => {
      state.binaural.ild = v;
      syncUI();
    },
  });
  const iphaseSlider = makeSlider({
    id: 'rnd-iphase',
    label: 'Interaural Phase',
    min: 0,
    max: 180,
    step: 1,
    value: state.binaural.iphase,
    format: (v) => `${String(Math.round(v))}°`,
    onChange: (v) => {
      state.binaural.iphase = v;
      syncUI();
    },
  });
  const lcutSlider = makeSlider({
    id: 'rnd-lcutoff',
    label: 'Left Ear LPF',
    min: 100,
    max: 20000,
    step: 50,
    value: state.binaural.lcutoff,
    format: (v) => (v >= 19950 ? 'Off' : `${String(Math.round(v))} Hz`),
    onChange: (v) => {
      state.binaural.lcutoff = v;
      syncUI();
    },
  });
  const rcutSlider = makeSlider({
    id: 'rnd-rcutoff',
    label: 'Right Ear LPF',
    min: 100,
    max: 20000,
    step: 50,
    value: state.binaural.rcutoff,
    format: (v) => (v >= 19950 ? 'Off' : `${String(Math.round(v))} Hz`),
    onChange: (v) => {
      state.binaural.rcutoff = v;
      syncUI();
    },
  });
  const icorrSlider = makeSlider({
    id: 'rnd-icorr',
    label: 'Noise Correlation (icorr)',
    min: 0,
    max: 1,
    step: 0.05,
    value: state.binaural.icorr,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.binaural.icorr = v;
      syncUI();
    },
  });
  const splitFreqSlider = makeSlider({
    id: 'rnd-splitfreq',
    label: 'Band Split Crossover',
    min: 100,
    max: 8000,
    step: 50,
    value: state.binaural.splitfreq,
    format: (v) => `${String(Math.round(v))} Hz`,
    onChange: (v) => {
      state.binaural.splitfreq = v;
      syncUI();
    },
  });

  // Ear swap checkbox & earsplit select
  const earSwapRow = el('label', 'rnd-check');
  const earSwapInput = el('input');
  earSwapInput.type = 'checkbox';
  earSwapInput.checked = state.binaural.earswap;
  earSwapInput.addEventListener('change', () => {
    state.binaural.earswap = earSwapInput.checked;
    syncUI();
  });
  earSwapRow.append(earSwapInput, document.createTextNode(' Swap Left/Right Ears (earswap)'));

  const earSplitRow = el('div', 'rnd-field');
  const earSplitLabel = el('label', 'rnd-label', 'Spectral Split (earsplit)');
  earSplitLabel.htmlFor = 'rnd-earsplit';
  const earSplitSelect = el('select', 'rnd-select');
  earSplitSelect.id = 'rnd-earsplit';
  for (const mode of ['none', 'harmonics', 'bands'] as const) {
    const opt = el('option', undefined, mode);
    opt.value = mode;
    earSplitSelect.append(opt);
  }
  earSplitSelect.value = state.binaural.earsplit;
  earSplitSelect.addEventListener('change', () => {
    const v = earSplitSelect.value;
    if (v === 'none' || v === 'harmonics' || v === 'bands') {
      state.binaural.earsplit = v;
      syncUI();
    }
  });
  earSplitRow.append(earSplitLabel, earSplitSelect);

  const auditionBinauralBtn = el('button', 'btn btn-sm', 'Audition Binaural');
  auditionBinauralBtn.type = 'button';
  auditionBinauralBtn.addEventListener('click', () => {
    void (async () => {
      try {
        const engine = await ensureEngine();
        const t0 = engine.ctx.currentTime + 0.015;
        const b = state.binaural;
        const noise = usesNoiseOnlyBinaural(b);
        const c: Record<string, unknown> = noise
          ? { s: 'pink', attack: 0.1, decay: 0.2, sustain: 0.8, release: 0.4, gain: 0.25 }
          : {
              s: 'sine',
              note: { kind: 'midi', value: 57 },
              attack: 0.08,
              decay: 0.2,
              sustain: 0.85,
              release: 0.5,
              gain: 0.35,
            };
        if (b.binaural > 0) c.binaural = b.binaural;
        if (Math.abs(b.earsh) > 0) c.earsh = b.earsh;
        if (Math.abs(b.itd) > 0) c.itd = b.itd;
        if (Math.abs(b.ild) > 0) c.ild = b.ild;
        if (b.iphase > 0) c.iphase = b.iphase;
        if (b.earswap) c.earswap = 1;
        if (b.lcutoff < 19950) c.lcutoff = b.lcutoff;
        if (b.rcutoff < 19950) c.rcutoff = b.rcutoff;
        if (noise && b.icorr < 1) c.icorr = b.icorr;
        if (b.earsplit !== 'none') {
          c.earsplit = b.earsplit;
          if (b.earsplit === 'bands') c.splitfreq = b.splitfreq;
        }
        engine.play(c, t0, 1.4);
      } catch (e) {
        console.warn(e);
        opts.flash('Audio is unavailable here');
      }
    })();
  });

  const binControls = el('div', 'rnd-controls-grid');
  binControls.append(
    binBeatSlider.row,
    earshSlider.row,
    itdSlider.row,
    ildSlider.row,
    iphaseSlider.row,
    lcutSlider.row,
    rcutSlider.row,
    icorrSlider.row,
    earSplitRow,
    splitFreqSlider.row,
  );
  const binActions = el('div', 'rnd-actions');
  binActions.append(earSwapRow, auditionBinauralBtn);
  binauralPanel?.append(binPresetsWrap, binControls, binActions);

  // ---- 6. Tab 3: Listening Chamber & Echo Designer
  const chamberPanel = tabPanels.get('chamber');
  const chPresetsWrap = el('div', 'rnd-chips');
  for (const preset of CHAMBER_PRESETS) {
    const chip = el('button', 'rnd-chip', preset.label);
    chip.type = 'button';
    chip.title = preset.description;
    chip.addEventListener('click', () => {
      Object.assign(state.chamber, preset.state);
      syncUI();
      opts.flash(`Loaded "${preset.label}"`);
    });
    chPresetsWrap.append(chip);
  }

  const chModeWrap = el('div', 'rnd-seg');
  const modelModeBtn = el('button', 'rnd-seg-btn active', "Modeled space('model')");
  modelModeBtn.type = 'button';
  const presetModeBtn = el('button', 'rnd-seg-btn', 'Generated Preset');
  presetModeBtn.type = 'button';
  chModeWrap.append(modelModeBtn, presetModeBtn);

  const presetRow = el('div', 'rnd-field');
  const presetLabel = el('label', 'rnd-label', 'Space Preset');
  presetLabel.htmlFor = 'rnd-space-preset';
  const presetSelect = el('select', 'rnd-select');
  presetSelect.id = 'rnd-space-preset';
  for (const p of SPACE_PRESETS) {
    const opt = el('option', undefined, p);
    opt.value = p;
    presetSelect.append(opt);
  }
  presetSelect.value = state.chamber.spacePreset;
  presetSelect.addEventListener('change', () => {
    const v = presetSelect.value as SpacePreset;
    if (SPACE_PRESETS.includes(v)) {
      state.chamber.spacePreset = v;
      syncUI();
    }
  });
  presetRow.append(presetLabel, presetSelect);

  const shapeRow = el('div', 'rnd-field');
  const shapeLabel = el('label', 'rnd-label', 'Chamber Shape');
  shapeLabel.htmlFor = 'rnd-spaceshape';
  const shapeSelect = el('select', 'rnd-select');
  shapeSelect.id = 'rnd-spaceshape';
  for (const s of SPACE_SHAPES) {
    const opt = el('option', undefined, s);
    opt.value = s;
    shapeSelect.append(opt);
  }
  shapeSelect.value = state.chamber.spaceshape;
  shapeSelect.addEventListener('change', () => {
    state.chamber.spaceshape = shapeSelect.value as SpaceShape;
    syncUI();
  });
  shapeRow.append(shapeLabel, shapeSelect);

  const matRow = el('div', 'rnd-field');
  const matLabel = el('label', 'rnd-label', 'Wall Material');
  matLabel.htmlFor = 'rnd-spacemat';
  const matSelect = el('select', 'rnd-select');
  matSelect.id = 'rnd-spacemat';
  for (const m of SPACE_MATERIALS) {
    const opt = el('option', undefined, m);
    opt.value = m;
    matSelect.append(opt);
  }
  matSelect.value = state.chamber.spacemat;
  matSelect.addEventListener('change', () => {
    state.chamber.spacemat = matSelect.value as SpaceMaterial;
    syncUI();
  });
  matRow.append(matLabel, matSelect);

  const chSizeSlider = makeSlider({
    id: 'rnd-spacesize',
    label: 'Chamber Size',
    min: 2,
    max: 100,
    step: 1,
    value: state.chamber.spacesize,
    format: (v) => `${String(Math.round(v))} m`,
    onChange: (v) => {
      state.chamber.spacesize = v;
      syncUI();
    },
  });
  const chRatioSlider = makeSlider({
    id: 'rnd-spaceratio',
    label: 'Aspect Ratio',
    min: 0.1,
    max: 1,
    step: 0.05,
    value: state.chamber.spaceratio,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.chamber.spaceratio = v;
      syncUI();
    },
  });
  const chSrcSlider = makeSlider({
    id: 'rnd-spacesrc',
    label: 'Source Distance Share',
    min: 0,
    max: 1,
    step: 0.05,
    value: state.chamber.spacesrc,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.chamber.spacesrc = v;
      syncUI();
    },
  });

  const modelControls = el('div', 'rnd-controls-grid');
  modelControls.append(shapeRow, matRow, chSizeSlider.row, chRatioSlider.row, chSrcSlider.row);

  const telemetryEl = el('div', 'rnd-telemetry');
  const irCanvas = el('canvas', 'rnd-ir-canvas');
  irCanvas.setAttribute('aria-label', 'Chamber impulse response decay envelope');
  irCanvas.width = 320;
  irCanvas.height = 100;

  const orbitSlider = makeSlider({
    id: 'rnd-orbit',
    label: 'Orbit Bus',
    min: 0,
    max: 15,
    step: 1,
    value: state.chamber.orbit,
    format: (v) => String(Math.round(v)),
    onChange: (v) => {
      state.chamber.orbit = Math.round(v);
      syncUI();
    },
  });
  const roomSlider = makeSlider({
    id: 'rnd-room',
    label: 'Reverb Send (room)',
    min: 0,
    max: 1,
    step: 0.02,
    value: state.chamber.room,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.chamber.room = v;
      syncUI();
    },
  });
  const revSizeSlider = makeSlider({
    id: 'rnd-size',
    label: 'Tail Length (size)',
    min: 0,
    max: 1,
    step: 0.02,
    value: state.chamber.size,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.chamber.size = v;
      syncUI();
    },
  });
  const preSlider = makeSlider({
    id: 'rnd-spacepre',
    label: 'Pre-Delay',
    min: 0,
    max: 200,
    step: 5,
    value: state.chamber.spacepre,
    format: (v) => `${String(Math.round(v))} ms`,
    onChange: (v) => {
      state.chamber.spacepre = v;
      syncUI();
    },
  });
  const dampSlider = makeSlider({
    id: 'rnd-spacedamp',
    label: 'Tail Damping',
    min: 0,
    max: 1,
    step: 0.05,
    value: state.chamber.spacedamp,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.chamber.spacedamp = v;
      syncUI();
    },
  });
  const delaySlider = makeSlider({
    id: 'rnd-delay',
    label: 'Echo Send (delay)',
    min: 0,
    max: 1,
    step: 0.02,
    value: state.chamber.delay,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.chamber.delay = v;
      syncUI();
    },
  });
  const delayTimeSlider = makeSlider({
    id: 'rnd-delaytime',
    label: 'Echo Time',
    min: 0.02,
    max: 2,
    step: 0.01,
    value: state.chamber.delaytime,
    format: (v) => `${fmtNum(v, 2)} s`,
    onChange: (v) => {
      state.chamber.delaytime = v;
      syncUI();
    },
  });
  const delayFbSlider = makeSlider({
    id: 'rnd-delayfeedback',
    label: 'Echo Feedback',
    min: 0,
    max: 0.95,
    step: 0.02,
    value: state.chamber.delayfeedback,
    format: (v) => fmtNum(v, 2),
    onChange: (v) => {
      state.chamber.delayfeedback = v;
      syncUI();
    },
  });

  const tailControls = el('div', 'rnd-controls-grid');
  tailControls.append(
    orbitSlider.row,
    roomSlider.row,
    revSizeSlider.row,
    preSlider.row,
    dampSlider.row,
    delaySlider.row,
    delayTimeSlider.row,
    delayFbSlider.row,
  );

  async function auditionChamber(kind: 'clap' | 'tone'): Promise<void> {
    try {
      const engine = await ensureEngine();
      const t0 = engine.ctx.currentTime + 0.015;
      const c: Record<string, unknown> =
        kind === 'clap'
          ? { s: 'cp', gain: 0.55 }
          : {
              s: 'triangle',
              note: { kind: 'midi', value: 62 },
              attack: 0.02,
              decay: 0.3,
              sustain: 0.25,
              release: 0.4,
              gain: 0.4,
            };
      c.orbit = state.chamber.orbit;
      c.space = state.chamber.spaceMode === 'model' ? 'model' : state.chamber.spacePreset;
      if (state.chamber.spaceMode === 'model') {
        c.spaceshape = state.chamber.spaceshape;
        c.spacesize = state.chamber.spacesize;
        c.spaceratio = state.chamber.spaceratio;
        c.spacemat = state.chamber.spacemat;
        c.spacesrc = state.chamber.spacesrc;
      }
      c.room = Math.max(state.chamber.room, 0.25);
      c.size = state.chamber.size;
      if (state.chamber.spacepre > 0) c.spacepre = state.chamber.spacepre;
      if (state.chamber.spacedamp > 0) c.spacedamp = state.chamber.spacedamp;
      if (state.chamber.delay > 0) {
        c.delay = state.chamber.delay;
        c.delaytime = state.chamber.delaytime;
        c.delayfeedback = state.chamber.delayfeedback;
      }
      engine.play(c, t0, kind === 'clap' ? 0.25 : 0.45);
    } catch (e) {
      console.warn(e);
      opts.flash('Audio is unavailable here');
    }
  }

  const auditionClapBtn = el('button', 'btn btn-sm', 'Audition Clap in Chamber');
  auditionClapBtn.type = 'button';
  auditionClapBtn.addEventListener('click', () => {
    void auditionChamber('clap');
  });
  const auditionToneBtn = el('button', 'btn btn-sm', 'Audition Tone in Chamber');
  auditionToneBtn.type = 'button';
  auditionToneBtn.addEventListener('click', () => {
    void auditionChamber('tone');
  });
  const chActions = el('div', 'rnd-actions');
  chActions.append(auditionClapBtn, auditionToneBtn);

  chamberPanel?.append(
    chPresetsWrap,
    chModeWrap,
    presetRow,
    modelControls,
    telemetryEl,
    irCanvas,
    tailControls,
    chActions,
  );

  modelModeBtn.addEventListener('click', () => {
    state.chamber.spaceMode = 'model';
    syncUI();
  });
  presetModeBtn.addEventListener('click', () => {
    state.chamber.spaceMode = 'preset';
    syncUI();
  });

  function drawIrEnvelope(): void {
    const sized = sizeCanvas(irCanvas);
    if (!sized) return;
    const { w, h, ctx } = sized;
    const accent = cssVar('--accent', '#e8505b');
    const accent2 = cssVar('--accent-2', '#f9a26c');
    const border = cssVar('--border-strong', 'rgba(128,128,128,0.3)');
    const muted = cssVar('--muted', '#888');

    ctx.clearRect(0, 0, w, h);
    const metrics = computeChamberMetrics(state.chamber);
    const t60 = clamp(
      state.chamber.spaceMode === 'model' ? metrics.eyringT60 : 0.4 + state.chamber.size * 3.6,
      0.15,
      10,
    );
    const totalSec = Math.max(1.2, Math.min(10, t60 * 1.15));
    const preSec = state.chamber.spacepre / 1000;

    // Baseline grid
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h - 18);
    ctx.lineTo(w, h - 18);
    ctx.stroke();

    // Exponential decay envelope
    const plotH = h - 26;
    const baseY = h - 18;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, accent2);

    ctx.beginPath();
    ctx.moveTo(0, baseY);
    for (let x = 0; x <= w; x += 2) {
      const t = (x / w) * totalSec;
      const dt = t - preSec;
      const env = dt < 0 ? 0 : Math.exp((-6.908 * dt) / t60);
      const y = baseY - env * plotH;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, baseY);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const t = (x / w) * totalSec;
      const dt = t - preSec;
      const env = dt < 0 ? 0 : Math.exp((-6.908 * dt) / t60);
      const y = baseY - env * plotH;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Early reflection spikes
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    for (let k = 1; k <= 5; k++) {
      const tapT = preSec + k * 0.014 * (1 + state.chamber.spacesrc);
      if (tapT > totalSec) break;
      const x = (tapT / totalSec) * w;
      const amp = Math.exp(-0.35 * k) * plotH;
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.lineTo(x, baseY - amp);
      ctx.stroke();
    }

    ctx.fillStyle = muted;
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`0 s`, 4, h - 4);
    ctx.textAlign = 'right';
    ctx.fillText(`T60 ≈ ${t60.toFixed(2)} s · window ${totalSec.toFixed(1)} s`, w - 4, h - 4);
  }

  // ---- 7. Tab 4: Orbits & Master Safety Chain
  const mixerPanel = tabPanels.get('mixer');
  const mixerSummaryEl = el('div', 'rnd-mixer-summary');
  const mixerConflictsEl = el('div', 'rnd-mixer-conflicts');
  const safetyBox = el('div', 'rnd-safety');
  safetyBox.append(
    el('div', 'rnd-safety-title', 'Master Safety Chain (Active · Non-Bypassable)'),
    el(
      'div',
      'rnd-safety-detail',
      'Compressor −14 dB · 3:1 (5 ms / 200 ms) → TartletSafety Worklet (NaN/Inf Guard · DC Blocker · 0.98 Brickwall Limiter)',
    ),
  );
  mixerPanel?.append(mixerSummaryEl, mixerConflictsEl, safetyBox);

  // ---- 8. Shared Footer
  const footer = el('div', 'rnd-footer');
  const nameRow = el('div', 'rnd-name-row');
  const nameLabel = el('label', 'rnd-label', 'Stage Name');
  nameLabel.htmlFor = 'rnd-stage-name';
  const nameInput = el('input', 'rnd-input');
  nameInput.id = 'rnd-stage-name';
  nameInput.type = 'text';
  nameInput.value = state.name;
  nameInput.addEventListener('input', () => {
    state.name = nameInput.value;
    updateCodePreview();
  });
  nameRow.append(nameLabel, nameInput);

  const codePre = el('pre', 'rnd-code-wrap');
  const codeEl = el('code', 'rnd-code');
  codePre.append(codeEl);

  const footerBtns = el('div', 'rnd-actions');
  const insertPatchBtn = el('button', 'btn btn-sm btn-primary', 'Insert Patch');
  insertPatchBtn.type = 'button';
  const insertChainBtn = el('button', 'btn btn-sm', 'Insert Chain');
  insertChainBtn.type = 'button';
  const newSketchBtn = el('button', 'btn btn-sm', 'New Sketch');
  newSketchBtn.type = 'button';
  const copyBtn = el('button', 'btn btn-sm', 'Copy');
  copyBtn.type = 'button';
  footerBtns.append(insertPatchBtn, insertChainBtn, newSketchBtn, copyBtn);
  footer.append(nameRow, codePre, footerBtns);

  insertPatchBtn.addEventListener('click', () => {
    const name = sanitizeStageName(state.name);
    const code = buildRenderingPatch(state);
    opts.onInsertPatch(code, name);
  });
  insertChainBtn.addEventListener('click', () => {
    const chain = buildActiveChain(state);
    if (!chain) {
      opts.flash('Adjust a control first — all values are at defaults');
      return;
    }
    opts.onInsertInline(chain);
  });
  newSketchBtn.addEventListener('click', () => {
    const sketch = buildRenderingSketch(state);
    const title = `Rendering: ${sanitizeStageName(state.name)}`;
    opts.onLoadSketch(sketch, title);
  });
  copyBtn.addEventListener('click', () => {
    const code = buildRenderingPatch(state);
    void navigator.clipboard.writeText(code).then(
      () => {
        opts.flash('Copied stage helper');
      },
      () => {
        opts.flash('Clipboard unavailable');
      },
    );
  });

  // ---- Tab Switching
  for (const [id, btn] of tabButtons) {
    btn.addEventListener('click', () => {
      state.activeTab = id;
      for (const [otherId, otherBtn] of tabButtons) {
        const active = otherId === id;
        otherBtn.classList.toggle('active', active);
        otherBtn.setAttribute('aria-selected', active ? 'true' : 'false');
        const p = tabPanels.get(otherId);
        if (p) p.hidden = !active;
      }
      syncUI();
    });
  }

  // ---- Assemble DOM
  const panelsHost = el('div', 'rnd-panels');
  for (const def of tabDefs) {
    const p = tabPanels.get(def.id);
    if (p) panelsHost.append(p);
  }
  wrap.append(bar, tabList, panelsHost, footer);
  root.append(wrap);

  // ---- Sync functions
  function updateCodePreview(): void {
    codeEl.textContent = buildRenderingPatch(state);
  }

  function renderBadges(): void {
    if (summary.headphonesOutputs.length > 0) {
      hpBadge.textContent = `Headphones Recommended (${summary.headphonesOutputs.join(', ')})`;
      hpBadge.classList.add('active');
    } else {
      hpBadge.textContent = 'Headphones: Optional';
      hpBadge.classList.remove('active');
    }

    if (summary.pulseRanges.length > 0) {
      const text = summary.pulseRanges
        .map((r) => `${r.output}: ${fmtNum(r.minHz, 1)}–${fmtNum(r.maxHz, 1)} Hz`)
        .join(', ');
      pulseBadge.textContent = `Pulse Rate Advisory (${text})`;
      pulseBadge.classList.add('active');
    } else {
      pulseBadge.textContent = 'Pulse Rate: None';
      pulseBadge.classList.remove('active');
    }

    const monoCancel = summary.monoWarnings.length > 0 || state.binaural.iphase >= 150;
    monoBadge.textContent = monoCancel ? 'Mono Warning: Phase Cancellation' : 'Mono: Clean';
    monoBadge.classList.toggle('active', monoCancel);
  }

  function renderMixerTab(): void {
    mixerSummaryEl.replaceChildren(
      el('div', 'rnd-stat', `Active Outputs: ${String(summary.outputCount)}`),
      el(
        'div',
        'rnd-stat',
        `Headphone Tracks: ${summary.headphonesOutputs.length > 0 ? summary.headphonesOutputs.join(', ') : 'None'}`,
      ),
      el(
        'div',
        'rnd-stat',
        `Pulse Advisories: ${summary.pulseRanges.length > 0 ? String(summary.pulseRanges.length) : 'None'}`,
      ),
    );

    if (summary.orbitConflicts.length === 0) {
      mixerConflictsEl.replaceChildren(el('div', 'rnd-ok', 'No orbit bus conflicts (I-DSP-ORBIT).'));
    } else {
      mixerConflictsEl.replaceChildren(
        ...summary.orbitConflicts.map((c) =>
          el('div', 'rnd-conflict', `${c.id}${c.output ? ` (${c.output})` : ''}: ${c.message}`),
        ),
      );
    }
  }

  function syncUI(): void {
    // Spatial controls visibility & readout
    const isHrtf = state.spatial.mode === 'hrtf';
    hrtfModeBtn.classList.toggle('active', isHrtf);
    panModeBtn.classList.toggle('active', !isHrtf);
    panSlider.row.hidden = isHrtf;
    azSlider.row.hidden = !isHrtf;
    elSlider.row.hidden = !isHrtf;
    distSlider.row.hidden = !isHrtf;
    glideSlider.row.hidden = !isHrtf;

    panSlider.sync(state.spatial.pan);
    azSlider.sync(state.spatial.azimuth);
    elSlider.sync(state.spatial.elevation);
    distSlider.sync(state.spatial.distance);
    glideSlider.sync(state.spatial.posglide);
    occludeSlider.sync(state.spatial.occlude);

    const cut = Math.round(airCutoff(state.spatial.distance));
    const wet = Math.round(distanceWet(state.spatial.distance) * 100);
    spatialReadout.textContent = isHrtf
      ? `Air LPF: ${String(cut)} Hz · Distance Wet: +${String(wet)}%`
      : `Equal-power stereo pan (${fmtNum(state.spatial.pan, 2)})`;

    // Binaural controls
    binBeatSlider.sync(state.binaural.binaural);
    earshSlider.sync(state.binaural.earsh);
    itdSlider.sync(state.binaural.itd);
    ildSlider.sync(state.binaural.ild);
    iphaseSlider.sync(state.binaural.iphase);
    lcutSlider.sync(state.binaural.lcutoff);
    rcutSlider.sync(state.binaural.rcutoff);
    icorrSlider.sync(state.binaural.icorr);
    splitFreqSlider.sync(state.binaural.splitfreq);
    splitFreqSlider.row.hidden = state.binaural.earsplit !== 'bands';
    earSwapInput.checked = state.binaural.earswap;
    earSplitSelect.value = state.binaural.earsplit;
    const zone = itdZoneLabel(state.binaural.itd);
    itdZoneBadge.textContent = zone;
    itdZoneBadge.dataset.zone = zone;

    // Chamber controls & telemetry
    const isModel = state.chamber.spaceMode === 'model';
    modelModeBtn.classList.toggle('active', isModel);
    presetModeBtn.classList.toggle('active', !isModel);
    presetRow.hidden = isModel;
    modelControls.hidden = !isModel;

    presetSelect.value = state.chamber.spacePreset;
    shapeSelect.value = state.chamber.spaceshape;
    matSelect.value = state.chamber.spacemat;
    chSizeSlider.sync(state.chamber.spacesize);
    chRatioSlider.sync(state.chamber.spaceratio);
    chSrcSlider.sync(state.chamber.spacesrc);
    orbitSlider.sync(state.chamber.orbit);
    roomSlider.sync(state.chamber.room);
    revSizeSlider.sync(state.chamber.size);
    preSlider.sync(state.chamber.spacepre);
    dampSlider.sync(state.chamber.spacedamp);
    delaySlider.sync(state.chamber.delay);
    delayTimeSlider.sync(state.chamber.delaytime);
    delayFbSlider.sync(state.chamber.delayfeedback);

    const m = computeChamberMetrics(state.chamber);
    telemetryEl.textContent = isModel
      ? `${fmtNum(m.lx, 1)}×${fmtNum(m.ly, 1)}×${fmtNum(m.lz, 1)} m · Vol ${String(Math.round(m.volumeM3))} m³ · Eyring T60 ${m.eyringT60.toFixed(2)} s · Schroeder ${String(Math.round(m.schroederHz))} Hz`
      : `Generated preset "${state.chamber.spacePreset}" · size ${fmtNum(state.chamber.size, 2)} · pre-delay ${String(Math.round(state.chamber.spacepre))} ms`;

    renderBadges();
    renderMixerTab();
    updateCodePreview();
    drawRadar();
    drawIrEnvelope();
  }

  syncUI();

  return {
    syncProgram(program: Program | null, diagnostics: readonly Diagnostic[]): void {
      summary = analyzeProgramRendering(program, diagnostics);
      renderBadges();
      renderMixerTab();
    },
    redraw(): void {
      drawRadar();
      drawIrEnvelope();
    },
  };
}
