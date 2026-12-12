import { type Rational, mul, rat, toNumber } from '@tartlet/time';
import {
  type Accidental,
  type ClefKind,
  type KeySignature,
  type Measure,
  type NoteItem,
  type Part,
  type PitchLetter,
  type RestItem,
  type ScoreDocument,
  type SpelledPitch,
  type TimeSignature,
  type VoiceItem,
  computeDuration,
} from '@tartlet/score';

function escXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function durationTypeName(base: Rational): string {
  const n = toNumber(base);
  if (n >= 0.99) return 'whole';
  if (n >= 0.49) return 'half';
  if (n >= 0.24) return 'quarter';
  if (n >= 0.12) return 'eighth';
  if (n >= 0.06) return '16th';
  if (n >= 0.03) return '32nd';
  return '64th';
}

function clefToXml(clef: ClefKind): { sign: string; line: number; octaveChange?: number } {
  switch (clef) {
    case 'bass':
      return { sign: 'F', line: 4 };
    case 'alto':
      return { sign: 'C', line: 3 };
    case 'tenor':
      return { sign: 'C', line: 4 };
    case 'percussion':
      return { sign: 'percussion', line: 2 };
    case 'treble-8vb':
      return { sign: 'G', line: 2, octaveChange: -1 };
    default:
      return { sign: 'G', line: 2 };
  }
}

/** Export a ScoreDocument to MusicXML 4.0 (score-partwise). */
export function exportScoreToMusicXml(score: ScoreDocument): string {
  const divisions = 24; // cleanly divides quarters, eighths, 16ths, and triplets
  const divsPerWhole = divisions * 4;
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', '<score-partwise version="4.0">'];

  if (score.title) {
    lines.push(`  <work><work-title>${escXml(score.title)}</work-title></work>`);
  }
  lines.push('  <part-list>');
  for (let i = 0; i < score.parts.length; i++) {
    const p = score.parts[i];
    if (!p) continue;
    lines.push(`    <score-part id="P${String(i + 1)}"><part-name>${escXml(p.name)}</part-name></score-part>`);
  }
  lines.push('  </part-list>');

  for (let pi = 0; pi < score.parts.length; pi++) {
    const part = score.parts[pi];
    if (!part) continue;
    const staff = part.staves[0];
    if (!staff) continue;
    lines.push(`  <part id="P${String(pi + 1)}">`);
    for (let mi = 0; mi < staff.measures.length; mi++) {
      const m = staff.measures[mi];
      if (!m) continue;
      lines.push(`    <measure number="${String(mi + 1)}">`);
      if (mi === 0 || m.timeSignature || m.keySignature || m.clef) {
        lines.push('      <attributes>');
        if (mi === 0) lines.push(`        <divisions>${String(divisions)}</divisions>`);
        if (m.keySignature) {
          lines.push(
            `        <key><fifths>${String(m.keySignature.fifths)}</fifths><mode>${m.keySignature.mode}</mode></key>`,
          );
        }
        if (m.timeSignature) {
          lines.push(
            `        <time><beats>${String(m.timeSignature.beats)}</beats><beat-type>${String(m.timeSignature.beatUnit)}</beat-type></time>`,
          );
        }
        if (mi === 0 || m.clef) {
          const c = clefToXml(m.clef ?? staff.clef);
          lines.push(
            `        <clef><sign>${c.sign}</sign><line>${String(c.line)}</line>${c.octaveChange ? `<clef-octave-change>${String(c.octaveChange)}</clef-octave-change>` : ''}</clef>`,
          );
        }
        lines.push('      </attributes>');
      }
      if (mi === 0) {
        const bpm = Math.round(toNumber(score.defaultTempoBpm));
        lines.push(`      <sound tempo="${String(bpm)}"/>`);
      }

      const voice = m.voices[0];
      if (voice) {
        for (const item of voice.items) {
          const durDivs = Math.max(1, Math.round(toNumber(item.duration) * divsPerWhole));
          const typeName = durationTypeName(item.baseDuration);
          if (item.kind === 'rest') {
            lines.push('      <note>');
            lines.push(item.wholeMeasure ? '        <rest measure="yes"/>' : '        <rest/>');
            lines.push(`        <duration>${String(durDivs)}</duration>`);
            lines.push(`        <type>${typeName}</type>`);
            for (let d = 0; d < item.dots; d++) lines.push('        <dot/>');
            lines.push('      </note>');
          } else {
            for (let k = 0; k < item.pitches.length; k++) {
              const pitch = item.pitches[k];
              if (!pitch) continue;
              lines.push('      <note>');
              if (k > 0) lines.push('        <chord/>');
              lines.push('        <pitch>');
              lines.push(`          <step>${pitch.letter}</step>`);
              if (pitch.accidental !== 0) lines.push(`          <alter>${String(pitch.accidental)}</alter>`);
              lines.push(`          <octave>${String(pitch.octave)}</octave>`);
              lines.push('        </pitch>');
              lines.push(`        <duration>${String(durDivs)}</duration>`);
              lines.push(`        <type>${typeName}</type>`);
              for (let d = 0; d < item.dots; d++) lines.push('        <dot/>');
              if (item.tieStart) lines.push('        <tie type="start"/>');
              if (item.tieEnd) lines.push('        <tie type="stop"/>');
              if (k === 0 && item.lyric) {
                lines.push(`        <lyric number="1"><text>${escXml(item.lyric.text)}</text></lyric>`);
              }
              lines.push('      </note>');
            }
          }
        }
      }
      lines.push('    </measure>');
    }
    lines.push('  </part>');
  }

  lines.push('</score-partwise>');
  return lines.join('\n');
}

