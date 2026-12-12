import { type Rational, ZERO, add, eq, gt, lt, rat, sub } from '@tartlet/time';
import { computeDuration, measureLength } from './lower';
import { diatonicStep, parseSpelledPitch, respellPitch, transposeSpelled } from './pitch';
import type {
  Articulation,
  ClefKind,
  DynamicMark,
  Hairpin,
  KeySignature,
  LyricSpec,
  Measure,
  NoteItem,
  Part,
  PartInstrument,
  RestItem,
  ScoreDocument,
  ScoreId,
  SpelledPitch,
  Staff,
  TimeSignature,
  TupletSpec,
  Voice,
  VoiceItem,
} from './types';

let idCounter = 1;
export function genScoreId(prefix = 'id'): ScoreId {
  return `${prefix}_${String(idCounter++)}`;
}

/** Find the effective key signature at a given measure index. */
export function effectiveKeyAt(staff: Staff, measureIndex: number): KeySignature {
  let key: KeySignature = { fifths: 0, mode: 'major' };
  for (let i = 0; i <= measureIndex && i < staff.measures.length; i++) {
    const m = staff.measures[i];
    if (m?.keySignature) key = m.keySignature;
  }
  return key;
}

/** Find the effective time signature at a given measure index. */
export function effectiveTimeAt(staff: Staff, measureIndex: number): TimeSignature {
  let ts: TimeSignature = { beats: 4, beatUnit: 4 };
  for (let i = 0; i <= measureIndex && i < staff.measures.length; i++) {
    const m = staff.measures[i];
    if (m?.timeSignature) ts = m.timeSignature;
  }
  return ts;
}

/** Find the effective clef at a given measure index. */
export function effectiveClefAt(staff: Staff, measureIndex: number): ClefKind {
  let clef: ClefKind = staff.clef;
  for (let i = 0; i <= measureIndex && i < staff.measures.length; i++) {
    const m = staff.measures[i];
    if (m?.clef) clef = m.clef;
  }
  return clef;
}

export interface ItemLocation {
  readonly partIndex: number;
  readonly staffIndex: number;
  readonly measureIndex: number;
  readonly voiceIndex: number;
  readonly itemIndex: number;
  readonly item: VoiceItem;
}

/** Locate any VoiceItem by id across the ScoreDocument. */
export function findItem(doc: ScoreDocument, itemId: ScoreId): ItemLocation | null {
  for (let pi = 0; pi < doc.parts.length; pi++) {
    const part = doc.parts[pi];
    if (!part) continue;
    for (let si = 0; si < part.staves.length; si++) {
      const staff = part.staves[si];
      if (!staff) continue;
      for (let mi = 0; mi < staff.measures.length; mi++) {
        const measure = staff.measures[mi];
        if (!measure) continue;
        for (let vi = 0; vi < measure.voices.length; vi++) {
          const voice = measure.voices[vi];
          if (!voice) continue;
          for (let ii = 0; ii < voice.items.length; ii++) {
            const item = voice.items[ii];
            if (item && item.id === itemId) {
              return { partIndex: pi, staffIndex: si, measureIndex: mi, voiceIndex: vi, itemIndex: ii, item };
            }
          }
        }
      }
    }
  }
  return null;
}

function updateVoice(
  doc: ScoreDocument,
  partIdx: number,
  staffIdx: number,
  measureIdx: number,
  voiceIdx: number,
  fn: (voice: Voice, measure: Measure, staff: Staff) => Voice,
): ScoreDocument {
  const parts = doc.parts.map((part, pi) => {
    if (pi !== partIdx) return part;
    const staves = part.staves.map((staff, si) => {
      if (si !== staffIdx) return staff;
      const measures = staff.measures.map((measure, mi) => {
        if (mi !== measureIdx) return measure;
        const voices = measure.voices.map((voice, vi) => (vi === voiceIdx ? fn(voice, measure, staff) : voice));
        return { ...measure, voices };
      });
      return { ...staff, measures };
    });
    return { ...part, staves };
  });
  return { ...doc, parts };
}

