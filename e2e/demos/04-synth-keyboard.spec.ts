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
    "Tartlet also powers interactive instruments. This Neon Poly Synth drives tartlet-player live voices with scale-locked pads and instant parameter controls.",
  playPads:
    "Tap to unlock audio, then play polyphonic chords across the glowing scale-locked pads or your computer keyboard.",
  scaleAndWave:
    "Switch waveforms from Saw to Triangle, lock the grid to A minor pentatonic, and shift up an octave on the fly.",
  soundDrawer:
    "Open Sound Settings to audition curated patches like Glass Pad and Chip Pluck, with live Tone, Envelope, and Space sliders.",
  backingBeat:
    "Toggle the Beat button to launch a looping Tartlet backing pattern right underneath your live synth performance.",
  closing:
    "Every live note and backing loop runs through Tartlet's deterministic engine and master bus limiter. Hit Escape or All Notes Off to silence cleanly.",
} as const;

let ep: EpisodeContext | undefined;
let rawVideoPath: string | undefined;
let passed = false;

test.beforeAll(async () => {
  ep = await setupEpisode({
    slug: "04-synth-keyboard",
    title: "Episode 4 — Neon Poly Synth & Scale-Locked Pads",
    app: "synth-keyboard",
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

test("Episode 4: Neon poly synth, scale-locked pads, presets, and backing beat", async ({
  page,
}) => {
  if (!ep) throw new Error("Episode context not initialized");
  const { demo, narrator, appUrl } = ep;
  const paced = narrator.enabled;

  narrator.start();
  await installDemoCursor(page, paced);
  await ep.audio.install(page);

  await showIntroSplash(page, narrator, {
    badge: "Episode 4",
    title: "Neon Poly Synth",
    subtitle:
      "Multi-touch scale-locked pads, live presets, realtime param() sculpting, and Tartlet backing beat.",
    commands: ["Scale-Locked Pads", "Live Presets", "Backing Beat"],
  });

  await page.goto(appUrl);
  const startBtn = page.getByRole("button", { name: "Tap to play" });
  await expect(startBtn).toBeVisible();

  await narrator.say(page, NARRATION.intro);
  await demo.capture(
    page,
    "synth-welcome",
    "Neon Poly Synth launch screen ready to unlock Web Audio.",
  );

  await narrator.speakDuring(page, NARRATION.playPads, async () => {
    await demoClick(page, startBtn, paced, 400);
    await expect(startBtn).toBeHidden();
    const padC = page.getByRole("button", { name: /C4 \(key A\)/i });
    const box = await padC.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await narrator.pause(page, 400);
      await page.mouse.up();
    }
    await page.keyboard.down("a");
    await page.keyboard.down("d");
    await page.keyboard.down("g");
    await narrator.pause(page, 1400);
  });
  await demo.capture(
    page,
    "synth-chord-active",
    "Polyphonic C-major triad illuminated across the neon scale-locked pads.",
  );
  await page.keyboard.up("a");
  await page.keyboard.up("d");
  await page.keyboard.up("g");

  await narrator.speakDuring(page, NARRATION.scaleAndWave, async () => {
    await demoClick(
      page,
      page.getByRole("button", { name: "triangle wave" }),
      paced,
      350,
    );
    await demoSelect(page, page.getByRole("combobox", { name: "Key" }), "A", paced, 350);
    await demoSelect(
      page,
      page.getByRole("combobox", { name: "Scale" }),
      "minor pentatonic",
      paced,
      350,
    );
    await demoClick(
      page,
      page.getByRole("button", { name: /Octave up/i }),
      paced,
      350,
    );
  });
  await demo.capture(
    page,
    "synth-scale-locked",
    "Grid dynamically relabeled to A minor pentatonic on Triangle waveform.",
  );

  await narrator.speakDuring(page, NARRATION.soundDrawer, async () => {
    await demoClick(
      page,
      page.getByRole("button", { name: "Sound settings" }),
      paced,
      400,
    );
    const glassPad = page.getByRole("button", { name: /Glass Pad/i });
    await expect(glassPad).toBeVisible();
    await demoClick(page, glassPad, paced, 450);
  });
  await demo.capture(
    page,
    "synth-sound-settings",
    "Sound Settings drawer with curated presets and live Tone, Envelope, and Space sliders.",
  );
  await page.keyboard.press("Escape");

  await narrator.speakDuring(page, NARRATION.backingBeat, async () => {
    const beatBtn = page.getByRole("button", { name: "Beat" });
    await demoClick(page, beatBtn, paced, 450);
    await expect(beatBtn).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.down("a");
    await narrator.pause(page, 1200);
    await page.keyboard.up("a");
    await narrator.pause(page, 1200);
  });
  await demo.capture(
    page,
    "synth-beat-active",
    "Looping Tartlet backing beat running alongside the live polyphonic synth.",
  );

  await narrator.speakDuring(page, NARRATION.closing, async () => {
    await demoClick(
      page,
      page.getByRole("button", { name: /All notes off/i }),
      paced,
      400,
    );
  });

  await ep.audio.flush(page);
  await showOutroSplash(page, narrator);
});
