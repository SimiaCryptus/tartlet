import { test, expect } from '@playwright/test';
import {
  demoClick,
  installDemoCursor,
  setupEpisode,
  showIntroSplash,
  showOutroSplash,
  type EpisodeContext,
} from '../fixtures/demoHarness';

const NARRATION = {
  intro:
    'Welcome to Episode 6 of Tartlet. Beyond Strudel pattern expressions, Tartlet now includes a full interactive sheet-music editor, piano roll, and ABC notation workbench.',
  sheetView:
    'The Sheet Music panel opens with a two-part D minor nocturne, complete with key and time signatures, ties across barlines, dynamics, and hairpins — all stored in exact rational time.',
  editAndPlay:
    'Click any note to select and audition it live, shift pitches with the arrow keys, or add new measures. Press Play Score to hear the composition rendered through Tartlet.',
  pianoRoll:
    'Switch to the Piano Roll tab to inspect and edit the exact same canonical score on a keyboard grid, with instant bidirectional sync.',
  abcAndCode:
    'The ABC tab exposes a compact, human- and AI-friendly melody notation. Click Send to Tartlet Code to embed it via the native abc constructor and compose it with Tartlet synthesis and effects.',
  closing:
    'With Sheet Music, Piano Roll, ABC, Score JSON, MIDI, and MusicXML alongside Strudel patterns, Tartlet gives every melody the right form of expression.',
} as const;

let ep: EpisodeContext | undefined;
let rawVideoPath: string | undefined;
let passed = false;

test.beforeAll(async () => {
  ep = await setupEpisode({
    slug: '06-sheet-music-and-expressions',
    title: 'Episode 6 — Sheet-Music Editor & Multi-Expression Composition',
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

test('Episode 6: Sheet-Music Editor, Piano Roll, ABC Notation & Tartlet Code Bridge', async ({ page }) => {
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
    badge: 'Episode 6',
    title: 'Sheet Music & Multi-Expression',
    subtitle: 'Interactive staff engraving, Piano Roll, ABC notation, and canonical Score IR in exact rational time.',
    commands: ['Sheet Music', 'Piano Roll', 'ABC Notation', 'MIDI / MusicXML'],
  });

  await page.goto(appUrl);
  const status = page.locator('tartlet-player').locator('span[aria-live]');
  await expect(status).toHaveText(/Ready:/);

  const scorePanel = page.locator('#panel-score');
  await expect(scorePanel).toBeVisible();
  await scorePanel.scrollIntoViewIfNeeded();
  await expect(scorePanel.locator('.ts-sheet-svg')).toBeVisible();

  await narrator.say(page, NARRATION.intro);
  await demo.capture(
    page,
    'sheet-music-initial',
    'Tartlet Playground featuring the new interactive Sheet Music panel with Evening Nocturne in D Minor.',
  );

  await narrator.say(page, NARRATION.sheetView);

  await narrator.speakDuring(page, NARRATION.editAndPlay, async () => {
    // Select first notehead on the staff and audition it
    const firstNote = scorePanel.locator('.ts-notehead').first();
    await demoClick(page, firstNote, paced, 400);
    await page.keyboard.press('ArrowUp');
    await narrator.pause(page, 300);
    await page.keyboard.press('ArrowDown');
    await narrator.pause(page, 300);
    // Add a bar and play the score
    await demoClick(page, scorePanel.getByRole('button', { name: '+ Bar' }), paced, 350);
    await demoClick(page, scorePanel.getByRole('button', { name: '▶ Play Score' }), paced, 450);
    await expect(status).toHaveText(/Playing|unavailable/);
    await narrator.pause(page, 2200);
  });
  await demo.capture(
    page,
    'sheet-music-playing',
    'Interactive note editing, measure addition, and live playback of the score through Tartlet.',
  );

  await narrator.speakDuring(page, NARRATION.pianoRoll, async () => {
    await demoClick(page, scorePanel.getByRole('button', { name: 'Piano Roll' }), paced, 450);
    await expect(scorePanel.locator('.ts-roll-svg')).toBeVisible();
    await narrator.pause(page, 1000);
  });
  await demo.capture(
    page,
    'piano-roll-view',
    'Synchronized Piano Roll view over the exact same canonical ScoreDocument.',
  );

  await narrator.speakDuring(page, NARRATION.abcAndCode, async () => {
    await demoClick(page, scorePanel.getByRole('button', { name: 'ABC' }), paced, 450);
    await expect(scorePanel.locator('.ts-code-area')).toBeVisible();
    await narrator.pause(page, 900);
    await demoClick(page, scorePanel.getByRole('button', { name: '→ Tartlet Code' }), paced, 450);
    await expect(page.locator('#diag-badge')).toHaveText('No issues');
    await narrator.pause(page, 1200);
  });
  await demo.capture(
    page,
    'abc-and-tartlet-bridge',
    'ABC notation view and native abc(...) composition bridged into the Tartlet code editor with zero diagnostics.',
  );

  // Switch back to Sheet Music for a clean closing frame
  await demoClick(page, scorePanel.getByRole('button', { name: 'Sheet Music', exact: true }), paced, 300);
  await narrator.say(page, NARRATION.closing);

  expect(cspViolations).toEqual([]);
  await ep.audio.flush(page);
  await showOutroSplash(page, narrator);
});