function updateMeasure(
  doc: ScoreDocument,
  partIdx: number,
  staffIdx: number,
  measureIdx: number,
  fn: (measure: Measure) => Measure,
): ScoreDocument {
  const parts = doc.parts.map((part, pi) => {
    if (pi !== partIdx) return part;
    const staves = part.staves.map((staff, si) => {
      if (si !== staffIdx) return staff;
      const measures = staff.measures.map((measure, mi) => (mi === measureIdx ? fn(measure) : measure));
      return { ...staff, measures };
    });
    return { ...part, staves };
  });
  return { ...doc, parts };
}

/** Insert a note at `insertIndex` in a voice (replacing trailing rest space when replacing a rest). */
export function insertNote(
  doc: ScoreDocument,
  target: { partIndex: number; staffIndex: number; measureIndex: number; voiceIndex: number; itemIndex: number },
  spec: {
    pitches: readonly SpelledPitch[];
    baseDuration: Rational;
    dots?: 0 | 1 | 2;
    tuplet?: TupletSpec;
    replaceAt?: boolean;
    id?: ScoreId;
  },
): { readonly doc: ScoreDocument; readonly itemId: ScoreId } {
  const itemId = spec.id ?? genScoreId('n');
  const dots = spec.dots ?? 0;
  const duration = computeDuration(spec.baseDuration, dots, spec.tuplet);
  const note: NoteItem = {
    id: itemId,
    kind: 'note',
    pitches: spec.pitches,
    duration,
    baseDuration: spec.baseDuration,
    dots,
    ...(spec.tuplet ? { tuplet: spec.tuplet } : undefined),
  };

  const nextDoc = updateVoice(
    doc,
    target.partIndex,
    target.staffIndex,
    target.measureIndex,
    target.voiceIndex,
    (voice) => {
      const items = [...voice.items];
      const idx = Math.max(0, Math.min(target.itemIndex, items.length));
      const existing = items[idx];
      if (spec.replaceAt && existing) {
        if (existing.kind === 'rest' && gt(existing.duration, duration)) {
          // Split the rest so measure length stays exact!
          const rem = sub(existing.duration, duration);
          const remRest: RestItem = {
            id: genScoreId('r'),
            kind: 'rest',
            duration: rem,
            baseDuration: rem,
            dots: 0,
          };
          items.splice(idx, 1, note, remRest);
        } else {
          items.splice(idx, 1, note);
        }
      } else {
        items.splice(idx, 0, note);
      }
      return { ...voice, items };
    },
  );
  return { doc: nextDoc, itemId };
}

/** Insert a rest at `insertIndex`. */
export function insertRest(
  doc: ScoreDocument,
  target: { partIndex: number; staffIndex: number; measureIndex: number; voiceIndex: number; itemIndex: number },
  spec: { baseDuration: Rational; dots?: 0 | 1 | 2; tuplet?: TupletSpec; replaceAt?: boolean; id?: ScoreId },
): { readonly doc: ScoreDocument; readonly itemId: ScoreId } {
  const itemId = spec.id ?? genScoreId('r');
  const dots = spec.dots ?? 0;
  const duration = computeDuration(spec.baseDuration, dots, spec.tuplet);
  const rest: RestItem = {
    id: itemId,
    kind: 'rest',
    duration,
    baseDuration: spec.baseDuration,
    dots,
    ...(spec.tuplet ? { tuplet: spec.tuplet } : undefined),
  };
  const nextDoc = updateVoice(
    doc,
    target.partIndex,
    target.staffIndex,
    target.measureIndex,
    target.voiceIndex,
    (voice) => {
      const items = [...voice.items];
      const idx = Math.max(0, Math.min(target.itemIndex, items.length));
      if (spec.replaceAt && items[idx]) items.splice(idx, 1, rest);
      else items.splice(idx, 0, rest);
      return { ...voice, items };
    },
  );
  return { doc: nextDoc, itemId };
}

