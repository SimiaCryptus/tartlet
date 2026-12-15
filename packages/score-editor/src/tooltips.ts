import { type Rational, toNumber } from '@tartlet/time';
import {
  type Accidental,
  type Articulation,
  type ClefKind,
  type DynamicMark,
  type KeySignature,
  type NoteItem,
  type TimeSignature,
  DYNAMIC_VELOCITY,
  formatPitch,
  spelledToMidi,
} from '@tartlet/score';

export interface NotationTip {
  readonly title: string;
  readonly body: string;
  readonly meta?: string;
}

const SHARP_NAMES = ['F♯', 'C♯', 'G♯', 'D♯', 'A♯', 'E♯', 'B♯'];
const FLAT_NAMES = ['B♭', 'E♭', 'A♭', 'D♭', 'G♭', 'C♭', 'F♭'];

const MAJOR_NAMES = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
const MINOR_NAMES = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];

export function tipForClef(clef: ClefKind): NotationTip {
  switch (clef) {
    case 'treble':
      return {
        title: 'Treble Clef (G Clef)',
        meta: 'Line 2 = G4',
        body: 'The curl wraps around the second line from the bottom, fixing it as G4 (above middle C). Used for melodies, voices, right-hand piano, violin, and flute.',
      };
    case 'treble-8vb':
      return {
        title: 'Treble Clef (8vb)',
        meta: 'Sounds 1 octave lower',
        body: 'Reads like a treble clef, but sounds one octave lower. Common for tenor voice and guitar.',
      };
    case 'bass':
      return {
        title: 'Bass Clef (F Clef)',
        meta: 'Line 4 = F3',
        body: 'The two dots frame the fourth line from the bottom, fixing it as F3 (below middle C). Used for bass lines, cello, and left-hand piano.',
      };
    case 'alto':
      return {
        title: 'Alto Clef (C Clef)',
        meta: 'Line 3 = Middle C (C4)',
        body: 'The center indentation marks Middle C (C4) on the middle line. Standard for viola.',
      };
    case 'tenor':
      return {
        title: 'Tenor Clef (C Clef)',
        meta: 'Line 4 = Middle C (C4)',
        body: 'The center indentation marks Middle C (C4) on the fourth line. Used for upper cello, bassoon, and trombone passages.',
      };
    case 'percussion':
      return {
        title: 'Percussion Clef',
        meta: 'Unpitched rhythm',
        body: 'Indicates unpitched rhythm notation where each line or space represents a different drum or percussion instrument.',
      };
  }
}

export function tipForKeySignature(key: KeySignature): NotationTip {
  const f = Math.max(-7, Math.min(7, Math.trunc(key.fifths)));
  const idx = f + 7;
  const keyName = key.mode === 'minor' ? `${MINOR_NAMES[idx] ?? 'A'} minor` : `${MAJOR_NAMES[idx] ?? 'C'} ${key.mode}`;
  if (f === 0) {
    return {
      title: `Key Signature — ${keyName}`,
      meta: '0 sharps / flats',
      body: 'No sharps or flats in the key signature; all natural notes play unaltered unless marked with an accidental.',
    };
  }
  const list = f > 0 ? SHARP_NAMES.slice(0, f).join(', ') : FLAT_NAMES.slice(0, -f).join(', ');
  const kind = f > 0 ? `${String(f)} sharp${f === 1 ? '' : 's'}` : `${String(-f)} flat${f === -1 ? '' : 's'}`;
  return {
    title: `Key Signature — ${keyName}`,
    meta: `${kind}: ${list}`,
    body: `Applies ${list} automatically to every matching pitch across all octaves until cancelled by a natural sign (♮) or a key change.`,
  };
}

export function tipForTimeSignature(ts: TimeSignature): NotationTip {
  const unitName =
    ts.beatUnit === 2
      ? 'half note'
      : ts.beatUnit === 4
        ? 'quarter note'
        : ts.beatUnit === 8
          ? 'eighth note'
          : ts.beatUnit === 16
            ? 'sixteenth note'
            : `1/${String(ts.beatUnit)} note`;
  return {
    title: `Time Signature — ${String(ts.beats)}/${String(ts.beatUnit)}`,
    meta: `${String(ts.beats)} beats per bar`,
    body: `Top number (${String(ts.beats)}): beats per measure. Bottom number (${String(ts.beatUnit)}): a ${unitName} equals one beat.`,
  };
}

