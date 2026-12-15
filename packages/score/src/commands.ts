import { type Rational, ZERO, add, eq, gt, gte, lt, lte, mul, rat, sub } from '@tartlet/time';
import { computeDuration, measureLength } from './lower';
import { diatonicStep, parseSpelledPitch, respellPitch, spelledToMidi, transposeSpelled } from './pitch';
import type {
  Articulation,
  ClefKind,
  DynamicMark,
  Hairpin,
  InstrumentRenderKind,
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

const STANDARD_REST_DURS: readonly Rational[] = [
  rat(1),
  rat(1, 2),
  rat(1, 4),
  rat(1, 8),
  rat(1, 16),
  rat(1, 32),
  rat(1, 64),
];

function decomposeDurationSimple(dur: Rational): { baseDuration: Rational; dots: 0 | 1 | 2 } {
  for (const b of STANDARD_REST_DURS) {
    if (eq(dur, b)) return { baseDuration: b, dots: 0 };
    if (eq(dur, mul(b, rat(3, 2)))) return { baseDuration: b, dots: 1 };
    if (eq(dur, mul(b, rat(7, 4)))) return { baseDuration: b, dots: 2 };
  }
  return { baseDuration: dur, dots: 0 };
}

function buildRestsForGap(gap: Rational, wholeMeasureLen: Rational, isWholeMeasure: boolean): RestItem[] {
  if (lte(gap, ZERO)) return [];
  if (isWholeMeasure && eq(gap, wholeMeasureLen)) {
    return [{ id: genScoreId('r'), kind: 'rest', duration: gap, baseDuration: gap, dots: 0, wholeMeasure: true }];
  }
  const out: RestItem[] = [];
  let rem = gap;
  while (gt(rem, ZERO)) {
    let picked: Rational | undefined;
    for (const d of STANDARD_REST_DURS) {
      if (lte(d, rem)) {
        picked = d;
        break;
      }
    }
    const chunk = picked ?? rem;
    const { baseDuration, dots } = decomposeDurationSimple(chunk);
    out.push({ id: genScoreId('r'), kind: 'rest', duration: chunk, baseDuration, dots });
    rem = sub(rem, chunk);
  }
  return out;
}

function extractTimedNotes(voice: Voice): { onset: Rational; item: NoteItem }[] {
  const out: { onset: Rational; item: NoteItem }[] = [];
  let cur = ZERO;
  for (const it of voice.items) {
    if (it.kind === 'note') out.push({ onset: cur, item: it });
    cur = add(cur, it.duration);
  }
  return out;
}

function rebuildVoiceFromTimedNotes(
  notes: readonly { onset: Rational; item: NoteItem }[],
  mLen: Rational,
): VoiceItem[] {
  if (notes.length === 0) return buildRestsForGap(mLen, mLen, true);
  const sorted = [...notes].sort((a, b) => (lt(a.onset, b.onset) ? -1 : lt(b.onset, a.onset) ? 1 : 0));
  const items: VoiceItem[] = [];
  let cur = ZERO;
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    if (!entry) continue;
    if (gte(entry.onset, mLen)) break;
    if (gt(entry.onset, cur)) {
      items.push(...buildRestsForGap(sub(entry.onset, cur), mLen, false));
      cur = entry.onset;
    }
    const start = gt(entry.onset, cur) ? entry.onset : cur;
    const nextOnset = sorted[i + 1]?.onset;
    const limitEnd = nextOnset && lt(nextOnset, mLen) ? nextOnset : mLen;
    const maxDur = sub(limitEnd, start);
    if (lte(maxDur, ZERO)) continue;
    let note = entry.item;
    if (gt(note.duration, maxDur)) {
      const { baseDuration, dots } = decomposeDurationSimple(maxDur);
      note = { ...note, duration: maxDur, baseDuration, dots };
    }
    items.push(note);
    cur = add(start, note.duration);
  }
  if (lt(cur, mLen)) {
    items.push(...buildRestsForGap(sub(mLen, cur), mLen, false));
  }
  return items;
}

/** Return the exact rational onset offset of `itemId` within its measure, or null if not found. */
export function getItemOnset(doc: ScoreDocument, itemId: ScoreId): Rational | null {
  const loc = findItem(doc, itemId);
  if (!loc) return null;
  const voice = doc.parts[loc.partIndex]?.staves[loc.staffIndex]?.measures[loc.measureIndex]?.voices[loc.voiceIndex];
  if (!voice) return null;
  let cur = ZERO;
  for (let i = 0; i < loc.itemIndex && i < voice.items.length; i++) {
    const it = voice.items[i];
    if (it) cur = add(cur, it.duration);
  }
  return cur;
}

