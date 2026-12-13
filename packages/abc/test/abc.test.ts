import { describe, expect, it } from 'vitest';
import { rat, ZERO, eq } from '@tartlet/time';
import { compile } from '@tartlet/core';
import { createSampleMelodyScore, scoreToProgram } from '@tartlet/score';
import { parseAbc, printAbc } from '../src';

describe('@tartlet/abc parser & printer', () => {
  it('parses ABC melody with key signature, ties, chords, tuplets, dynamics, and lyrics', () => {
    const src = `
X:1
T:Vocal Theme
M:4/4
L:1/8
Q:1/4=108
K:Dmin
| !mp! d3 f a2 g2- | g2 f e d4 | (3def [FA]2 z2 .c2 |
w: Night falls soft-ly o-ver the hills
`;
    const { score, diagnostics } = parseAbc(src);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(score.title).toBe('Vocal Theme');
    expect(score.defaultTempoBpm).toEqual(rat(108));
    expect(score.parts.length).toBe(1);
    const m1 = score.parts[0]!.staves[0]!.measures[0]!;
    expect(m1.keySignature).toEqual({ fifths: -1, mode: 'minor' });
    const items1 = m1.voices[0]!.items;
    expect(items1.length).toBe(4);
    expect(items1[0]?.kind === 'note' && items1[0].lyric?.text).toBe('Night');
    expect(items1[3]?.kind === 'note' && items1[3].tieStart).toBe(true);

    // Lower and compile directly to playable Tartlet events
    const { program } = scoreToProgram(score);
    const compiled = compile(program);
    const { events } = compiled.query({ begin: ZERO, end: rat(3) }, { provenance: true });
    // Tied g2- | g2 merges into one onset at 3/4..5/4
    const tied = events.find((e) => e.whole && eq(e.whole.begin, rat(3, 4)));
    expect(tied?.whole?.end).toEqual(rat(5, 4));
  });

  it('round-trips a multi-part ScoreDocument through printAbc -> parseAbc', () => {
    const sample = createSampleMelodyScore();
    const abcText = printAbc(sample);
    expect(abcText).toContain('T:Evening Nocturne in D Minor');
    expect(abcText).toContain('K:Dm');
    const { score, diagnostics } = parseAbc(abcText);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(score.parts.length).toBe(2);
    expect(score.parts[0]!.staves[0]!.measures.length).toBe(4);
  });

  it('parses and round-trips simultaneous polyphonic voices via ABC & voice overlay', () => {
    const src = `
X:1
M:4/4
L:1/8
K:C
| c2 d2 e2 f2 & C4 G4 |
`;
    const { score, diagnostics } = parseAbc(src);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const m = score.parts[0]!.staves[0]!.measures[0]!;
    expect(m.voices.length).toBe(2);
    expect(m.voices[0]!.items.length).toBe(4);
    expect(m.voices[1]!.items.length).toBe(2);

    // Lowering emits all 6 overlapping events
    const { program } = scoreToProgram(score);
    const compiled = compile(program);
    const { events } = compiled.query({ begin: ZERO, end: rat(1) }, { provenance: false });
    expect(events.length).toBe(6);

    // Round-trip print preserves `&` overlay
    const printed = printAbc(score);
    expect(printed).toContain(' & ');
    const reparsed = parseAbc(printed);
    expect(reparsed.score.parts[0]!.staves[0]!.measures[0]!.voices.length).toBe(2);
  });
});
