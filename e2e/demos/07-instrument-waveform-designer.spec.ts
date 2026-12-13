import { test, expect } from '@playwright/test';
import {
  demoClick,
  demoSelect,
  demoType,
  installDemoCursor,
  setupEpisode,
  showIntroSplash,
  showOutroSplash,
  type EpisodeContext,
} from '../fixtures/demoHarness';

const NARRATION = {
  intro:
    'Welcome to Episode 7 of Tartlet. The new Instrument panel lets you design custom source waveforms and multi-step waveform patterns right inside the playground.',
  sculptWave:
    'Start from a built-in shape, drag directly on the oscilloscope to draw a cycle freehand, or sculpt individual partials on the 16-harmonic drawbar editor.',
  waveformPattern:
    'Add extra waveform steps and insert morphed transitions to turn static oscillators into evolving source waveform patterns, then audition them live on the built-in keyboard.',
  saveLibrary:
    'Give your patch a name and save it to your persistent browser library. Saved instruments stay ready across sessions with instant audition and recall.',
  sheetMusic:
    'Every saved custom instrument automatically appears in the Sheet Music composer under My Instruments. Assign it to any staff part, audition notes live, and play or export clean Tartlet code with zero diagnostics.',
  closing:
    'Design your own waveforms, sequence them as patterns, and compose with them across both Strudel code and Sheet Music in Tartlet.',
} as const;

let ep: EpisodeContext | undefined;
let rawVideoPath: string | undefined;
let passed = false;

test.beforeAll(async () => {
  ep = await setupEpisode({
    slug: '07-instrument-waveform-designer',
    title: 'Episode 7 — Instrument & Source Waveform Pattern Designer',
    app: 'playground',
    narrationLines: Object.values(NARRATION),
  });
});

test.beforeEach(({}, testInfo) => {
  ep?.demo.startSection(testInfo.title);
});

test.afterEach(async ({ page }, testInfo) => {
  const video = page.video();
  if (video) {
    rawVideoPath = await video.path();
  }
  passed = testInfo.status === 'passed';
  ep?.demo.endSection(passed ? 'passed' : 'failed', testInfo.duration);
});

test.afterAll(async () => {
  await ep?.stopAll(passed, rawVideoPath);
});

