// Multi-mode Instrument Studio data models, pure Tartlet DSL builders,
// audition control mappers, and polyphony voice-cost estimation.
import {
  AMBIENCE_SOUNDS,
  BODY_NAMES,
  CAVITY_NAMES,
  CREATURE_SOUNDS,
  CURVE_NAMES,
  DRUM_SOUNDS,
  FOLEY_SOUNDS,
  MATERIAL_NAMES,
  NOISE_SOUNDS,
  OSCILLATOR_SOUNDS,
  SPECTRAL_MODES,
  TEXTURE_SOUNDS,
  VOICE_TYPES,
  VOWELS,
  parseSyllable,
} from '@tartlet/registry';

export type InstrumentStudioMode = 'harmonic' | 'subtractive' | 'drums' | 'vocal' | 'texture' | 'samples';

export type SubtractiveSource = 'sine' | 'triangle' | 'sawtooth' | 'square' | 'white' | 'pink' | 'brown';

export const SUBTRACTIVE_SOURCES: readonly SubtractiveSource[] = [
  ...(OSCILLATOR_SOUNDS as readonly SubtractiveSource[]),
  ...(NOISE_SOUNDS as readonly SubtractiveSource[]),
];

export const STUDIO_VOICE_BUDGET = 64;

export {
  AMBIENCE_SOUNDS,
  BODY_NAMES,
  CAVITY_NAMES,
  CREATURE_SOUNDS,
  CURVE_NAMES,
  DRUM_SOUNDS,
  FOLEY_SOUNDS,
  MATERIAL_NAMES,
  SPECTRAL_MODES,
  TEXTURE_SOUNDS,
  VOICE_TYPES,
  VOWELS,
};

export interface ResonatorFxConfig {
  body: string;
  cavity: string;
  cavsize: number;
  material: string;
  cavhole: number;
  fshift: number;
  ringmod: number;
  spectral: string;
}

export interface SubtractivePatch {
  name: string;
  source: SubtractiveSource;
  pw: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  lpf: number;
  lpq: number;
  lpenv: number;
  lpdecay: number;
  hpf: number;
  fm: number;
  fmh: number;
  penv: number;
  pdecay: number;
  vib: number;
  vibdepth: number;
  trem: number;
  tremdepth: number;
  unison: number;
  detune: number;
  mono: number;
  glide: number;
  drive: number;
  curve: string;
  room: number;
  fx: ResonatorFxConfig;
}

export interface DrumPatch {
  name: string;
  sound: string;
  speed: number;
  penv: number;
  pdecay: number;
  decay: number;
  lpf: number;
  hpf: number;
  shape: number;
  crush: number;
  mono: number;
  room: number;
  fx: ResonatorFxConfig;
}

export interface VocalPatch {
  name: string;
  sound: 'voice' | 'choir';
  voicetype: string;
  vowel: string;
  syl: string;
  formant: number;
  ring: number;
  vglide: number;
  vib: number;
  vibdepth: number;
  attack: number;
  release: number;
  room: number;
  fx: ResonatorFxConfig;
}

export interface TexturePatch {
  name: string;
  sound: string;
  grain: number;
  tilt: number;
  lpf: number;
  hpf: number;
  attack: number;
  release: number;
  room: number;
  fx: ResonatorFxConfig;
}

export interface SamplePatch {
  name: string;
  sampleName: string;
  speed: number;
  attack: number;
  release: number;
  lpf: number;
  room: number;
  fx: ResonatorFxConfig;
}

export type NonHarmonicMode = Exclude<InstrumentStudioMode, 'harmonic'>;
export type NonHarmonicPatch = SubtractivePatch | DrumPatch | VocalPatch | TexturePatch | SamplePatch;

export interface VoiceCostOptions {
  readonly unison?: number;
  readonly sound?: string;
  readonly vib?: number;
  readonly trem?: number;
  readonly fx?: Partial<ResonatorFxConfig>;
}

const NOISE_SET = new Set<string>(NOISE_SOUNDS);
const FOLEY_SET = new Set<string>(FOLEY_SOUNDS);

function fmtNum(v: number, digits = 3): string {
  const rounded = Number(v.toFixed(digits));
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  return String(rounded).replace(/^(-?)0\./, '$1.');
}