/** Delete an item (or convert a note to a rest of the same duration when `toRest` is true). */
export function deleteItem(doc: ScoreDocument, itemId: ScoreId, toRest = true): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc) return doc;
  return updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
    const items = [...voice.items];
    if (toRest && loc.item.kind === 'note') {
      const rest: RestItem = {
        id: genScoreId('r'),
        kind: 'rest',
        duration: loc.item.duration,
        baseDuration: loc.item.baseDuration,
        dots: loc.item.dots,
        ...(loc.item.tuplet ? { tuplet: loc.item.tuplet } : undefined),
      };
      items.splice(loc.itemIndex, 1, rest);
    } else {
      items.splice(loc.itemIndex, 1);
    }
    return { ...voice, items };
  });
}

/** Replace the pitches of a NoteItem. */
export function setNotePitches(doc: ScoreDocument, itemId: ScoreId, pitches: readonly SpelledPitch[]): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note' || pitches.length === 0) return doc;
  const note = loc.item;
  return updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
    const items = [...voice.items];
    items[loc.itemIndex] = { ...note, pitches };
    return { ...voice, items };
  });
}

/** Move a note's pitches by diatonic steps (respecting key signature) or chromatic semitones. */
export function shiftNotePitch(
  doc: ScoreDocument,
  itemId: ScoreId,
  delta: number,
  mode: 'diatonic' | 'chromatic' = 'diatonic',
): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  const staff = doc.parts[loc.partIndex]?.staves[loc.staffIndex];
  if (!staff) return doc;
  const key = effectiveKeyAt(staff, loc.measureIndex);
  const pitches = loc.item.pitches.map((p) =>
    mode === 'diatonic' ? diatonicStep(p, delta, key) : transposeSpelled(p, delta, key),
  );
  return setNotePitches(doc, itemId, pitches);
}

/** Respell a note's pitches enharmonically (e.g. F#4 -> Gb4). */
export function respellNote(doc: ScoreDocument, itemId: ScoreId): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  return setNotePitches(
    doc,
    itemId,
    loc.item.pitches.map((p) => respellPitch(p)),
  );
}

/** Stack an additional pitch onto an existing NoteItem to form/extend a chord. */
export function addChordPitch(doc: ScoreDocument, itemId: ScoreId, pitch: SpelledPitch): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  const exists = loc.item.pitches.some(
    (p) => p.letter === pitch.letter && p.accidental === pitch.accidental && p.octave === pitch.octave,
  );
  if (exists) return doc;
  return setNotePitches(doc, itemId, [...loc.item.pitches, pitch]);
}

/** Change an item's base duration (and recompute exact rational duration). */
export function setItemDuration(
  doc: ScoreDocument,
  itemId: ScoreId,
  baseDuration: Rational,
  dots?: 0 | 1 | 2,
): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc) return doc;
  const d = dots ?? loc.item.dots;
  const duration = computeDuration(baseDuration, d, loc.item.tuplet);
  return updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
    const items = [...voice.items];
    items[loc.itemIndex] = { ...loc.item, baseDuration, dots: d, duration };
    return { ...voice, items };
  });
}

/** Toggle dot on an item (0 -> 1 -> 0). */
export function toggleDot(doc: ScoreDocument, itemId: ScoreId): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc) return doc;
  const nextDots: 0 | 1 | 2 = loc.item.dots === 0 ? 1 : 0;
  return setItemDuration(doc, itemId, loc.item.baseDuration, nextDots);
}