/** Sort pitches low-to-high and deduplicate identical spelled pitches. */
function mergeChordPitches(a: readonly SpelledPitch[], b: readonly SpelledPitch[]): SpelledPitch[] {
  const out: SpelledPitch[] = [...a];
  for (const p of b) {
    const exists = out.some((q) => q.letter === p.letter && q.accidental === p.accidental && q.octave === p.octave);
    if (!exists) out.push(p);
  }
  out.sort((x, y) => spelledToMidi(x) - spelledToMidi(y));
  return out;
}

/**
 * Ensure every measure in `(partIndex, staffIndex)` has at least `voiceCount` independent
 * polyphonic voices (1..4), initializing new voices with whole-measure rests.
 */
export function ensureVoiceCount(
  doc: ScoreDocument,
  partIndex: number,
  staffIndex: number,
  voiceCount: number,
): ScoreDocument {
  const targetCount = Math.max(1, Math.min(4, Math.trunc(voiceCount)));
  const parts = doc.parts.map((part, pi) => {
    if (pi !== partIndex) return part;
    const staves = part.staves.map((staff, si) => {
      if (si !== staffIndex) return staff;
      const measures = staff.measures.map((measure, mi) => {
        if (measure.voices.length >= targetCount) return measure;
        const mLen = measureLength(effectiveTimeAt(staff, mi));
        const voices = [...measure.voices];
        while (voices.length < targetCount) {
          const vIdx = voices.length;
          voices.push({
            id: genScoreId('v'),
            stemDirection: vIdx === 0 ? 'up' : 'down',
            items: buildRestsForGap(mLen, mLen, true),
          });
        }
        return { ...measure, voices };
      });
      return { ...staff, measures };
    });
    return { ...part, staves };
  });
  return { ...doc, parts };
}

/**
 * Place a note at an exact rational `onset` within a measure, preserving the timing of all
 * other notes in the voice and automatically filling gaps with clean rests.
 * By default (`replace: false`), clicking at the same onset as an existing note **stacks**
 * the new pitch(es) into a simultaneous chord instead of erasing the existing note.
 */
export function placeNoteAtTime(
  doc: ScoreDocument,
  target: { partIndex: number; staffIndex: number; measureIndex: number; voiceIndex: number },
  spec: {
    onset: Rational;
    pitches: readonly SpelledPitch[];
    baseDuration: Rational;
    dots?: 0 | 1 | 2;
    tuplet?: TupletSpec;
    id?: ScoreId;
    replace?: boolean;
  },
): { readonly doc: ScoreDocument; readonly itemId: ScoreId } {
  const ensured = ensureVoiceCount(doc, target.partIndex, target.staffIndex, target.voiceIndex + 1);
  const staff = ensured.parts[target.partIndex]?.staves[target.staffIndex];
  const mLen = staff ? measureLength(effectiveTimeAt(staff, target.measureIndex)) : rat(1);
  let resultItemId = spec.id ?? genScoreId('n');
  const dots = spec.dots ?? 0;
  const duration = computeDuration(spec.baseDuration, dots, spec.tuplet);
  const clampedOnset = lt(spec.onset, ZERO) ? ZERO : spec.onset;
  if (gte(clampedOnset, mLen)) return { doc: ensured, itemId: resultItemId };

  const newNote: NoteItem = {
    id: resultItemId,
    kind: 'note',
    pitches: mergeChordPitches([], spec.pitches),
    duration,
    baseDuration: spec.baseDuration,
    dots,
    ...(spec.tuplet ? { tuplet: spec.tuplet } : undefined),
  };

  const nextDoc = updateVoice(
    ensured,
    target.partIndex,
    target.staffIndex,
    target.measureIndex,
    target.voiceIndex,
    (voice) => {
      const timed = extractTimedNotes(voice);
      const sameOnset = timed.find((e) => eq(e.onset, clampedOnset));
      if (sameOnset && !spec.replace) {
        // Stack simultaneous pitch(es) onto the existing chord at this beat!
        resultItemId = sameOnset.item.id;
        const mergedPitches = mergeChordPitches(sameOnset.item.pitches, spec.pitches);
        const updated = timed.map((e) =>
          e.item.id === sameOnset.item.id ? { onset: e.onset, item: { ...e.item, pitches: mergedPitches } } : e,
        );
        return { ...voice, items: rebuildVoiceFromTimedNotes(updated, mLen) };
      }

      const existing = timed.filter((e) => !eq(e.onset, clampedOnset));
      const adjusted = existing.map((e) => {
        const end = add(e.onset, e.item.duration);
        if (lt(e.onset, clampedOnset) && gt(end, clampedOnset)) {
          const trimmed = sub(clampedOnset, e.onset);
          const { baseDuration, dots: d } = decomposeDurationSimple(trimmed);
          return { onset: e.onset, item: { ...e.item, duration: trimmed, baseDuration, dots: d } };
        }
        return e;
      });
      adjusted.push({ onset: clampedOnset, item: newNote });
      return { ...voice, items: rebuildVoiceFromTimedNotes(adjusted, mLen) };
    },
  );
  return { doc: nextDoc, itemId: resultItemId };
}

