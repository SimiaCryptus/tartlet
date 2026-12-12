import { describe, expect, it } from 'vitest';
import { createSampleMelodyScore } from '@tartlet/score';
import { exportScoreToMidi, exportScoreToMusicXml, importMidiToScore, importMusicXmlToScore } from '../src';

describe('@tartlet/exchange MIDI & MusicXML', () => {
  it('round-trips a ScoreDocument through SMF MIDI export and import', () => {
    const score = createSampleMelodyScore();
    const { bytes, ppq } = exportScoreToMidi(score);
    expect(ppq).toBe(480);
    // Check MThd magic bytes
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    const imported = importMidiToScore(bytes, { title: 'Roundtrip MIDI' });
    expect(imported.parts.length).toBe(1);
    expect(imported.parts[0]!.staves[0]!.measures.length).toBeGreaterThanOrEqual(4);
  });

  it('round-trips a ScoreDocument through MusicXML 4.0 export and import', () => {
    const score = createSampleMelodyScore();
    const xml = exportScoreToMusicXml(score);
    expect(xml).toContain('<score-partwise version="4.0">');
    expect(xml).toContain('<work-title>Evening Nocturne in D Minor</work-title>');
    const imported = importMusicXmlToScore(xml);
    expect(imported.title).toBe('Evening Nocturne in D Minor');
    expect(imported.parts.length).toBe(2);
    expect(imported.parts[0]!.staves[0]!.measures.length).toBe(4);
    expect(imported.parts[1]!.staves[0]!.clef).toBe('bass');
  });
});