export function tipForTempo(bpm: number): NotationTip {
  const cps = (bpm / 240).toFixed(2);
  return {
    title: `Tempo Marking — ♩ = ${String(bpm)} BPM`,
    meta: `${cps} Tartlet cycles/sec`,
    body: `Sets the pulse to ${String(bpm)} quarter-note beats per minute. In Tartlet, 1 whole note = 1 cycle (${cps} cps).`,
  };
}

export function durationLabel(baseDur: Rational, dots: 0 | 1 | 2): string {
  const n = toNumber(baseDur);
  let name = 'note';
  if (n >= 0.99) name = 'Whole';
  else if (n >= 0.49) name = 'Half';
  else if (n >= 0.24) name = 'Quarter';
  else if (n >= 0.12) name = 'Eighth';
  else if (n >= 0.06) name = 'Sixteenth';
  else if (n >= 0.03) name = '32nd';
  else name = '64th';
  if (dots === 1) return `Dotted ${name}`;
  if (dots === 2) return `Double-dotted ${name}`;
  return name;
}

export function tipForNote(note: NoteItem, pitchIndex: number, voiceIndex: number): NotationTip {
  const p = note.pitches[pitchIndex] ?? note.pitches[0];
  const pitchName = p ? formatPitch(p) : 'Note';
  const midi = p ? Math.round(spelledToMidi(p)) : 60;
  const durName = durationLabel(note.baseDuration, note.dots);
  const chordInfo = note.pitches.length > 1 ? `Part of chord [${note.pitches.map(formatPitch).join(', ')}]. ` : '';
  return {
    title: `${pitchName} — ${durName} Note`,
    meta: `MIDI ${String(midi)} · Voice ${String(voiceIndex + 1)}`,
    body: `${chordInfo}Drag to move pitch & time (Shift: lock time, Alt: lock pitch). Click another line on this beat to stack a chord.`,
  };
}

export function tipForPercussionNote(
  note: NoteItem,
  laneLabel: string,
  laneCode: string,
  voiceIndex: number,
): NotationTip {
  const durName = durationLabel(note.baseDuration, note.dots);
  return {
    title: `${laneLabel} — ${durName} Hit`,
    meta: `Drum: ${laneCode} · Voice ${String(voiceIndex + 1)}`,
    body: 'Unpitched percussion notation. Drag vertically to switch drum kit piece or horizontally to move beat.',
  };
}

export function tipForRest(baseDur: Rational, dots: 0 | 1 | 2, wholeMeasure?: boolean): NotationTip {
  if (wholeMeasure) {
    return {
      title: 'Whole-Measure Rest',
      meta: 'Full bar silence',
      body: 'Marks silence for the entire measure. Use the Insert tool to place a note at any beat.',
    };
  }
  const name = durationLabel(baseDur, dots);
  return {
    title: `${name} Rest`,
    meta: `${String(baseDur.n)}/${String(baseDur.d)} whole note`,
    body: `Measured silence lasting one ${name.toLowerCase()} duration. Use the Insert tool to place a note at this beat.`,
  };
}

export function tipForAccidental(acc: Accidental): NotationTip {
  switch (acc) {
    case 1:
      return {
        title: 'Sharp (♯)',
        meta: '+1 semitone',
        body: 'Raises the pitch by one half step (semitone) for the remainder of the measure.',
      };
    case -1:
      return {
        title: 'Flat (♭)',
        meta: '−1 semitone',
        body: 'Lowers the pitch by one half step (semitone) for the remainder of the measure.',
      };
    case 0:
      return {
        title: 'Natural (♮)',
        meta: 'Cancels sharp/flat',
        body: 'Cancels a sharp or flat from the key signature or earlier in the same measure.',
      };
    case 2:
      return {
        title: 'Double Sharp (𝄪)',
        meta: '+2 semitones',
        body: 'Raises the pitch by two semitones (one whole step) for the remainder of the measure.',
      };
    case -2:
      return {
        title: 'Double Flat (𝄫)',
        meta: '−2 semitones',
        body: 'Lowers the pitch by two semitones (one whole step) for the remainder of the measure.',
      };
  }
}