/** Remove a single pitch from a chord (or convert to a rest if it was the only pitch). */
export function removePitchFromNote(doc: ScoreDocument, itemId: ScoreId, pitchIndex: number): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  if (loc.item.pitches.length <= 1) return deleteItem(doc, itemId, true);
  const nextPitches = loc.item.pitches.filter((_, i) => i !== pitchIndex);
  if (nextPitches.length === 0) return deleteItem(doc, itemId, true);
  return setNotePitches(doc, itemId, nextPitches);
}

/** Replace one pitch inside a chord while preserving all other simultaneous chord tones. */
export function replaceChordPitch(
  doc: ScoreDocument,
  itemId: ScoreId,
  pitchIndex: number,
  newPitch: SpelledPitch,
): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  if (pitchIndex < 0 || pitchIndex >= loc.item.pitches.length) return setNotePitches(doc, itemId, [newPitch]);
  const next = loc.item.pitches.map((p, i) => (i === pitchIndex ? newPitch : p));
  return setNotePitches(doc, itemId, mergeChordPitches([], next));
}

/**
 * Move an existing NoteItem to a new `(measureIndex, onset)` and optionally new `pitches`,
 * preserving its `id` and expression metadata while reconstructing clean rests in both measures.
 */
export function moveNoteToTime(
  doc: ScoreDocument,
  itemId: ScoreId,
  targetMeasureIndex: number,
  newOnset: Rational,
  newPitches?: readonly SpelledPitch[],
): ScoreDocument {
  const loc = findItem(doc, itemId);
  if (!loc || loc.item.kind !== 'note') return doc;
  const staff = doc.parts[loc.partIndex]?.staves[loc.staffIndex];
  if (!staff || targetMeasureIndex < 0 || targetMeasureIndex >= staff.measures.length) return doc;

  const targetLen = measureLength(effectiveTimeAt(staff, targetMeasureIndex));
  const clampedOnset = lt(newOnset, ZERO) ? ZERO : newOnset;
  if (gte(clampedOnset, targetLen)) return doc;

  const movedNote: NoteItem = newPitches && newPitches.length > 0 ? { ...loc.item, pitches: newPitches } : loc.item;

  // Same measure: remove old entry and re-insert at newOnset in one pass
  if (targetMeasureIndex === loc.measureIndex) {
    return updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
      const others = extractTimedNotes(voice).filter((e) => e.item.id !== itemId && !eq(e.onset, clampedOnset));
      const adjusted = others.map((e) => {
        const end = add(e.onset, e.item.duration);
        if (lt(e.onset, clampedOnset) && gt(end, clampedOnset)) {
          const trimmed = sub(clampedOnset, e.onset);
          const { baseDuration, dots: d } = decomposeDurationSimple(trimmed);
          return { onset: e.onset, item: { ...e.item, duration: trimmed, baseDuration, dots: d } };
        }
        return e;
      });
      adjusted.push({ onset: clampedOnset, item: movedNote });
      return { ...voice, items: rebuildVoiceFromTimedNotes(adjusted, targetLen) };
    });
  }

  // Cross-measure move: remove from old measure, place into target measure
  const oldLen = measureLength(effectiveTimeAt(staff, loc.measureIndex));
  let updated = updateVoice(doc, loc.partIndex, loc.staffIndex, loc.measureIndex, loc.voiceIndex, (voice) => {
    const remaining = extractTimedNotes(voice).filter((e) => e.item.id !== itemId);
    return { ...voice, items: rebuildVoiceFromTimedNotes(remaining, oldLen) };
  });

  updated = updateVoice(updated, loc.partIndex, loc.staffIndex, targetMeasureIndex, loc.voiceIndex, (voice) => {
    const existing = extractTimedNotes(voice).filter((e) => !eq(e.onset, clampedOnset));
    const adjusted = existing.map((e) => {
      const end = add(e.onset, e.item.duration);
      if (lt(e.onset, clampedOnset) && gt(end, clampedOnset)) {
        const trimmed = sub(clampedOnset, e.onset);
        const { baseDuration, dots: d } = decomposeDurationSimple(trimmed);
        return { onset: e.onset, item: { ...e.item, duration: trimmed, baseDuration, dots: d } };
      }
      return e;
    });
    adjusted.push({ onset: clampedOnset, item: movedNote });
    return { ...voice, items: rebuildVoiceFromTimedNotes(adjusted, targetLen) };
  });

  return updated;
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

