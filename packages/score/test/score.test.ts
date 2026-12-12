import { describe, expect, it } from 'vitest';
import { rat, ZERO, ONE, eq } from '@tartlet/time';
import { encodeProgram, decodeProgram } from '@tartlet/ir';
import { compile } from '@tartlet/core';
import {
  ScoreHistory,
  addMeasure,
  addPart,
  clefStaffPosition,
  computeDuration,
  createBlankScore,
  createSampleMelodyScore,
  decodeScore,
  deleteItem,
  encodeScore,
  freezeEventsToScore,
  insertNote,
  lowerPartToScoreNode,
  midiToSpelled,
  parseSpelledPitch,
  respellPitch,
  scoreToProgram,
  setLyric,
  shiftNotePitch,
  spelledToMidi,
  staffPositionToPitch,
  toggleArticulation,
  toggleDot,
  toggleTie,
} from '../src';

describe('@tartlet/score pitch theory', () => {
  it('converts spelled pitches to MIDI and back respecting key signature', () => {
    const fSharp = parseSpelledPitch('F#4')!;
    const gFlat = parseSpelledPitch('Gb4')!;
    expect(spelledToMidi(fSharp)).toBe(66);
    expect(spelledToMidi(gFlat)).toBe(66);
    expect(midiToSpelled(66, { fifths: 1, mode: 'major' })).toEqual({ letter: 'F', accidental: 1, octave: 4 });
    expect(midiToSpelled(66, { fifths: -5, mode: 'major' })).toEqual({ letter: 'G', accidental: -1, octave: 4 });
    expect(respellPitch(fSharp)).toEqual({ letter: 'G', accidental: -1, octave: 4 });
  });

  it('round-trips clef staff positions accurately', () => {
    const e4 = parseSpelledPitch('E4')!;
    expect(clefStaffPosition(e4, 'treble')).toBe(0);
    expect(staffPositionToPitch(0, 'treble')).toEqual(e4);
    const g2 = parseSpelledPitch('G2')!;
    expect(clefStaffPosition(g2, 'bass')).toBe(0);
    expect(staffPositionToPitch(0, 'bass')).toEqual(g2);
  });
});

describe('@tartlet/score lowering & core compilation', () => {
  it('merges tied notes across barlines into a single continuous event', () => {
    const score = createSampleMelodyScore();
    const lead = score.parts[0]!;
    const { node, diagnostics } = lowerPartToScoreNode(score, lead);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    // n4 (beat 3-4 of m1) is tied to n5 (beat 0-1 of m2): merged into [3/4, 5/4)
    const tied = node.events.find((e) => eq(e.begin, rat(3, 4)));
    expect(tied).toBeDefined();
    expect(tied?.end).toEqual(rat(5, 4));
    expect(tied?.midi).toBe(67); // G4
  });

  it('compiles ScoreDocument -> Program IR -> CompiledProgram and obeys span-splitting', () => {
    const score = createSampleMelodyScore();
    const { program } = scoreToProgram(score);
    // Round-trip through untrusted IR codec
    const decoded = decodeProgram(encodeProgram(program));
    expect(decoded.irVersion).toBe('tartlet/2');
    const compiled = compile(decoded);
    const full = compiled.query({ begin: ZERO, end: rat(4) }, { provenance: true });
    expect(full.events.length).toBeGreaterThan(10);

    // Span splitting law: [0, 2) + [2, 4) matches [0, 4) onsets
    const left = compiled.query({ begin: ZERO, end: rat(2) }, { provenance: false });
    const right = compiled.query({ begin: rat(2), end: rat(4) }, { provenance: false });
    const onsets = (evs: typeof full.events) =>
      evs
        .filter((e) => e.whole && eq(e.part.begin, e.whole.begin))
        .map((e) => ({ b: e.whole!.begin, e: e.whole!.end, n: e.value.note }))
        .sort((a, b) => Number(a.b.n) * Number(b.b.d) - Number(b.b.n) * Number(a.b.d));
    expect(onsets([...left.events, ...right.events])).toEqual(onsets(full.events));
  });

  it('computes exact rational tuplets and dotted durations', () => {
    expect(computeDuration(rat(1, 4), 1)).toEqual(rat(3, 8));
    expect(computeDuration(rat(1, 8), 0, { actual: 3, normal: 2, groupId: 't1' })).toEqual(rat(1, 12));
  });
});

describe('@tartlet/score commands, undo/redo, codec & freeze', () => {
  it('supports immutable editing commands and undo/redo inverse', () => {
    const initial = createBlankScore({ measures: 2 });
    const history = new ScoreHistory(initial);
    const { doc: d1, itemId } = insertNote(
      history.doc,
      { partIndex: 0, staffIndex: 0, measureIndex: 0, voiceIndex: 0, itemIndex: 0 },
      { pitches: [parseSpelledPitch('C4')!], baseDuration: rat(1, 4), replaceAt: true },
    );
    history.commit(d1);
    history.commit(shiftNotePitch(history.doc, itemId, 2, 'diatonic')); // E4
    history.commit(toggleDot(history.doc, itemId));
    history.commit(toggleArticulation(history.doc, itemId, 'staccato'));
    history.commit(setLyric(history.doc, itemId, { text: 'la', phoneme: 'la' }));
    history.commit(toggleTie(history.doc, itemId));
    history.commit(addMeasure(history.doc));
    history.commit(addPart(history.doc, { name: 'Bass', sound: 'sawtooth', clef: 'bass' }));
    history.commit(deleteItem(history.doc, itemId, true));

    while (history.canUndo) history.undo();
    expect(encodeScore(history.doc)).toBe(encodeScore(initial));
  });

  it('round-trips ScoreDocument JSON and rejects prototype pollution', () => {
    const score = createSampleMelodyScore();
    const decoded = decodeScore(encodeScore(score));
    expect(decoded.title).toBe(score.title);
    expect(decoded.parts.length).toBe(2);
    expect(() =>
      decodeScore(
        '{"schemaVersion":"tartlet-score/1","__proto__":{"polluted":true},"defaultTempoBpm":[120,1],"parts":[]}',
      ),
    ).toThrow(/forbidden/);
  });

  it('freezes queried events into an editable ScoreDocument', () => {
    const frozen = freezeEventsToScore(
      [
        { whole: { begin: ZERO, end: rat(1, 4) }, value: { note: { kind: 'midi', value: 60 }, s: 'triangle' } },
        { whole: { begin: rat(1, 4), end: rat(1, 2) }, value: { note: { kind: 'midi', value: 64 }, s: 'triangle' } },
        { whole: { begin: rat(1, 2), end: ONE }, value: { note: { kind: 'midi', value: 67 }, s: 'triangle' } },
      ],
      { measures: 1, title: 'Frozen' },
    );
    const items = frozen.parts[0]!.staves[0]!.measures[0]!.voices[0]!.items;
    expect(items.length).toBe(3);
    expect(items[0]?.kind).toBe('note');
  });
});
