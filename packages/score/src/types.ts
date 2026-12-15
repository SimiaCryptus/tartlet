import type { Rational } from '@tartlet/time';

export type ScoreId = string;

export type PitchLetter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export type Accidental = -2 | -1 | 0 | 1 | 2;

export interface SpelledPitch {
  readonly letter: PitchLetter;
  /** Semitone alteration: -2 (bb), -1 (b), 0 (natural), +1 (#), +2 (x). */
  readonly accidental: Accidental;
  /** Scientific pitch octave (C4 = middle C = MIDI 60). */
  readonly octave: number;
  /** Optional microtonal offset in cents (-50..50). */
  readonly cents?: number;
  /** Force an explicit cautionary/courtesy accidental in engraving. */
  readonly showAccidental?: boolean;
}

export type ClefKind = 'treble' | 'bass' | 'alto' | 'tenor' | 'percussion' | 'treble-8vb';

export type InstrumentRenderKind = 'melodic' | 'bass' | 'percussion' | 'voice';

export interface TimeSignature {
  readonly beats: number;
  readonly beatUnit: number;
  /** Optional beat grouping for asymmetric meters (e.g. [2, 2, 3] for 7/8). */
  readonly beamGroups?: readonly number[];
}

export type KeyMode = 'major' | 'minor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'locrian';

export interface KeySignature {
  /** Circle of fifths: -7 (Cb) to +7 (C#). */
  readonly fifths: number;
  readonly mode: KeyMode;
}

export type Articulation = 'staccato' | 'staccatissimo' | 'tenuto' | 'accent' | 'marcato' | 'fermata';

export type DynamicMark = 'ppp' | 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff' | 'fff';

export interface TupletSpec {
  readonly actual: number;
  readonly normal: number;
  readonly groupId: ScoreId;
}

export interface LyricSpec {
  readonly text: string;
  readonly phoneme?: string;
  readonly melisma?: boolean;
}

export interface NoteItem {
  readonly id: ScoreId;
  readonly kind: 'note';
  readonly pitches: readonly SpelledPitch[];
  /** Exact rational duration in whole-note units (quarter = 1/4, dotted 8th = 3/16, 8th triplet = 1/12). */
  readonly duration: Rational;
  /** Display base value before dots/tuplet (e.g. 1/4, 1/8). */
  readonly baseDuration: Rational;
  readonly dots: 0 | 1 | 2;
  readonly tuplet?: TupletSpec;
  readonly tieStart?: boolean;
  readonly tieEnd?: boolean;
  readonly slurStart?: readonly ScoreId[];
  readonly slurEnd?: readonly ScoreId[];
  readonly articulations?: readonly Articulation[];
  readonly dynamic?: DynamicMark;
  readonly lyric?: LyricSpec;
  /** Optional per-note Tartlet control overrides (velocity, nudge, pan, lpf, etc.). */
  readonly controls?: Readonly<Record<string, number | string>>;
}

export interface RestItem {
  readonly id: ScoreId;
  readonly kind: 'rest';
  readonly duration: Rational;
  readonly baseDuration: Rational;
  readonly dots: 0 | 1 | 2;
  readonly tuplet?: TupletSpec;
  readonly wholeMeasure?: boolean;
}

export type VoiceItem = NoteItem | RestItem;

export interface Voice {
  readonly id: ScoreId;
  readonly stemDirection?: 'auto' | 'up' | 'down';
  readonly items: readonly VoiceItem[];
}

export interface Measure {
  readonly id: ScoreId;
  readonly timeSignature?: TimeSignature;
  readonly keySignature?: KeySignature;
  readonly clef?: ClefKind;
  readonly tempoBpm?: Rational;
  readonly repeatStart?: boolean;
  readonly repeatEnd?: number;
  readonly volta?: readonly number[];
  readonly rehearsalMark?: string;
  readonly voices: readonly Voice[];
}

export interface Staff {
  readonly id: ScoreId;
  readonly clef: ClefKind;
  readonly measures: readonly Measure[];
}

export interface PartInstrument {
  readonly sound: string;
  readonly controls?: Readonly<Record<string, number | string>>;
  /** Optional Tartlet transform expression string applied after score lowering. */
  readonly fxChain?: string;
}

export interface Part {
  readonly id: ScoreId;
  readonly name: string;
  readonly instrument: PartInstrument;
  readonly staves: readonly Staff[];
  readonly muted?: boolean;
  readonly solo?: boolean;
}

export interface Hairpin {
  readonly id: ScoreId;
  readonly partId: ScoreId;
  readonly staffIndex: number;
  readonly kind: 'crescendo' | 'decrescendo';
  readonly startItemId: ScoreId;
  readonly endItemId: ScoreId;
  readonly targetDynamic?: DynamicMark;
}

export interface ScoreDocument {
  readonly schemaVersion: 'tartlet-score/1';
  readonly title?: string;
  readonly composer?: string;
  readonly defaultTempoBpm: Rational;
  readonly parts: readonly Part[];
  readonly hairpins: readonly Hairpin[];
}

export interface ScoreDiagnostic {
  readonly id: 'E-SCORE-SCHEMA' | 'E-SCORE-LIMIT' | 'W-SCORE-MEASURE-OVERFLOW' | 'W-SCORE-MEASURE-UNDERFLOW';
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly partId?: ScoreId;
  readonly staffIndex?: number;
  readonly measureIndex?: number;
}
