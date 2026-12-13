import { rat, type Rational } from '@tartlet/time';
import { createSampleMelodyScore } from './commands';
import { computeDuration } from './lower';
import { parseSpelledPitch } from './pitch';
import type {
  ClefKind,
  KeySignature,
  Measure,
  NoteItem,
  Part,
  RestItem,
  ScoreDocument,
  SpelledPitch,
  TimeSignature,
  VoiceItem,
} from './types';

export interface ScoreLibraryEntry {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  readonly category: string;
  readonly description: string;
  readonly keyLabel: string;
  readonly meterLabel: string;
  readonly bpm: number;
  readonly parts: number;
  readonly create: () => ScoreDocument;
}

const p = (s: string): SpelledPitch => parseSpelledPitch(s) ?? { letter: 'C', accidental: 0, octave: 4 };
const W = rat(1, 1);
const H = rat(1, 2);
const Q = rat(1, 4);
const E = rat(1, 8);
const S = rat(1, 16);

interface Builder {
  n: (pitches: string | readonly string[], base: Rational, dots?: 0 | 1 | 2, extra?: Partial<NoteItem>) => NoteItem;
  r: (base: Rational, dots?: 0 | 1 | 2) => RestItem;
  part: (
    id: string,
    name: string,
    clef: ClefKind,
    instrument: Part['instrument'],
    ts: TimeSignature,
    ks: KeySignature,
    measures: readonly (readonly VoiceItem[])[],
  ) => Part;
}

function makeBuilder(prefix: string): Builder {
  let seq = 0;
  const nextId = (tag: string): string => `${prefix}_${tag}_${String(++seq)}`;
  return {
    n(pitches, base, dots = 0, extra) {
      const list = typeof pitches === 'string' ? [pitches] : pitches;
      return {
        id: nextId('n'),
        kind: 'note',
        pitches: list.map(p),
        baseDuration: base,
        dots,
        duration: computeDuration(base, dots),
        ...extra,
      };
    },
    r(base, dots = 0) {
      return {
        id: nextId('r'),
        kind: 'rest',
        baseDuration: base,
        dots,
        duration: computeDuration(base, dots),
      };
    },
    part(id, name, clef, instrument, ts, ks, barItems) {
      const measures: Measure[] = barItems.map((items, idx) => {
        const mid = nextId(`m${String(idx + 1)}`);
        const voices = [{ id: nextId('v'), items: [...items] }];
        return idx === 0 ? { id: mid, timeSignature: ts, keySignature: ks, voices } : { id: mid, voices };
      });
      return {
        id,
        name,
        instrument,
        staves: [{ id: nextId('st'), clef, measures }],
      };
    },
  };
}

function createOdeToJoy(): ScoreDocument {
  const b = makeBuilder('ode');
  const ts: TimeSignature = { beats: 4, beatUnit: 4 };
  const ks: KeySignature = { fifths: 0, mode: 'major' };
  const melody = b.part('part_melody', 'Melody', 'treble', { sound: 'triangle', controls: { room: 0.35 } }, ts, ks, [
    [b.n('E4', Q, 0, { dynamic: 'mf' }), b.n('E4', Q), b.n('F4', Q), b.n('G4', Q)],
    [b.n('G4', Q), b.n('F4', Q), b.n('E4', Q), b.n('D4', Q)],
    [b.n('C4', Q), b.n('C4', Q), b.n('D4', Q), b.n('E4', Q)],
    [b.n('E4', Q, 1), b.n('D4', E), b.n('D4', H)],
    [b.n('E4', Q), b.n('E4', Q), b.n('F4', Q), b.n('G4', Q)],
    [b.n('G4', Q), b.n('F4', Q), b.n('E4', Q), b.n('D4', Q)],
    [b.n('C4', Q), b.n('C4', Q), b.n('D4', Q), b.n('E4', Q)],
    [b.n('D4', Q, 1), b.n('C4', E), b.n('C4', H)],
  ]);
  const bass = b.part('part_bass', 'Bass', 'bass', { sound: 'sine', controls: { room: 0.3, gain: 0.55 } }, ts, ks, [
    [b.n('C3', H), b.n('G2', H)],
    [b.n('C3', H), b.n('G2', H)],
    [b.n('C3', H), b.n('G2', H)],
    [b.n('G2', W)],
    [b.n('C3', H), b.n('G2', H)],
    [b.n('C3', H), b.n('G2', H)],
    [b.n('C3', H), b.n('G2', H)],
    [b.n('G2', H), b.n('C3', H)],
  ]);
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Ode to Joy',
    composer: 'L. van Beethoven',
    defaultTempoBpm: rat(112),
    parts: [melody, bass],
    hairpins: [],
  };
}

