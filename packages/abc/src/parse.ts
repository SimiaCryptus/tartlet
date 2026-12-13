import { type Rational, ZERO, add, div, eq, mul, rat } from '@tartlet/time';
import {
  type Accidental,
  type Articulation,
  type ClefKind,
  type DynamicMark,
  type KeyMode,
  type KeySignature,
  type Measure,
  type NoteItem,
  type Part,
  type PitchLetter,
  type RestItem,
  type ScoreDocument,
  type SpelledPitch,
  type TimeSignature,
  type TupletSpec,
  type VoiceItem,
  keySignatureAccidentals,
  measureLength,
} from '@tartlet/score';

export interface AbcDiagnostic {
  readonly id: 'E-ABC-SYNTAX' | 'W-ABC-UNSUPPORTED';
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly line: number;
  readonly col: number;
}

export interface AbcParseResult {
  readonly score: ScoreDocument;
  readonly diagnostics: readonly AbcDiagnostic[];
}

const MAJOR_FIFTHS = new Map<string, number>([
  ['cb', -7],
  ['gb', -6],
  ['db', -5],
  ['ab', -4],
  ['eb', -3],
  ['bb', -2],
  ['f', -1],
  ['c', 0],
  ['g', 1],
  ['d', 2],
  ['a', 3],
  ['e', 4],
  ['b', 5],
  ['f#', 6],
  ['c#', 7],
]);

const MODE_OFFSET = new Map<KeyMode, number>([
  ['major', 0],
  ['minor', -3],
  ['dorian', -2],
  ['phrygian', -4],
  ['lydian', 1],
  ['mixolydian', -1],
  ['locrian', -5],
]);

