import type { Accidental, ClefKind, KeySignature, PitchLetter, SpelledPitch } from './types';

export const LETTERS: readonly PitchLetter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

const LETTER_PC = new Map<PitchLetter, number>([
  ['C', 0],
  ['D', 2],
  ['E', 4],
  ['F', 5],
  ['G', 7],
  ['A', 9],
  ['B', 11],
]);

const SHARP_ORDER: readonly PitchLetter[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: readonly PitchLetter[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

/** Convert a SpelledPitch to MIDI (may be fractional if microtonal cents are present). */
export function spelledToMidi(p: SpelledPitch): number {
  const pc = LETTER_PC.get(p.letter) ?? 0;
  const base = 12 * (p.octave + 1) + pc + p.accidental;
  return p.cents !== undefined ? base + p.cents / 100 : base;
}

/** Return the active accidental (-1, 0, +1) for each letter under a key signature. */
export function keySignatureAccidentals(key: KeySignature): ReadonlyMap<PitchLetter, Accidental> {
  const map = new Map<PitchLetter, Accidental>();
  for (const l of LETTERS) map.set(l, 0);
  const f = Math.max(-7, Math.min(7, Math.trunc(key.fifths)));
  if (f > 0) {
    for (let i = 0; i < f; i++) {
      const l = SHARP_ORDER[i];
      if (l) map.set(l, 1);
    }
  } else if (f < 0) {
    for (let i = 0; i < -f; i++) {
      const l = FLAT_ORDER[i];
      if (l) map.set(l, -1);
    }
  }
  return map;
}

const SHARP_SPELLING: readonly (readonly [PitchLetter, Accidental])[] = [
  ['C', 0],
  ['C', 1],
  ['D', 0],
  ['D', 1],
  ['E', 0],
  ['F', 0],
  ['F', 1],
  ['G', 0],
  ['G', 1],
  ['A', 0],
  ['A', 1],
  ['B', 0],
];

const FLAT_SPELLING: readonly (readonly [PitchLetter, Accidental])[] = [
  ['C', 0],
  ['D', -1],
  ['D', 0],
  ['E', -1],
  ['E', 0],
  ['F', 0],
  ['G', -1],
  ['G', 0],
  ['A', -1],
  ['A', 0],
  ['B', -1],
  ['B', 0],
];

/** Convert a MIDI number to a SpelledPitch, respecting the active key signature. */
export function midiToSpelled(midi: number, key: KeySignature = { fifths: 0, mode: 'major' }): SpelledPitch {
  const rounded = Math.round(midi);
  const cents = Math.round((midi - rounded) * 100);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  // First check if a diatonic pitch in the active key matches this pitch class.
  const keyAcc = keySignatureAccidentals(key);
  for (const letter of LETTERS) {
    const acc = keyAcc.get(letter) ?? 0;
    const lpc = ((((LETTER_PC.get(letter) ?? 0) + acc) % 12) + 12) % 12;
    if (lpc === pc) {
      let adjOct = octave;
      if (letter === 'C' && acc === -1 && pc === 11) adjOct = octave + 1;
      else if (letter === 'B' && acc === 1 && pc === 0) adjOct = octave - 1;
      return {
        letter,
        accidental: acc,
        octave: adjOct,
        ...(cents !== 0 ? { cents } : undefined),
      };
    }
  }
  const table = key.fifths < 0 ? FLAT_SPELLING : SHARP_SPELLING;
  const entry = table[pc] ?? (['C', 0] as const);
  return {
    letter: entry[0],
    accidental: entry[1],
    octave,
    ...(cents !== 0 ? { cents } : undefined),
  };
}

/** Move a pitch by `steps` diatonic steps (e.g. +1 = up one staff step), adapting accidental to key. */
export function diatonicStep(
  p: SpelledPitch,
  steps: number,
  key: KeySignature = { fifths: 0, mode: 'major' },
): SpelledPitch {
  const idx = LETTERS.indexOf(p.letter);
  const total = p.octave * 7 + idx + steps;
  const newOct = Math.floor(total / 7);
  const newIdx = ((total % 7) + 7) % 7;
  const letter = LETTERS[newIdx] ?? 'C';
  const acc = keySignatureAccidentals(key).get(letter) ?? 0;
  return {
    letter,
    accidental: acc,
    octave: newOct,
    ...(p.cents !== undefined ? { cents: p.cents } : undefined),
  };
}

/** Chromatically transpose a pitch by `semitones`, spelling according to `key`. */
export function transposeSpelled(
  p: SpelledPitch,
  semitones: number,
  key: KeySignature = { fifths: 0, mode: 'major' },
): SpelledPitch {
  const target = spelledToMidi(p) + semitones;
  return midiToSpelled(target, key);
}

/** Cycle enharmonic spelling for a pitch (e.g. F#4 <-> Gb4). */
export function respellPitch(p: SpelledPitch): SpelledPitch {
  const midi = Math.round(spelledToMidi(p));
  const candidates: SpelledPitch[] = [];
  for (const oct of [p.octave - 1, p.octave, p.octave + 1]) {
    for (const letter of LETTERS) {
      const base = 12 * (oct + 1) + (LETTER_PC.get(letter) ?? 0);
      const diff = midi - base;
      if (diff >= -2 && diff <= 2) {
        candidates.push({
          letter,
          accidental: diff as Accidental,
          octave: oct,
          ...(p.cents !== undefined ? { cents: p.cents } : undefined),
        });
      }
    }
  }
  if (candidates.length <= 1) return p;
  // Prefer single accidentals over double accidentals when cycling.
  const simple = candidates.filter((c) => Math.abs(c.accidental) <= 1);
  const pool = simple.length > 1 ? simple : candidates;
  const curIdx = pool.findIndex((c) => c.letter === p.letter && c.accidental === p.accidental && c.octave === p.octave);
  return pool[(curIdx + 1) % pool.length] ?? p;
}

/**
 * Diatonic staff position relative to the bottom staff line (line 0).
 * Bottom line = 0, first space = 1, second line = 2, ..., top line = 8.
 */
export function clefStaffPosition(p: SpelledPitch, clef: ClefKind): number {
  const absStep = p.octave * 7 + LETTERS.indexOf(p.letter);
  // Reference bottom-line pitch for each clef:
  // treble: E4 (4*7 + 2 = 30)
  // treble-8vb: E3 (3*7 + 2 = 23)
  // bass: G2 (2*7 + 4 = 18)
  // alto: F3 (3*7 + 3 = 24)
  // tenor: D3 (3*7 + 1 = 22)
  // percussion: E4 (30)
  let ref = 30;
  switch (clef) {
    case 'treble':
    case 'percussion':
      ref = 30;
      break;
    case 'treble-8vb':
      ref = 23;
      break;
    case 'bass':
      ref = 18;
      break;
    case 'alto':
      ref = 24;
      break;
    case 'tenor':
      ref = 22;
      break;
  }
  return absStep - ref;
}

/** Inverse of `clefStaffPosition`: map a diatonic staff step (0 = bottom line) to a SpelledPitch in key. */
export function staffPositionToPitch(
  step: number,
  clef: ClefKind,
  key: KeySignature = { fifths: 0, mode: 'major' },
): SpelledPitch {
  let ref = 30;
  switch (clef) {
    case 'treble':
    case 'percussion':
      ref = 30;
      break;
    case 'treble-8vb':
      ref = 23;
      break;
    case 'bass':
      ref = 18;
      break;
    case 'alto':
      ref = 24;
      break;
    case 'tenor':
      ref = 22;
      break;
  }
  const absStep = ref + Math.round(step);
  const octave = Math.floor(absStep / 7);
  const idx = ((absStep % 7) + 7) % 7;
  const letter = LETTERS[idx] ?? 'C';
  const accidental = keySignatureAccidentals(key).get(letter) ?? 0;
  return { letter, accidental, octave };
}

/** Format a SpelledPitch as human-readable text (e.g. "F#4", "Bb3", "C4"). */
export function formatPitch(p: SpelledPitch): string {
  const acc =
    p.accidental === 2 ? '##' : p.accidental === 1 ? '#' : p.accidental === -1 ? 'b' : p.accidental === -2 ? 'bb' : '';
  return `${p.letter}${acc}${String(p.octave)}`;
}

const SPELLED_RE = /^([A-Ga-g])(##|bb|[#bsfx]?)(-?\d+)$/;

/** Parse a pitch string like "C4", "F#4", "Bb3" into a SpelledPitch, or null if invalid. */
export function parseSpelledPitch(text: string): SpelledPitch | null {
  const m = SPELLED_RE.exec(text.trim());
  if (!m) return null;
  const letter = (m[1] ?? 'C').toUpperCase() as PitchLetter;
  const accStr = m[2] ?? '';
  let accidental: Accidental = 0;
  if (accStr === '##' || accStr === 'x') accidental = 2;
  else if (accStr === '#' || accStr === 's') accidental = 1;
  else if (accStr === 'bb') accidental = -2;
  else if (accStr === 'b' || accStr === 'f') accidental = -1;
  const octave = Number(m[3]);
  if (!Number.isInteger(octave) || octave < -1 || octave > 10) return null;
  return { letter, accidental, octave };
}