function createMinuetInG(): ScoreDocument {
  const b = makeBuilder('minuet');
  const ts: TimeSignature = { beats: 3, beatUnit: 4 };
  const ks: KeySignature = { fifths: 1, mode: 'major' };
  const rh = b.part(
    'part_rh',
    'Right Hand',
    'treble',
    { sound: 'triangle', controls: { room: 0.3, release: 0.25 } },
    ts,
    ks,
    [
      [b.n('D5', Q, 0, { dynamic: 'mp' }), b.n('G4', E), b.n('A4', E), b.n('B4', E), b.n('C5', E)],
      [b.n('D5', Q), b.n('G4', Q), b.n('G4', Q)],
      [b.n('E5', Q), b.n('C5', E), b.n('D5', E), b.n('E5', E), b.n('F#5', E)],
      [b.n('G5', Q), b.n('G4', Q), b.n('G4', Q)],
      [b.n('C5', Q), b.n('D5', E), b.n('C5', E), b.n('B4', E), b.n('A4', E)],
      [b.n('B4', Q), b.n('C5', E), b.n('B4', E), b.n('A4', E), b.n('G4', E)],
      [b.n('F#4', Q), b.n('G4', E), b.n('A4', E), b.n('B4', E), b.n('G4', E)],
      [b.n('A4', H, 1)],
    ],
  );
  const lh = b.part('part_lh', 'Left Hand', 'bass', { sound: 'sine', controls: { room: 0.25, gain: 0.5 } }, ts, ks, [
    [b.n(['G2', 'B3'], H), b.n('A3', Q)],
    [b.n('B3', H, 1)],
    [b.n('C3', H, 1)],
    [b.n('B2', H, 1)],
    [b.n('A2', H, 1)],
    [b.n('G2', H, 1)],
    [b.n('D3', H), b.n('B2', Q)],
    [b.n('D3', Q), b.n('D2', Q), b.n('C3', Q)],
  ]);
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Minuet in G Major',
    composer: 'C. Petzold (attr. J. S. Bach)',
    defaultTempoBpm: rat(116),
    parts: [rh, lh],
    hairpins: [],
  };
}

function createCanonInD(): ScoreDocument {
  const b = makeBuilder('canon');
  const ts: TimeSignature = { beats: 4, beatUnit: 4 };
  const ks: KeySignature = { fifths: 2, mode: 'major' };
  const violin = b.part(
    'part_violin',
    'Violin',
    'treble',
    { sound: 'triangle', controls: { room: 0.5, attack: 0.04, release: 0.4 } },
    ts,
    ks,
    [
      [b.n('F#5', H, 0, { dynamic: 'mp' }), b.n('E5', H)],
      [b.n('D5', H), b.n('C#5', H)],
      [b.n('B4', H), b.n('A4', H)],
      [b.n('B4', H), b.n('C#5', H)],
      [b.n('D5', Q), b.n('F#5', Q), b.n('A5', Q), b.n('G5', Q)],
      [b.n('F#5', Q), b.n('D5', Q), b.n('F#5', Q), b.n('E5', Q)],
      [b.n('D5', Q), b.n('B4', Q), b.n('D5', Q), b.n('A4', Q)],
      [b.n('G4', Q), b.n('B4', Q), b.n('A4', Q), b.n('G4', Q)],
    ],
  );
  const bass = b.part(
    'part_basso',
    'Basso Continuo',
    'bass',
    { sound: 'sine', controls: { room: 0.45, gain: 0.55 } },
    ts,
    ks,
    [
      [b.n('D3', H), b.n('A2', H)],
      [b.n('B2', H), b.n('F#2', H)],
      [b.n('G2', H), b.n('D2', H)],
      [b.n('G2', H), b.n('A2', H)],
      [b.n('D3', H), b.n('A2', H)],
      [b.n('B2', H), b.n('F#2', H)],
      [b.n('G2', H), b.n('D2', H)],
      [b.n('G2', H), b.n('A2', H)],
    ],
  );
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Canon in D',
    composer: 'J. Pachelbel',
    defaultTempoBpm: rat(72),
    parts: [violin, bass],
    hairpins: [],
  };
}

