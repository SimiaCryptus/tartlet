import { test, expect } from "@playwright/test";
import {
  demoClick,
  demoSelect,
  installDemoCursor,
  setupEpisode,
  showIntroSplash,
  showOutroSplash,
  type EpisodeContext,
} from "../fixtures/demoHarness";

const NARRATION = {
  intro:
    "Our final app is a continuous-pitch Theremin built on Tartlet's live updateVoice API, canvas aurora visuals, and tonal pitch quantization.",
  glideField:
    "Slide across the two-dimensional stage to bend pitch horizontally and swell volume vertically, watching the HUD readouts update in real time.",
  snapAndLab:
    "Enable Snap to quantize pitch to a musical scale, then open the Sound Lab drawer to switch to a vocal Aah timbre.",
  holdAndJam:
    "Close the lab, toggle Hold to sustain an expressive drone, and hit Jam to layer Tartlet's live-coupled accompaniment.",
  stopClosing:
    "Press Stop to silence every voice cleanly. That wraps up our tour of the Tartlet music runtime!",
} as const;

let ep: EpisodeContext | undefined;
let rawVideoPath: string | undefined;
let passed = false;

test.beforeAll(async () => {
  ep = await setupEpisode({
    slug: "05-theremin-expression",
    title: "Episode 5 — Continuous-Pitch Theremin & Accompaniment",
    app: "theremin",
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

test("Episode 5: Continuous-pitch theremin, scale snap, and accompaniment", async ({
  page,
}) => {
  if (!ep) throw new Error("Episode context not initialized");
  const { demo, narrator, appUrl } = ep;
  const paced = narrator.enabled;

  narrator.start();
  await installDemoCursor(page, paced);
  await ep.audio.install(page);

  await showIntroSplash(page, narrator, {
    badge: "Episode 5",
    title: "Expressive Theremin",
    subtitle:
      "Continuous 2D voice modulation, pitch quantization, vocal timbres, and Tartlet accompaniment.",
    commands: ["updateVoice()", "Scale Snap", "Hold + Jam"],
  });

  await page.goto(appUrl);
  const app = page.locator("#app");
  const field = page.locator("#theremin-field");
  await expect(app).toHaveAttribute("data-active", "false");

  await narrator.say(page, NARRATION.intro);
  await demo.capture(
    page,
    "theremin-initial",
    "Continuous-pitch Theremin stage ready for 2D pointer or touch input.",
  );

  const box = await field.boundingBox();
  if (!box) throw new Error("Theremin field bounding box unavailable");

  await narrator.speakDuring(page, NARRATION.glideField, async () => {
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.52);
    await page.mouse.down();
    await expect(app).toHaveAttribute("data-active", "true");
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.35, {
      steps: paced ? 18 : 2,
    });
    await page.mouse.move(box.x + box.width * 0.76, box.y + box.height * 0.28, {
      steps: paced ? 18 : 2,
    });
    await expect(page.locator("#readout-hz")).toHaveText(/\d/);
  });
  await demo.capture(
    page,
    "theremin-active-glide",
    "Active 2D glide sweeping frequency, note name, volume, and tone meters live.",
  );
  await page.mouse.up();

  await narrator.speakDuring(page, NARRATION.snapAndLab, async () => {
    await demoClick(page, page.locator("#snap-btn"), paced, 350);
    await expect(page.locator("#snap-btn")).toHaveAttribute("aria-pressed", "true");
    await demoClick(page, page.locator("#settings-btn"), paced, 400);
    await expect(page.locator("#settings-sheet")).toHaveAttribute(
      "data-open",
      "true",
    );
    await demoSelect(page, page.locator("#timbre"), "aah", paced, 400);
  });
  await demo.capture(
    page,
    "theremin-sound-lab",
    "Sound Lab drawer open with scale snap active and Voice — Aah timbre selected.",
  );

  await narrator.speakDuring(page, NARRATION.holdAndJam, async () => {
    await demoClick(page, page.locator("#sheet-close"), paced, 350);
    await expect(page.locator("#settings-sheet")).toHaveAttribute(
      "data-open",
      "false",
    );
    await demoClick(page, page.locator("#hold-btn"), paced, 350);
    await expect(page.locator("#hold-btn")).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.35);
    await page.mouse.down();
    await page.mouse.up();
    await expect(app).toHaveAttribute("data-active", "true");

    await demoClick(page, page.locator("#jam-btn"), paced, 400);
    await expect(page.locator("#jam-btn")).toHaveAttribute("aria-pressed", "true");
    await narrator.pause(page, 1800);
  });
  await demo.capture(
    page,
    "theremin-hold-and-jam",
    "Sustained vocal drone snapped to the scale with Tartlet Jam accompaniment running.",
  );

  await narrator.speakDuring(page, NARRATION.stopClosing, async () => {
    await demoClick(page, page.locator("#panic-btn"), paced, 400);
    await expect(app).toHaveAttribute("data-active", "false");
    await expect(page.locator("#hold-btn")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  await ep.audio.flush(page);
  await showOutroSplash(page, narrator);
});