test('Episode 7: Instrument Waveform Designer, Persistent Library & Sheet Music Bridge', async ({ page }) => {
  if (!ep) throw new Error('Episode context not initialized');
  const { demo, narrator, appUrl } = ep;
  const paced = narrator.enabled;

  const cspViolations: string[] = [];
  page.on('console', (msg) => {
    if (/Content Security Policy/i.test(msg.text())) {
      cspViolations.push(msg.text());
    }
  });

  narrator.start();
  await installDemoCursor(page, paced);
  await ep.audio.install(page);

  await showIntroSplash(page, narrator, {
    badge: 'Episode 7',
    title: 'Instrument & Waveform Designer',
    subtitle: 'Freehand cycle drawing, 16-harmonic drawbars, multi-step waveform patterns, and Sheet Music integration.',
    commands: ['Source Waveform', '16 Harmonics', 'Waveform Patterns', 'My Instruments'],
  });

  await page.goto(appUrl);
  const status = page.locator('tartlet-player').locator('span[aria-live]');
  await expect(status).toHaveText(/Ready:/);

  const instPanel = page.locator('#panel-instrument');
  await expect(instPanel).toBeVisible();
  await instPanel.scrollIntoViewIfNeeded();

  await narrator.say(page, NARRATION.intro);
  await demo.capture(
    page,
    'instrument-panel-initial',
    'Tartlet Playground with the Instrument & Source Waveform Pattern Designer panel in the right dock.',
  );

  await narrator.speakDuring(page, NARRATION.sculptWave, async () => {
    await demoClick(page, instPanel.locator('[data-inst-preset="reed"]'), paced, 350);

    // Drag across the oscilloscope canvas to sculpt the source waveform freehand
    const waveBox = await instPanel.locator('#inst-wave').boundingBox();
    if (waveBox) {
      await page.mouse.move(waveBox.x + waveBox.width * 0.15, waveBox.y + waveBox.height * 0.25);
      await page.mouse.down();
      await page.mouse.move(waveBox.x + waveBox.width * 0.45, waveBox.y + waveBox.height * 0.2, { steps: 8 });
      await page.mouse.move(waveBox.x + waveBox.width * 0.78, waveBox.y + waveBox.height * 0.78, { steps: 8 });
      await page.mouse.up();
    }
    await narrator.pause(page, 350);

    // Adjust a couple of harmonic drawbars
    const harmBox = await instPanel.locator('#inst-harmonics').boundingBox();
    if (harmBox) {
      await page.mouse.click(harmBox.x + harmBox.width * 0.16, harmBox.y + harmBox.height * 0.22);
      await narrator.pause(page, 250);
      await page.mouse.click(harmBox.x + harmBox.width * 0.34, harmBox.y + harmBox.height * 0.3);
    }
    await narrator.pause(page, 400);
  });
  await demo.capture(
    page,
    'waveform-sculpted',
    'Freehand source waveform drawing synced live with the 16-harmonic drawbars and generated .timbre(...) patch.',
  );

  await narrator.speakDuring(page, NARRATION.waveformPattern, async () => {
    await demoClick(page, instPanel.locator('#inst-step-add'), paced, 350);
    await demoClick(page, instPanel.locator('[data-inst-preset="glass"]'), paced, 350);
    await demoClick(page, instPanel.locator('#inst-step-morph'), paced, 350);
    await expect(instPanel.locator('.inst-step')).toHaveCount(3);

    // Audition the multi-step waveform pattern and a keyboard note
    await demoClick(page, instPanel.locator('#inst-play-pattern'), paced, 400);
    await narrator.pause(page, 1200);
    await demoClick(page, instPanel.locator('.inst-key.white').first(), paced, 300);
    await narrator.pause(page, 500);
  });
  await demo.capture(
    page,
    'waveform-pattern-steps',
    'A 3-step morphed source waveform pattern ready for auditioning and live playback.',
  );

  await narrator.speakDuring(page, NARRATION.saveLibrary, async () => {
    const nameInput = instPanel.locator('#inst-name');
    await demoClick(page, nameInput, paced, 250);
    await nameInput.fill('');
    await demoType(page, nameInput, 'auroraLead', paced, 250);
    await demoClick(page, instPanel.locator('#inst-save'), paced, 400);
    await expect(instPanel.locator('#inst-lib-count')).toHaveText('1 saved');
    await expect(instPanel.locator('#inst-lib-list')).toContainText('auroraLead');
    await narrator.pause(page, 600);
  });
  await demo.capture(
    page,
    'instrument-saved-library',
    'Custom instrument saved to the persistent My Instruments browser library.',
  );

  await narrator.speakDuring(page, NARRATION.sheetMusic, async () => {
    const scorePanel = page.locator('#panel-score');
    await scorePanel.scrollIntoViewIfNeeded();
    const soundSel = scorePanel.locator('.ts-sound-sel').first();
    await expect(soundSel.locator('option[value="custom:auroraLead"]')).toHaveCount(1);
    await demoSelect(page, soundSel, 'custom:auroraLead', paced, 400);

    // Audition a note on the staff with the custom instrument and send to Tartlet Code
    await demoClick(page, scorePanel.locator('.ts-notehead').first(), paced, 350);
    await narrator.pause(page, 450);
    await demoClick(page, scorePanel.getByRole('button', { name: '▶ Play Score' }), paced, 450);
    await expect(status).toHaveText(/Playing|unavailable/);
    await expect(page.locator('#diag-badge')).toHaveText('No issues');
    await narrator.pause(page, 1800);
  });
  await demo.capture(
    page,
    'sheet-music-custom-instrument',
    'Saved custom instrument selected in Sheet Music Composer and playing through Tartlet with zero diagnostics.',
  );

  await narrator.say(page, NARRATION.closing);

  expect(cspViolations).toEqual([]);
  await ep.audio.flush(page);
  await showOutroSplash(page, narrator);
});
