// Pure-JS deterministic offline audio renderer for the Tartlet CLI.
// Synthesizes compiled Tartlet events into stereo PCM buffers (WAV via @tartlet/samples,
// MP3 via ffmpeg on PATH) with zero npm runtime dependencies.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { check, locator, pieceLength } from '@tartlet/check';
import { compile, type ControlMap, type Event } from '@tartlet/core';
import type { Diagnostic } from '@tartlet/ir';
import { encodeWav, parseWav, type WavData, type WavFormat } from '@tartlet/samples';
import { cycleToTime, timeToCycle, type ClockMapping } from '@tartlet/schedule';
import { eq, fromFloat, rat, tempoCurve, toNumber, ZERO } from '@tartlet/time';
import { envelope, fillNoise, partialTable, seededRandom, timbreWave, type Adsr, type Wave } from '@tartlet/webaudio';

export interface RenderOptions {
  readonly sampleRate?: number;
  readonly cycles?: number;
  readonly seconds?: number;
  readonly tailSeconds?: number;
  readonly seed?: string;
  readonly documentId?: string;
  readonly blobIndex?: string;
  readonly normalize?: boolean;
  readonly samplesDir?: string;
  readonly controls?: ReadonlyMap<string, unknown>;
}

export interface RenderResult {
  readonly sampleRate: number;
  readonly channels: readonly [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
  readonly durationSeconds: number;
  readonly contentSeconds: number;
  readonly cycles: number;
  readonly eventCount: number;
  readonly peak: number;
  readonly rms: number;
  readonly diagnostics: readonly Diagnostic[];
}

export interface Mp3Options {
  readonly bitrate?: string;
  readonly ffmpegPath?: string;
}

const TWO_PI = Math.PI * 2;
const DEFAULT_SAMPLE_RATE = 44100;
const DEFAULT_CYCLES = 4;
const MAX_RENDER_SECONDS = 600;
const MAX_RENDER_CYCLES = 512;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function num(c: ControlMap, key: string): number | undefined {
  const v = c[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return undefined;
}

function str(c: ControlMap, key: string): string | undefined {
  const v = c[key];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

// ---- Biquad filter (Audio EQ Cookbook, transposed Direct Form II)

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  z1: number;
  z2: number;
}

function makeBiquad(kind: 'lowpass' | 'highpass' | 'bandpass', freq: number, q: number, sr: number): Biquad {
  const f = clamp(freq, 20, sr * 0.46);
  const Q = clamp(q, 0.1, 24);
  const w0 = (TWO_PI * f) / sr;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * Q);
  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  if (kind === 'lowpass') {
    b0 = (1 - cos) * 0.5;
    b1 = 1 - cos;
    b2 = (1 - cos) * 0.5;
  } else if (kind === 'highpass') {
    b0 = (1 + cos) * 0.5;
    b1 = -(1 + cos);
    b2 = (1 + cos) * 0.5;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha;
  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
    z1: 0,
    z2: 0,
  };
}

function stepBiquad(f: Biquad, x: number): number {
  const y = f.b0 * x + f.z1;
  f.z1 = f.b1 * x - f.a1 * y + f.z2;
  f.z2 = f.b2 * x - f.a2 * y;
  return y;
}

// ---- Envelope evaluation from @tartlet/webaudio breakpoints

function evalBreakpoints(pts: readonly (readonly [number, number])[], t: number): number {
  const first = pts[0];
  if (!first || t <= first[0]) return first ? first[1] : 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (!a || !b) continue;
    if (t <= b[0]) {
      const span = b[0] - a[0];
      if (span <= 1e-9) return b[1];
      return a[1] + ((b[1] - a[1]) * (t - a[0])) / span;
    }
  }
  return 0;
}

// ---- Wavetable cache for additive timbres from @tartlet/webaudio

const TABLE_SIZE = 2048;

