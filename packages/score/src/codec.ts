import { type Rational, ZERO, fromJson, isRational, lte, toJson } from '@tartlet/time';
import type {
  Accidental,
  Articulation,
  ClefKind,
  DynamicMark,
  Hairpin,
  KeyMode,
  KeySignature,
  LyricSpec,
  Measure,
  NoteItem,
  Part,
  PartInstrument,
  PitchLetter,
  RestItem,
  ScoreDocument,
  SpelledPitch,
  Staff,
  TimeSignature,
  TupletSpec,
  Voice,
  VoiceItem,
} from './types';

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const LETTERS: readonly PitchLetter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const CLEFS: readonly ClefKind[] = ['treble', 'bass', 'alto', 'tenor', 'percussion', 'treble-8vb'];
const MODES: readonly KeyMode[] = ['major', 'minor', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'locrian'];
const ARTICULATIONS: readonly Articulation[] = ['staccato', 'staccatissimo', 'tenuto', 'accent', 'marcato', 'fermata'];
const DYNAMICS: readonly DynamicMark[] = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];

export class ScoreCodecError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
  }
}

function fail(path: string, msg: string): never {
  throw new ScoreCodecError(path, msg);
}

/** Serialize a ScoreDocument to JSON (rationals become [n, d] tuples). */
export function encodeScore(doc: ScoreDocument): string {
  return JSON.stringify(doc, (_k, v: unknown) =>
    isRational(v) ? toJson(v) : typeof v === 'bigint' ? v.toString() : v,
  );
}

/** Parse and validate untrusted Score JSON. Throws ScoreCodecError on violation. */
export function decodeScore(text: string): ScoreDocument {
  const raw: unknown = JSON.parse(text, (k, v: unknown) => {
    if (FORBIDDEN.has(k)) fail(k, 'forbidden key');
    return v;
  });
  return validateScore(raw);
}

type Obj = Readonly<Record<string, unknown>>;

function asObj(v: unknown, p: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(p, 'expected object');
  for (const k of Object.keys(v)) if (FORBIDDEN.has(k)) fail(`${p}.${k}`, 'forbidden key');
  return v as Obj;
}
function asArr(v: unknown, p: string): readonly unknown[] {
  if (!Array.isArray(v)) fail(p, 'expected array');
  return v as readonly unknown[];
}
function asStr(v: unknown, p: string): string {
  if (typeof v !== 'string') fail(p, 'expected string');
  return v;
}
function asInt(v: unknown, p: string, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi)
    fail(p, `expected integer in [${String(lo)}, ${String(hi)}]`);
  return v;
}
function pick<T extends string>(v: unknown, p: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v))
    fail(p, `expected one of ${allowed.join(', ')}`);
  return v as T;
}
function asRat(v: unknown, p: string, positive = true): Rational {
  let r: Rational;
  try {
    r = fromJson(v);
  } catch (e) {
    fail(p, e instanceof Error ? e.message : 'invalid rational');
  }
  if (BigInt(r.d) > 10n ** 9n) fail(p, 'denominator exceeds ceiling');
  if (positive && lte(r, ZERO)) fail(p, 'expected positive rational');
  return r;
}

function decodePitch(v: unknown, p: string): SpelledPitch {
  const o = asObj(v, p);
  const letter = pick(o.letter, `${p}.letter`, LETTERS);
  const accidental = asInt(o.accidental, `${p}.accidental`, -2, 2) as Accidental;
  const octave = asInt(o.octave, `${p}.octave`, -1, 10);
  const cents = o.cents !== undefined ? asInt(o.cents, `${p}.cents`, -50, 50) : undefined;
  const showAccidental = o.showAccidental === true ? true : undefined;
  return {
    letter,
    accidental,
    octave,
    ...(cents !== undefined ? { cents } : undefined),
    ...(showAccidental ? { showAccidental } : undefined),
  };
}

function decodeTimeSig(v: unknown, p: string): TimeSignature {
  const o = asObj(v, p);
  const beats = asInt(o.beats, `${p}.beats`, 1, 32);
  const beatUnit = asInt(o.beatUnit, `${p}.beatUnit`, 1, 32);
  const beamGroups =
    o.beamGroups !== undefined
      ? asArr(o.beamGroups, `${p}.beamGroups`).map((x, i) => asInt(x, `${p}.beamGroups[${String(i)}]`, 1, 32))
      : undefined;
  return { beats, beatUnit, ...(beamGroups ? { beamGroups } : undefined) };
}

