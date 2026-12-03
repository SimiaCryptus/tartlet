import { test, expect } from "@playwright/test";
import {
  demoClick,
  demoType,
  installDemoCursor,
  setupEpisode,
  showIntroSplash,
  showOutroSplash,
  type EpisodeContext,
} from "../fixtures/demoHarness";

const NARRATION = {
  intro:
    "Because Tartlet compiles tiny text patterns into Web Audio, it is ideal for procedural UI sound effects and calibrated audio clips.",
  buttons:
    "Each button declares a data-sfx attribute. Clicking Like, Success, or Notify compiles once and reveals the exact Tartlet source below.",
  padAndForm:
    "The click pad maps vertical position to pitch and horizontal position to stereo pan, while form toggles and typing trigger tactile cues.",
  customSfx:
    "You can also edit a custom sound effect inline and audition it with one click.",
  clipImport:
    "Tartlet can import raw WAV clips by URL, automatically resampling and retuning detuned samples to concert pitch at A4 equals 440 Hertz.",
  playCalibrated:
    "Once calibrated, the detuned chime plays cleanly in tune across chords, scales, and arpeggios.",
} as const;

let ep: EpisodeContext | undefined;
let rawVideoPath: string | undefined;
let passed = false;

test.beforeAll(async () => {
  ep = await setupEpisode({
    slug: "03-sfx-and-url-clips",
    title: "Episode 3 — UI Sound Effects & Calibrated URL Clips",
    app: "sfx-demo",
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
  passed = testInfo.status === "passed";
  ep?.demo.endSection(passed ? "passed" : "failed", testInfo.duration);
});

test.afterAll(async () => {
  await ep?.stopAll(passed, rawVideoPath);
});

test("Episode 3: UI sound effects and runtime-calibrated URL clips", async ({
  page,
}) => {
  if (!ep) throw new Error("Episode context not initialized");
  const { demo, narrator, appUrl } = ep;
  const paced = narrator.enabled;

  narrator.start();
  await installDemoCursor(page, paced);
  await ep.audio.install(page);

  await showIntroSplash(page, narrator, {
    badge: "Episode 3",
    title: "UI SFX & URL Clips",
    subtitle:
      "Procedural web sound effects and automatic WAV resampling & concert-pitch retuning.",
    commands: ["data-sfx", "Stereo Click Pad", "importClip()"],
  });

  await page.goto(appUrl);
  await expect(page.locator("h1")).toContainText("Sound effects with Tartlet");

  await narrator.say(page, NARRATION.intro);
  await demo.capture(
    page,
    "sfx-demo-overview",
    "Tartlet Sound Effects demo showing button triggers, click pad, form controls, and URL clip calibration.",
  );

  await narrator.speakDuring(page, NARRATION.buttons, async () => {
    await demoClick(page, page.locator('button[data-sfx="like"]'), paced, 350);
    await expect(page.locator("#last-name")).toHaveText("like");
    await demoClick(page, page.locator('button[data-sfx="success"]'), paced, 350);
    await expect(page.locator("#last-name")).toHaveText("success");
    await demoClick(page, page.locator('button[data-sfx="notify"]'), paced, 350);
    await expect(page.locator("#last-name")).toHaveText("notify");
  });
  await demo.capture(
    page,
    "sfx-buttons-source",
    "Triggered button SFX with its compiled Tartlet source displayed in the Last Sound panel.",
  );

  await narrator.speakDuring(page, NARRATION.padAndForm, async () => {
    const pad = page.locator("#pad");
    const box = await pad.boundingBox();
    if (box) {
      await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.7);
      await narrator.pause(page, 250);
      await page.mouse.click(box.x + box.width * 0.78, box.y + box.height * 0.25);
    }
    await demoClick(page, page.locator("#toggle"), paced, 350);
    await demoType(page, page.locator("#typing"), "Hello Tartlet!", paced, 250);
    await page.keyboard.press("Enter");
  });

  await narrator.speakDuring(page, NARRATION.customSfx, async () => {
    await demoClick(page, page.locator("#custom-play"), paced, 400);
    await expect(page.locator("#custom-diags")).toContainText("No issues.");
  });

  await narrator.speakDuring(page, NARRATION.clipImport, async () => {
    await demoClick(
      page,
      page.locator('button[data-demo-clip="chime"]'),
      paced,
      450,
    );
    await expect(page.locator("#clip-play-chord")).toBeEnabled();
    await expect(page.locator("#clip-readout")).toContainText(/Hz|cents|chime/i);
  });
  await demo.capture(
    page,
    "clip-calibrated",
    "Detuned 22 kHz WAV clip imported, resampled, and retuned to concert pitch.",
  );

  await narrator.speakDuring(page, NARRATION.playCalibrated, async () => {
    await demoClick(page, page.locator("#clip-play-chord"), paced, 600);
    await narrator.pause(page, 600);
    await demoClick(page, page.locator("#clip-play-scale"), paced, 600);
    await narrator.pause(page, 800);
    await demoClick(page, page.locator("#clip-play-arp"), paced, 600);
    await narrator.pause(page, 1400);
  });
  await demo.capture(
    page,
    "clip-arpeggio-played",
    "Calibrated URL clip played as a musical arpeggio via Tartlet source.",
  );

  await ep.audio.flush(page);
  await showOutroSplash(page, narrator);
});