/** Toggle tie from `itemId` to the next note in the same voice (including across barlines). */
export function toggleTie(doc: ScoreDocument, itemId: ScoreId): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  const nextTie = !(loc.item.tieStart === true);

  // Locate the immediately following note in the same staff & voice (possibly next measure).
  const staff = doc.parts[loc.partIndex]?.staves[loc.staffIndex];
  let nextLoc: { measureIndex: number; itemIndex: number } | null = null;
  if (staff) {
    const curVoice = staff.measures[loc.measureIndex]?.voices[loc.voiceIndex];
    if (curVoice && loc.itemIndex + 1 < curVoice.items.length) {
      const candidate = curVoice.items[loc.itemIndex + 1];
      if (candidate?.kind === 'note') nextLoc = { measureIndex: loc.measureIndex, itemIndex: loc.itemIndex + 1 };
    } else if (loc.measureIndex + 1 < staff.measures.length) {
      const nextVoice = staff.measures[loc.measureIndex + 1]?.voices[loc.voiceIndex];
      const candidate = nextVoice?.items[0];
      if (candidate?.kind === 'note') nextLoc = { measureIndex: loc.measureIndex + 1, itemIndex: 0 };
    }
  }

  let updated = updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
    const items = [...voice.items];
    const it = items[loc.itemIndex];
    if (it?.kind === 'note') items[loc.itemIndex] = { ...it, tieStart: nextTie };
    return { ...voice, items };
  });

  if (nextLoc) {
    updated = updateVoice(updated, loc.partIndex, loc.staffIndex, nextLoc.measureIndex, loc.voiceIndex, (voice) => {
      const items = [...voice.items];
      const it = items[nextLoc.itemIndex];
      if (it?.kind === 'note') items[nextLoc.itemIndex] = { ...it, tieEnd: nextTie };
      return { ...voice, items };
    });
  }
  return updated;
}

/** Toggle an articulation on a NoteItem. */
export function toggleArticulation(doc: ScoreDocument, itemId: ScoreId, art: Articulation): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  const cur = loc.item.articulations ?? [];
  const next = cur.includes(art) ? cur.filter((a) => a !== art) : [...cur, art];
  return updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
    const items = [...voice.items];
    const it = items[loc.itemIndex];
    if (it?.kind === 'note') {
      const copy: NoteItem = { ...it, articulations: next };
      items[loc.itemIndex] = copy;
    }
    return { ...voice, items };
  });
}

/** Set or clear a dynamic mark on a NoteItem. */
export function setDynamic(doc: ScoreDocument, itemId: ScoreId, dynamic: DynamicMark | undefined): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  return updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
    const items = [...voice.items];
    const it = items[loc.itemIndex];
    if (it?.kind === 'note') {
      const rest: NoteItem = { ...it };
      delete (rest as { dynamic?: DynamicMark }).dynamic;
      items[loc.itemIndex] = dynamic !== undefined ? { ...rest, dynamic } : rest;
    }
    return { ...voice, items };
  });
}

/** Set or clear a vocal lyric/syllable on a NoteItem. */
export function setLyric(doc: ScoreDocument, itemId: ScoreId, lyric: LyricSpec | undefined): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  return updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
    const items = [...voice.items];
    const it = items[loc.itemIndex];
    if (it?.kind === 'note') {
      const rest: NoteItem = { ...it };
      delete (rest as { lyric?: LyricSpec }).lyric;
      items[loc.itemIndex] = lyric !== undefined ? { ...rest, lyric } : rest;
    }
    return { ...voice, items };
  });
}

/** Append a new blank measure (filled with a whole-measure rest) to every part/staff. */
export function addMeasure(doc: ScoreDocument, atIndex?: number): ScoreDocument {
  const parts = doc.parts.map((part) => ({
    ...part,
    staves: part.staves.map((staff) => {
      const refIdx = Math.max(0, staff.measures.length - 1);
      const ts = effectiveTimeAt(staff, refIdx);
      const len = measureLength(ts);
      const m: Measure = {
        id: genScoreId('m'),
        voices: [
          {
            id: genScoreId('v'),
            items: [
              { id: genScoreId('r'), kind: 'rest', duration: len, baseDuration: len, dots: 0, wholeMeasure: true },
            ],
          },
        ],
      };
      const measures = [...staff.measures];
      const idx = atIndex === undefined ? measures.length : Math.max(0, Math.min(atIndex, measures.length));
      measures.splice(idx, 0, m);
      return { ...staff, measures };
    }),
  }));
  return { ...doc, parts };
}

/** Delete a measure by index across all parts/staves (never deletes the last remaining measure). */
export function deleteMeasure(doc: ScoreDocument, measureIndex: number): ScoreDocument {
  const firstCount = doc.parts[0]?.staves[0]?.measures.length ?? 0;
  if (firstCount <= 1 || measureIndex < 0 || measureIndex >= firstCount) return doc;
  const parts = doc.parts.map((part) => ({
    ...part,
    staves: part.staves.map((staff) => ({
      ...staff,
      measures: staff.measures.filter((_, idx) => idx !== measureIndex),
    })),
  }));
  return { ...doc, parts };
}