function bakeWaveTable(wave: Wave): Float32Array<ArrayBuffer> {
  const out = new Float32Array(TABLE_SIZE);
  const n = Math.min(wave.real.length, wave.imag.length, 64);
  let peak = 0;
  for (let i = 0; i < TABLE_SIZE; i++) {
    const ph = (TWO_PI * i) / TABLE_SIZE;
    let sum = 0;
    for (let k = 1; k < n; k++) {
      const re = wave.real[k] ?? 0;
      const im = wave.imag[k] ?? 0;
      if (re !== 0) sum += re * Math.cos(k * ph);
      if (im !== 0) sum += im * Math.sin(k * ph);
    }
    out[i] = sum;
    peak = Math.max(peak, Math.abs(sum));
  }
  if (peak > 0) {
    const inv = 1 / peak;
    for (let i = 0; i < TABLE_SIZE; i++) out[i] = (out[i] ?? 0) * inv;
  }
  return out;
}

function bakePartialTable(amps: readonly number[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(TABLE_SIZE);
  let peak = 0;
  for (let i = 0; i < TABLE_SIZE; i++) {
    const ph = (TWO_PI * i) / TABLE_SIZE;
    let sum = 0;
    for (let k = 0; k < amps.length; k++) {
      const a = amps[k] ?? 0;
      if (a !== 0) sum += a * Math.sin((k + 1) * ph);
    }
    out[i] = sum;
    peak = Math.max(peak, Math.abs(sum));
  }
  if (peak > 0) {
    const inv = 1 / peak;
    for (let i = 0; i < TABLE_SIZE; i++) out[i] = (out[i] ?? 0) * inv;
  }
  return out;
}

function sampleTable(table: Float32Array, phase: number): number {
  const p = ((phase % 1) + 1) % 1;
  const idx = p * TABLE_SIZE;
  const i0 = Math.floor(idx) % TABLE_SIZE;
  const i1 = (i0 + 1) % TABLE_SIZE;
  const frac = idx - Math.floor(idx);
  return (table[i0] ?? 0) * (1 - frac) + (table[i1] ?? 0) * frac;
}

function getWaveTable(name: string, cache: Map<string, Float32Array<ArrayBuffer>>): Float32Array<ArrayBuffer> | null {
  const hit = cache.get(name);
  if (hit) return hit;
  const w = timbreWave(name);
  if (w) {
    const t = bakeWaveTable(w);
    cache.set(name, t);
    return t;
  }
  const partials = partialTable(name);
  if (partials) {
    const t = bakePartialTable(partials);
    cache.set(name, t);
    return t;
  }
  return null;
}

// ---- Drum & noise synthesis

const DRUM_NAMES = new Set([
  'bd',
  'kick',
  'sd',
  'snare',
  'hh',
  'hihat',
  'ch',
  'oh',
  'cp',
  'clap',
  'rim',
  'lt',
  'mt',
  'ht',
  'tom',
  'cb',
  'cowbell',
  'cr',
  'rd',
  'cymbal',
]);

function synthDrum(name: string, sr: number, seed: number): Float32Array<ArrayBuffer> {
  const rnd = seededRandom(seed);
  if (name === 'bd' || name === 'kick') {
    const len = Math.round(sr * 0.38);
    const out = new Float32Array(len);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const freq = 44 + 125 * Math.exp(-t * 32);
      phase += (TWO_PI * freq) / sr;
      const body = Math.sin(phase) * Math.exp(-t * 9.5);
      const click = Math.sin(TWO_PI * 1600 * t) * Math.exp(-t * 140) * 0.35;
      out[i] = Math.tanh((body + click) * 1.4) * 0.9;
    }
    return out;
  }
  if (name === 'sd' || name === 'snare') {
    const len = Math.round(sr * 0.24);
    const out = new Float32Array(len);
    const bp = makeBiquad('bandpass', 2400, 1.1, sr);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const freq = 165 + 75 * Math.exp(-t * 45);
      phase += (TWO_PI * freq) / sr;
      const tone = Math.sin(phase) * Math.exp(-t * 20) * 0.55;
      const noise = stepBiquad(bp, rnd()) * Math.exp(-t * 15) * 0.85;
      out[i] = Math.tanh((tone + noise) * 1.2) * 0.85;
    }
    return out;
  }
  if (
    name === 'hh' ||
    name === 'hihat' ||
    name === 'ch' ||
    name === 'oh' ||
    name === 'cr' ||
    name === 'rd' ||
    name === 'cymbal'
  ) {
    const isLong = name === 'oh' || name === 'cr' || name === 'rd' || name === 'cymbal';
    const dur = name === 'cr' || name === 'rd' || name === 'cymbal' ? 0.65 : isLong ? 0.28 : 0.065;
    const decay = name === 'cr' || name === 'rd' || name === 'cymbal' ? 5.5 : isLong ? 11 : 48;
    const len = Math.round(sr * dur);
    const out = new Float32Array(len);
    const hp = makeBiquad('highpass', isLong ? 6200 : 7800, 1.2, sr);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const metal =
        Math.sign(Math.sin(TWO_PI * 318 * t)) +
        Math.sign(Math.sin(TWO_PI * 524 * t)) +
        Math.sign(Math.sin(TWO_PI * 811 * t));
      const raw = rnd() * 0.75 + metal * 0.12;
      out[i] = stepBiquad(hp, raw) * Math.exp(-t * decay) * 0.55;
    }
    return out;
  }
  if (name === 'cp' || name === 'clap') {
    const len = Math.round(sr * 0.26);
    const out = new Float32Array(len);
    const bp = makeBiquad('bandpass', 1500, 1.8, sr);
    const bursts = [0, 0.011, 0.022, 0.034];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let env = 0;
      for (const b of bursts) {
        if (t >= b) env += Math.exp(-(t - b) * (b === 0.034 ? 14 : 95));
      }
      out[i] = stepBiquad(bp, rnd()) * Math.min(1.5, env) * 0.75;
    }
    return out;
  }
  if (name === 'rim') {
    const len = Math.round(sr * 0.05);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const sig = Math.sin(TWO_PI * 860 * t) * 0.6 + Math.sin(TWO_PI * 1740 * t) * 0.4;
      out[i] = sig * Math.exp(-t * 95) * 0.85;
    }
    return out;
  }
  if (name === 'cb' || name === 'cowbell') {
    const len = Math.round(sr * 0.22);
    const out = new Float32Array(len);
    const bp = makeBiquad('bandpass', 720, 2.2, sr);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const sq = Math.sign(Math.sin(TWO_PI * 545 * t)) + Math.sign(Math.sin(TWO_PI * 815 * t));
      out[i] = stepBiquad(bp, sq * 0.5) * Math.exp(-t * 16) * 0.8;
    }
    return out;
  }
  // Toms: lt / mt / ht / tom
  const base = name === 'lt' ? 88 : name === 'ht' ? 185 : 132;
  const len = Math.round(sr * 0.32);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const freq = base + base * 0.65 * Math.exp(-t * 24);
    phase += (TWO_PI * freq) / sr;
    out[i] = Math.sin(phase) * Math.exp(-t * 10) * 0.85;
  }
  return out;
}

