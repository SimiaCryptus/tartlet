import { type Rational, div, eq, rat, toNumber } from '@tartlet/time';
import {
  type Accidental,
  type KeySignature,
  type NoteItem,
  type ScoreDocument,
  type SpelledPitch,
  keySignatureAccidentals,
} from '@tartlet/score';

const FIFTHS_MAJOR: readonly string[] = [
  'Cb',
  'Gb',
  'Db',
  'Ab',
  'Eb',
  'Bb',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
];

const FIFTHS_MINOR: readonly string[] = [
  'Abm',
  'Ebm',
  'Bbm',
  'Fm',
  'Cm',
  'Gm',
  'Dm',
  'Am',
  'Em',
  'Bm',
  'F#m',
  'C#m',
  'G#m',
  'D#m',
  'A#m',
];

function formatKey(key: KeySignature): string {
  const idx = Math.max(0, Math.min(14, Math.trunc(key.fifths) + 7));
  if (key.mode === 'minor') return FIFTHS_MINOR[idx] ?? 'Am';
  const maj = FIFTHS_MAJOR[idx] ?? 'C';
  return key.mode === 'major' ? maj : `${maj}${key.mode.slice(0, 3)}`;
}

function formatDurationRatio(dur: Rational, unitLen: Rational): string {
  const r = div(dur, unitLen);
  const n = Number(r.n);
  const d = Number(r.d);
  if (n === 1 && d === 1) return '';
  if (d === 1) return String(n);
  if (n === 1 && d === 2) return '/';
  if (n === 1) return `/${String(d)}`;
  return `${String(n)}/${String(d)}`;
}

function formatAbcPitch(
  p: SpelledPitch,
  keyAcc: ReadonlyMap<string, Accidental>,
  measureAcc: Map<string, Accidental>,
): string {
  const accKey = `${p.letter}${String(p.octave)}`;
  const active = measureAcc.get(accKey) ?? keyAcc.get(p.letter) ?? 0;
  let accPrefix = '';
  if (p.accidental !== active || p.showAccidental) {
    if (p.accidental === 2) accPrefix = '^^';
    else if (p.accidental === 1) accPrefix = '^';
    else if (p.accidental === -1) accPrefix = '_';
    else if (p.accidental === -2) accPrefix = '__';
    else accPrefix = '=';
    measureAcc.set(accKey, p.accidental);
  }
  let body: string;
  if (p.octave >= 5) {
    body = p.letter.toLowerCase() + "'".repeat(p.octave - 5);
  } else {
    body = p.letter.toUpperCase() + ','.repeat(Math.max(0, 4 - p.octave));
  }
  return `${accPrefix}${body}`;
}

/** Print a canonical ScoreDocument into clean, readable ABC notation. */
export function printAbc(doc: ScoreDocument): string {
  const lines: string[] = [];
  lines.push('X:1');
  if (doc.title) lines.push(`T:${doc.title}`);
  if (doc.composer) lines.push(`C:${doc.composer}`);

  const firstMeasure = doc.parts[0]?.staves[0]?.measures[0];
  const ts = firstMeasure?.timeSignature ?? { beats: 4, beatUnit: 4 };
  const ks = firstMeasure?.keySignature ?? { fifths: 0, mode: 'major' };
  const unitLen = rat(1, 8);

  lines.push(`M:${String(ts.beats)}/${String(ts.beatUnit)}`);
  lines.push('L:1/8');
  lines.push(`Q:1/4=${String(Math.round(toNumber(doc.defaultTempoBpm)))}`);
  lines.push(`K:${formatKey(ks)}`);

  const keyAcc = keySignatureAccidentals(ks);
  const multiPart = doc.parts.length > 1;

  for (let pi = 0; pi < doc.parts.length; pi++) {
    const part = doc.parts[pi];
    if (!part) continue;
    const staff = part.staves[0];
    if (!staff) continue;
    if (multiPart || staff.clef !== 'treble') {
      lines.push(`V:${String(pi + 1)} name="${part.name}" clef=${staff.clef} sound=${part.instrument.sound}`);
    }

    const barStrings: string[] = [];
    const lyricTokens: string[] = [];
    let hasLyrics = false;

    for (const m of staff.measures) {
      if (m.voices.length === 0) {
        barStrings.push('Z');
        continue;
      }
      const voiceStrings: string[] = [];
      for (let vi = 0; vi < m.voices.length; vi++) {
        const voice = m.voices[vi];
        if (!voice) continue;
        // Skip extra voices that contain only a whole-measure rest
        if (
          vi > 0 &&
          voice.items.length === 1 &&
          voice.items[0]?.kind === 'rest' &&
          voice.items[0].wholeMeasure === true
        ) {
          continue;
        }
        const measureAcc = new Map<string, Accidental>();
        const tokens: string[] = [];
        for (const item of voice.items) {
          if (item.kind === 'rest') {
            if (item.wholeMeasure) tokens.push('Z');
            else tokens.push(`z${formatDurationRatio(item.duration, unitLen)}`);
          } else {
            const note: NoteItem = item;
            let prefix = '';
            if (note.dynamic) prefix += `!${note.dynamic}!`;
            if (note.articulations) {
              for (const a of note.articulations) {
                if (a === 'staccato') prefix += '.';
                else prefix += `!${a}!`;
              }
            }
            const pitchText =
              note.pitches.length === 1 && note.pitches[0]
                ? formatAbcPitch(note.pitches[0], keyAcc, measureAcc)
                : `[${note.pitches.map((p) => formatAbcPitch(p, keyAcc, measureAcc)).join('')}]`;
            const durText = formatDurationRatio(note.duration, unitLen);
            const tieText = note.tieStart ? '-' : '';
            tokens.push(`${prefix}${pitchText}${durText}${tieText}`);

            if (vi === 0) {
              if (note.lyric) {
                hasLyrics = true;
                lyricTokens.push(note.lyric.melisma ? '_' : note.lyric.text);
              } else {
                lyricTokens.push('*');
              }
            }
          }
        }
        if (tokens.length > 0) voiceStrings.push(tokens.join(' '));
      }
      barStrings.push(voiceStrings.length > 0 ? voiceStrings.join(' & ') : 'Z');
    }

    // Wrap 4 bars per line for readability
    for (let i = 0; i < barStrings.length; i += 4) {
      const slice = barStrings.slice(i, i + 4);
      lines.push(`| ${slice.join(' | ')} |`);
    }
    if (hasLyrics) {
      lines.push(`w: ${lyricTokens.join(' ')}`);
    }
  }

  return lines.join('\n');
}

export { eq };