/** Update the score/melody title. */
export function setScoreTitle(doc: ScoreDocument, title: string): ScoreDocument {
  const trimmed = title.trim();
  if (!trimmed || trimmed === doc.title) return doc;
  return { ...doc, title: trimmed };
}

const PERCUSSION_SOUNDS = new Set([
  'drums',
  'percussion',
  'kit',
  'bd',
  'sd',
  'hh',
  'oh',
  'cp',
  'rim',
  'lt',
  'mt',
  'ht',
  'cr',
  'rd',
  'drip',
  'click',
  'tick',
  'creak',
  'step',
]);

const VOCAL_INSTRUMENT_SOUNDS = new Set(['voice', 'aah', 'ooh', 'hum', 'whisper', 'choir']);

/** Classify a part's instrument sound + clef into a notation rendering kind. */
export function classifyInstrumentKind(sound: string, clef?: ClefKind): InstrumentRenderKind {
  const lower = sound.trim().toLowerCase();
  if (clef === 'percussion' || PERCUSSION_SOUNDS.has(lower)) return 'percussion';
  if (VOCAL_INSTRUMENT_SOUNDS.has(lower)) return 'voice';
  if (clef === 'bass' || lower === 'bass') return 'bass';
  return 'melodic';
}

export interface PercussionLaneSpec {
  readonly step: number;
  readonly code: string;
  readonly label: string;
  readonly notehead: 'oval' | 'x' | 'x-circle' | 'diamond';
}

/** Standard 5-line drum-kit staff mapping (step 0 = bottom line, step 8 = top line). */
export const PERCUSSION_LANES: readonly PercussionLaneSpec[] = [
  { step: 1, code: 'bd', label: 'Kick (bd)', notehead: 'oval' },
  { step: 2, code: 'lt', label: 'Floor Tom (lt)', notehead: 'oval' },
  { step: 3, code: 'mt', label: 'Mid Tom (mt)', notehead: 'oval' },
  { step: 4, code: 'sd', label: 'Snare (sd)', notehead: 'oval' },
  { step: 5, code: 'ht', label: 'High Tom (ht)', notehead: 'oval' },
  { step: 6, code: 'rd', label: 'Ride (rd)', notehead: 'x' },
  { step: 7, code: 'hh', label: 'Hi-Hat (hh)', notehead: 'x' },
  { step: 8, code: 'oh', label: 'Open Hat (oh)', notehead: 'x-circle' },
  { step: 9, code: 'cr', label: 'Crash (cr)', notehead: 'x-circle' },
  { step: 10, code: 'cp', label: 'Clap (cp)', notehead: 'diamond' },
];

/** Resolve a percussion staff step to its drum-kit lane specification. */
export function percussionLaneForStep(step: number): PercussionLaneSpec {
  const exact = PERCUSSION_LANES.find((l) => l.step === step);
  if (exact) return exact;
  const first = PERCUSSION_LANES[0];
  const last = PERCUSSION_LANES[PERCUSSION_LANES.length - 1];
  if (step <= 1 && first) return first;
  if (step >= 10 && last) return last;
  return { step, code: 'rim', label: `Percussion (${String(step)})`, notehead: step >= 6 ? 'x' : 'oval' };
}