// ---- Optional local WAV sample loader

function loadLocalSamples(
  resources: readonly { readonly kind: string; readonly name?: string; readonly spec: string }[],
  samplesDir: string | undefined,
): Map<string, WavData> {
  const map = new Map<string, WavData>();
  if (!samplesDir) return map;
  const base = resolve(samplesDir);
  for (const r of resources) {
    if (r.kind !== 'wav' || !r.name) continue;
    const candidate = resolve(join(base, r.spec));
    if (!candidate.startsWith(base) || !existsSync(candidate)) continue;
    try {
      const data = parseWav(readFileSync(candidate));
      map.set(r.name, data);
    } catch {
      // Ignore unreadable or non-WAV files during offline render
    }
  }
  return map;
}

// ---- Lightweight stereo Schroeder-style reverb (4 parallel comb + 2 allpass per channel)

function applyStereoReverb(
  wetL: Float32Array,
  wetR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sr: number,
): void {
  const scale = sr / 44100;
  const combLengthsL = [1116, 1188, 1277, 1356].map((n) => Math.max(16, Math.round(n * scale)));
  const combLengthsR = [1139, 1211, 1300, 1379].map((n) => Math.max(16, Math.round(n * scale)));
  const feedback = 0.78;
  const damp = 0.25;

  const processChannel = (input: Float32Array, output: Float32Array, lengths: number[]): void => {
    const combs = lengths.map((len) => ({ buf: new Float32Array(len), idx: 0, store: 0 }));
    const n = input.length;
    for (let i = 0; i < n; i++) {
      const x = input[i] ?? 0;
      let acc = 0;
      for (const c of combs) {
        const y = c.buf[c.idx] ?? 0;
        c.store = y * (1 - damp) + c.store * damp;
        c.buf[c.idx] = x + c.store * feedback;
        c.idx = (c.idx + 1) % c.buf.length;
        acc += y;
      }
      output[i] = (output[i] ?? 0) + acc * 0.22;
    }
  };

  processChannel(wetL, outL, combLengthsL);
  processChannel(wetR, outR, combLengthsR);
}

