import { describe, expect, it } from 'vitest';
import { check } from '@tartlet/check';
import { compile } from '@tartlet/core';
import { SCORE_LIBRARY, createSampleMelodyScore, updatePart } from '@tartlet/score';
import { scoreToTartletSource } from '@tartlet/score-editor';
import { ZERO, rat } from '@tartlet/time';
import { timbreWave } from '@tartlet/webaudio';
import {
  buildDrumPatchSource,
  buildModeReferenceSketch,
  buildResonatorFxChain,
  buildSamplePatchSource,
  buildSubtractivePatchSource,
  buildTexturePatchSource,
  buildVocalPatchSource,
  defaultDrumPatch,
  defaultResonatorFx,
  defaultSamplePatch,
  defaultSubtractivePatch,
  defaultTexturePatch,
  defaultVocalPatch,
  estimateVoiceCost,
  modeToAuditionControls,
  validateSyllables,
} from '../src/instrument-modes';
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

function assertChecksClean(source: string, label: string): void {
  const checked = check(source, { documentId: `studio-${label}`, blobIndex: '0' });
  const errors = checked.diagnostics.filter((d) => d.severity === 'error');
  expect(errors, `Expected zero errors for ${label}:\n${source}`).toEqual([]);
  const compiled = compile(checked.program);
  const { events } = compiled.query({ begin: ZERO, end: rat(2) }, { provenance: false });
  expect(events.length, `Expected playable events for ${label}`).toBeGreaterThan(0);
}