function sanitizeIdent(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/^[^A-Za-z_]+/, '');
  return cleaned || fallback;
}

function sanitizeSoundAtom(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, '');
  return cleaned || fallback;
}

/** Validates a whitespace-separated syllable string against Tartlet's phonetic alphabet. */
export function validateSyllables(raw: string): { valid: boolean; cleaned: string; invalidTokens: string[] } {
  const tokens = raw
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return { valid: true, cleaned: '', invalidTokens: [] };
  const invalidTokens = tokens.filter((t) => parseSyllable(t) === null);
  return {
    valid: invalidTokens.length === 0,
    cleaned: tokens.join(' '),
    invalidTokens,
  };
}

export function defaultResonatorFx(): ResonatorFxConfig {
  return {
    body: 'none',
    cavity: 'none',
    cavsize: 0.4,
    material: 'spruce',
    cavhole: 0,
    fshift: 0,
    ringmod: 0,
    spectral: 'none',
  };
}

export function defaultSubtractivePatch(): SubtractivePatch {
  return {
    name: 'acidLead',
    source: 'sawtooth',
    pw: 0.5,
    attack: 0.008,
    decay: 0.25,
    sustain: 0.45,
    release: 0.28,
    lpf: 1200,
    lpq: 4,
    lpenv: 2.5,
    lpdecay: 0.2,
    hpf: 20,
    fm: 0,
    fmh: 2,
    penv: 0,
    pdecay: 0.1,
    vib: 0,
    vibdepth: 0.2,
    trem: 0,
    tremdepth: 0.5,
    unison: 2,
    detune: 12,
    mono: 0,
    glide: 0,
    drive: 0,
    curve: 'none',
    room: 0.15,
    fx: defaultResonatorFx(),
  };
}

export function defaultDrumPatch(): DrumPatch {
  return {
    name: 'punchKick',
    sound: 'bd',
    speed: 1,
    penv: 0,
    pdecay: 0.08,
    decay: 0.3,
    lpf: 18000,
    hpf: 20,
    shape: 0.15,
    crush: 16,
    mono: 0,
    room: 0.05,
    fx: defaultResonatorFx(),
  };
}

export function defaultVocalPatch(): VocalPatch {
  return {
    name: 'chamberVox',
    sound: 'choir',
    voicetype: 'alto',
    vowel: 'ah',
    syl: '',
    formant: 0,
    ring: 0.3,
    vglide: 0,
    vib: 5,
    vibdepth: 0.18,
    attack: 0.12,
    release: 0.45,
    room: 0.35,
    fx: defaultResonatorFx(),
  };
}

export function defaultTexturePatch(): TexturePatch {
  return {
    name: 'rainBed',
    sound: 'rain',
    grain: 0,
    tilt: 0,
    lpf: 12000,
    hpf: 20,
    attack: 0.15,
    release: 0.6,
    room: 0.25,
    fx: defaultResonatorFx(),
  };
}

export function defaultSamplePatch(sampleName = 'kalimba'): SamplePatch {
  return {
    name: 'mySample',
    sampleName,
    speed: 1,
    attack: 0.005,
    release: 0.25,
    lpf: 18000,
    room: 0.15,
    fx: defaultResonatorFx(),
  };
}

/** Builds the chained per-voice resonator, frequency-shift, ring-mod, and spectral DSL calls. */
export function buildResonatorFxChain(fx: ResonatorFxConfig): string {
  const parts: string[] = [];
  if (Math.abs(fx.fshift) > 0.5) {
    parts.push(`.fshift(${String(Math.round(fx.fshift))})`);
  }
  if (fx.ringmod > 0.5) {
    parts.push(`.ringmod(${String(Math.round(fx.ringmod))})`);
  }
  // Cavity supersedes body (combining both emits W-ARG-UNSUPPORTED).
  if (fx.cavity && fx.cavity !== 'none') {
    parts.push(`.cavity("${fx.cavity}")`);
    if (Math.abs(fx.cavsize - 0.4) > 1e-3) parts.push(`.cavsize(${fmtNum(fx.cavsize, 2)})`);
    if (fx.material && fx.material !== 'spruce') parts.push(`.material("${fx.material}")`);
    if (fx.cavhole > 0) parts.push(`.cavhole(${fmtNum(fx.cavhole, 2)})`);
  } else if (fx.body && fx.body !== 'none') {
    parts.push(`.body("${fx.body}")`);
  }
  if (fx.spectral && fx.spectral !== 'none') {
    parts.push(`.spectral("${fx.spectral}")`);
  }
  return parts.join('');
}

