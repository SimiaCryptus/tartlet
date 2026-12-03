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
    "Tartlet Playground ships with dozens of curated albums, a play queue, a local library, QR sharing, and thirteen color themes.",
  searchCatalog:
    "Use the Albums dock to search across sketches by name, mood, or tag, then click any card to load it immediately.",
  queueAndRate:
    "Queue listed sketches for hands-free listening and jot down personal notes in the rating panel.",
  saveLibrary:
    "Save your favorite sketches into My Library with custom tags so you can export or share an entire album as JSON.",
  shareQr:
    "Click Share to generate a self-contained link and QR code. The entire sketch lives in the URL with no backend required.",
  themeAndHelp:
    "Finally, open the Theme menu to switch palettes — like Synthwave — or toggle the built-in language Cheat Sheet.",
} as const;

let ep: EpisodeContext | undefined;
let rawVideoPath: string | undefined;
let passed = false;

test.beforeAll(async () => {
  ep = await setupEpisode({
    slug: "02-albums-queue-library",
    title: "Episode 2 — Albums, Play Queue, Library & Themes",
    app: "playground",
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

test("Episode 2: Albums, play queue, library, QR sharing, and themes", async ({
  page,
}) => {
  if (!ep) throw new Error("Episode context not initialized");
  const { demo, narrator, appUrl } = ep;
  const paced = narrator.enabled;

  narrator.start();
  await installDemoCursor(page, paced);
  await ep.audio.install(page);

  await showIntroSplash(page, narrator, {
    badge: "Episode 2",
    title: "Albums, Queue & Themes",
    subtitle:
      "Browse curated albums, build a play queue, save to your library, share via QR, and customize themes.",
    commands: ["Albums", "Play Queue", "Share QR", "13 Themes"],
  });

  await page.goto(appUrl);
  await expect(page.locator("#presets button").first()).toBeVisible();

  await narrator.say(page, NARRATION.intro);

  await narrator.speakDuring(page, NARRATION.searchCatalog, async () => {
    await demoType(page, page.locator("#cat-search"), "binaural", paced, 300);
    await expect(page.locator("#presets button").first()).toBeVisible();
    await demoClick(page, page.locator("#presets button").first(), paced, 450);
  });
  await demo.capture(
    page,
    "catalog-search-loaded",
    "Filtered Albums catalog with a binaural sketch loaded into the player and editor.",
  );

  await narrator.speakDuring(page, NARRATION.queueAndRate, async () => {
    await demoClick(page, page.locator("#q-add-current"), paced, 400);
    await expect(page.locator("#q-list li").first()).toBeVisible();
    await demoClick(
      page,
      page.locator("tartlet-player").getByRole("button", { name: "Play" }),
      paced,
      400,
    );
    const pulseDialog = page.locator("#pulse-dialog");
    if (await pulseDialog.isVisible()) {
      await demoClick(page, page.locator("#pulse-play"), paced, 400);
    }
    await narrator.pause(page, 1800);
    await demoType(
      page,
      page.locator("#rating-comment"),
      "Great focus groove for coding sessions.",
      paced,
      250,
    );
  });
  await demo.capture(
    page,
    "queue-and-notes",
    "Sketch added to the Play Queue alongside saved personal rating notes.",
  );

  await narrator.speakDuring(page, NARRATION.saveLibrary, async () => {
    await demoType(page, page.locator("#lib-name"), "Focus Pulse", paced, 250);
    await demoType(page, page.locator("#lib-tags"), "binaural, focus", paced, 250);
    await demoClick(page, page.locator("#lib-save"), paced, 450);
    await expect(page.locator("#lib-count")).toHaveText("1 saved");
  });
  await demo.capture(
    page,
    "library-saved",
    "Custom sketch saved to My Library with tags and album export controls.",
  );

  await narrator.speakDuring(page, NARRATION.shareQr, async () => {
    await demoClick(page, page.locator("#share-btn"), paced, 450);
    await expect(page.locator("#share-dialog")).toBeVisible();
    await narrator.pause(page, 600);
  });
  await demo.capture(
    page,
    "share-qr-dialog",
    "Serverless Share dialog encoding the entire sketch in a link and QR code.",
  );
  await demoClick(
    page,
    page.locator("#share-dialog .dialog-close"),
    paced,
    300,
  );
  await expect(page.locator("#share-dialog")).toBeHidden();

  await narrator.speakDuring(page, NARRATION.themeAndHelp, async () => {
    await demoClick(page, page.locator("#theme-btn"), paced, 400);
    await demoClick(
      page,
      page.getByRole("menuitemradio", { name: /Synthwave/i }),
      paced,
      450,
    );
    await expect(page.locator("html")).toHaveAttribute("data-theme", "synthwave");
    await demoClick(page, page.locator("#help-btn"), paced, 400);
    await expect(page.locator("#cheatsheet")).toBeVisible();
  });
  await demo.capture(
    page,
    "synthwave-and-cheatsheet",
    "Playground switched to the Synthwave ThemeCAD palette with the Cheat Sheet dock open.",
  );

  await ep.audio.flush(page);
  await showOutroSplash(page, narrator);
});
