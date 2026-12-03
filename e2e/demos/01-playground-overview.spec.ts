import { test, expect } from "@playwright/test";
import {
  demoClick,
  installDemoCursor,
  setupEpisode,
  showIntroSplash,
  showOutroSplash,
  type EpisodeContext,
} from "../fixtures/demoHarness";

const NARRATION = {
  intro:
    "Welcome to Tartlet, a deterministic, sandbox-safe music runtime for Strudel-style compositions that never evaluates JavaScript.",
  play:
    "The playground opens with a three-track sketch ready to go. Press Play to hear the compiled pattern immediately.",
  liveEdit:
    "Edits apply live in the Monaco editor. Let's add a bright melodic arpeggio track and apply it on the fly.",
  graceful:
    "If a track contains a typo, Tartlet reports a precise diagnostic without crashing the page, and other tracks keep running.",
  resetAndSeed:
    "Click Reset to restore the clean sketch, then reroll the deterministic seed to explore reproducible rhythmic variations.",
  closing:
    "Every change runs inside a strict CSP sandbox with exact rational time and a built-in master safety limiter.",
} as const;

let ep: EpisodeContext | undefined;
let rawVideoPath: string | undefined;
let passed = false;

test.beforeAll(async () => {
  ep = await setupEpisode({
    slug: "01-playground-overview",
    title: "Episode 1 — Playground Overview & Live Editing",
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

test("Episode 1: Playground overview, live editing, and graceful diagnostics", async ({
  page,
}) => {
  if (!ep) throw new Error("Episode context not initialized");
  const { demo, narrator, appUrl } = ep;
  const paced = narrator.enabled;

  const cspViolations: string[] = [];
  page.on("console", (msg) => {
    if (/Content Security Policy/i.test(msg.text())) {
      cspViolations.push(msg.text());
    }
  });

  narrator.start();
  await installDemoCursor(page, paced);
  await ep.audio.install(page);

  await showIntroSplash(page, narrator, {
    badge: "Episode 1",
    title: "Playground Overview",
    subtitle:
      "Deterministic Strudel-style music in a sandboxed workspace with live editing and graceful diagnostics.",
    commands: ["Live Editor", "Exact Time", "Safe Diagnostics"],
  });

  await page.goto(appUrl);
  const status = page.locator("tartlet-player").locator("span[aria-live]");
  await expect(status).toHaveText(/Ready:/);
  await expect(page.locator("#diag-badge")).toHaveText("No issues");

  await narrator.say(page, NARRATION.intro);
  await demo.capture(
    page,
    "playground-initial",
    "Initial Tartlet Playground workspace with Albums dock, Player, and Monaco code editor.",
  );

  await narrator.speakDuring(page, NARRATION.play, async () => {
    await demoClick(
      page,
      page.locator("tartlet-player").getByRole("button", { name: "Play" }),
      paced,
      450,
    );
    await expect(status).toHaveText(/Playing|unavailable/);
    await narrator.pause(page, 1800);
  });
  await demo.capture(
    page,
    "playground-playing",
    "Active playback of the default three-track composition with zero issues.",
  );

  await narrator.speakDuring(page, NARRATION.liveEdit, async () => {
    await page.evaluate(() => {
      const ed = document.getElementById("editor") as HTMLTextAreaElement | null;
      if (!ed) return;
      ed.value = [
        "setcpm(96 / 4);",
        "$: s('bd*2 [~ bd] sd ~, hh*8').gain(0.75);",
        "$: note('<d2 d2 f2 c2>').s('sawtooth').lpf(650).release(0.2);",
        "$: n('<0 2 4 7 4 2>').scale('D:minor').s('triangle').room(0.45).delay(0.25);",
      ].join("\n");
      ed.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await demoClick(page, page.locator("#apply-btn"), paced, 450);
    await expect(page.locator("#diag-badge")).toHaveText("No issues");
    await narrator.pause(page, 1800);
  });
  await demo.capture(
    page,
    "live-edit-applied",
    "Edited four-line sketch compiled and applied live with zero diagnostics.",
  );

  await narrator.speakDuring(page, NARRATION.graceful, async () => {
    await page.evaluate(() => {
      const ed = document.getElementById("editor") as HTMLTextAreaElement | null;
      if (!ed) return;
      ed.value = [
        "setcpm(96 / 4);",
        "$: s('bd*2 [~ bd] sd ~, hh*8').gain(0.75);",
        "$: note('<d2 f2>').unknownEffect(999);",
      ].join("\n");
      ed.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await demoClick(page, page.locator("#apply-btn"), paced, 450);
    await expect(page.locator("#diag-badge")).toHaveText(/error|warning/i);
  });
  await demo.capture(
    page,
    "graceful-diagnostic",
    "Broken track surfaced in the diagnostics badge while valid tracks remain playable.",
  );

  await narrator.speakDuring(page, NARRATION.resetAndSeed, async () => {
    await demoClick(page, page.locator("#reset-btn"), paced, 400);
    await expect(page.locator("#diag-badge")).toHaveText("No issues");
    await demoClick(page, page.locator("#reroll-btn"), paced, 450);
    await expect(page.locator("#seed")).not.toHaveValue("");
  });
  await demo.capture(
    page,
    "reset-and-reroll",
    "Restored clean sketch with a newly rerolled deterministic seed.",
  );

  await narrator.say(page, NARRATION.closing);
  expect(cspViolations).toEqual([]);
  await ep.audio.flush(page);
  await showOutroSplash(page, narrator);
});