function createPreludeInC(): ScoreDocument {
  const b = makeBuilder('prelude');
  const ts: TimeSignature = { beats: 4, beatUnit: 4 };
  const ks: KeySignature = { fifths: 0, mode: 'major' };
  const arpBar = (n1: string, n2: string, n3: string, n4: string, n5: string): VoiceItem[] => [
    b.n(n1, S),
    b.n(n2, S),
    b.n(n3, S),
    b.n(n4, S),
    b.n(n5, S),
    b.n(n3, S),
    b.n(n4, S),
    b.n(n5, S),
    b.n(n1, S),
    b.n(n2, S),
    b.n(n3, S),
    b.n(n4, S),
    b.n(n5, S),
    b.n(n3, S),
    b.n(n4, S),
    b.n(n5, S),
  ];
  const arp = b.part(
    'part_arp',
    'Arpeggio',
    'treble',
    { sound: 'triangle', controls: { room: 0.45, release: 0.4 } },
    ts,
    ks,
    [
      arpBar('C4', 'E4', 'G4', 'C5', 'E5'),
      arpBar('C4', 'D4', 'A4', 'D5', 'F5'),
      arpBar('B3', 'D4', 'G4', 'D5', 'F5'),
      arpBar('C4', 'E4', 'G4', 'C5', 'E5'),
    ],
  );
  const bass = b.part(
    'part_pedal',
    'Bass Pedal',
    'bass',
    { sound: 'sine', controls: { room: 0.4, gain: 0.5 } },
    ts,
    ks,
    [[b.n('C3', W)], [b.n('C3', W)], [b.n('B2', W)], [b.n('C3', W)]],
  );
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Prelude in C Major (BWV 846)',
    composer: 'J. S. Bach',
    defaultTempoBpm: rat(76),
    parts: [arp, bass],
    hairpins: [],
  };
}

function createGreensleeves(): ScoreDocument {
  const b = makeBuilder('green');
  const ts: TimeSignature = { beats: 6, beatUnit: 8 };
  const ks: KeySignature = { fifths: 0, mode: 'minor' };
  const flute = b.part(
    'part_flute',
    'Flute',
    'treble',
    { sound: 'sine', controls: { room: 0.45, attack: 0.03, release: 0.35 } },
    ts,
    ks,
    [
      [b.n('C5', Q, 0, { dynamic: 'mp' }), b.n('D5', E), b.n('E5', E, 1), b.n('F5', S), b.n('E5', E)],
      [b.n('D5', Q), b.n('B4', E), b.n('G4', E, 1), b.n('A4', S), b.n('B4', E)],
      [b.n('C5', Q), b.n('A4', E), b.n('A4', E, 1), b.n('G#4', S), b.n('A4', E)],
      [b.n('B4', Q), b.n('G#4', E), b.n('E4', Q), b.n('A4', E)],
      [b.n('C5', Q), b.n('D5', E), b.n('E5', E, 1), b.n('F5', S), b.n('E5', E)],
      [b.n('D5', Q), b.n('B4', E), b.n('G4', E, 1), b.n('A4', S), b.n('B4', E)],
      [b.n('C5', E, 1), b.n('B4', S), b.n('A4', E), b.n('G#4', E, 1), b.n('F#4', S), b.n('G#4', E)],
      [b.n('A4', Q, 1), b.n('A4', Q, 1)],
    ],
  );
  const lute = b.part(
    'part_lute',
    'Lute Bass',
    'bass',
    { sound: 'triangle', controls: { room: 0.35, gain: 0.5 } },
    ts,
    ks,
    [
      [b.n('A2', Q, 1), b.n('E3', Q, 1)],
      [b.n('G2', Q, 1), b.n('D3', Q, 1)],
      [b.n('F2', Q, 1), b.n('C3', Q, 1)],
      [b.n('E2', Q, 1), b.n('E3', Q, 1)],
      [b.n('A2', Q, 1), b.n('E3', Q, 1)],
      [b.n('G2', Q, 1), b.n('D3', Q, 1)],
      [b.n('F2', Q, 1), b.n('E2', Q, 1)],
      [b.n('A2', Q, 1), b.n('A2', Q, 1)],
    ],
  );
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Greensleeves',
    composer: 'Traditional (16th c.)',
    defaultTempoBpm: rat(84),
    parts: [flute, lute],
    hairpins: [],
  };
}

