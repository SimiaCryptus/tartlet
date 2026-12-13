import { describe, expect, it } from 'vitest';
import { rat, ZERO, ONE, add, eq } from '@tartlet/time';
import { encodeProgram, decodeProgram } from '@tartlet/ir';
import { compile } from '@tartlet/core';
import {
  SCORE_LIBRARY,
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
  ensureVoiceCount,
  freezeEventsToScore,
  getItemOnset,
  getScoreLibraryEntry,
  insertNote,
  lowerPartToScoreNode,
  midiToSpelled,
  moveNoteToTime,
  parseSpelledPitch,
  placeNoteAtTime,
  removePitchFromNote,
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

  it('places notes at exact rational beat onsets with clean rest padding and moves notes across beats and measures', () => {
    const blank = createBlankScore({ measures: 2 });
    // Place a quarter note on beat 3 (onset = 1/2) of bar 1 -> should insert 1/2 rest before and 1/4 rest after!
    const { doc: d1, itemId } = placeNoteAtTime(
      blank,
      { partIndex: 0, staffIndex: 0, measureIndex: 0, voiceIndex: 0 },
      { onset: rat(1, 2), pitches: [parseSpelledPitch('G4')!], baseDuration: rat(1, 4) },
    );
    expect(getItemOnset(d1, itemId)).toEqual(rat(1, 2));
    const items1 = d1.parts[0]!.staves[0]!.measures[0]!.voices[0]!.items;
    expect(items1[0]?.kind).toBe('rest');
    expect(items1[0]?.duration).toEqual(rat(1, 2));
    expect(items1[1]?.id).toBe(itemId);
    expect(items1[2]?.kind).toBe('rest');
    expect(items1[2]?.duration).toEqual(rat(1, 4));

    // Move same note to beat 2 (onset = 1/4) of bar 2 with a new pitch (A4)
    const d2 = moveNoteToTime(d1, itemId, 1, rat(1, 4), [parseSpelledPitch('A4')!]);
    expect(getItemOnset(d2, itemId)).toEqual(rat(1, 4));
    // Old measure 0 should now be restored to a single whole-measure rest
    const oldM = d2.parts[0]!.staves[0]!.measures[0]!.voices[0]!.items;
    expect(oldM.length).toBe(1);
    expect(oldM[0]?.kind).toBe('rest');
    // New measure 1 should have the moved note at onset 1/4 with pitch A4
    const newM = d2.parts[0]!.staves[0]!.measures[1]!.voices[0]!.items;
    const moved = newM.find((x) => x.id === itemId);
    expect(moved?.kind === 'note' && moved.pitches[0]?.letter).toBe('A');
  });

  it('stacks simultaneous chord tones at the same onset and supports independent polyphonic voices', () => {
    const blank = createBlankScore({ measures: 1 });
    // Stack C4 + E4 + G4 at beat 1 (onset 0)
    const r1 = placeNoteAtTime(
      blank,
      { partIndex: 0, staffIndex: 0, measureIndex: 0, voiceIndex: 0 },
      { onset: ZERO, pitches: [parseSpelledPitch('C4')!], baseDuration: rat(1, 2) },
    );
    const r2 = placeNoteAtTime(
      r1.doc,
      { partIndex: 0, staffIndex: 0, measureIndex: 0, voiceIndex: 0 },
      { onset: ZERO, pitches: [parseSpelledPitch('G4')!], baseDuration: rat(1, 2) },
    );
    const r3 = placeNoteAtTime(
      r2.doc,
      { partIndex: 0, staffIndex: 0, measureIndex: 0, voiceIndex: 0 },
      { onset: ZERO, pitches: [parseSpelledPitch('E4')!], baseDuration: rat(1, 2) },
    );
    expect(r3.itemId).toBe(r1.itemId);
    const chord = r3.doc.parts[0]!.staves[0]!.measures[0]!.voices[0]!.items[0];
    expect(chord?.kind).toBe('note');
    if (chord?.kind === 'note') {
      // Sorted low-to-high: C4, E4, G4
      expect(chord.pitches.map((p) => p.letter)).toEqual(['C', 'E', 'G']);
    }

    // Remove the middle pitch (E4) -> leaves [C4, G4]
    const trimmed = removePitchFromNote(r3.doc, r3.itemId, 1);
    const dyad = trimmed.parts[0]!.staves[0]!.measures[0]!.voices[0]!.items[0];
    expect(dyad?.kind === 'note' && dyad.pitches.map((p) => p.letter)).toEqual(['C', 'G']);

    // Add an independent second voice (Voice 2) with a quarter note at beat 2 (onset 1/4) while Voice 1 holds [C4, G4]
    const withV2 = ensureVoiceCount(trimmed, 0, 0, 2);
    const r4 = placeNoteAtTime(
      withV2,
      { partIndex: 0, staffIndex: 0, measureIndex: 0, voiceIndex: 1 },
      { onset: rat(1, 4), pitches: [parseSpelledPitch('B4')!], baseDuration: rat(1, 4) },
    );
    const { node } = lowerPartToScoreNode(r4.doc, r4.doc.parts[0]!);
    // 2 notes from V1 chord at [0, 1/2) + 1 note from V2 at [1/4, 1/2)
    expect(node.events.length).toBe(3);
    expect(node.events.some((e) => eq(e.begin, rat(1, 4)) && e.midi === 71)).toBe(true);
  });

  it('ships a valid, rhythmically exact pre-shipped sheet music library', () => {
    expect(SCORE_LIBRARY.length).toBeGreaterThanOrEqual(8);
    const ids = new Set<string>();
    for (const entry of SCORE_LIBRARY) {
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);
      expect(getScoreLibraryEntry(entry.id)).toBe(entry);

      const doc = entry.create();
      expect(doc.title).toBe(entry.title);
      expect(doc.parts.length).toBe(entry.parts);
      // Schema validation + JSON codec round-trip
      const roundTripped = decodeScore(encodeScore(doc));
      expect(roundTripped.title).toBe(entry.title);

      // Every voice in every measure must sum to the exact rational time signature duration
      for (const part of doc.parts) {
        const { node } = lowerPartToScoreNode(doc, part);
        expect(node.events.length).toBeGreaterThan(0);
        for (const staff of part.staves) {
          let ts = { beats: 4, beatUnit: 4 };
          for (const m of staff.measures) {
            if (m.timeSignature) ts = m.timeSignature;
            const expectedDur = rat(ts.beats, ts.beatUnit);
            for (const voice of m.voices) {
              let sum = ZERO;
              for (const item of voice.items) sum = add(sum, item.duration);
              expect(eq(sum, expectedDur)).toBe(true);
            }
          }
        }
      }
    }
  });
});
