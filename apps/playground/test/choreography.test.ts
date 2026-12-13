import { describe, expect, it } from 'vitest';
import { check } from '@tartlet/check';
import { compile } from '@tartlet/core';
import { ZERO, rat } from '@tartlet/time';
import { extractPreviewNotes, listProgramTracks, parseSongSections } from '../src/choreography';

describe('parseSongSections', () => {
  it('parses sections with lengths, primes, repeats, and once mode', () => {
    const src = `
      setcpm(110 / 4);
      song("intro@4 (verse@8 chorus@8)*2 verse'@4 outro@2", 'once');
      lead: note('c4 e4 g4').s('triangle');
    `;
    const sections = parseSongSections(src);
    expect(sections).toHaveLength(7);
    expect(sections[0]).toEqual({
      name: 'intro',
      baseName: 'intro',
      primes: 0,
      cycles: 4,
      startCycle: 0,
      endCycle: 4,
      mode: 'once',
    });
    expect(sections[1]).toEqual({
      name: 'verse',
      baseName: 'verse',
      primes: 0,
      cycles: 8,
      startCycle: 4,
      endCycle: 12,
      mode: 'once',
    });
    expect(sections[3]!.name).toBe('verse');
    expect(sections[3]!.startCycle).toBe(20);
    expect(sections[5]).toEqual({
      name: "verse'",
      baseName: 'verse',
      primes: 1,
      cycles: 4,
      startCycle: 36,
      endCycle: 40,
      mode: 'once',
    });
    expect(sections[6]!.endCycle).toBe(42);
  });

  it('defaults omitted lengths to 1 and omitted mode to loop', () => {
    const src = `song("a b@3 c''")`;
    const sections = parseSongSections(src);
    expect(sections).toEqual([
      { name: 'a', baseName: 'a', primes: 0, cycles: 1, startCycle: 0, endCycle: 1, mode: 'loop' },
      { name: 'b', baseName: 'b', primes: 0, cycles: 3, startCycle: 1, endCycle: 4, mode: 'loop' },
      { name: "c''", baseName: 'c', primes: 2, cycles: 1, startCycle: 4, endCycle: 5, mode: 'loop' },
    ]);
  });

  it('returns empty array for absent, empty, or commented-out song directives', () => {
    expect(parseSongSections(`lead: note('c4 e4').s('triangle')`)).toEqual([]);
    expect(parseSongSections(`song("")`)).toEqual([]);
    expect(parseSongSections(`// song("intro@4 verse@8")\nlead: note('c4')`)).toEqual([]);
    expect(parseSongSections(`/* song("intro@4") */\nlead: note('c4')`)).toEqual([]);
  });
});

describe('listProgramTracks & extractPreviewNotes with real Tartlet check + compile', () => {
  it('lists tracks and extracts pitched + percussion preview notes from procedural Tartlet code', () => {
    const source = `
      setcpm(120 / 4);
      song("intro@2 main@4", 'loop');
      const arp = (root) => n('0 2 4 6').scale(root).s('triangle').gain(0.6);

      lead: arp('D:minor').sections('main');
      drums: s('bd').euclid(3, 8).gain(0.8);
    `;

    const checked = check(source, { documentId: 'choreo-test', blobIndex: '0' });
    const errors = checked.program.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);

    const tracks = listProgramTracks(checked.program);
    expect(tracks).toHaveLength(2);
    expect(tracks.map((t) => t.label)).toEqual(['lead', 'drums']);
    expect(tracks.every((t) => !t.muted)).toBe(true);
    expect(listProgramTracks(null)).toEqual([]);

    const compiled = compile(checked.program, { seed: 'test-seed' });

    // Query intro [0, 2): lead is silent, drums play 3 euclid hits per cycle = 6 hits
    const introRes = compiled.query({ begin: ZERO, end: rat(2) }, { provenance: false });
    const introPreview = extractPreviewNotes(introRes.events, 0, 2);
    expect(introPreview).toHaveLength(6);
    expect(introPreview.every((n) => n.midi === null && n.sound === 'bd' && n.label === 'bd')).toBe(true);

    // Query main [2, 4): lead plays 4 notes/cycle (8 notes) + drums 3 hits/cycle (6 hits)
    const mainRes = compiled.query({ begin: rat(2), end: rat(4) }, { provenance: false });
    const leadId = tracks.find((t) => t.label === 'lead')!.id;
    const leadOnly = extractPreviewNotes(mainRes.byOutput.get(leadId) ?? [], 2, 2);
    expect(leadOnly).toHaveLength(8);
    expect(leadOnly[0]!.begin).toBe(0);
    expect(leadOnly[0]!.end).toBeCloseTo(0.25, 6);
    expect(leadOnly[0]!.midi).toBe(50); // D3
    expect(leadOnly[0]!.label).toBe('D3');
    expect(leadOnly[0]!.sound).toBe('triangle');
    expect(leadOnly[0]!.velocity).toBeCloseTo(0.6, 5);

    // Combined preview includes both pitched and percussion normalized to [0, 2]
    const allMain = extractPreviewNotes(mainRes.events, 2, 2);
    expect(allMain).toHaveLength(14);
    expect(allMain.every((n) => n.begin >= 0 && n.end <= 2 && n.end > n.begin)).toBe(true);
  });
});