/** Extract a space-separated voice script from all notes in a part's primary voice. */
export function getVoiceScript(doc: ScoreDocument, partIndex: number): string {
  const staff = doc.parts[partIndex]?.staves[0];
  if (!staff) return '';
  const tokens: string[] = [];
  for (const m of staff.measures) {
    const v = m.voices[0];
    if (!v) continue;
    for (const it of v.items) {
      if (it.kind !== 'note') continue;
      if (it.lyric?.melisma) tokens.push('_');
      else if (it.lyric?.text) {
        tokens.push(it.lyric.phoneme ? `${it.lyric.text}/${it.lyric.phoneme}` : it.lyric.text);
      }
    }
  }
  return tokens.join(' ');
}

/**
 * Apply a space-separated voice script (e.g. `"la la shee _ oh"`) sequentially across
 * the notes of `partIndex` (primary voice). `_` marks a melisma hold; `word/phoneme`
 * sets an explicit phoneme override.
 */
export function applyVoiceScript(doc: ScoreDocument, partIndex: number, script: string): ScoreDocument {
  const part = doc.parts[partIndex];
  if (!part) return doc;
  const tokens = script
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  let tokIdx = 0;

  const parts = doc.parts.map((p, pi) => {
    if (pi !== partIndex) return p;
    const staves = p.staves.map((staff, si) => {
      if (si !== 0) return staff;
      const measures = staff.measures.map((m) => {
        const voices = m.voices.map((v, vi) => {
          if (vi !== 0) return v;
          const items = v.items.map((it) => {
            if (it.kind !== 'note') return it;
            const tok = tokens[tokIdx++];
            const copy: NoteItem = { ...it };
            delete (copy as { lyric?: LyricSpec }).lyric;
            if (!tok) return copy;
            if (tok === '_') {
              return { ...copy, lyric: { text: '_', melisma: true } };
            }
            const slash = tok.indexOf('/');
            if (slash > 0 && slash < tok.length - 1) {
              return { ...copy, lyric: { text: tok.slice(0, slash), phoneme: tok.slice(slash + 1) } };
            }
            return { ...copy, lyric: { text: tok } };
          });
          return { ...v, items };
        });
        return { ...m, voices };
      });
      return { ...staff, measures };
    });
    return { ...p, staves };
  });
  return { ...doc, parts };
}

/** Delete multiple selected items in a single atomic operation (converting notes to rests when `toRest` is true). */
export function deleteItems(doc: ScoreDocument, itemIds: ReadonlySet<ScoreId>, toRest = true): ScoreDocument {
  if (itemIds.size === 0) return doc;
  const parts = doc.parts.map((part) => ({
    ...part,
    staves: part.staves.map((staff) => ({
      ...staff,
      measures: staff.measures.map((measure, mi) => {
        const mLen = measureLength(effectiveTimeAt(staff, mi));
        const voices = measure.voices.map((voice) => {
          if (!voice.items.some((it) => itemIds.has(it.id))) return voice;
          if (toRest) {
            const remaining = extractTimedNotes(voice).filter((e) => !itemIds.has(e.item.id));
            return { ...voice, items: rebuildVoiceFromTimedNotes(remaining, mLen) };
          }
          const filtered = voice.items.filter((it) => !itemIds.has(it.id));
          return { ...voice, items: filtered.length > 0 ? filtered : buildRestsForGap(mLen, mLen, true) };
        });
        return { ...measure, voices };
      }),
    })),
  }));
  return {
    ...doc,
    parts,
    hairpins: doc.hairpins.filter((h) => !itemIds.has(h.startItemId) && !itemIds.has(h.endItemId)),
  };
}

/** Shift the pitch of all selected notes atomically. */
export function shiftItemsPitch(
  doc: ScoreDocument,
  itemIds: ReadonlySet<ScoreId>,
  delta: number,
  mode: 'diatonic' | 'chromatic' = 'diatonic',
): ScoreDocument {
  if (itemIds.size === 0 || delta === 0) return doc;
  const parts = doc.parts.map((part) => ({
    ...part,
    staves: part.staves.map((staff) => ({
      ...staff,
      measures: staff.measures.map((measure, mi) => {
        const key = effectiveKeyAt(staff, mi);
        const voices = measure.voices.map((voice) => {
          if (!voice.items.some((it) => it.kind === 'note' && itemIds.has(it.id))) return voice;
          const items = voice.items.map((it) => {
            if (it.kind !== 'note' || !itemIds.has(it.id)) return it;
            const pitches = it.pitches.map((p) =>
              mode === 'diatonic' ? diatonicStep(p, delta, key) : transposeSpelled(p, delta, key),
            );
            return { ...it, pitches };
          });
          return { ...voice, items };
        });
        return { ...measure, voices };
      }),
    })),
  }));
  return { ...doc, parts };
}