/** Builds an idiomatic Tartlet patch definition for Subtractive / FM / Noise synthesis. */
export function buildSubtractivePatchSource(p: SubtractivePatch): string {
  const name = sanitizeIdent(p.name, 'mySynth');
  const chain: string[] = [`x.s("${p.source}")`];
  if (p.source === 'square' && Math.abs(p.pw - 0.5) > 1e-3) {
    chain.push(`.pw(${fmtNum(p.pw, 2)})`);
  }
  if (p.fm > 0) {
    chain.push(`.fm(${fmtNum(p.fm, 2)})`);
    if (Math.abs(p.fmh - 1) > 1e-3) chain.push(`.fmh(${fmtNum(p.fmh, 2)})`);
  }
  if (Math.abs(p.penv) > 1e-3) {
    chain.push(`.penv(${fmtNum(p.penv, 1)})`);
    if (Math.abs(p.pdecay - 0.1) > 1e-3) chain.push(`.pdecay(${fmtNum(p.pdecay, 2)})`);
  }
  if (p.unison > 1) {
    chain.push(`.unison(${String(Math.round(p.unison))})`);
    if (p.detune > 0) chain.push(`.detune(${fmtNum(p.detune, 1)})`);
  }
  if (p.mono > 0) {
    chain.push(`.mono(${String(Math.round(p.mono))})`);
    if (p.glide > 0) chain.push(`.glide(${fmtNum(p.glide, 3)})`);
  }
  chain.push(
    `.attack(${fmtNum(p.attack, 3)})`,
    `.decay(${fmtNum(p.decay, 2)})`,
    `.sustain(${fmtNum(p.sustain, 2)})`,
    `.release(${fmtNum(p.release, 2)})`,
  );
  if (p.lpf < 18000) chain.push(`.lpf(${String(Math.round(p.lpf))})`);
  if (p.lpq > 1) chain.push(`.lpq(${fmtNum(p.lpq, 1)})`);
  if (Math.abs(p.lpenv) > 1e-3) {
    chain.push(`.lpenv(${fmtNum(p.lpenv, 2)})`);
    if (Math.abs(p.lpdecay - 0.2) > 1e-3) chain.push(`.lpdecay(${fmtNum(p.lpdecay, 2)})`);
  }
  if (p.hpf > 20) chain.push(`.hpf(${String(Math.round(p.hpf))})`);
  if (p.vib > 0) {
    chain.push(`.vib(${fmtNum(p.vib, 2)})`);
    if (Math.abs(p.vibdepth - 0.2) > 1e-3) chain.push(`.vibdepth(${fmtNum(p.vibdepth, 2)})`);
  }
  if (p.trem > 0) {
    chain.push(`.trem(${fmtNum(p.trem, 2)})`);
    if (Math.abs(p.tremdepth - 0.5) > 1e-3) chain.push(`.tremdepth(${fmtNum(p.tremdepth, 2)})`);
  }
  if (p.curve && p.curve !== 'none') {
    chain.push(`.curve("${p.curve}")`);
    if (p.drive > 0) chain.push(`.drive(${fmtNum(p.drive, 1)})`);
  } else if (p.drive > 0) {
    chain.push(`.curve("soft")`, `.drive(${fmtNum(p.drive, 1)})`);
  }
  const fx = buildResonatorFxChain(p.fx);
  if (fx) chain.push(fx);
  if (p.room > 0) chain.push(`.room(${fmtNum(p.room, 2)})`);
  return `const ${name} = (x) => ${chain.join('')}`;
}

