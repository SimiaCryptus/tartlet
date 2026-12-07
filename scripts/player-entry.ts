// Standalone browser bundle entry point (`tartlet-player.mjs`).
// Exports the <tartlet-player> custom element plus the core pipeline, audio engine,
// scheduler, and sample loader so external sites can embed Tartlet with zero install.
export { defineTartletPlayer, TartletPlayerElement } from '@tartlet/element';
export { check, formatDuration, locator, pieceLength, repairPayload } from '@tartlet/check';
export { compile, sanity, type ControlMap } from '@tartlet/core';
export { createCatalog } from '@tartlet/resources';
export { systemPrompt } from '@tartlet/registry';
export { eq, parseDecimal, rat, sub, toJson, toNumber, type Rational } from '@tartlet/time';
export { AudioEngine } from '@tartlet/webaudio';
export { Scheduler, cycleToTime } from '@tartlet/schedule';
export {
  SampleLibrary,
  loadClipFromUrl,
  loadSamples,
  midiToNoteName,
  sampleResources,
  type SampleEntry,
} from '@tartlet/samples';
