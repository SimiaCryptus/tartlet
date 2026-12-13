import { describe, expect, it } from 'vitest';
import { check } from '@tartlet/check';
import { compile } from '@tartlet/core';
import { SCORE_LIBRARY, createSampleMelodyScore, updatePart } from '@tartlet/score';
import { scoreToTartletSource } from '@tartlet/score-editor';
import { ZERO, rat } from '@tartlet/time';
import { timbreWave } from '@tartlet/webaudio';
import {
  CYCLE_SAMPLES,
  HARMONIC_COUNT,
  buildPatchSource,
  buildReferenceSketch,
  buildTimbrePattern,
  createInstrumentStore,
  defaultPatch,
  evalWaveformCycle,
  makeSlot,
  morphSlots,
  parseSavedInstruments,
  patchToAuditionControls,
  presetSlot,
  samplesToSlot,
  sanitizePatchName,
  savedToCustomInstrument,
  slotToTimbreAtom,
  smoothSlot,
  upsertPatchInSource,
} from '../src/instrument';

describe('instrument waveform designer', () => {
  it('round-trips a sine wave through evalWaveformCycle and samplesToSlot DFT', () => {
    const sine = presetSlot('sine');
    const samples = evalWaveformCycle(sine, CYCLE_SAMPLES);
    expect(samples).toHaveLength(CYCLE_SAMPLES);
    expect(samples[CYCLE_SAMPLES / 4]).toBeCloseTo(1, 3);
    expect(samples[(3 * CYCLE_SAMPLES) / 4]).toBeCloseTo(-1, 3);

    const recovered = samplesToSlot(samples, HARMONIC_COUNT);
    expect(recovered.imag[0]).toBeCloseTo(1, 3);
    expect(Math.abs(recovered.real[0] ?? 0)).toBeLessThan(1e-3);
    expect(Math.abs(recovered.imag[1] ?? 0)).toBeLessThan(1e-3);
  });

  it('morphs and smooths waveform slots', () => {
    const a = makeSlot([1, 0, 0]);
    const b = makeSlot([0, 1, 0.5]);
    const mid = morphSlots(a, b, 0.5);
    expect(mid.imag[0]).toBeCloseTo(0.5, 5);
    expect(mid.imag[1]).toBeCloseTo(0.5, 5);
    expect(mid.imag[2]).toBeCloseTo(0.25, 5);

    const smoothed = smoothSlot(makeSlot([1, 1, 1, 1]));
    expect(smoothed.imag[0]).toBeGreaterThan(smoothed.imag[3]!);
  });

  it('formats single and multi-step waveform patterns as valid timbre atoms', () => {
    const s1 = presetSlot('organ');
    const s2 = presetSlot('glass');
    const atom1 = slotToTimbreAtom(s1);
    expect(timbreWave(atom1)).not.toBeNull();

    const cyclePat = buildTimbrePattern([s1, s2], 'cycle');
    expect(cyclePat.split(' ')).toHaveLength(2);
    expect(cyclePat.startsWith('<')).toBe(false);

    const altPat = buildTimbrePattern([s1, s2], 'alternate');
    expect(altPat.startsWith('<')).toBe(true);
    expect(altPat.endsWith('>')).toBe(true);
  });

  it('generates valid Tartlet code that checks and compiles with zero errors', () => {
    const patch = defaultPatch();
    patch.name = 'wobbleLead';
    patch.steps = [presetSlot('organ'), presetSlot('reed'), samplesToSlot(evalWaveformCycle(presetSlot('sawtooth')))];
    patch.mode = 'cycle';
    patch.fm = 1.5;
    patch.unison = 3;

    const src = buildReferenceSketch(patch);
    const checked = check(src, { documentId: 'test', blobIndex: '0' });
    const errors = checked.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);

    const compiled = compile(checked.program);
    const { events } = compiled.query({ begin: ZERO, end: rat(1) }, { provenance: false });
    expect(events.length).toBeGreaterThan(0);
    const timbres = events.map((e) => e.value.timbre).filter((v): v is string => typeof v === 'string');
    expect(timbres.length).toBeGreaterThan(0);
    for (const t of timbres) {
      expect(timbreWave(t)).not.toBeNull();
    }
  });

  it('sanitizes patch names and upserts patches cleanly into existing source', () => {
    expect(sanitizePatchName('123 my-synth!')).toBe('mysynth');
    expect(sanitizePatchName('   ')).toBe('mySynth');

    const patch = defaultPatch();
    const code = buildPatchSource(patch);
    const base = 'setcpm(120/4)\n\n$: note("c4 e4 g4").mySynth()';
    const inserted = upsertPatchInSource(base, code, patch.name);
    expect(inserted).toContain(code);
    expect(inserted.indexOf('setcpm(120/4)')).toBeLessThan(inserted.indexOf(code));

    const updatedCode = `${code}.gain(.5)`;
    const replaced = upsertPatchInSource(inserted, updatedCode, patch.name);
    expect(replaced).toContain(updatedCode);
    expect(replaced.match(/const mySynth =/g)?.length).toBe(1);
  });

  it('persists instruments to storage and reloads them safely', () => {
    const map = new Map<string, string>();
    const memStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };

    const store = createInstrumentStore(memStorage);
    expect(store.list()).toEqual([]);

    const patch = defaultPatch();
    patch.name = 'glassBell';
    patch.steps = [presetSlot('glass'), presetSlot('organ')];
    patch.mode = 'alternate';

    const saved = store.save(patch);
    expect(saved.id).toBe('custom:glassBell');
    expect(store.list()).toHaveLength(1);

    // Reload from same storage verifies persistence across sessions
    const reloaded = createInstrumentStore(memStorage);
    expect(reloaded.list()).toHaveLength(1);
    expect(reloaded.get('custom:glassBell')?.patch.steps).toHaveLength(2);
    expect(reloaded.get('custom:glassBell')?.patch.mode).toBe('alternate');

    // Updating the same name overwrites in place
    patch.fm = 2.5;
    reloaded.save(patch);
    expect(reloaded.list()).toHaveLength(1);
    expect(reloaded.get('custom:glassBell')?.patch.fm).toBe(2.5);

    // Removing deletes from storage
    expect(reloaded.remove('custom:glassBell')).toBe(true);
    expect(createInstrumentStore(memStorage).list()).toEqual([]);

    // Malformed storage data fails safely
    expect(parseSavedInstruments('not-json')).toEqual([]);
  });

  it('exposes saved custom instruments to scoreToTartletSource and compiles cleanly', () => {
    const map = new Map<string, string>();
    const store = createInstrumentStore({
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
    });
    const patch = defaultPatch();
    patch.name = 'warmReed';
    patch.steps = [presetSlot('reed'), presetSlot('soft')];
    const saved = store.save(patch);
    const customOpt = savedToCustomInstrument(saved);

    const baseScore = createSampleMelodyScore();
    const part0 = baseScore.parts[0]!;
    const score = updatePart(baseScore, 0, {
      instrument: { ...part0.instrument, sound: customOpt.id },
    });

    const source = scoreToTartletSource(score, [customOpt]);
    expect(source).toContain('const warmReed = (x) =>');
    expect(source).toContain('.warmReed()');
    expect(source).not.toContain(`.s('${customOpt.id}')`);

    const checked = check(source, { documentId: 'score-test', blobIndex: '0' });
    const errors = checked.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);

    const compiled = compile(checked.program);
    const { events } = compiled.query({ begin: ZERO, end: rat(2) }, { provenance: false });
    expect(events.length).toBeGreaterThan(0);

    const audition = patchToAuditionControls(saved.patch, 60);
    expect(audition.s).toBe('sine');
    expect(typeof audition.timbre).toBe('string');
    expect(timbreWave(audition.timbre as string)).not.toBeNull();
  });

  it('compiles every pre-shipped SCORE_LIBRARY piece to valid Tartlet code with zero errors', () => {
    for (const entry of SCORE_LIBRARY) {
      const source = scoreToTartletSource(entry.create());
      const checked = check(source, { documentId: `lib-${entry.id}`, blobIndex: '0' });
      const errors = checked.diagnostics.filter((d) => d.severity === 'error');
      expect(errors, `Expected zero errors for ${entry.id}`).toEqual([]);
      const compiled = compile(checked.program);
      const { events } = compiled.query({ begin: ZERO, end: rat(2) }, { provenance: false });
      expect(events.length, `Expected playable events for ${entry.id}`).toBeGreaterThan(0);
    }
  });
});