// ---- Main offline render pipeline

export function renderAudio(source: string, opts: RenderOptions = {}): RenderResult {
  const sampleRate = Math.round(clamp(opts.sampleRate ?? DEFAULT_SAMPLE_RATE, 8000, 96000));
  const tailSeconds = clamp(opts.tailSeconds ?? 1.0, 0, 10);
  const documentId = opts.documentId ?? 'cli';
  const blobIndex = opts.blobIndex ?? '0';

  const checked = check(source, { documentId, blobIndex });
  const program = checked.program;
  const compiled = compile(program, {
    locate: locator(source),
    documentId,
    blobIndex,
    ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
  });

  const tempo = program.settings.tempoMap ? tempoCurve(program.settings.tempoMap, program.settings.cps) : undefined;
  const clock: ClockMapping = {
    t0: 0,
    cycle0: ZERO,
    cps: program.settings.cps,
    ...(tempo !== undefined ? { tempo } : {}),
  };

  let totalCycles: number;
  let contentSeconds: number;
  if (opts.cycles !== undefined && Number.isFinite(opts.cycles) && opts.cycles > 0) {
    totalCycles = Math.min(opts.cycles, MAX_RENDER_CYCLES);
    contentSeconds = Math.min(cycleToTime(clock, fromFloat(totalCycles)), MAX_RENDER_SECONDS);
  } else if (opts.seconds !== undefined && Number.isFinite(opts.seconds) && opts.seconds > 0) {
    contentSeconds = Math.min(opts.seconds, MAX_RENDER_SECONDS);
    totalCycles = Math.min(Math.max(0.01, timeToCycle(clock, contentSeconds)), MAX_RENDER_CYCLES);
  } else {
    const len = pieceLength(program);
    if (len && Number.isFinite(len.cycles) && len.cycles > 0 && len.cycles <= MAX_RENDER_CYCLES) {
      totalCycles = len.cycles;
      contentSeconds = Math.min(len.seconds, MAX_RENDER_SECONDS);
    } else {
      totalCycles = DEFAULT_CYCLES;
      contentSeconds = Math.min(cycleToTime(clock, fromFloat(totalCycles)), MAX_RENDER_SECONDS);
    }
  }

  const durationSeconds = contentSeconds + tailSeconds;
  const totalFrames = Math.max(1, Math.ceil(durationSeconds * sampleRate));
  const outL = new Float32Array(totalFrames);
  const outR = new Float32Array(totalFrames);
  const revL = new Float32Array(totalFrames);
  const revR = new Float32Array(totalFrames);

  // Query events in 1-cycle windows so long pieces stay well within per-window budgets.
  const events: Event<ControlMap>[] = [];
  const wholeCycles = Math.ceil(totalCycles);
  for (let c = 0; c < wholeCycles; c++) {
    const begin = rat(c);
    const end = c + 1 <= totalCycles ? rat(c + 1) : fromFloat(totalCycles);
    const res = compiled.query(
      { begin, end },
      {
        provenance: false,
        ...(opts.controls !== undefined ? { controls: opts.controls } : {}),
      },
    );
    for (const ev of res.events) {
      // Only trigger onset events (avoid re-triggering split continuations)
      if (ev.whole && !eq(ev.whole.begin, ev.part.begin)) continue;
      events.push(ev);
    }
  }

  const waveCache = new Map<string, Float32Array<ArrayBuffer>>();
  const localSamples = loadLocalSamples(program.resources, opts.samplesDir);
  let hasReverb = false;
  let renderedCount = 0;

  for (let idx = 0; idx < events.length; idx++) {
    const ev = events[idx];
    if (!ev) continue;
    const c = ev.value;
    const onsetCycle = ev.whole ? ev.whole.begin : ev.part.begin;
    const endCycle = ev.whole ? ev.whole.end : ev.part.end;
    const startSec = cycleToTime(clock, onsetCycle);
    const endSec = cycleToTime(clock, endCycle);
    if (startSec < 0 || startSec >= contentSeconds) continue;

    const rawDur = Math.max(0.02, endSec - startSec);
    const clipScale = clamp(num(c, 'clip') ?? 1, 0.05, 4);
    const holdSec = rawDur * clipScale;

    const soundName = (
      str(c, 's') ?? (num(c, 'note') !== undefined || num(c, 'freq') !== undefined ? 'triangle' : '')
    ).toLowerCase();
    if (!soundName) continue;

    const gain = clamp((num(c, 'gain') ?? 0.45) * (num(c, 'velocity') ?? 1), 0, 2);
    if (gain <= 1e-5) continue;

    const pan = clamp(num(c, 'pan') ?? 0.5, 0, 1);
    const panAngle = pan * (Math.PI * 0.5);
    const gainL = Math.cos(panAngle) * gain;
    const gainR = Math.sin(panAngle) * gain;
    const room = clamp(num(c, 'room') ?? 0, 0, 1);
    if (room > 0.001) hasReverb = true;

    const lpfFreq = num(c, 'lpf') ?? num(c, 'cutoff');
    const hpfFreq = num(c, 'hpf');
    const bpfFreq = num(c, 'bpf');
    const q = num(c, 'lpq') ?? num(c, 'resonance') ?? 1;
    const lpf = lpfFreq !== undefined ? makeBiquad('lowpass', lpfFreq, q, sampleRate) : undefined;
    const hpf = hpfFreq !== undefined ? makeBiquad('highpass', hpfFreq, q, sampleRate) : undefined;
    const bpf = bpfFreq !== undefined ? makeBiquad('bandpass', bpfFreq, q, sampleRate) : undefined;
    const distort = clamp(num(c, 'distort') ?? 0, 0, 10);
    const crush = num(c, 'crush');
    const crushSteps = crush !== undefined && crush >= 1 && crush <= 16 ? 2 ** (crush - 1) : 0;

    const startFrame = Math.floor(startSec * sampleRate);
    const eventSeed = (idx + 1) * 0x9e3779b1 + Math.round(toNumber(onsetCycle) * 10007);

    const mixSample = (frame: number, sL: number, sR: number): void => {
      if (frame < 0 || frame >= totalFrames) return;
      let a = sL;
      let b = sR;
      if (lpf) {
        a = stepBiquad(lpf, a);
        b = a === sL ? a : b;
      }
      if (hpf) {
        a = stepBiquad(hpf, a);
        b = a;
      }
      if (bpf) {
        a = stepBiquad(bpf, a);
        b = a;
      }
      if (distort > 0) {
        const d = 1 + distort * 8;
        a = Math.tanh(a * d);
        b = Math.tanh(b * d);
      }
      if (crushSteps > 0) {
        a = Math.round(a * crushSteps) / crushSteps;
        b = Math.round(b * crushSteps) / crushSteps;
      }
      outL[frame] = (outL[frame] ?? 0) + a * gainL;
      outR[frame] = (outR[frame] ?? 0) + b * gainR;
      if (room > 0.001) {
        revL[frame] = (revL[frame] ?? 0) + a * gainL * room;
        revR[frame] = (revR[frame] ?? 0) + b * gainR * room;
      }
    };

    renderedCount++;

    // 1. Local WAV sample if provided
    const wav = localSamples.get(soundName);
    if (wav) {
      const srcL = wav.channels[0] ?? new Float32Array(0);
      const srcR = wav.channels[1] ?? srcL;
      const note = num(c, 'note');
      const pitchRatio = note !== undefined ? 2 ** ((note - 60) / 12) : 1;
      const speed = clamp(num(c, 'speed') ?? 1, 0.125, 8);
      const step = (wav.sampleRate / sampleRate) * pitchRatio * speed;
      const maxLen = Math.min(Math.ceil(srcL.length / step), totalFrames - startFrame);
      for (let i = 0; i < maxLen; i++) {
        const pos = i * step;
        const i0 = Math.floor(pos);
        const i1 = Math.min(srcL.length - 1, i0 + 1);
        const frac = pos - i0;
        const vL = (srcL[i0] ?? 0) * (1 - frac) + (srcL[i1] ?? 0) * frac;
        const vR = (srcR[i0] ?? 0) * (1 - frac) + (srcR[i1] ?? 0) * frac;
        mixSample(startFrame + i, vL, vR);
      }
      continue;
    }

    // 2. Synthesized drums
    if (DRUM_NAMES.has(soundName)) {
      const drum = synthDrum(soundName, sampleRate, eventSeed);
      for (let i = 0; i < drum.length; i++) {
        const v = drum[i] ?? 0;
        mixSample(startFrame + i, v, v);
      }
      continue;
    }

    // 3. Noise generators (white / pink / brown)
    if (soundName === 'white' || soundName === 'pink' || soundName === 'brown') {
      const adsr: Adsr = {
        a: clamp(num(c, 'attack') ?? 0.005, 0.001, 4),
        d: clamp(num(c, 'decay') ?? 0.08, 0.001, 4),
        s: clamp(num(c, 'sustain') ?? 0.5, 0, 1),
        r: clamp(num(c, 'release') ?? 0.12, 0.005, 4),
      };
      const pts = envelope(0, holdSec, adsr, 1);
      const voiceDur = (pts[pts.length - 1]?.[0] ?? holdSec) + 0.005;
      const len = Math.min(Math.ceil(voiceDur * sampleRate), totalFrames - startFrame);
      const buf = new Float32Array(Math.max(1, len));
      fillNoise(soundName, buf, eventSeed);
      for (let i = 0; i < len; i++) {
        const env = evalBreakpoints(pts, i / sampleRate);
        const v = (buf[i] ?? 0) * env * 0.55;
        mixSample(startFrame + i, v, v);
      }
      continue;
    }

    // 4. Pitched oscillators & @tartlet/webaudio additive timbres
    const midi = num(c, 'note') ?? 60;
    const freq = clamp(num(c, 'freq') ?? midiToHz(midi), 20, sampleRate * 0.45);
    const adsr: Adsr = {
      a: clamp(num(c, 'attack') ?? 0.006, 0.001, 4),
      d: clamp(num(c, 'decay') ?? 0.12, 0.001, 4),
      s: clamp(num(c, 'sustain') ?? 0.6, 0, 1),
      r: clamp(num(c, 'release') ?? 0.16, 0.005, 4),
    };
    const pts = envelope(0, holdSec, adsr, 1);
    const voiceDur = (pts[pts.length - 1]?.[0] ?? holdSec) + 0.005;
    const len = Math.min(Math.ceil(voiceDur * sampleRate), totalFrames - startFrame);
    const table = getWaveTable(soundName, waveCache);
    let phase = 0;
    const phaseInc = freq / sampleRate;

    for (let i = 0; i < len; i++) {
      const env = evalBreakpoints(pts, i / sampleRate);
      let v: number;
      if (soundName === 'sine') {
        v = Math.sin(TWO_PI * phase);
      } else if (soundName === 'triangle') {
        v = 1 - 4 * Math.abs(Math.round(phase - 0.25) - (phase - 0.25));
      } else if (soundName === 'sawtooth' || soundName === 'saw') {
        v = 2 * (phase - Math.floor(phase + 0.5));
      } else if (soundName === 'square' || soundName === 'pulse') {
        v = phase % 1 < 0.5 ? 0.8 : -0.8;
      } else if (table) {
        v = sampleTable(table, phase);
      } else {
        // Warm fallback blend for any other named sound
        v = Math.sin(TWO_PI * phase) * 0.65 + 2 * (phase - Math.floor(phase + 0.5)) * 0.35;
      }
      phase += phaseInc;
      const sample = v * env;
      mixSample(startFrame + i, sample, sample);
    }
  }

  if (hasReverb) {
    applyStereoReverb(revL, revR, outL, outR, sampleRate);
  }

  // Optional normalization + non-bypassable safety limiter & NaN/Infinity scrub
  let rawPeak = 0;
  for (let i = 0; i < totalFrames; i++) {
    const a = Number.isFinite(outL[i]) ? (outL[i] ?? 0) : 0;
    const b = Number.isFinite(outR[i]) ? (outR[i] ?? 0) : 0;
    outL[i] = a;
    outR[i] = b;
    rawPeak = Math.max(rawPeak, Math.abs(a), Math.abs(b));
  }

  const normGain = opts.normalize && rawPeak > 1e-5 ? 0.89125 / rawPeak : 1;
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < totalFrames; i++) {
    const l = Math.tanh((outL[i] ?? 0) * normGain);
    const r = Math.tanh((outR[i] ?? 0) * normGain);
    outL[i] = l;
    outR[i] = r;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    sumSq += l * l + r * r;
  }
  const rms = Math.sqrt(sumSq / (2 * totalFrames));

  return {
    sampleRate,
    channels: [outL, outR],
    durationSeconds,
    contentSeconds,
    cycles: totalCycles,
    eventCount: renderedCount,
    peak,
    rms,
    diagnostics: checked.diagnostics,
  };
}