function tagText(block: string, tag: string): string | undefined {
  const open = `<${tag}`;
  const start = block.indexOf(open);
  if (start < 0) return undefined;
  const gt = block.indexOf('>', start);
  if (gt < 0) return undefined;
  const close = `</${tag}>`;
  const end = block.indexOf(close, gt + 1);
  if (end < 0) return undefined;
  return block.slice(gt + 1, end).trim();
}

function allBlocks(xml: string, tag: string): string[] {
  const out: string[] = [];
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let pos = 0;
  while (pos < xml.length) {
    const s = xml.indexOf(open, pos);
    if (s < 0) break;
    const nextChar = xml[s + open.length];
    if (nextChar !== '>' && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\n') {
      pos = s + open.length;
      continue;
    }
    const e = xml.indexOf(close, s);
    if (e < 0) break;
    out.push(xml.slice(s, e + close.length));
    pos = e + close.length;
  }
  return out;
}

/** Pure, DOM-free MusicXML (score-partwise) importer into canonical ScoreDocument. */
export function importMusicXmlToScore(xml: string): ScoreDocument {
  const title = tagText(xml, 'work-title') ?? tagText(xml, 'movement-title') ?? 'Imported MusicXML';
  const partNames = new Map<string, string>();
  for (const sp of allBlocks(xml, 'score-part')) {
    const idM = /id="([^"]+)"/.exec(sp);
    const name = tagText(sp, 'part-name') ?? 'Part';
    if (idM?.[1]) partNames.set(idM[1], name);
  }

  let tempoBpm: Rational = rat(120);
  const tempoM = /<sound[^>]*\btempo="([0-9.]+)"/.exec(xml);
  if (tempoM?.[1]) {
    const n = Number(tempoM[1]);
    if (Number.isFinite(n) && n > 0) tempoBpm = rat(Math.round(n));
  }

  const parts: Part[] = [];
  let seq = 1;
  const nid = (p: string): string => `mxml_${p}_${String(seq++)}`;

  for (const partXml of allBlocks(xml, 'part')) {
    const idM = /id="([^"]+)"/.exec(partXml);
    const pid = idM?.[1] ?? `P${String(parts.length + 1)}`;
    const name = partNames.get(pid) ?? `Part ${String(parts.length + 1)}`;

    let divisions = 1;
    let clef: ClefKind = 'treble';
    const measures: Measure[] = [];

    for (const mXml of allBlocks(partXml, 'measure')) {
      const divStr = tagText(mXml, 'divisions');
      if (divStr) {
        const d = Number(divStr);
        if (Number.isInteger(d) && d > 0) divisions = d;
      }

      let timeSignature: TimeSignature | undefined;
      const beatsStr = tagText(mXml, 'beats');
      const beatTypeStr = tagText(mXml, 'beat-type');
      if (beatsStr && beatTypeStr) {
        const b = Number(beatsStr);
        const bt = Number(beatTypeStr);
        if (Number.isInteger(b) && b > 0 && Number.isInteger(bt) && bt > 0) {
          timeSignature = { beats: b, beatUnit: bt };
        }
      }

      let keySignature: KeySignature | undefined;
      const fifthsStr = tagText(mXml, 'fifths');
      if (fifthsStr !== undefined) {
        const f = Number(fifthsStr);
        if (Number.isInteger(f) && f >= -7 && f <= 7) {
          const modeRaw = tagText(mXml, 'mode') ?? 'major';
          keySignature = { fifths: f, mode: modeRaw === 'minor' ? 'minor' : 'major' };
        }
      }

      const signStr = tagText(mXml, 'sign');
      if (signStr === 'F') clef = 'bass';
      else if (signStr === 'C') clef = tagText(mXml, 'line') === '4' ? 'tenor' : 'alto';
      else if (signStr === 'percussion') clef = 'percussion';
      else if (signStr === 'G') clef = 'treble';

      const items: VoiceItem[] = [];
      for (const nXml of allBlocks(mXml, 'note')) {
        const durStr = tagText(nXml, 'duration');
        const durUnits = durStr ? Math.max(1, Number(durStr)) : divisions;
        const duration = rat(durUnits, divisions * 4);
        const dots = (nXml.match(/<dot\s*\/>/g)?.length ?? 0) as 0 | 1 | 2;
        const clampedDots: 0 | 1 | 2 = dots > 2 ? 2 : dots;
        const baseDuration =
          clampedDots === 1 ? mul(duration, rat(2, 3)) : clampedDots === 2 ? mul(duration, rat(4, 7)) : duration;

        if (nXml.includes('<rest')) {
          const rest: RestItem = {
            id: nid('r'),
            kind: 'rest',
            duration,
            baseDuration,
            dots: clampedDots,
            ...(nXml.includes('measure="yes"') ? { wholeMeasure: true } : undefined),
          };
          items.push(rest);
          continue;
        }

        const step = (tagText(nXml, 'step') ?? 'C').toUpperCase() as PitchLetter;
        const alter = Math.max(-2, Math.min(2, Number(tagText(nXml, 'alter') ?? '0'))) as Accidental;
        const octave = Number(tagText(nXml, 'octave') ?? '4');
        const pitch: SpelledPitch = { letter: step, accidental: alter, octave };

        if (nXml.includes('<chord') && items.length > 0) {
          const prev = items[items.length - 1];
          if (prev?.kind === 'note') {
            items[items.length - 1] = { ...prev, pitches: [...prev.pitches, pitch] };
            continue;
          }
        }

        const tieStart = nXml.includes('<tie type="start"');
        const tieEnd = nXml.includes('<tie type="stop"');
        const lyricBlock = allBlocks(nXml, 'lyric')[0];
        const lyricText = lyricBlock ? tagText(lyricBlock, 'text') : undefined;

        const note: NoteItem = {
          id: nid('n'),
          kind: 'note',
          pitches: [pitch],
          duration: computeDuration(baseDuration, clampedDots),
          baseDuration,
          dots: clampedDots,
          ...(tieStart ? { tieStart: true } : undefined),
          ...(tieEnd ? { tieEnd: true } : undefined),
          ...(lyricText ? { lyric: { text: lyricText } } : undefined),
        };
        items.push(note);
      }

      measures.push({
        id: nid('m'),
        ...(timeSignature ? { timeSignature } : undefined),
        ...(keySignature ? { keySignature } : undefined),
        voices: [{ id: nid('v'), items }],
      });
    }

    parts.push({
      id: nid('part'),
      name,
      instrument: { sound: 'triangle' },
      staves: [{ id: nid('staff'), clef, measures }],
    });
  }

  return {
    schemaVersion: 'tartlet-score/1',
    title,
    defaultTempoBpm: tempoBpm,
    parts: parts.length > 0 ? parts : [],
    hairpins: [],
  };
}
