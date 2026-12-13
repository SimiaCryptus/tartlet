import { describe, expect, it } from 'vitest';
import { check } from '@tartlet/check';
import {
  BINAURAL_PRESETS,
  CHAMBER_PRESETS,
  analyzeProgramRendering,
  buildBinauralChain,
  buildChamberChain,
  buildRenderingPatch,
  buildRenderingSketch,
  buildSpatialChain,
  computeChamberMetrics,
  defaultBinauralState,
  defaultChamberState,
  defaultRenderingState,
  defaultSpatialState,
  itdZoneLabel,
  upsertStageInSource,
  type RenderingTab,
} from '../src/rendering';

function checkZeroErrors(source: string, label: string): ReturnType<typeof check> {
  const result = check(source, { documentId: `rendering-${label}`, blobIndex: '0' });
  const errors = result.diagnostics.filter((d) => d.severity === 'error');
  expect(errors, `Expected zero errors for ${label}, got: ${JSON.stringify(errors)}`).toEqual([]);
  return result;
}

describe('Rendering & Space Studio — pure model & DSL emitters', () => {
  it('buildSpatialChain omits default values in both pan and hrtf modes', () => {
    expect(
      buildSpatialChain({
        mode: 'pan',
        pan: 0.5,
        azimuth: 45,
        elevation: 20,
        distance: 5,
        posglide: 0.2,
        occlude: 0,
      }),
    ).toBe('');

    expect(
      buildSpatialChain({
        mode: 'pan',
        pan: 0.25,
        azimuth: 0,
        elevation: 0,
        distance: 1,
        posglide: 0.05,
        occlude: 0.4,
      }),
    ).toBe('.pan(.25).occlude(.4)');

    expect(
      buildSpatialChain({
        mode: 'hrtf',
        pan: 0.1,
        azimuth: 0,
        elevation: 0,
        distance: 1,
        posglide: 0.05,
        occlude: 0,
      }),
    ).toBe('');

    expect(
      buildSpatialChain({
        mode: 'hrtf',
        pan: 0.5,
        azimuth: -45,
        elevation: 15,
        distance: 4.5,
        posglide: 0.2,
        occlude: 0.5,
      }),
    ).toBe('.azimuth(-45).elevation(15).distance(4.5).posglide(.2).occlude(.5)');
  });

  it('buildBinauralChain omits defaults and handles earsplit modes cleanly', () => {
    expect(buildBinauralChain(defaultBinauralState())).toBe('');

    const full = buildBinauralChain({
      binaural: 6,
      earsh: 8,
      itd: 10,
      ild: -3,
      iphase: 180,
      earswap: true,
      lcutoff: 800,
      rcutoff: 4200,
      icorr: 0.3,
      earsplit: 'bands',
      splitfreq: 1500,
    });
    expect(full).toBe(
      '.binaural(6).earsh(8).itd(10).ild(-3).iphase(180).earswap(1).lcutoff(800).rcutoff(4200).icorr(.3).earsplit("bands").splitfreq(1500)',
    );

    // splitfreq is omitted when earsplit is 'harmonics' or when splitfreq is default 1000
    expect(
      buildBinauralChain({
        ...defaultBinauralState(),
        earsplit: 'harmonics',
        splitfreq: 2000,
      }),
    ).toBe('.earsplit("harmonics")');
    expect(
      buildBinauralChain({
        ...defaultBinauralState(),
        earsplit: 'bands',
        splitfreq: 1000,
      }),
    ).toBe('.earsplit("bands")');
  });

  it('buildChamberChain omits default model parameters and emits delay only when active', () => {
    expect(
      buildChamberChain({
        orbit: 0,
        spaceMode: 'model',
        spacePreset: 'hall',
        spaceshape: 'box',
        spacesize: 15,
        spaceratio: 0.6,
        spacemat: 'plaster',
        spacesrc: 0.3,
        room: 0,
        size: 0.3,
        spacepre: 0,
        spacedamp: 0,
        delay: 0,
        delaytime: 0.5,
        delayfeedback: 0.8,
      }),
    ).toBe('.space("model")');

    expect(
      buildChamberChain({
        orbit: 2,
        spaceMode: 'model',
        spacePreset: 'hall',
        spaceshape: 'dome',
        spacesize: 30,
        spaceratio: 0.75,
        spacemat: 'stone',
        spacesrc: 0.45,
        room: 0.5,
        size: 0.7,
        spacepre: 25,
        spacedamp: 0.2,
        delay: 0.3,
        delaytime: 0.375,
        delayfeedback: 0.99,
      }),
    ).toBe(
      '.orbit(2).space("model").spaceshape("dome").spacesize(30).spaceratio(.75).spacemat("stone").spacesrc(.45).room(.5).size(.7).spacepre(25).spacedamp(.2).delay(.3).delaytime(.375).delayfeedback(.95)',
    );

    expect(
      buildChamberChain({
        ...defaultChamberState(),
        spaceMode: 'preset',
        spacePreset: 'church',
        room: 0.45,
        size: 0.3,
        spacepre: 0,
        spacedamp: 0,
        delay: 0,
      }),
    ).toBe('.space("church").room(.45)');
  });

  it('classifies itdZoneLabel across center, localization, haas, and echo zones', () => {
    expect(itdZoneLabel(0)).toBe('center');
    expect(itdZoneLabel(0.02)).toBe('center');
    expect(itdZoneLabel(0.4)).toBe('localization');
    expect(itdZoneLabel(-0.7)).toBe('localization');
    expect(itdZoneLabel(1.5)).toBe('haas');
    expect(itdZoneLabel(-18)).toBe('haas');
    expect(itdZoneLabel(30)).toBe('haas');
    expect(itdZoneLabel(31)).toBe('echo');
    expect(itdZoneLabel(-40)).toBe('echo');
  });

  it('computes accurate chamber metrics and carpet T60 < stone T60', () => {
    const base = defaultChamberState();
    const stone = computeChamberMetrics({
      ...base,
      spaceshape: 'box',
      spacesize: 20,
      spaceratio: 0.6,
      spacemat: 'stone',
    });
    const carpet = computeChamberMetrics({
      ...base,
      spaceshape: 'box',
      spacesize: 20,
      spaceratio: 0.6,
      spacemat: 'carpet',
    });

    expect(stone.volumeM3).toBeGreaterThan(0);
    expect(stone.surfaceAreaM2).toBeGreaterThan(0);
    expect(stone.schroederHz).toBeGreaterThan(0);
    expect(carpet.meanAlpha).toBeGreaterThan(stone.meanAlpha);
    expect(carpet.eyringT60).toBeLessThan(stone.eyringT60);

    for (const shape of ['box', 'cylinder', 'dome', 'corridor'] as const) {
      const m = computeChamberMetrics({ ...base, spaceshape: shape, spacesize: 16, spaceratio: 0.6 });
      expect(m.volumeM3).toBeGreaterThan(0);
      expect(m.surfaceAreaM2).toBeGreaterThan(0);
      expect(Number.isFinite(m.eyringT60)).toBe(true);
      expect(Number.isFinite(m.schroederHz)).toBe(true);
    }
  });

  it('checks every tab patch and sketch with zero errors', () => {
    const tabs: readonly RenderingTab[] = ['spatial', 'binaural', 'chamber', 'mixer'];
    for (const tab of tabs) {
      const state = defaultRenderingState();
      state.activeTab = tab;
      state.name = `stage_${tab}`;
      state.binaural.itd = 8;

      const patch = buildRenderingPatch(state);
      expect(patch.startsWith(`const stage_${tab} = (x) => x`)).toBe(true);
      checkZeroErrors(`${patch}\n$: note("c4").stage_${tab}()`, `patch-${tab}`);

      const sketch = buildRenderingSketch(state);
      checkZeroErrors(sketch, `sketch-${tab}`);
    }

    // Also test noise-only icorr binaural sketch
    const noiseState = defaultRenderingState();
    noiseState.activeTab = 'binaural';
    noiseState.name = 'widePink';
    noiseState.binaural = { ...defaultBinauralState(), icorr: 0.2 };
    const noiseSketch = buildRenderingSketch(noiseState);
    expect(noiseSketch).toContain('s("pink")');
    checkZeroErrors(noiseSketch, 'sketch-binaural-icorr');
  });

  it('checks all 5 BINAURAL_PRESETS with zero errors and verifies headphones & pulse advisories', () => {
    expect(BINAURAL_PRESETS).toHaveLength(5);

    for (const preset of BINAURAL_PRESETS) {
      const state = defaultRenderingState();
      state.activeTab = 'binaural';
      state.name = preset.id.replace(/-/g, '_');
      state.binaural = { ...defaultBinauralState(), ...preset.state };

      const sketch = buildRenderingSketch(state);
      const checked = checkZeroErrors(sketch, `binaural-${preset.id}`);
      const summary = analyzeProgramRendering(checked.program, checked.diagnostics);

      expect(summary.outputCount).toBeGreaterThan(0);
      expect(summary.headphonesOutputs.length, `Expected headphones advisory for ${preset.id}`).toBeGreaterThan(0);

      if (preset.id === 'binaural-beat-pad') {
        expect(summary.pulseRanges.length).toBeGreaterThan(0);
        expect(summary.pulseRanges[0]?.minHz).toBe(6);
        expect(summary.pulseRanges[0]?.maxHz).toBe(6);
      }
      if (preset.id === 'antiphasic-diffuse-drone') {
        expect(summary.monoWarnings.length).toBeGreaterThan(0);
      }
    }
  });

  it('checks all 4 CHAMBER_PRESETS with zero errors', () => {
    expect(CHAMBER_PRESETS).toHaveLength(4);

    for (const preset of CHAMBER_PRESETS) {
      const state = defaultRenderingState();
      state.activeTab = 'chamber';
      state.name = preset.id.replace(/-/g, '_');
      state.chamber = { ...defaultChamberState(), ...preset.state };

      const sketch = buildRenderingSketch(state);
      checkZeroErrors(sketch, `chamber-${preset.id}`);
    }
  });

  it('analyzeProgramRendering extracts orbit conflicts and handles null program safely', () => {
    const empty = analyzeProgramRendering(null, []);
    expect(empty).toEqual({
      headphonesOutputs: [],
      pulseRanges: [],
      orbitConflicts: [],
      monoWarnings: [],
      outputCount: 0,
    });

    const conflictSource = [
      'a: note("c4").s("sine").orbit(1).space("model").spacemat("stone").room(.4)',
      'b: note("g4").s("sine").orbit(1).space("model").spacemat("carpet").room(.4)',
    ].join('\n');
    const checked = checkZeroErrors(conflictSource, 'orbit-conflict');
    const summary = analyzeProgramRendering(checked.program, checked.diagnostics);
    expect(summary.outputCount).toBe(2);
    expect(summary.orbitConflicts.length).toBeGreaterThan(0);
    expect(summary.orbitConflicts[0]?.id).toBe('I-DSP-ORBIT');
  });

  it('upsertStageInSource inserts after setcpm and replaces existing definitions in place', () => {
    const base = 'setcpm(90/4)\n\nlead: note("c4 e4 g4").mySpace()';
    const patch1 = 'const mySpace = (x) => x.azimuth(30).distance(3)';
    const inserted = upsertStageInSource(base, patch1, 'mySpace');
    expect(inserted).toContain(patch1);
    expect(inserted.indexOf('setcpm(90/4)')).toBeLessThan(inserted.indexOf(patch1));

    const patch2 = 'const mySpace = (x) => x.azimuth(-45).distance(5)';
    const replaced = upsertStageInSource(inserted, patch2, 'mySpace');
    expect(replaced).toContain(patch2);
    expect(replaced).not.toContain(patch1);
    expect(replaced.match(/const mySpace =/g)).toHaveLength(1);

    expect(upsertStageInSource('', patch1, 'mySpace')).toBe(`${patch1}\n`);
    expect(upsertStageInSource('lead: note("c4")', patch1, 'mySpace')).toBe(`${patch1}\n\nlead: note("c4")`);
  });

  it('defaultSpatialState produces valid non-empty HRTF chain', () => {
    const chain = buildSpatialChain(defaultSpatialState());
    expect(chain).toContain('.azimuth(');
    expect(chain).toContain('.distance(');
  });
});