function decodeKeySig(v: unknown, p: string): KeySignature {
  const o = asObj(v, p);
  return {
    fifths: asInt(o.fifths, `${p}.fifths`, -7, 7),
    mode: pick(o.mode, `${p}.mode`, MODES),
  };
}

function decodeTuplet(v: unknown, p: string): TupletSpec {
  const o = asObj(v, p);
  return {
    actual: asInt(o.actual, `${p}.actual`, 2, 16),
    normal: asInt(o.normal, `${p}.normal`, 1, 16),
    groupId: asStr(o.groupId, `${p}.groupId`),
  };
}

function decodeLyric(v: unknown, p: string): LyricSpec {
  const o = asObj(v, p);
  return {
    text: asStr(o.text, `${p}.text`),
    ...(o.phoneme !== undefined ? { phoneme: asStr(o.phoneme, `${p}.phoneme`) } : undefined),
    ...(o.melisma === true ? { melisma: true } : undefined),
  };
}

function decodeControls(v: unknown, p: string): Readonly<Record<string, number | string>> {
  const o = asObj(v, p);
  const out = Object.create(null) as Record<string, number | string>;
  for (const [k, val] of Object.entries(o)) {
    if (typeof val === 'number' && Number.isFinite(val)) out[k] = val;
    else if (typeof val === 'string') out[k] = val;
    else fail(`${p}.${k}`, 'expected finite number or string');
  }
  return out;
}

function decodeItem(v: unknown, p: string): VoiceItem {
  const o = asObj(v, p);
  const id = asStr(o.id, `${p}.id`);
  const kind = pick(o.kind, `${p}.kind`, ['note', 'rest'] as const);
  const duration = asRat(o.duration, `${p}.duration`);
  const baseDuration = asRat(o.baseDuration, `${p}.baseDuration`);
  const dots = asInt(o.dots, `${p}.dots`, 0, 2) as 0 | 1 | 2;
  const tuplet = o.tuplet !== undefined ? decodeTuplet(o.tuplet, `${p}.tuplet`) : undefined;

  if (kind === 'rest') {
    const rest: RestItem = {
      id,
      kind,
      duration,
      baseDuration,
      dots,
      ...(tuplet ? { tuplet } : undefined),
      ...(o.wholeMeasure === true ? { wholeMeasure: true } : undefined),
    };
    return rest;
  }

  const pitches = asArr(o.pitches, `${p}.pitches`).map((x, i) => decodePitch(x, `${p}.pitches[${String(i)}]`));
  if (pitches.length === 0) fail(`${p}.pitches`, 'note must have at least one pitch');
  const note: NoteItem = {
    id,
    kind,
    pitches,
    duration,
    baseDuration,
    dots,
    ...(tuplet ? { tuplet } : undefined),
    ...(o.tieStart === true ? { tieStart: true } : undefined),
    ...(o.tieEnd === true ? { tieEnd: true } : undefined),
    ...(o.slurStart !== undefined
      ? { slurStart: asArr(o.slurStart, `${p}.slurStart`).map((x, i) => asStr(x, `${p}.slurStart[${String(i)}]`)) }
      : undefined),
    ...(o.slurEnd !== undefined
      ? { slurEnd: asArr(o.slurEnd, `${p}.slurEnd`).map((x, i) => asStr(x, `${p}.slurEnd[${String(i)}]`)) }
      : undefined),
    ...(o.articulations !== undefined
      ? {
          articulations: asArr(o.articulations, `${p}.articulations`).map((x, i) =>
            pick(x, `${p}.articulations[${String(i)}]`, ARTICULATIONS),
          ),
        }
      : undefined),
    ...(o.dynamic !== undefined ? { dynamic: pick(o.dynamic, `${p}.dynamic`, DYNAMICS) } : undefined),
    ...(o.lyric !== undefined ? { lyric: decodeLyric(o.lyric, `${p}.lyric`) } : undefined),
    ...(o.controls !== undefined ? { controls: decodeControls(o.controls, `${p}.controls`) } : undefined),
  };
  return note;
}

function decodeVoice(v: unknown, p: string): Voice {
  const o = asObj(v, p);
  return {
    id: asStr(o.id, `${p}.id`),
    ...(o.stemDirection !== undefined
      ? { stemDirection: pick(o.stemDirection, `${p}.stemDirection`, ['auto', 'up', 'down'] as const) }
      : undefined),
    items: asArr(o.items, `${p}.items`).map((x, i) => decodeItem(x, `${p}.items[${String(i)}]`)),
  };
}