describe('multi-mode instrument studio', () => {
  it('builds resonator & spectral FX chains cleanly and prefers cavity over body', () => {
    expect(buildResonatorFxChain(defaultResonatorFx())).toBe('');

    const withBody = buildResonatorFxChain({
      ...defaultResonatorFx(),
      body: 'guitar',
      fshift: 45,
      ringmod: 220,
      spectral: 'blur',
    });
    expect(withBody).toContain('.body("guitar")');
    expect(withBody).toContain('.fshift(45)');
    expect(withBody).toContain('.ringmod(220)');
    expect(withBody).toContain('.spectral("blur")');

    // When both cavity and body are set, cavity wins so check() never emits W-ARG-UNSUPPORTED
    const withCavity = buildResonatorFxChain({
      ...defaultResonatorFx(),
      body: 'guitar',
      cavity: 'box',
      cavsize: 0.55,
      material: 'maple',
      cavhole: 0.2,
    });
    expect(withCavity).toContain('.cavity("box")');
    expect(withCavity).toContain('.cavsize(.55)');
    expect(withCavity).toContain('.material("maple")');
    expect(withCavity).toContain('.cavhole(.2)');
    expect(withCavity).not.toContain('.body(');
  });

  it('builds valid Subtractive / FM / Noise patches and sketches with zero check errors', () => {
    const osc = defaultSubtractivePatch();
    osc.source = 'square';
    osc.pw = 0.25;
    osc.fm = 1.5;
    osc.fmh = 3;
    osc.penv = 12;
    osc.vib = 5;
    osc.trem = 4;
    osc.mono = 1;
    osc.glide = 0.05;
    osc.curve = 'tube';
    osc.drive = 8;
    osc.hpf = 80;
    osc.fx.cavity = 'box';
    osc.fx.material = 'maple';

    const oscPatch = buildSubtractivePatchSource(osc);
    expect(oscPatch).toContain('const acidLead = (x) => x.s("square")');
    expect(oscPatch).toContain('.pw(.25)');
    expect(oscPatch).toContain('.curve("tube").drive(8)');
    expect(oscPatch).toContain('.cavity("box")');

    assertChecksClean(buildModeReferenceSketch('subtractive', osc), 'subtractive-osc');

    const noise = defaultSubtractivePatch();
    noise.name = 'pinkWash';
    noise.source = 'pink';
    noise.lpf = 2400;
    noise.hpf = 200;
    assertChecksClean(buildModeReferenceSketch('subtractive', noise), 'subtractive-noise');
  });

  it('builds valid Drum patches and sketches with zero check errors', () => {
    const drum = defaultDrumPatch();
    drum.name = 'crunchHat';
    drum.sound = 'hh';
    drum.speed = 1.25;
    drum.penv = 6;
    drum.pdecay = 0.04;
    drum.lpf = 9000;
    drum.hpf = 4000;
    drum.shape = 0.3;
    drum.crush = 8;
    drum.mono = 2;
    drum.fx.body = 'can';

    const def = buildDrumPatchSource(drum);
    expect(def).toContain('const crunchHat = (x) => x.s("hh")');
    expect(def).toContain('.crush(8)');
    expect(def).toContain('.mono(2)');
    expect(def).toContain('.body("can")');

    assertChecksClean(buildModeReferenceSketch('drums', drum), 'drums');
  });

  it('builds valid Vocal & Choir patches and sketches with zero check errors', () => {
    expect(validateSyllables('la lu mi_a _').valid).toBe(true);
    expect(validateSyllables('la xqz').valid).toBe(false);

    const vox = defaultVocalPatch();
    vox.name = 'sopranoLead';
    vox.sound = 'voice';
    vox.voicetype = 'soprano';
    vox.syl = 'la lu mi_a _';
    vox.formant = 2;
    vox.ring = 0.4;
    vox.vglide = 0.1;
    vox.fx.spectral = 'blur';

    const def = buildVocalPatchSource(vox);
    expect(def).toContain('const sopranoLead = (x) => x.s("voice")');
    expect(def).toContain('.voicetype("soprano")');
    expect(def).toContain('.syl("la lu mi_a _")');
    expect(def).toContain('.spectral("blur")');

    assertChecksClean(buildModeReferenceSketch('vocal', vox), 'vocal-solo');

    const choir = defaultVocalPatch();
    choir.sound = 'choir';
    choir.vowel = 'oo';
    choir.syl = '';
    assertChecksClean(buildModeReferenceSketch('vocal', choir), 'vocal-choir');
  });

  it('builds valid Texture & Granular patches and sketches with zero check errors', () => {
    const tex = defaultTexturePatch();
    tex.name = 'stormBed';
    tex.sound = 'wind';
    tex.grain = 65;
    tex.tilt = -2;
    tex.lpf = 3200;
    tex.hpf = 120;
    tex.fx.fshift = -30;

    const def = buildTexturePatchSource(tex);
    expect(def).toContain('const stormBed = (x) => x.s("wind")');
    expect(def).toContain('.grain(65)');
    expect(def).toContain('.tilt(-2)');
    expect(def).toContain('.fshift(-30)');

    assertChecksClean(buildModeReferenceSketch('texture', tex), 'texture-ambience');

    const foley = defaultTexturePatch();
    foley.name = 'waterDrop';
    foley.sound = 'drip';
    assertChecksClean(buildModeReferenceSketch('texture', foley), 'texture-foley');
  });

  it('builds valid Sample patches and sketches with zero check errors', () => {
    const samp = defaultSamplePatch('kalimba');
    samp.name = 'warmKalimba';
    samp.speed = 1.5;
    samp.attack = 0.02;
    samp.release = 0.5;
    samp.lpf = 5000;
    samp.fx.body = 'box';

    const def = buildSamplePatchSource(samp);
    expect(def).toContain('const warmKalimba = (x) => x.s("kalimba")');
    expect(def).toContain('.speed(1.5)');
    expect(def).toContain('.body("box")');

    assertChecksClean(buildModeReferenceSketch('samples', samp), 'samples');
  });

  it('estimates per-voice polyphony cost accurately against the 64-unit budget', () => {
    expect(estimateVoiceCost('harmonic', { unison: 1 })).toBe(1);
    expect(estimateVoiceCost('subtractive', { unison: 4 })).toBe(4);
    expect(estimateVoiceCost('subtractive', { unison: 2, fx: { body: 'guitar' } })).toBe(5);
    expect(estimateVoiceCost('subtractive', { unison: 2, fx: { cavity: 'box', spectral: 'blur' } })).toBe(13);
    expect(estimateVoiceCost('vocal', { sound: 'choir' })).toBe(5);
    expect(estimateVoiceCost('vocal', { sound: 'choir', fx: { spectral: 'robot' } })).toBe(13);
    expect(estimateVoiceCost('drums', { fx: { body: 'can', cavity: 'tube' } })).toBe(4);
  });

  it('maps every non-harmonic mode to playable AudioEngine audition controls', () => {
    const sub = defaultSubtractivePatch();
    sub.lpf = 1500;
    sub.hpf = 120;
    sub.fx.cavity = 'box';
    const subCtrl = modeToAuditionControls('subtractive', sub, 64);
    expect(subCtrl.s).toBe('sawtooth');
    expect(subCtrl.note).toEqual({ kind: 'midi', value: 64 });
    expect(subCtrl.cutoff).toBe(1500);
    expect(subCtrl.hcutoff).toBe(120);
    expect(subCtrl.cavity).toBe('box');

    const drumCtrl = modeToAuditionControls('drums', defaultDrumPatch());
    expect(drumCtrl.s).toBe('bd');
    expect(drumCtrl.note).toBeUndefined();

    const voxCtrl = modeToAuditionControls('vocal', defaultVocalPatch(), 67);
    expect(voxCtrl.s).toBe('choir');
    expect(voxCtrl.note).toEqual({ kind: 'midi', value: 67 });
    expect(voxCtrl.voicetype).toBe('alto');

    const texCtrl = modeToAuditionControls('texture', defaultTexturePatch());
    expect(texCtrl.s).toBe('rain');
    expect(texCtrl.note).toBeUndefined();

    const sampCtrl = modeToAuditionControls('samples', defaultSamplePatch('kalimba'), 60);
    expect(sampCtrl.s).toBe('kalimba');
    expect(sampCtrl.note).toEqual({ kind: 'midi', value: 60 });
  });
});