/** Parse an ABC K: key field (e.g. "Dmin", "G", "Bb", "Am clef=bass"). */
export function parseAbcKey(spec: string): { key: KeySignature; clef?: ClefKind } | null {
  const trimmed = spec.trim();
  if (!trimmed) return null;
  let clef: ClefKind | undefined;
  const clefMatch = /\bclef\s*=\s*(treble-8vb|treble|bass|alto|tenor|percussion)\b/i.exec(trimmed);
  if (clefMatch?.[1]) clef = clefMatch[1].toLowerCase() as ClefKind;
  const keyPart = trimmed.replace(/\bclef\s*=\s*\S+/gi, '').trim();
  if (!keyPart || keyPart.toLowerCase() === 'none') {
    return { key: { fifths: 0, mode: 'major' }, ...(clef ? { clef } : undefined) };
  }
  const m = /^([A-Ga-g])([#b]?)\s*([a-zA-Z]*)$/.exec(keyPart);
  if (!m) return null;
  const tonic = `${(m[1] ?? 'C').toLowerCase()}${m[2] ?? ''}`;
  const modeRaw = (m[3] ?? '').toLowerCase();
  let mode: KeyMode = 'major';
  if (modeRaw === 'm' || modeRaw.startsWith('min') || modeRaw.startsWith('aeo')) mode = 'minor';
  else if (modeRaw.startsWith('dor')) mode = 'dorian';
  else if (modeRaw.startsWith('phr')) mode = 'phrygian';
  else if (modeRaw.startsWith('lyd')) mode = 'lydian';
  else if (modeRaw.startsWith('mix')) mode = 'mixolydian';
  else if (modeRaw.startsWith('loc')) mode = 'locrian';

  const baseFifths = MAJOR_FIFTHS.get(tonic);
  if (baseFifths === undefined) return null;
  const offset = MODE_OFFSET.get(mode) ?? 0;
  let fifths = baseFifths + offset;
  if (fifths > 7) fifths -= 12;
  if (fifths < -7) fifths += 12;
  return { key: { fifths, mode }, ...(clef ? { clef } : undefined) };
}

function parseMeter(spec: string): TimeSignature | null {
  const s = spec.trim();
  if (s === 'C') return { beats: 4, beatUnit: 4 };
  if (s === 'C|') return { beats: 2, beatUnit: 2 };
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (!m) return null;
  const beats = Number(m[1]);
  const beatUnit = Number(m[2]);
  if (!Number.isInteger(beats) || beats < 1 || beats > 32) return null;
  if (!Number.isInteger(beatUnit) || beatUnit < 1 || beatUnit > 32) return null;
  return { beats, beatUnit };
}

function parseFraction(spec: string): Rational | null {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(spec.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const d = Number(m[2]);
  if (!Number.isInteger(n) || !Number.isInteger(d) || n <= 0 || d <= 0) return null;
  return rat(n, d);
}

function parseTempo(spec: string): Rational | null {
  const s = spec.trim();
  const eqIdx = s.indexOf('=');
  if (eqIdx >= 0) {
    const lhs = parseFraction(s.slice(0, eqIdx));
    const bpmVal = Number(s.slice(eqIdx + 1).trim());
    if (!lhs || !Number.isFinite(bpmVal) || bpmVal <= 0) return null;
    // Normalize to quarter-note BPM: Q:1/8=120 -> 60 quarter-BPM
    const quarterFactor = mul(lhs, rat(4));
    return mul(rat(Math.round(bpmVal * 100), 100), quarterFactor);
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? rat(Math.round(n * 100), 100) : null;
}

const DYNAMICS_SET = new Set<string>(['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff']);

interface VoiceBuilder {
  id: string;
  name: string;
  clef: ClefKind;
  sound: string;
  measures: Measure[];
  curVoices: VoiceItem[][];
  curItems: VoiceItem[];
  lastLineNotes: NoteItem[];
  pendingTie: boolean;
}

/** Parse ABC notation text into a canonical ScoreDocument + structured diagnostics. */
export function parseAbc(source: string): AbcParseResult {
  const diagnostics: AbcDiagnostic[] = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');

  let title: string | undefined;
  let composer: string | undefined;
  let meter: TimeSignature = { beats: 4, beatUnit: 4 };
  let unitLen: Rational = rat(1, 8);
  let defaultTempoBpm: Rational = rat(120);
  let key: KeySignature = { fifths: 0, mode: 'major' };
  let defaultClef: ClefKind = 'treble';

  const voiceMap = new Map<string, VoiceBuilder>();
  let activeVoiceId = '1';

  const getVoice = (id: string): VoiceBuilder => {
    let vb = voiceMap.get(id);
    if (!vb) {
      vb = {
        id,
        name: id === '1' ? 'Melody' : `Voice ${id}`,
        clef: defaultClef,
        sound: 'triangle',
        measures: [],
        curVoices: [],
        curItems: [],
        lastLineNotes: [],
        pendingTie: false,
      };
      voiceMap.set(id, vb);
    }
    return vb;
  };

  let itemSeq = 1;
  const nextId = (p: string): string => `abc_${p}_${String(itemSeq++)}`;

  const flushMeasure = (vb: VoiceBuilder): void => {
    if (vb.curItems.length > 0) {
      vb.curVoices.push(vb.curItems);
      vb.curItems = [];
    }
    if (vb.curVoices.length === 0) return;
    const isFirst = vb.measures.length === 0;
    const multiVoice = vb.curVoices.length > 1;
    vb.measures.push({
      id: nextId('m'),
      ...(isFirst ? { timeSignature: meter, keySignature: key } : undefined),
      voices: vb.curVoices.map((items, idx) => ({
        id: nextId('v'),
        ...(multiVoice ? { stemDirection: idx === 0 ? ('up' as const) : ('down' as const) } : undefined),
        items,
      })),
    });
    vb.curVoices = [];
  };

  const applyLyrics = (vb: VoiceBuilder, lyricText: string): void => {
    const tokens: { text: string; melisma?: boolean; skip?: boolean }[] = [];
    // Split lyrics into syllable tokens (hyphens split syllables, _ is melisma, * skips a note)
    const rawWords = lyricText.trim().split(/\s+/).filter(Boolean);
    for (const w of rawWords) {
      if (w === '_') {
        tokens.push({ text: '_', melisma: true });
      } else if (w === '*') {
        tokens.push({ text: '', skip: true });
      } else {
        const parts = w.split('-').filter((p) => p.length > 0);
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i] ?? '';
          tokens.push({ text: i < parts.length - 1 ? `${part}-` : part });
        }
      }
    }
    for (let i = 0; i < tokens.length && i < vb.lastLineNotes.length; i++) {
      const tok = tokens[i];
      const note = vb.lastLineNotes[i];
      if (!tok || !note || tok.skip) continue;
      // Mutate via replacing in the measure/curItems where this note lives
      const lyric = tok.melisma ? { text: '_', melisma: true } : { text: tok.text };
      const replaceIn = (items: VoiceItem[]): boolean => {
        const idx = items.findIndex((x) => x.id === note.id);
        if (idx >= 0) {
          const cur = items[idx];
          if (cur?.kind === 'note') {
            items[idx] = { ...cur, lyric };
            return true;
          }
        }
        return false;
      };
      if (!replaceIn(vb.curItems)) {
        for (const m of vb.measures) {
          for (const v of m.voices) {
            const arr = v.items as VoiceItem[];
            if (replaceIn(arr)) break;
          }
        }
      }
    }
  };

  const parseDurationMultiplier = (line: string, pos: number): { mult: Rational; nextPos: number } => {
    let i = pos;
    let numStr = '';
    while (i < line.length && /[0-9]/.test(line[i] ?? '')) numStr += line[i++] ?? '';
    if (line[i] === '/') {
      let slashCount = 0;
      while (line[i] === '/') {
        slashCount++;
        i++;
      }
      let denStr = '';
      while (i < line.length && /[0-9]/.test(line[i] ?? '')) denStr += line[i++] ?? '';
      const num = numStr.length > 0 ? Number(numStr) : 1;
      const den = denStr.length > 0 ? Number(denStr) : 2 ** slashCount;
      if (num > 0 && den > 0) return { mult: rat(num, den), nextPos: i };
      return { mult: rat(1), nextPos: i };
    }
    if (numStr.length > 0) {
      const num = Number(numStr);
      if (num > 0) return { mult: rat(num), nextPos: i };
    }
    return { mult: rat(1), nextPos: pos };
  };

  const decomposeDuration = (dur: Rational): { baseDuration: Rational; dots: 0 | 1 | 2 } => {
    // Check standard dotted note values: 3/2 * base or 7/4 * base
    const bases: Rational[] = [rat(1), rat(1, 2), rat(1, 4), rat(1, 8), rat(1, 16), rat(1, 32), rat(1, 64)];
    for (const b of bases) {
      if (eq(dur, b)) return { baseDuration: b, dots: 0 };
      if (eq(dur, mul(b, rat(3, 2)))) return { baseDuration: b, dots: 1 };
      if (eq(dur, mul(b, rat(7, 4)))) return { baseDuration: b, dots: 2 };
    }
    return { baseDuration: dur, dots: 0 };
  };

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx] ?? '';
    const commentIdx = rawLine.indexOf('%');
    const line = (commentIdx >= 0 ? rawLine.slice(0, commentIdx) : rawLine).trim();
    if (!line) continue;

    // Header / directive line: X:, T:, C:, M:, L:, Q:, K:, V:, w:
    const hdr = /^([A-Za-z]):(.*)$/.exec(line);
    if (hdr) {
      const field = hdr[1] ?? '';
      const val = (hdr[2] ?? '').trim();
      switch (field) {
        case 'X':
          break;
        case 'T':
          title = val;
          break;
        case 'C':
          composer = val;
          break;
        case 'M': {
          const parsed = parseMeter(val);
          if (parsed) meter = parsed;
          else
            diagnostics.push({
              id: 'E-ABC-SYNTAX',
              severity: 'error',
              message: `Invalid meter M:${val}`,
              line: lineIdx,
              col: 2,
            });
          break;
        }
        case 'L': {
          const parsed = parseFraction(val);
          if (parsed) unitLen = parsed;
          else
            diagnostics.push({
              id: 'E-ABC-SYNTAX',
              severity: 'error',
              message: `Invalid default length L:${val}`,
              line: lineIdx,
              col: 2,
            });
          break;
        }
        case 'Q': {
          const parsed = parseTempo(val);
          if (parsed) defaultTempoBpm = parsed;
          else
            diagnostics.push({
              id: 'E-ABC-SYNTAX',
              severity: 'error',
              message: `Invalid tempo Q:${val}`,
              line: lineIdx,
              col: 2,
            });
          break;
        }
        case 'K': {
          const parsed = parseAbcKey(val);
          if (parsed) {
            key = parsed.key;
            if (parsed.clef) defaultClef = parsed.clef;
          } else {
            diagnostics.push({
              id: 'E-ABC-SYNTAX',
              severity: 'error',
              message: `Invalid key signature K:${val}`,
              line: lineIdx,
              col: 2,
            });
          }
          break;
        }
        case 'V': {
          const idMatch = /^(\S+)/.exec(val);
          activeVoiceId = idMatch?.[1] ?? '1';
          const vb = getVoice(activeVoiceId);
          const nameM = /\bname\s*=\s*"([^"]+)"/i.exec(val);
          if (nameM?.[1]) vb.name = nameM[1];
          const clefM = /\bclef\s*=\s*(treble-8vb|treble|bass|alto|tenor|percussion)\b/i.exec(val);
          if (clefM?.[1]) vb.clef = clefM[1].toLowerCase() as ClefKind;
          const soundM = /\bsound\s*=\s*"?([a-zA-Z0-9_-]+)"?/i.exec(val);
          if (soundM?.[1]) vb.sound = soundM[1];
          break;
        }
        case 'w': {
          const vb = getVoice(activeVoiceId);
          applyLyrics(vb, val);
          break;
        }
        default:
          break;
      }
      continue;
    }

    // Music line
    const vb = getVoice(activeVoiceId);
    vb.lastLineNotes = [];
    let measureAcc = new Map<string, Accidental>();
    const keyAcc = keySignatureAccidentals(key);

    let pendingDynamic: DynamicMark | undefined;
    let pendingArts: Articulation[] = [];
    let tupletRemaining = 0;
    let activeTuplet: TupletSpec | undefined;
    let brokenNext: '>' | '<' | null = null;

    let i = 0;
    while (i < line.length) {
      const ch = line[i] ?? '';
      if (ch === ' ' || ch === '\t') {
        i++;
        continue;
      }
      // Chord symbols "..." (skip gracefully)
      if (ch === '"') {
        const end = line.indexOf('"', i + 1);
        if (end < 0) break;
        i = end + 1;
        continue;
      }
      // Decorations !mf!, !accent!, !fermata!, etc.
      if (ch === '!') {
        const end = line.indexOf('!', i + 1);
        if (end < 0) break;
        const dec = line
          .slice(i + 1, end)
          .trim()
          .toLowerCase();
        if (DYNAMICS_SET.has(dec)) pendingDynamic = dec as DynamicMark;
        else if (dec === 'accent' || dec === '>') pendingArts.push('accent');
        else if (dec === 'tenuto') pendingArts.push('tenuto');
        else if (dec === 'staccato') pendingArts.push('staccato');
        else if (dec === 'fermata') pendingArts.push('fermata');
        else if (dec === 'marcato') pendingArts.push('marcato');
        i = end + 1;
        continue;
      }
      // Staccato dot prefix
      if (ch === '.') {
        pendingArts.push('staccato');
        i++;
        continue;
      }
      // Voice overlay within a measure: `&` starts a simultaneous independent voice on the same staff
      if (ch === '&') {
        if (vb.curItems.length > 0) {
          vb.curVoices.push(vb.curItems);
          vb.curItems = [];
        }
        measureAcc = new Map();
        pendingDynamic = undefined;
        pendingArts = [];
        vb.pendingTie = false;
        i++;
        continue;
      }
      // Barlines
      if (ch === '|' || (ch === ':' && line[i + 1] === '|')) {
        flushMeasure(vb);
        measureAcc = new Map();
        while (i < line.length && (line[i] === '|' || line[i] === ':' || line[i] === ']')) i++;
        continue;
      }
      // Slurs (ignore parens unless tuplet `(3`)
      if (ch === '(') {
        if (i + 1 < line.length && /[2-9]/.test(line[i + 1] ?? '')) {
          const n = Number(line[i + 1]);
          const normal = n === 3 || n === 6 ? 2 : n === 2 ? 3 : 4;
          tupletRemaining = n;
          activeTuplet = { actual: n, normal, groupId: nextId('tup') };
          i += 2;
          continue;
        }
        i++;
        continue;
      }
      if (ch === ')') {
        i++;
        continue;
      }
      // Broken rhythm
      if (ch === '>' || ch === '<') {
        const prev = vb.curItems[vb.curItems.length - 1];
        if (prev) {
          const factor = ch === '>' ? rat(3, 2) : rat(1, 2);
          const newDur = mul(prev.duration, factor);
          const { baseDuration, dots } = decomposeDuration(newDur);
          vb.curItems[vb.curItems.length - 1] = { ...prev, duration: newDur, baseDuration, dots };
          brokenNext = ch;
        }
        i++;
        continue;
      }
      // Rests: z, x, Z
      if (ch === 'z' || ch === 'x' || ch === 'Z') {
        const isWhole = ch === 'Z';
        i++;
        const { mult, nextPos } = parseDurationMultiplier(line, i);
        i = nextPos;
        let dur = isWhole ? mul(measureLength(meter), mult) : mul(unitLen, mult);
        if (brokenNext) {
          dur = mul(dur, brokenNext === '>' ? rat(1, 2) : rat(3, 2));
          brokenNext = null;
        }
        let tuplet: TupletSpec | undefined;
        if (tupletRemaining > 0 && activeTuplet) {
          tuplet = activeTuplet;
          dur = mul(dur, rat(activeTuplet.normal, activeTuplet.actual));
          tupletRemaining--;
          if (tupletRemaining === 0) activeTuplet = undefined;
        }
        const { baseDuration, dots } = decomposeDuration(dur);
        const rest: RestItem = {
          id: nextId('r'),
          kind: 'rest',
          duration: dur,
          baseDuration,
          dots,
          ...(tuplet ? { tuplet } : undefined),
          ...(isWhole ? { wholeMeasure: true } : undefined),
        };
        vb.curItems.push(rest);
        continue;
      }

      // Single note or chord [...]
      const parseSinglePitch = (): SpelledPitch | null => {
        let explicitAcc: Accidental | undefined;
        if (line[i] === '^') {
          if (line[i + 1] === '^') {
            explicitAcc = 2;
            i += 2;
          } else {
            explicitAcc = 1;
            i += 1;
          }
        } else if (line[i] === '_') {
          if (line[i + 1] === '_') {
            explicitAcc = -2;
            i += 2;
          } else {
            explicitAcc = -1;
            i += 1;
          }
        } else if (line[i] === '=') {
          explicitAcc = 0;
          i += 1;
        }
        const noteCh = line[i] ?? '';
        if (!/[A-Ga-g]/.test(noteCh)) return null;
        i++;
        const isLower = noteCh >= 'a' && noteCh <= 'g';
        const letter = noteCh.toUpperCase() as PitchLetter;
        let octave = isLower ? 5 : 4;
        while (i < line.length && (line[i] === ',' || line[i] === "'")) {
          if (line[i] === ',') octave--;
          else octave++;
          i++;
        }
        const accKey = `${letter}${String(octave)}`;
        let accidental: Accidental;
        if (explicitAcc !== undefined) {
          accidental = explicitAcc;
          measureAcc.set(accKey, explicitAcc);
        } else {
          accidental = measureAcc.get(accKey) ?? keyAcc.get(letter) ?? 0;
        }
        return {
          letter,
          accidental,
          octave,
          ...(explicitAcc !== undefined ? { showAccidental: true } : undefined),
        };
      };

      if (ch === '[' || ch === '^' || ch === '_' || ch === '=' || /[A-Ga-g]/.test(ch)) {
        const pitches: SpelledPitch[] = [];
        if (ch === '[') {
          i++;
          while (i < line.length && line[i] !== ']') {
            if (line[i] === ' ') {
              i++;
              continue;
            }
            const sp = parseSinglePitch();
            if (sp) pitches.push(sp);
            else i++;
          }
          if (line[i] === ']') i++;
        } else {
          const sp = parseSinglePitch();
          if (sp) pitches.push(sp);
        }

        if (pitches.length === 0) {
          diagnostics.push({
            id: 'E-ABC-SYNTAX',
            severity: 'error',
            message: `Unexpected token '${ch}' in ABC music line.`,
            line: lineIdx,
            col: i,
          });
          i++;
          continue;
        }

        const { mult, nextPos } = parseDurationMultiplier(line, i);
        i = nextPos;
        let dur = mul(unitLen, mult);
        if (brokenNext) {
          dur = mul(dur, brokenNext === '>' ? rat(1, 2) : rat(3, 2));
          brokenNext = null;
        }
        let tuplet: TupletSpec | undefined;
        if (tupletRemaining > 0 && activeTuplet) {
          tuplet = activeTuplet;
          dur = mul(dur, rat(activeTuplet.normal, activeTuplet.actual));
          tupletRemaining--;
          if (tupletRemaining === 0) activeTuplet = undefined;
        }

        let tieStart = false;
        if (line[i] === '-') {
          tieStart = true;
          i++;
        }
        const tieEnd = vb.pendingTie;
        vb.pendingTie = tieStart;

        const { baseDuration, dots } = decomposeDuration(dur);
        const note: NoteItem = {
          id: nextId('n'),
          kind: 'note',
          pitches,
          duration: dur,
          baseDuration,
          dots,
          ...(tuplet ? { tuplet } : undefined),
          ...(tieStart ? { tieStart: true } : undefined),
          ...(tieEnd ? { tieEnd: true } : undefined),
          ...(pendingArts.length > 0 ? { articulations: pendingArts } : undefined),
          ...(pendingDynamic ? { dynamic: pendingDynamic } : undefined),
        };
        pendingArts = [];
        pendingDynamic = undefined;

        vb.curItems.push(note);
        vb.lastLineNotes.push(note);
        continue;
      }

      // Skip unrecognized single characters cleanly
      i++;
    }

    flushMeasure(vb);
  }

  // Build parts from voices
  const parts: Part[] = [];
  if (voiceMap.size === 0) {
    const len = measureLength(meter);
    parts.push({
      id: 'part_1',
      name: 'Melody',
      instrument: { sound: 'triangle' },
      staves: [
        {
          id: 'staff_1',
          clef: defaultClef,
          measures: [
            {
              id: 'm_1',
              timeSignature: meter,
              keySignature: key,
              voices: [
                {
                  id: 'v_1',
                  items: [{ id: 'r_1', kind: 'rest', duration: len, baseDuration: len, dots: 0, wholeMeasure: true }],
                },
              ],
            },
          ],
        },
      ],
    });
  } else {
    let idx = 1;
    for (const vb of voiceMap.values()) {
      flushMeasure(vb);
      if (vb.measures.length === 0) {
        const len = measureLength(meter);
        vb.measures.push({
          id: nextId('m'),
          timeSignature: meter,
          keySignature: key,
          voices: [
            {
              id: nextId('v'),
              items: [{ id: nextId('r'), kind: 'rest', duration: len, baseDuration: len, dots: 0, wholeMeasure: true }],
            },
          ],
        });
      }
      parts.push({
        id: `part_${String(idx++)}`,
        name: vb.name,
        instrument: { sound: vb.sound },
        staves: [{ id: `staff_${vb.id}`, clef: vb.clef, measures: vb.measures }],
      });
    }
  }

  return {
    score: {
      schemaVersion: 'tartlet-score/1',
      ...(title ? { title } : undefined),
      ...(composer ? { composer } : undefined),
      defaultTempoBpm,
      parts,
      hairpins: [],
    },
    diagnostics,
  };
}

export { ZERO, add, div };