function createScarboroughFair(): ScoreDocument {
  const b = makeBuilder('scarb');
  const ts: TimeSignature = { beats: 3, beatUnit: 4 };
  const ks: KeySignature = { fifths: -1, mode: 'minor' };
  const melody = b.part(
    'part_voice',
    'Melody',
    'treble',
    { sound: 'triangle', controls: { room: 0.45, release: 0.35 } },
    ts,
    ks,
    [
      [b.n('D4', H, 0, { dynamic: 'mp' }), b.n('D4', Q)],
      [b.n('A4', H), b.n('A4', Q)],
      [b.n('E4', Q, 1), b.n('F4', E), b.n('E4', Q)],
      [b.n('D4', H, 1)],
      [b.r(Q), b.n('A4', Q), b.n('C5', Q)],
      [b.n('D5', H), b.n('C5', Q)],
      [b.n('A4', Q), b.n('B4', Q), b.n('G4', Q)],
      [b.n('A4', H, 1)],
    ],
  );
  const harp = b.part('part_harp', 'Harp Bass', 'bass', { sound: 'sine', controls: { room: 0.4, gain: 0.5 } }, ts, ks, [
    [b.n('D3', H, 1)],
    [b.n('D3', H, 1)],
    [b.n('C3', H, 1)],
    [b.n('D3', H, 1)],
    [b.n('F3', H, 1)],
    [b.n('D3', H, 1)],
    [b.n('G2', H), b.n('C3', Q)],
    [b.n('D3', H, 1)],
  ]);
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Scarborough Fair',
    composer: 'Traditional English',
    defaultTempoBpm: rat(92),
    parts: [melody, harp],
    hairpins: [],
  };
}

function createAutumnJazz(): ScoreDocument {
  const b = makeBuilder('jazz');
  const ts: TimeSignature = { beats: 4, beatUnit: 4 };
  const ks: KeySignature = { fifths: 0, mode: 'major' };
  const keys = b.part(
    'part_keys',
    'Electric Piano',
    'treble',
    { sound: 'triangle', controls: { room: 0.35, release: 0.4, lpf: 2600 } },
    ts,
    ks,
    [
      [b.n(['D4', 'F4', 'A4', 'C5'], Q, 1, { dynamic: 'mp' }), b.n('E5', E), b.n('D5', Q), b.n('C5', Q)],
      [b.n(['B3', 'D4', 'F4', 'A4'], H), b.n('G4', Q), b.n('B4', Q)],
      [b.n(['C4', 'E4', 'G4', 'B4'], Q, 1), b.n('D5', E), b.n('C5', H)],
      [b.n(['A3', 'C4', 'E4', 'G4'], H), b.n(['A3', 'C#4', 'E4', 'G4'], H)],
    ],
  );
  const bass = b.part(
    'part_walk',
    'Walking Bass',
    'bass',
    { sound: 'sine', controls: { gain: 0.65, decay: 0.4 } },
    ts,
    ks,
    [
      [b.n('D2', Q), b.n('F2', Q), b.n('A2', Q), b.n('A#2', Q)],
      [b.n('G2', Q), b.n('B2', Q), b.n('D3', Q), b.n('F2', Q)],
      [b.n('C2', Q), b.n('E2', Q), b.n('G2', Q), b.n('B2', Q)],
      [b.n('A2', Q), b.n('G2', Q), b.n('F2', Q), b.n('E2', Q)],
    ],
  );
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Autumn Walking Jazz (ii–V–I)',
    composer: 'Tartlet',
    defaultTempoBpm: rat(120),
    parts: [keys, bass],
    hairpins: [],
  };
}