/** Builds an idiomatic Tartlet patch definition for synthesized Drum & Percussion hits. */
export function buildDrumPatchSource(p: DrumPatch): string {
  const name = sanitizeIdent(p.name, 'myDrum');
  const sound = sanitizeSoundAtom(p.sound, 'bd');
  const chain: string[] = [`x.s("${sound}")`];
  if (Math.abs(p.speed - 1) > 1e-3) chain.push(`.speed(${fmtNum(p.speed, 2)})`);
  if (Math.abs(p.penv) > 1e-3) {
    chain.push(`.penv(${fmtNum(p.penv, 1)})`);
    if (Math.abs(p.pdecay - 0.1) > 1e-3) chain.push(`.pdecay(${fmtNum(p.pdecay, 3)})`);
  }
  if (p.decay > 0) chain.push(`.decay(${fmtNum(p.decay, 2)})`);
  if (p.lpf < 18000) chain.push(`.lpf(${String(Math.round(p.lpf))})`);
  if (p.hpf > 20) chain.push(`.hpf(${String(Math.round(p.hpf))})`);
  if (p.shape > 0) chain.push(`.shape(${fmtNum(p.shape, 2)})`);
  if (p.crush > 0 && p.crush < 16) chain.push(`.crush(${String(Math.round(p.crush))})`);
  if (p.mono > 0) chain.push(`.mono(${String(Math.round(p.mono))})`);
  const fx = buildResonatorFxChain(p.fx);
  if (fx) chain.push(fx);
  if (p.room > 0) chain.push(`.room(${fmtNum(p.room, 2)})`);
  return `const ${name} = (x) => ${chain.join('')}`;
}

/** Builds an idiomatic Tartlet patch definition for Vocal & Choir phoneme synthesis. */
export function buildVocalPatchSource(p: VocalPatch): string {
  const name = sanitizeIdent(p.name, 'myVocal');
  const chain: string[] = [`x.s("${p.sound}")`];
  if (p.voicetype && p.voicetype !== 'tenor') chain.push(`.voicetype("${p.voicetype}")`);
  const sylCheck = validateSyllables(p.syl);
  if (sylCheck.cleaned && sylCheck.valid) {
    chain.push(`.syl("${sylCheck.cleaned}")`);
  } else if (p.vowel && p.vowel !== 'ah') {
    chain.push(`.vowel("${p.vowel}")`);
  }
  if (Math.abs(p.formant) > 1e-3) chain.push(`.formant(${fmtNum(p.formant, 1)})`);
  if (p.ring > 0) chain.push(`.ring(${fmtNum(p.ring, 2)})`);
  if (p.vglide > 0) chain.push(`.vglide(${fmtNum(p.vglide, 2)})`);
  if (p.vib > 0) {
    chain.push(`.vib(${fmtNum(p.vib, 2)})`);
    if (Math.abs(p.vibdepth - 0.2) > 1e-3) chain.push(`.vibdepth(${fmtNum(p.vibdepth, 2)})`);
  }
  chain.push(`.attack(${fmtNum(p.attack, 3)})`, `.release(${fmtNum(p.release, 2)})`);
  const fx = buildResonatorFxChain(p.fx);
  if (fx) chain.push(fx);
  if (p.room > 0) chain.push(`.room(${fmtNum(p.room, 2)})`);
  return `const ${name} = (x) => ${chain.join('')}`;
}

/** Builds an idiomatic Tartlet patch definition for Procedural Textures, Ambience, Foley & Granular beds. */
export function buildTexturePatchSource(p: TexturePatch): string {
  const name = sanitizeIdent(p.name, 'myTexture');
  const sound = sanitizeSoundAtom(p.sound, 'rain');
  const chain: string[] = [`x.s("${sound}")`];
  if (p.grain >= 5) chain.push(`.grain(${String(Math.round(p.grain))})`);
  if (Math.abs(p.tilt) > 1e-3) chain.push(`.tilt(${fmtNum(p.tilt, 1)})`);
  if (p.lpf < 18000) chain.push(`.lpf(${String(Math.round(p.lpf))})`);
  if (p.hpf > 20) chain.push(`.hpf(${String(Math.round(p.hpf))})`);
  chain.push(`.attack(${fmtNum(p.attack, 3)})`, `.release(${fmtNum(p.release, 2)})`);
  const fx = buildResonatorFxChain(p.fx);
  if (fx) chain.push(fx);
  if (p.room > 0) chain.push(`.room(${fmtNum(p.room, 2)})`);
  return `const ${name} = (x) => ${chain.join('')}`;
}