export function tipForArticulation(art: Articulation): NotationTip {
  switch (art) {
    case 'staccato':
      return {
        title: 'Staccato (•)',
        meta: 'Tartlet legato: 0.45',
        body: 'Play the note short and crisply detached from the following note.',
      };
    case 'staccatissimo':
      return {
        title: 'Staccatissimo',
        meta: 'Tartlet legato: 0.25',
        body: 'Play the note extremely short and sharply detached.',
      };
    case 'tenuto':
      return {
        title: 'Tenuto (—)',
        meta: 'Tartlet legato: 0.98',
        body: 'Hold the note for its full written duration with gentle expressive weight.',
      };
    case 'accent':
      return {
        title: 'Accent (>)',
        meta: 'Velocity ×1.25',
        body: 'Emphasize the attack of this note louder than surrounding notes.',
      };
    case 'marcato':
      return {
        title: 'Marcato (^)',
        meta: 'Velocity ×1.35 · legato 0.65',
        body: 'Play with a strong, marked accent and slight separation.',
      };
    case 'fermata':
      return {
        title: 'Fermata (𝄐)',
        meta: 'Hold / pause',
        body: 'Indicates the note should be held longer than its written value at the performer’s discretion.',
      };
  }
}

const DYNAMIC_LABELS = new Map<DynamicMark, { name: string; desc: string }>([
  ['ppp', { name: 'Pianississimo', desc: 'Extremely soft.' }],
  ['pp', { name: 'Pianissimo', desc: 'Very soft.' }],
  ['p', { name: 'Piano', desc: 'Soft.' }],
  ['mp', { name: 'Mezzo-piano', desc: 'Moderately soft.' }],
  ['mf', { name: 'Mezzo-forte', desc: 'Moderately loud.' }],
  ['f', { name: 'Forte', desc: 'Loud.' }],
  ['ff', { name: 'Fortissimo', desc: 'Very loud.' }],
  ['fff', { name: 'Fortississimo', desc: 'Extremely loud.' }],
]);

export function tipForDynamic(dyn: DynamicMark): NotationTip {
  const info = DYNAMIC_LABELS.get(dyn) ?? { name: dyn, desc: 'Dynamic level.' };
  const vel = DYNAMIC_VELOCITY.get(dyn) ?? 0.68;
  return {
    title: `Dynamic — ${dyn} (${info.name})`,
    meta: `Velocity ${vel.toFixed(2)}`,
    body: `${info.desc} Sets the volume for this note and following notes until the next dynamic marking.`,
  };
}

export const STATIC_TIPS = {
  dot: {
    title: 'Augmentation Dot (•)',
    meta: 'Duration ×1.5',
    body: 'Adds half of the note’s value to its duration. For example, a dotted quarter lasts 1.5 beats.',
  },
  tie: {
    title: 'Tie (⌒)',
    meta: 'Merged sustain',
    body: 'Connects two consecutive notes of the same pitch into one continuous held sound without re-attacking, even across barlines.',
  },
  beam: {
    title: 'Beam',
    meta: 'Rhythmic grouping',
    body: 'Connects consecutive eighth or sixteenth notes into beat groups, making rhythms easier to sight-read than individual flags.',
  },
  flag: {
    title: 'Flag',
    meta: 'Subdivision (1/8, 1/16)',
    body: 'Attached to a note stem to halve its duration: one flag = eighth note (1/8), two flags = sixteenth note (1/16).',
  },
  ledger: {
    title: 'Ledger Line',
    meta: 'Extended staff range',
    body: 'A short temporary line extending the 5-line staff for pitches higher or lower than the standard staff lines.',
  },
  crescendo: {
    title: 'Crescendo Hairpin (<)',
    meta: 'Gradually louder',
    body: 'Smoothly increases loudness across the spanned notes by interpolating Tartlet event velocity.',
  },
  decrescendo: {
    title: 'Decrescendo Hairpin (>)',
    meta: 'Gradually softer',
    body: 'Smoothly decreases loudness across the spanned notes by interpolating Tartlet event velocity.',
  },
  lyric: {
    title: 'Vocal Lyric / Syllable',
    meta: 'Wired to Tartlet `syl`',
    body: 'Syllable bound directly to this notehead and forwarded to Tartlet’s vocal/choir phoneme synthesizer.',
  },
} as const satisfies Record<string, NotationTip>;