function createChoraleInF(): ScoreDocument {
  const b = makeBuilder('chorale');
  const ts: TimeSignature = { beats: 4, beatUnit: 4 };
  const ks: KeySignature = { fifths: -1, mode: 'major' };
  const upper = b.part(
    'part_choir',
    'Soprano & Alto',
    'treble',
    { sound: 'choir', controls: { room: 0.6, attack: 0.08, release: 0.5 } },
    ts,
    ks,
    [
      [b.n(['F4', 'A4'], H, 0, { dynamic: 'mp' }), b.n(['E4', 'G4'], H)],
      [b.n(['F4', 'A4'], H), b.n(['G4', 'Bb4'], H)],
      [b.n(['A4', 'C5'], H, 0, { dynamic: 'mf' }), b.n(['G4', 'Bb4'], H)],
      [b.n(['F4', 'A4'], W, 0, { dynamic: 'mp' })],
    ],
  );
  const lower = b.part(
    'part_low_choir',
    'Tenor & Bass',
    'bass',
    { sound: 'ooh', controls: { room: 0.6, gain: 0.55 } },
    ts,
    ks,
    [
      [b.n(['F2', 'C3'], H), b.n(['C3', 'G3'], H)],
      [b.n(['D3', 'A3'], H), b.n(['Bb2', 'F3'], H)],
      [b.n(['F2', 'C3'], H), b.n(['C3', 'G3'], H)],
      [b.n(['F2', 'C3'], W)],
    ],
  );
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'Chorale in F Major',
    composer: 'Tartlet',
    defaultTempoBpm: rat(72),
    parts: [upper, lower],
    hairpins: [],
  };
}

function createCMajorEtude(): ScoreDocument {
  const b = makeBuilder('etude');
  const ts: TimeSignature = { beats: 4, beatUnit: 4 };
  const ks: KeySignature = { fifths: 0, mode: 'major' };
  const treble = b.part('part_etude', 'Etude', 'treble', { sound: 'triangle', controls: { room: 0.25 } }, ts, ks, [
    [b.n('C4', E), b.n('D4', E), b.n('E4', E), b.n('F4', E), b.n('G4', E), b.n('A4', E), b.n('B4', E), b.n('C5', E)],
    [b.n('C5', E), b.n('B4', E), b.n('A4', E), b.n('G4', E), b.n('F4', E), b.n('E4', E), b.n('D4', E), b.n('C4', E)],
    [b.n('C4', E), b.n('E4', E), b.n('G4', E), b.n('C5', E), b.n('E5', E), b.n('C5', E), b.n('G4', E), b.n('E4', E)],
    [b.n(['C4', 'E4', 'G4'], H), b.n(['C4', 'E4', 'G4', 'C5'], H)],
  ]);
  return {
    schemaVersion: 'tartlet-score/1',
    title: 'C Major Scale & Arpeggio Etude',
    composer: 'Tartlet',
    defaultTempoBpm: rat(108),
    parts: [treble],
    hairpins: [],
  };
}