export function renderToWavBytes(result: RenderResult, bitDepth: 16 | 24 | 32 = 16): Uint8Array<ArrayBuffer> {
  const format: WavFormat = bitDepth === 32 ? 'float32' : bitDepth === 24 ? 'pcm24' : 'pcm16';
  return encodeWav({ sampleRate: result.sampleRate, channels: result.channels }, format);
}

export function encodeMp3FromWav(wavBytes: Uint8Array, opts: Mp3Options = {}): Uint8Array {
  const bitrate = opts.bitrate ?? '192k';
  const ffmpeg = opts.ffmpegPath ?? 'ffmpeg';
  const proc = spawnSync(
    ffmpeg,
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'wav',
      '-i',
      'pipe:0',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      bitrate,
      '-f',
      'mp3',
      'pipe:1',
    ],
    {
      input: wavBytes,
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  if (proc.error) {
    const code = (proc.error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new Error(
        `MP3 encoding requires "${ffmpeg}" on PATH. Install ffmpeg or render to WAV instead (--format wav).`,
      );
    }
    throw new Error(`Failed to invoke ${ffmpeg}: ${proc.error.message}`);
  }
  if (proc.status !== 0) {
    const stderr = proc.stderr.toString('utf8').trim();
    throw new Error(`ffmpeg MP3 encoding failed (exit ${String(proc.status)}): ${stderr || 'unknown error'}`);
  }
  const out = proc.stdout;
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}