/** Set time signature at `measureIndex` across all parts. */
export function setTimeSignature(
  doc: ScoreDocument,
  measureIndex: number,
  timeSignature: TimeSignature,
): ScoreDocument {
  let out = doc;
  for (let pi = 0; pi < out.parts.length; pi++) {
    const part = out.parts[pi];
    if (!part) continue;
    for (let si = 0; si < part.staves.length; si++) {
      out = updateMeasure(out, pi, si, measureIndex, (m) => ({ ...m, timeSignature }));
    }
  }
  return out;
}

/** Set key signature at `measureIndex` across all parts. */
export function setKeySignature(doc: ScoreDocument, measureIndex: number, keySignature: KeySignature): ScoreDocument {
  let out = doc;
  for (let pi = 0; pi < out.parts.length; pi++) {
    const part = out.parts[pi];
    if (!part) continue;
    for (let si = 0; si < part.staves.length; si++) {
      out = updateMeasure(out, pi, si, measureIndex, (m) => ({ ...m, keySignature }));
    }
  }
  return out;
}

/** Set the clef for a staff. */
export function setStaffClef(doc: ScoreDocument, partIndex: number, staffIndex: number, clef: ClefKind): ScoreDocument {
  const parts = doc.parts.map((part, pi) =>
    pi !== partIndex ? part : { ...part, staves: part.staves.map((s, si) => (si === staffIndex ? { ...s, clef } : s)) },
  );
  return { ...doc, parts };
}

/** Set default tempo BPM. */
export function setTempoBpm(doc: ScoreDocument, bpm: Rational): ScoreDocument {
  if (lt(bpm, rat(20)) || gt(bpm, rat(360))) return doc;
  return { ...doc, defaultTempoBpm: bpm };
}

/** Add a new part matching the measure count and time/key signatures of part 0. */
export function addPart(doc: ScoreDocument, spec: { name: string; sound: string; clef?: ClefKind }): ScoreDocument {
  const refStaff = doc.parts[0]?.staves[0];
  const mCount = refStaff?.measures.length ?? 4;
  const measures: Measure[] = [];
  for (let i = 0; i < mCount; i++) {
    const refM = refStaff?.measures[i];
    const ts = refStaff ? effectiveTimeAt(refStaff, i) : { beats: 4, beatUnit: 4 };
    const len = measureLength(ts);
    measures.push({
      id: genScoreId('m'),
      ...(refM?.timeSignature ? { timeSignature: refM.timeSignature } : i === 0 ? { timeSignature: ts } : undefined),
      ...(refM?.keySignature ? { keySignature: refM.keySignature } : undefined),
      voices: [
        {
          id: genScoreId('v'),
          items: [{ id: genScoreId('r'), kind: 'rest', duration: len, baseDuration: len, dots: 0, wholeMeasure: true }],
        },
      ],
    });
  }
  const part: Part = {
    id: genScoreId('part'),
    name: spec.name,
    instrument: { sound: spec.sound },
    staves: [{ id: genScoreId('staff'), clef: spec.clef ?? 'treble', measures }],
  };
  return { ...doc, parts: [...doc.parts, part] };
}

/** Remove a part by index (never removes the last remaining part). */
export function removePart(doc: ScoreDocument, partIndex: number): ScoreDocument {
  if (doc.parts.length <= 1 || partIndex < 0 || partIndex >= doc.parts.length) return doc;
  const removedId = doc.parts[partIndex]?.id;
  return {
    ...doc,
    parts: doc.parts.filter((_, i) => i !== partIndex),
    hairpins: doc.hairpins.filter((h) => h.partId !== removedId),
  };
}