/** Builds an idiomatic Tartlet patch definition for loaded WAV Samples & Calibrated Clips. */
export function buildSamplePatchSource(p: SamplePatch): string {
  const name = sanitizeIdent(p.name, 'mySample');
  const sampleName = sanitizeSoundAtom(p.sampleName, 'kalimba');
  const chain: string[] = [`x.s("${sampleName}")`];
  if (Math.abs(p.speed - 1) > 1e-3) chain.push(`.speed(${fmtNum(p.speed, 2)})`);
  if (p.attack > 0.005) chain.push(`.attack(${fmtNum(p.attack, 3)})`);
  if (p.release > 0.02) chain.push(`.release(${fmtNum(p.release, 2)})`);
  if (p.lpf < 18000) chain.push(`.lpf(${String(Math.round(p.lpf))})`);
  const fx = buildResonatorFxChain(p.fx);
  if (fx) chain.push(fx);
  if (p.room > 0) chain.push(`.room(${fmtNum(p.room, 2)})`);
  return `const ${name} = (x) => ${chain.join('')}`;
}

/** Builds a full playable Tartlet reference sketch for any non-harmonic studio mode. */
export function buildModeReferenceSketch(mode: 'subtractive', patch: SubtractivePatch): string;
export function buildModeReferenceSketch(mode: 'drums', patch: DrumPatch): string;
export function buildModeReferenceSketch(mode: 'vocal', patch: VocalPatch): string;
export function buildModeReferenceSketch(mode: 'texture', patch: TexturePatch): string;
export function buildModeReferenceSketch(mode: 'samples', patch: SamplePatch): string;
export function buildModeReferenceSketch(mode: NonHarmonicMode, patch: NonHarmonicPatch): string;
export function buildModeReferenceSketch(mode: NonHarmonicMode, patch: NonHarmonicPatch): string {
  switch (mode) {
    case 'subtractive': {
      const p = patch as SubtractivePatch;
      const name = sanitizeIdent(p.name, 'mySynth');
      const def = buildSubtractivePatchSource(p);
      const isNoise = NOISE_SET.has(p.source);
      const line = isNoise
        ? `tex: s("${p.source}*4").${name}().gain(.35)`
        : `lead: note("<[c3 e3 g3 b3] [a2 c3 e3 g3] [f2 a2 c3 e3] [g2 b2 d3 g3]>").${name}().gain(.4)`;
      return ['setcpm(112/4)', '', '// Subtractive / FM / Noise patch', def, '', line, ''].join('\n');
    }
    case 'drums': {
      const p = patch as DrumPatch;
      const name = sanitizeIdent(p.name, 'myDrum');
      const sound = sanitizeSoundAtom(p.sound, 'bd');
      const def = buildDrumPatchSource(p);
      const pat =
        sound === 'hh' || sound === 'oh'
          ? `[${sound} ${sound} ${sound} ${sound}]*2`
          : sound === 'sd' || sound === 'cp'
            ? `~ ${sound} ~ ${sound}`
            : `${sound}*4`;
      return [
        'setcpm(122/4)',
        '',
        '// Synthesized drum patch',
        def,
        '',
        `drums: s("${pat}").${name}().gain(.75)`,
        '',
      ].join('\n');
    }
    case 'vocal': {
      const p = patch as VocalPatch;
      const name = sanitizeIdent(p.name, 'myVocal');
      const def = buildVocalPatchSource(p);
      const line =
        p.sound === 'choir'
          ? `vox: note("<[d3,a3,f4] [c3,g3,e4] [bb2,f3,d4] [a2,e3,c#4]>").${name}().gain(.4)`
          : `vox: note("<d4 e4 f4 a4 g4 f4 e4 d4>").${name}().gain(.45)`;
      return ['setcpm(84/4)', '', '// Vocal & choir phoneme patch', def, '', line, ''].join('\n');
    }
    case 'texture': {
      const p = patch as TexturePatch;
      const name = sanitizeIdent(p.name, 'myTexture');
      const sound = sanitizeSoundAtom(p.sound, 'rain');
      const def = buildTexturePatchSource(p);
      const pat = FOLEY_SET.has(sound) ? `${sound} ~ ${sound} ~` : sound;
      return [
        'setcpm(76/4)',
        '',
        '// Procedural texture & granular patch',
        def,
        '',
        `bed: s("${pat}").${name}().gain(.45)`,
        '',
      ].join('\n');
    }
    case 'samples': {
      const p = patch as SamplePatch;
      const name = sanitizeIdent(p.name, 'mySample');
      const def = buildSamplePatchSource(p);
      return [
        'setcpm(108/4)',
        '',
        '// Sample instrument patch',
        def,
        '',
        `sampler: note("<c4 e4 g4 c5>").${name}().gain(.65)`,
        '',
      ].join('\n');
    }
  }
}

