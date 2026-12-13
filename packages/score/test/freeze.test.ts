import { describe, expect, it } from 'vitest';
import { ZERO, eq, rat } from '@tartlet/time';
import {
  encodeScore,
  formatPitch,
  freezeEventsToScore,
  freezeEventsToScoreWithReport,
  lowerPartToScoreNode,
  type FreezeEventInput,
  type NoteItem,
} from '../src';

function makeEvent(
  begin: ReturnType<typeof rat>,
  end: ReturnType<typeof rat>,
  note: number,
  s = 'triangle',
): FreezeEventInput {
  return {
    whole: { begin, end },
    value: { note, s },
  };
}

describe('freezeEventsToScoreWithReport & freezeEventsToScore', () => {
  it('splits notes crossing barlines into tied segments and lowers back cleanly', () => {
    const events: FreezeEventInput[] = [
      // Note starting at 3/4 with duration 1/2 -> [3/4, 5/4) across measure 1 -> 2
      makeEvent(rat(3, 4), rat(5, 4), 67),
    ];

    const { score, report } = freezeEventsToScoreWithReport(events, {
      measures: 2,
      quantizeDiv: 16,
    });

    expect(report.totalNotes).toBe(1);
    expect(report.snappedCount).toBe(0);
    expect(report.tiedCount).toBe(1);
    expect(report.maxDriftCycles).toBe(0);

    const staff = score.parts[0]!.staves[0]!;
    expect(staff.measures).toHaveLength(2);

    const m1Items = staff.measures[0]!.voices[0]!.items;
    expect(m1Items).toHaveLength(2);
    expect(m1Items[0]!.kind).toBe('rest');
    expect(m1Items[0]!.duration).toEqual(rat(3, 4));
    const m1Note = m1Items[1] as NoteItem;
    expect(m1Note.kind).toBe('note');
    expect(m1Note.duration).toEqual(rat(1, 4));
    expect(m1Note.tieStart).toBe(true);
    expect(m1Note.tieEnd).toBeUndefined();

    const m2Items = staff.measures[1]!.voices[0]!.items;
    expect(m2Items).toHaveLength(2);
    const m2Note = m2Items[0] as NoteItem;
    expect(m2Note.kind).toBe('note');
    expect(m2Note.duration).toEqual(rat(1, 4));
    expect(m2Note.tieEnd).toBe(true);
    expect(m2Note.tieStart).toBeUndefined();
    expect(m2Items[1]!.kind).toBe('rest');
    expect(m2Items[1]!.duration).toEqual(rat(3, 4));

    // Lowering the frozen score merges the tied segments back into a single [3/4, 5/4) event.
    const lowered = lowerPartToScoreNode(score, score.parts[0]!);
    expect(lowered.diagnostics).toEqual([]);
    expect(lowered.node.events).toHaveLength(1);
    expect(lowered.node.events[0]!.begin).toEqual(rat(3, 4));
    expect(lowered.node.events[0]!.end).toEqual(rat(5, 4));
    expect(lowered.node.events[0]!.midi).toBe(67);
  });

  it('sets both tieEnd and tieStart on middle measures for multi-bar sustained notes', () => {
    const events: FreezeEventInput[] = [
      // Spans [3/4, 9/4): m1 [3/4, 1), m2 [1, 2), m3 [2, 9/4)
      makeEvent(rat(3, 4), rat(9, 4), 60),
    ];

    const { score, report } = freezeEventsToScoreWithReport(events, { measures: 3 });
    expect(report.tiedCount).toBe(2);

    const measures = score.parts[0]!.staves[0]!.measures;
    const n1 = measures[0]!.voices[0]!.items[1] as NoteItem;
    const n2 = measures[1]!.voices[0]!.items[0] as NoteItem;
    const n3 = measures[2]!.voices[0]!.items[0] as NoteItem;

    expect(n1.tieStart).toBe(true);
    expect(n1.tieEnd).toBeUndefined();
    expect(n2.tieEnd).toBe(true);
    expect(n2.tieStart).toBe(true);
    expect(n2.duration).toEqual(rat(1));
    expect(n3.tieEnd).toBe(true);
    expect(n3.tieStart).toBeUndefined();
    expect(n3.duration).toEqual(rat(1, 4));

    const lowered = lowerPartToScoreNode(score, score.parts[0]!);
    expect(lowered.node.events).toHaveLength(1);
    expect(lowered.node.events[0]!.begin).toEqual(rat(3, 4));
    expect(lowered.node.events[0]!.end).toEqual(rat(9, 4));
  });

  it('applies key-signature enharmonic spelling (flats for negative fifths, sharps for non-negative)', () => {
    const events: FreezeEventInput[] = [
      makeEvent(ZERO, rat(1, 4), 70), // Bb4 / A#4
      makeEvent(rat(1, 4), rat(1, 2), 66), // F#4 / Gb4
    ];

    const flatRes = freezeEventsToScoreWithReport(events, {
      measures: 1,
      keySignature: { fifths: -1, mode: 'major' }, // F major
    });
    const flatItems = flatRes.score.parts[0]!.staves[0]!.measures[0]!.voices[0]!.items;
    expect(formatPitch((flatItems[0] as NoteItem).pitches[0]!)).toBe('Bb4');
    expect(formatPitch((flatItems[1] as NoteItem).pitches[0]!)).toBe('Gb4');

    const sharpRes = freezeEventsToScoreWithReport(events, {
      measures: 1,
      keySignature: { fifths: 2, mode: 'major' }, // D major
    });
    const sharpItems = sharpRes.score.parts[0]!.staves[0]!.measures[0]!.voices[0]!.items;
    expect(formatPitch((sharpItems[0] as NoteItem).pitches[0]!)).toBe('A#4');
    expect(formatPitch((sharpItems[1] as NoteItem).pitches[0]!)).toBe('F#4');
  });

  it('applies startCycle offset so freezing [4, 8) maps cleanly into measures 1-4', () => {
    const events: FreezeEventInput[] = [
      makeEvent(rat(3), rat(7, 2), 55), // before window -> ignored
      makeEvent(rat(4), rat(9, 2), 60), // m1 [0, 1/2)
      makeEvent(rat(5, 1), rat(11, 2), 62), // m2 [0, 1/2)
      makeEvent(rat(7, 1), rat(15, 2), 64), // m4 [0, 1/2)
      makeEvent(rat(8), rat(17, 2), 67), // at/after window -> ignored
    ];

    const { score, report } = freezeEventsToScoreWithReport(events, {
      startCycle: rat(4),
      measures: 4,
      bpm: 108,
    });

    expect(report.totalNotes).toBe(3);
    expect(score.defaultTempoBpm).toEqual(rat(108));

    const measures = score.parts[0]!.staves[0]!.measures;
    expect(measures).toHaveLength(4);
    expect(formatPitch((measures[0]!.voices[0]!.items[0] as NoteItem).pitches[0]!)).toBe('C4');
    expect(formatPitch((measures[1]!.voices[0]!.items[0] as NoteItem).pitches[0]!)).toBe('D4');
    // Measure 3 has no notes -> whole measure rest
    expect(measures[2]!.voices[0]!.items[0]!.kind).toBe('rest');
    expect(formatPitch((measures[3]!.voices[0]!.items[0] as NoteItem).pitches[0]!)).toBe('E4');
  });

  it('tracks quantization drift accurately across triplet (1/12) and sixteenth (1/16) grids', () => {
    const tripletEvents: FreezeEventInput[] = [
      makeEvent(ZERO, rat(1, 3), 60),
      makeEvent(rat(1, 3), rat(2, 3), 64),
      makeEvent(rat(2, 3), rat(1), 67),
    ];

    // On a 1/12 grid, triplets land exactly with zero drift.
    const exact12 = freezeEventsToScoreWithReport(tripletEvents, {
      measures: 1,
      quantizeDiv: 12,
    });
    expect(exact12.report.totalNotes).toBe(3);
    expect(exact12.report.snappedCount).toBe(0);
    expect(exact12.report.maxDriftCycles).toBe(0);
    const items12 = exact12.score.parts[0]!.staves[0]!.measures[0]!.voices[0]!.items;
    expect(items12).toHaveLength(3);
    expect(eq(items12[0]!.duration, rat(1, 3))).toBe(true);

    // On a 1/16 grid, 1/3 -> 5/16 (drift 1/48) and 2/3 -> 11/16 (drift 1/48).
    const snapped16 = freezeEventsToScoreWithReport(tripletEvents, {
      measures: 1,
      quantizeDiv: 16,
    });
    expect(snapped16.report.totalNotes).toBe(3);
    expect(snapped16.report.snappedCount).toBe(2);
    expect(snapped16.report.maxDriftCycles).toBeCloseTo(1 / 48, 10);
  });

  it('is strictly deterministic and preserves freezeEventsToScore backward compatibility', () => {
    const events: FreezeEventInput[] = [
      makeEvent(ZERO, rat(1, 4), 60, 'sawtooth'),
      makeEvent(ZERO, rat(1, 4), 64, 'sawtooth'),
      makeEvent(rat(3, 4), rat(5, 4), 67, 'sawtooth'),
      makeEvent(rat(11, 8), rat(13, 8), 70, 'sawtooth'),
    ];
    const opts = {
      title: 'Deterministic Bake',
      partName: 'Lead',
      measures: 2,
      quantizeDiv: 16,
      keySignature: { fifths: -2, mode: 'major' as const },
      bpm: 112,
    };

    const a = freezeEventsToScoreWithReport(events, opts);
    const b = freezeEventsToScoreWithReport(events, opts);
    expect(a).toEqual(b);
    expect(encodeScore(a.score)).toBe(encodeScore(b.score));

    // Legacy wrapper returns the exact same ScoreDocument.
    const legacy = freezeEventsToScore(events, { ...opts, quantizeDenom: 16 });
    expect(legacy).toEqual(a.score);
  });
});