/** Update a part's name, instrument, mute, or solo state. */
export function updatePart(
  doc: ScoreDocument,
  partIndex: number,
  patch: { name?: string; instrument?: PartInstrument; muted?: boolean; solo?: boolean },
): ScoreDocument {
  const parts = doc.parts.map((part, i) =>
    i !== partIndex
      ? part
      : {
          ...part,
          ...(patch.name !== undefined ? { name: patch.name } : undefined),
          ...(patch.instrument !== undefined ? { instrument: patch.instrument } : undefined),
          ...(patch.muted !== undefined ? { muted: patch.muted } : undefined),
          ...(patch.solo !== undefined ? { solo: patch.solo } : undefined),
        },
  );
  return { ...doc, parts };
}

/** Add a crescendo/decrescendo hairpin between two items. */
export function addHairpin(doc: ScoreDocument, hairpin: Omit<Hairpin, 'id'>): ScoreDocument {
  return { ...doc, hairpins: [...doc.hairpins, { ...hairpin, id: genScoreId('hp') }] };
}

/** Remove a hairpin by id. */
export function removeHairpin(doc: ScoreDocument, hairpinId: ScoreId): ScoreDocument {
  return { ...doc, hairpins: doc.hairpins.filter((h) => h.id !== hairpinId) };
}

/** Compute the sum of durations in a voice. */
export function voiceDuration(voice: Voice): Rational {
  let sum = ZERO;
  for (const it of voice.items) sum = add(sum, it.duration);
  return sum;
}

/** Immutable undo/redo history controller for ScoreDocument editing. */
export class ScoreHistory {
  private past: ScoreDocument[] = [];
  private future: ScoreDocument[] = [];
  private current: ScoreDocument;
  private readonly maxDepth: number;

  constructor(initial: ScoreDocument, maxDepth = 100) {
    this.current = initial;
    this.maxDepth = maxDepth;
  }

  get doc(): ScoreDocument {
    return this.current;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }

  commit(next: ScoreDocument): ScoreDocument {
    if (next === this.current) return this.current;
    this.past.push(this.current);
    if (this.past.length > this.maxDepth) this.past.shift();
    this.future = [];
    this.current = next;
    return this.current;
  }

  undo(): ScoreDocument {
    const prev = this.past.pop();
    if (!prev) return this.current;
    this.future.push(this.current);
    this.current = prev;
    return this.current;
  }

  redo(): ScoreDocument {
    const next = this.future.pop();
    if (!next) return this.current;
    this.past.push(this.current);
    this.current = next;
    return this.current;
  }

  reset(doc: ScoreDocument): void {
    this.past = [];
    this.future = [];
    this.current = doc;
  }
}

/** Create a clean blank score with `measures` empty bars. */
export function createBlankScore(opts?: {
  title?: string;
  measures?: number;
  timeSignature?: TimeSignature;
  keySignature?: KeySignature;
  tempoBpm?: number;
  sound?: string;
  clef?: ClefKind;
}): ScoreDocument {
  const ts = opts?.timeSignature ?? { beats: 4, beatUnit: 4 };
  const ks = opts?.keySignature ?? { fifths: 0, mode: 'major' };
  const len = measureLength(ts);
  const count = Math.max(1, opts?.measures ?? 4);
  const measures: Measure[] = [];
  for (let i = 0; i < count; i++) {
    measures.push({
      id: `m_${String(i + 1)}`,
      ...(i === 0 ? { timeSignature: ts, keySignature: ks } : undefined),
      voices: [
        {
          id: `v_${String(i + 1)}_1`,
          items: [
            { id: `r_${String(i + 1)}_1`, kind: 'rest', duration: len, baseDuration: len, dots: 0, wholeMeasure: true },
          ],
        },
      ],
    });
  }
  return {
    schemaVersion: 'tartlet-score/1',
    title: opts?.title ?? 'Untitled Melody',
    defaultTempoBpm: rat(opts?.tempoBpm ?? 108),
    parts: [
      {
        id: 'part_melody',
        name: 'Melody',
        instrument: { sound: opts?.sound ?? 'triangle', controls: { room: 0.35, release: 0.25 } },
        staves: [{ id: 'staff_1', clef: opts?.clef ?? 'treble', measures }],
      },
    ],
    hairpins: [],
  };
}