function decodeMeasure(v: unknown, p: string): Measure {
  const o = asObj(v, p);
  return {
    id: asStr(o.id, `${p}.id`),
    ...(o.timeSignature !== undefined
      ? { timeSignature: decodeTimeSig(o.timeSignature, `${p}.timeSignature`) }
      : undefined),
    ...(o.keySignature !== undefined ? { keySignature: decodeKeySig(o.keySignature, `${p}.keySignature`) } : undefined),
    ...(o.clef !== undefined ? { clef: pick(o.clef, `${p}.clef`, CLEFS) } : undefined),
    ...(o.tempoBpm !== undefined ? { tempoBpm: asRat(o.tempoBpm, `${p}.tempoBpm`) } : undefined),
    ...(o.repeatStart === true ? { repeatStart: true } : undefined),
    ...(o.repeatEnd !== undefined ? { repeatEnd: asInt(o.repeatEnd, `${p}.repeatEnd`, 2, 16) } : undefined),
    ...(o.rehearsalMark !== undefined ? { rehearsalMark: asStr(o.rehearsalMark, `${p}.rehearsalMark`) } : undefined),
    voices: asArr(o.voices, `${p}.voices`).map((x, i) => decodeVoice(x, `${p}.voices[${String(i)}]`)),
  };
}

function decodeStaff(v: unknown, p: string): Staff {
  const o = asObj(v, p);
  return {
    id: asStr(o.id, `${p}.id`),
    clef: pick(o.clef, `${p}.clef`, CLEFS),
    measures: asArr(o.measures, `${p}.measures`).map((x, i) => decodeMeasure(x, `${p}.measures[${String(i)}]`)),
  };
}

function decodeInstrument(v: unknown, p: string): PartInstrument {
  const o = asObj(v, p);
  return {
    sound: asStr(o.sound, `${p}.sound`),
    ...(o.controls !== undefined ? { controls: decodeControls(o.controls, `${p}.controls`) } : undefined),
    ...(o.fxChain !== undefined ? { fxChain: asStr(o.fxChain, `${p}.fxChain`) } : undefined),
  };
}

function decodePart(v: unknown, p: string): Part {
  const o = asObj(v, p);
  return {
    id: asStr(o.id, `${p}.id`),
    name: asStr(o.name, `${p}.name`),
    instrument: decodeInstrument(o.instrument, `${p}.instrument`),
    staves: asArr(o.staves, `${p}.staves`).map((x, i) => decodeStaff(x, `${p}.staves[${String(i)}]`)),
    ...(o.muted === true ? { muted: true } : undefined),
    ...(o.solo === true ? { solo: true } : undefined),
  };
}

function decodeHairpin(v: unknown, p: string): Hairpin {
  const o = asObj(v, p);
  return {
    id: asStr(o.id, `${p}.id`),
    partId: asStr(o.partId, `${p}.partId`),
    staffIndex: asInt(o.staffIndex, `${p}.staffIndex`, 0, 16),
    kind: pick(o.kind, `${p}.kind`, ['crescendo', 'decrescendo'] as const),
    startItemId: asStr(o.startItemId, `${p}.startItemId`),
    endItemId: asStr(o.endItemId, `${p}.endItemId`),
    ...(o.targetDynamic !== undefined
      ? { targetDynamic: pick(o.targetDynamic, `${p}.targetDynamic`, DYNAMICS) }
      : undefined),
  };
}

/** Validate an already-parsed unknown value as a ScoreDocument. */
export function validateScore(raw: unknown): ScoreDocument {
  const o = asObj(raw, '$');
  if (o.schemaVersion !== 'tartlet-score/1') fail('$.schemaVersion', 'unsupported score schema version');
  const parts = asArr(o.parts, '$.parts').map((x, i) => decodePart(x, `$.parts[${String(i)}]`));
  if (parts.length === 0) fail('$.parts', 'score must contain at least one part');
  const hairpins =
    o.hairpins !== undefined
      ? asArr(o.hairpins, '$.hairpins').map((x, i) => decodeHairpin(x, `$.hairpins[${String(i)}]`))
      : [];
  return {
    schemaVersion: 'tartlet-score/1',
    ...(o.title !== undefined ? { title: asStr(o.title, '$.title') } : undefined),
    ...(o.composer !== undefined ? { composer: asStr(o.composer, '$.composer') } : undefined),
    defaultTempoBpm: asRat(o.defaultTempoBpm, '$.defaultTempoBpm'),
    parts,
    hairpins,
  };
}