function applyResonatorFxControls(c: Record<string, unknown>, fx: ResonatorFxConfig): void {
  if (Math.abs(fx.fshift) > 0.5) c.fshift = Math.round(fx.fshift);
  if (fx.ringmod > 0.5) c.ringmod = Math.round(fx.ringmod);
  if (fx.cavity && fx.cavity !== 'none') {
    c.cavity = fx.cavity;
    c.cavsize = fx.cavsize;
    if (fx.material) c.material = fx.material;
    if (fx.cavhole > 0) c.cavhole = fx.cavhole;
  } else if (fx.body && fx.body !== 'none') {
    c.body = fx.body;
  }
  if (fx.spectral && fx.spectral !== 'none') {
    c.spectral = fx.spectral;
  }
}

/** Converts a non-harmonic studio patch into a ControlMap playable directly by `AudioEngine.play()`. */
export function modeToAuditionControls(
  mode: 'subtractive',
  patch: SubtractivePatch,
  midi?: number,
): Record<string, unknown>;
export function modeToAuditionControls(mode: 'drums', patch: DrumPatch, midi?: number): Record<string, unknown>;
export function modeToAuditionControls(mode: 'vocal', patch: VocalPatch, midi?: number): Record<string, unknown>;
export function modeToAuditionControls(mode: 'texture', patch: TexturePatch, midi?: number): Record<string, unknown>;
export function modeToAuditionControls(mode: 'samples', patch: SamplePatch, midi?: number): Record<string, unknown>;
export function modeToAuditionControls(
  mode: NonHarmonicMode,
  patch: NonHarmonicPatch,
  midi?: number,
): Record<string, unknown>;
export function modeToAuditionControls(
  mode: NonHarmonicMode,
  patch: NonHarmonicPatch,
  midi = 60,
): Record<string, unknown> {
  switch (mode) {
    case 'subtractive': {
      const p = patch as SubtractivePatch;
      const c: Record<string, unknown> = {
        s: p.source,
        attack: p.attack,
        decay: p.decay,
        sustain: p.sustain,
        release: p.release,
        gain: 0.45,
      };
      if (!NOISE_SET.has(p.source)) c.note = { kind: 'midi', value: midi };
      if (p.source === 'square' && Math.abs(p.pw - 0.5) > 1e-3) c.pw = p.pw;
      if (p.lpf < 18000) c.cutoff = p.lpf;
      if (p.lpq > 1) c.resonance = p.lpq;
      if (Math.abs(p.lpenv) > 1e-3) {
        c.lpenv = p.lpenv;
        c.lpdecay = p.lpdecay;
      }
      if (p.hpf > 20) c.hcutoff = p.hpf;
      if (p.fm > 0) {
        c.fm = p.fm;
        c.fmh = p.fmh;
      }
      if (Math.abs(p.penv) > 1e-3) {
        c.penv = p.penv;
        c.pdecay = p.pdecay;
      }
      if (p.vib > 0) {
        c.vib = p.vib;
        c.vibdepth = p.vibdepth;
      }
      if (p.trem > 0) {
        c.trem = p.trem;
        c.tremdepth = p.tremdepth;
      }
      if (p.unison > 1) {
        c.unison = Math.round(p.unison);
        c.detune = p.detune;
      }
      if (p.mono > 0) {
        c.mono = Math.round(p.mono);
        if (p.glide > 0) c.glide = p.glide;
      }
      if (p.curve && p.curve !== 'none') {
        c.curve = p.curve;
        if (p.drive > 0) c.drive = p.drive;
      } else if (p.drive > 0) {
        c.curve = 'soft';
        c.drive = p.drive;
      }
      if (p.room > 0) c.room = p.room;
      applyResonatorFxControls(c, p.fx);
      return c;
    }
    case 'drums': {
      const p = patch as DrumPatch;
      const c: Record<string, unknown> = {
        s: sanitizeSoundAtom(p.sound, 'bd'),
        gain: 0.75,
      };
      if (Math.abs(p.speed - 1) > 1e-3) c.speed = p.speed;
      if (Math.abs(p.penv) > 1e-3) {
        c.penv = p.penv;
        c.pdecay = p.pdecay;
      }
      if (p.decay > 0) c.decay = p.decay;
      if (p.lpf < 18000) c.cutoff = p.lpf;
      if (p.hpf > 20) c.hcutoff = p.hpf;
      if (p.shape > 0) c.shape = p.shape;
      if (p.crush > 0 && p.crush < 16) c.crush = Math.round(p.crush);
      if (p.mono > 0) c.mono = Math.round(p.mono);
      if (p.room > 0) c.room = p.room;
      applyResonatorFxControls(c, p.fx);
      return c;
    }
    case 'vocal': {
      const p = patch as VocalPatch;
      const c: Record<string, unknown> = {
        s: p.sound,
        note: { kind: 'midi', value: midi },
        voicetype: p.voicetype || 'tenor',
        attack: p.attack,
        release: p.release,
        gain: 0.45,
      };
      const sylCheck = validateSyllables(p.syl);
      if (sylCheck.cleaned && sylCheck.valid) {
        c.syl = sylCheck.cleaned.split(' ')[0] ?? sylCheck.cleaned;
      } else {
        c.vowel = p.vowel || 'ah';
      }
      if (Math.abs(p.formant) > 1e-3) c.formant = p.formant;
      if (p.ring > 0) c.ring = p.ring;
      if (p.vglide > 0) c.vglide = p.vglide;
      if (p.vib > 0) {
        c.vib = p.vib;
        c.vibdepth = p.vibdepth;
      }
      if (p.room > 0) c.room = p.room;
      applyResonatorFxControls(c, p.fx);
      return c;
    }
    case 'texture': {
      const p = patch as TexturePatch;
      const c: Record<string, unknown> = {
        s: sanitizeSoundAtom(p.sound, 'rain'),
        attack: p.attack,
        release: p.release,
        gain: 0.55,
      };
      if (p.grain >= 5) c.grain = Math.round(p.grain);
      if (Math.abs(p.tilt) > 1e-3) c.tilt = p.tilt;
      if (p.lpf < 18000) c.cutoff = p.lpf;
      if (p.hpf > 20) c.hcutoff = p.hpf;
      if (p.room > 0) c.room = p.room;
      applyResonatorFxControls(c, p.fx);
      return c;
    }
    case 'samples': {
      const p = patch as SamplePatch;
      const c: Record<string, unknown> = {
        s: sanitizeSoundAtom(p.sampleName, 'kalimba'),
        note: { kind: 'midi', value: midi },
        gain: 0.7,
      };
      if (Math.abs(p.speed - 1) > 1e-3) c.speed = p.speed;
      if (p.attack > 0.005) c.attack = p.attack;
      if (p.release > 0.02) c.release = p.release;
      if (p.lpf < 18000) c.cutoff = p.lpf;
      if (p.room > 0) c.room = p.room;
      applyResonatorFxControls(c, p.fx);
      return c;
    }
  }
}

/**
 * Estimates per-voice polyphony cost against `@tartlet/webaudio`'s 64-unit budget:
 * base 1 * unison (5 for choir) + active LFOs + body/cavity (+3) + spectral STFT (+8).
 */
export function estimateVoiceCost(mode: InstrumentStudioMode, opts: VoiceCostOptions = {}): number {
  let base = Math.max(1, Math.round(opts.unison ?? 1));
  if (mode === 'vocal' && opts.sound === 'choir' && opts.unison === undefined) {
    base = 5;
  }
  const lfos = ((opts.vib ?? 0) > 0 ? 1 : 0) + ((opts.trem ?? 0) > 0 ? 1 : 0);
  const fx = opts.fx;
  const hasCavity = Boolean(fx?.cavity && fx.cavity !== 'none');
  const hasBody = Boolean(fx?.body && fx.body !== 'none');
  const resonatorCost = hasCavity || hasBody ? 3 : 0;
  const spectralCost = fx?.spectral && fx.spectral !== 'none' ? 8 : 0;
  return base + lfos + resonatorCost + spectralCost;
}