/** Curated library of pre-shipped sheet music scores ready to load in the Sheet Music Composer. */
export const SCORE_LIBRARY: readonly ScoreLibraryEntry[] = [
  {
    id: 'evening-nocturne',
    title: 'Evening Nocturne in D Minor',
    composer: 'Tartlet',
    category: 'Classical',
    description: 'Two-part D minor nocturne with ties across barlines, dynamics, and hairpins.',
    keyLabel: 'D min',
    meterLabel: '4/4',
    bpm: 96,
    parts: 2,
    create: createSampleMelodyScore,
  },
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy',
    composer: 'L. van Beethoven',
    category: 'Classical',
    description: 'Eight-bar theme from Symphony No. 9 in C major with bass accompaniment.',
    keyLabel: 'C maj',
    meterLabel: '4/4',
    bpm: 112,
    parts: 2,
    create: createOdeToJoy,
  },
  {
    id: 'minuet-in-g',
    title: 'Minuet in G Major',
    composer: 'C. Petzold (attr. J. S. Bach)',
    category: 'Baroque',
    description: 'Graceful 3/4 keyboard minuet in G major from the Anna Magdalena Bach Notebook.',
    keyLabel: 'G maj',
    meterLabel: '3/4',
    bpm: 116,
    parts: 2,
    create: createMinuetInG,
  },
  {
    id: 'canon-in-d',
    title: 'Canon in D',
    composer: 'J. Pachelbel',
    category: 'Baroque',
    description: 'Iconic Baroque ground bass with soaring violin melody in D major.',
    keyLabel: 'D maj',
    meterLabel: '4/4',
    bpm: 72,
    parts: 2,
    create: createCanonInD,
  },
  {
    id: 'prelude-in-c',
    title: 'Prelude in C Major (BWV 846)',
    composer: 'J. S. Bach',
    category: 'Baroque',
    description: 'Flowing 16th-note arpeggio opening from The Well-Tempered Clavier.',
    keyLabel: 'C maj',
    meterLabel: '4/4',
    bpm: 76,
    parts: 2,
    create: createPreludeInC,
  },
  {
    id: 'greensleeves',
    title: 'Greensleeves',
    composer: 'Traditional (16th c.)',
    category: 'Folk & Traditional',
    description: 'Renaissance ballad in compound 6/8 meter for flute and lute bass.',
    keyLabel: 'A min',
    meterLabel: '6/8',
    bpm: 84,
    parts: 2,
    create: createGreensleeves,
  },
  {
    id: 'scarborough-fair',
    title: 'Scarborough Fair',
    composer: 'Traditional English',
    category: 'Folk & Traditional',
    description: 'Modal 3/4 melody with sparse harp accompaniment.',
    keyLabel: 'D min',
    meterLabel: '3/4',
    bpm: 92,
    parts: 2,
    create: createScarboroughFair,
  },
  {
    id: 'autumn-jazz',
    title: 'Autumn Walking Jazz (ii–V–I)',
    composer: 'Tartlet',
    category: 'Jazz & Modern',
    description: 'Seventh-chord comping over a walking quarter-note jazz bassline.',
    keyLabel: 'C maj',
    meterLabel: '4/4',
    bpm: 120,
    parts: 2,
    create: createAutumnJazz,
  },
  {
    id: 'chorale-in-f',
    title: 'Chorale in F Major',
    composer: 'Tartlet',
    category: 'Vocal & Choral',
    description: 'Four-voice vocal chorale showcasing Tartlet choir and ooh synthesis.',
    keyLabel: 'F maj',
    meterLabel: '4/4',
    bpm: 72,
    parts: 2,
    create: createChoraleInF,
  },
  {
    id: 'c-major-etude',
    title: 'C Major Scale & Arpeggio Etude',
    composer: 'Tartlet',
    category: 'Etudes',
    description: 'Crisp eighth-note scale and broken-chord etude, ideal for testing custom instruments.',
    keyLabel: 'C maj',
    meterLabel: '4/4',
    bpm: 108,
    parts: 1,
    create: createCMajorEtude,
  },
];

export function getScoreLibraryEntry(id: string): ScoreLibraryEntry | undefined {
  return SCORE_LIBRARY.find((e) => e.id === id);
}