/**
 * Move all selected notes simultaneously in time (`deltaTime` in whole-note rational units)
 * and optionally in pitch (`deltaPitchSteps`), preserving relative spacing and clean rests.
 */
export function shiftItemsTime(
  doc: ScoreDocument,
  itemIds: ReadonlySet<ScoreId>,
  deltaTime: Rational,
  deltaPitchSteps = 0,
  pitchMode: 'diatonic' | 'chromatic' = 'diatonic',
): ScoreDocument {
  if (itemIds.size === 0) return doc;
  if (eq(deltaTime, ZERO) && deltaPitchSteps === 0) return doc;
  if (eq(deltaTime, ZERO)) return shiftItemsPitch(doc, itemIds, deltaPitchSteps, pitchMode);

  const parts = doc.parts.map((part) => ({
    ...part,
    staves: part.staves.map((staff) => {
      // Precompute measure start times and lengths for this staff
      const mStarts: Rational[] = [];
      const mLens: Rational[] = [];
      let totalLen = ZERO;
      for (let mi = 0; mi < staff.measures.length; mi++) {
        mStarts.push(totalLen);
        const mLen = measureLength(effectiveTimeAt(staff, mi));
        mLens.push(mLen);
        totalLen = add(totalLen, mLen);
      }

      // Check if this staff contains any selected notes
      const maxVoices = staff.measures.reduce((m, meas) => Math.max(m, meas.voices.length), 1);
      let staffHasSel = false;
      for (const meas of staff.measures) {
        for (const v of meas.voices) {
          if (v.items.some((it) => it.kind === 'note' && itemIds.has(it.id))) {
            staffHasSel = true;
            break;
          }
        }
        if (staffHasSel) break;
      }
      if (!staffHasSel) return staff;

      // Process each voice track independently across all measures
      const nextVoiceItemsByMeasure: VoiceItem[][][] = staff.measures.map((m) => m.voices.map((v) => [...v.items]));

      for (let vi = 0; vi < maxVoices; vi++) {
        const unselectedByMeasure: { onset: Rational; item: NoteItem }[][] = staff.measures.map(() => []);
        const selectedGlobal: { globalOnset: Rational; item: NoteItem }[] = [];

        for (let mi = 0; mi < staff.measures.length; mi++) {
          const v = staff.measures[mi]?.voices[vi];
          if (!v) continue;
          const mStart = mStarts[mi] ?? ZERO;
          for (const entry of extractTimedNotes(v)) {
            if (itemIds.has(entry.item.id)) {
              selectedGlobal.push({ globalOnset: add(mStart, entry.onset), item: entry.item });
            } else {
              unselectedByMeasure[mi]?.push(entry);
            }
          }
        }

        const firstSel = selectedGlobal[0];
        if (!firstSel) continue;

        // Clamp deltaTime so the earliest selected note stays >= 0 and latest stays < totalLen
        let effectiveDelta = deltaTime;
        let minOnset = firstSel.globalOnset;
        let maxOnset = firstSel.globalOnset;
        for (const s of selectedGlobal) {
          if (lt(s.globalOnset, minOnset)) minOnset = s.globalOnset;
          if (gt(s.globalOnset, maxOnset)) maxOnset = s.globalOnset;
        }
        if (lt(add(minOnset, effectiveDelta), ZERO)) {
          effectiveDelta = sub(ZERO, minOnset);
        }
        if (gte(add(maxOnset, effectiveDelta), totalLen)) {
          // Keep at least 1/64th inside totalLen
          const maxAllowed = sub(sub(totalLen, rat(1, 64)), maxOnset);
          if (lt(maxAllowed, effectiveDelta)) effectiveDelta = maxAllowed;
        }

        const movedByMeasure: { onset: Rational; item: NoteItem }[][] = staff.measures.map(() => []);
        for (const s of selectedGlobal) {
          const newGlobal = add(s.globalOnset, effectiveDelta);
          // Find target measure
          let targetMi = 0;
          for (let mi = 0; mi < staff.measures.length; mi++) {
            const ms = mStarts[mi] ?? ZERO;
            const me = add(ms, mLens[mi] ?? rat(1));
            if (gte(newGlobal, ms) && lt(newGlobal, me)) {
              targetMi = mi;
              break;
            }
          }
          const localOnset = sub(newGlobal, mStarts[targetMi] ?? ZERO);
          let movedItem = s.item;
          if (deltaPitchSteps !== 0) {
            const key = effectiveKeyAt(staff, targetMi);
            const pitches = s.item.pitches.map((p) =>
              pitchMode === 'diatonic'
                ? diatonicStep(p, deltaPitchSteps, key)
                : transposeSpelled(p, deltaPitchSteps, key),
            );
            movedItem = { ...movedItem, pitches };
          }
          movedByMeasure[targetMi]?.push({ onset: localOnset, item: movedItem });
        }

        // Rebuild each measure's voice merging unselected + moved selected notes
        for (let mi = 0; mi < staff.measures.length; mi++) {
          const v = staff.measures[mi]?.voices[vi];
          if (!v) continue;
          const mLen = mLens[mi] ?? rat(1);
          const moved = movedByMeasure[mi] ?? [];
          const unsel = (unselectedByMeasure[mi] ?? []).filter((u) => !moved.some((m) => eq(m.onset, u.onset)));
          const merged = [...unsel, ...moved];
          const measureRow = nextVoiceItemsByMeasure[mi];
          if (measureRow) measureRow[vi] = rebuildVoiceFromTimedNotes(merged, mLen);
        }
      }

      const measures = staff.measures.map((m, mi) => ({
        ...m,
        voices: m.voices.map((v, vi) => ({
          ...v,
          items: nextVoiceItemsByMeasure[mi]?.[vi] ?? v.items,
        })),
      }));
      return { ...staff, measures };
    }),
  }));

  return { ...doc, parts };
}