/** Create a musical starter score (D minor 4-bar melody + bass) to demonstrate the sheet-music editor. */
export function createSampleMelodyScore(): ScoreDocument {
  const p = (s: string): SpelledPitch => parseSpelledPitch(s) ?? { letter: 'C', accidental: 0, octave: 4 };
  const q = rat(1, 4);
  const e = rat(1, 8);
  const h = rat(1, 2);
  const dq = rat(3, 8);

  const note = (
    id: string,
    pitches: string[],
    base: Rational,
    dots: 0 | 1 | 2 = 0,
    extra?: Partial<NoteItem>,
  ): NoteItem => ({
    id,
    kind: 'note',
    pitches: pitches.map(p),
    baseDuration: base,
    dots,
    duration: computeDuration(base, dots),
    ...extra,
  });

  const ts: TimeSignature = { beats: 4, beatUnit: 4 };
  const ks: KeySignature = { fifths: -1, mode: 'minor' };

  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Evening Nocturne in D Minor',
    composer: 'Tartlet',
    defaultTempoBpm: rat(96),
    parts: [
      {
        id: 'part_lead',
        name: 'Lead Melody',
        instrument: { sound: 'triangle', controls: { room: 0.45, release: 0.35 } },
        staves: [
          {
            id: 'staff_lead',
            clef: 'treble',
            measures: [
              {
                id: 'm1',
                timeSignature: ts,
                keySignature: ks,
                voices: [
                  {
                    id: 'v1_1',
                    items: [
                      note('n1', ['D4'], q, 1, { dynamic: 'mp' }),
                      note('n2', ['F4'], e),
                      note('n3', ['A4'], q),
                      note('n4', ['G4'], q, 0, { tieStart: true }),
                    ],
                  },
                ],
              },
              {
                id: 'm2',
                voices: [
                  {
                    id: 'v2_1',
                    items: [
                      note('n5', ['G4'], q, 0, { tieEnd: true }),
                      note('n6', ['F4'], e),
                      note('n7', ['E4'], e),
                      note('n8', ['D4'], h, 0, { articulations: ['tenuto'] }),
                    ],
                  },
                ],
              },
              {
                id: 'm3',
                voices: [
                  {
                    id: 'v3_1',
                    items: [
                      note('n9', ['A4'], q, 1, { dynamic: 'mf' }),
                      note('n10', ['Bb4'], e),
                      note('n11', ['C5'], q, 0, { articulations: ['accent'] }),
                      note('n12', ['A4'], q),
                    ],
                  },
                ],
              },
              {
                id: 'm4',
                voices: [
                  {
                    id: 'v4_1',
                    items: [
                      note('n13', ['G4'], q),
                      note('n14', ['F4'], e),
                      note('n15', ['E4'], e),
                      note('n16', ['D4'], h, 0, { dynamic: 'p', articulations: ['tenuto'] }),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'part_bass',
        name: 'Warm Bass',
        instrument: { sound: 'sawtooth', controls: { lpf: 550, gain: 0.55, release: 0.3 } },
        staves: [
          {
            id: 'staff_bass',
            clef: 'bass',
            measures: [
              {
                id: 'bm1',
                timeSignature: ts,
                keySignature: ks,
                voices: [{ id: 'bv1', items: [note('bn1', ['D2', 'A2'], h), note('bn2', ['D2', 'A2'], h)] }],
              },
              {
                id: 'bm2',
                voices: [{ id: 'bv2', items: [note('bn3', ['Bb1', 'F2'], h), note('bn4', ['A1', 'E2'], h)] }],
              },
              {
                id: 'bm3',
                voices: [{ id: 'bv3', items: [note('bn5', ['F2', 'C3'], h), note('bn6', ['C2', 'G2'], h)] }],
              },
              {
                id: 'bm4',
                voices: [
                  {
                    id: 'bv4',
                    items: [note('bn7', ['A1', 'E2'], dq, 0), note('bn8', ['A1'], e), note('bn9', ['D2', 'A2'], h)],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    hairpins: [
      {
        id: 'hp1',
        partId: 'part_lead',
        staffIndex: 0,
        kind: 'crescendo',
        startItemId: 'n1',
        endItemId: 'n11',
        targetDynamic: 'mf',
      },
    ],
  };
}

export { eq };