/**
 * Extract a playable sub-score containing only the selected notes, trimmed to the
 * measure range spanned by the selection. Returns `null` if no notes are selected.
 */
export function extractSelectionScore(doc: ScoreDocument, itemIds: ReadonlySet<ScoreId>): ScoreDocument | null {
  if (itemIds.size === 0) return null;
  let minMeasure = Infinity;
  let maxMeasure = -1;

  for (const part of doc.parts) {
    for (const staff of part.staves) {
      for (let mi = 0; mi < staff.measures.length; mi++) {
        const m = staff.measures[mi];
        if (!m) continue;
        for (const v of m.voices) {
          if (v.items.some((it) => it.kind === 'note' && itemIds.has(it.id))) {
            if (mi < minMeasure) minMeasure = mi;
            if (mi > maxMeasure) maxMeasure = mi;
          }
        }
      }
    }
  }

  if (maxMeasure < 0 || minMeasure === Infinity) return null;

  const parts: Part[] = [];
  for (const part of doc.parts) {
    let keptCount = 0;
    const staves: Staff[] = part.staves.map((staff) => {
      const measures: Measure[] = [];
      for (let mi = minMeasure; mi <= maxMeasure; mi++) {
        const m = staff.measures[mi];
        if (!m) continue;
        const ts = effectiveTimeAt(staff, mi);
        const ks = effectiveKeyAt(staff, mi);
        const clef = effectiveClefAt(staff, mi);
        const mLen = measureLength(ts);
        const voices: Voice[] = m.voices.map((v) => {
          const kept = extractTimedNotes(v).filter((e) => itemIds.has(e.item.id));
          keptCount += kept.length;
          return { ...v, items: rebuildVoiceFromTimedNotes(kept, mLen) };
        });
        measures.push({
          ...m,
          ...(mi === minMeasure ? { timeSignature: ts, keySignature: ks, clef } : undefined),
          voices,
        });
      }
      return { ...staff, measures };
    });
    if (keptCount > 0) {
      parts.push({ ...part, muted: false, staves });
    }
  }

  if (parts.length === 0) return null;
  return {
    ...doc,
    title: `${doc.title ?? 'Score'} (Selection)`,
    parts,
    hairpins: doc.hairpins.filter((h) => itemIds.has(h.startItemId) && itemIds.has(h.endItemId)),
  };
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
