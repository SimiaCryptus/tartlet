import { existsSync } from "node:fs";
import path from "node:path";
import {
  createDemoHarness,
  DemoNarrator,
  DemoReport,
  DemoTimeline,
  demoClick,
  demoSelect,
  demoType,
  installDemoCursor,
  setActiveTimeline,
  startStaticServer,
  type StaticServer,
} from "@cognotik/e2e-demo-kit";
import { PageAudioCapture } from "./pageAudioCapture.ts";

export { demoClick, demoSelect, demoType, installDemoCursor };

export type TartletApp =
  | "playground"
  | "sfx-demo"
  | "synth-keyboard"
  | "theremin";

const PROJECT_NAME = "Tartlet";
const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const TOKENS_CSS_PATH = path.join(
  REPO_ROOT,
  "apps",
  "playground",
  "src",
  "tokens.css",
);

export const harness = createDemoHarness({
  projectName: PROJECT_NAME,
  brandLabel: "Tartlet · Music Runtime",
  repoRoot: REPO_ROOT,
  repoUrl: "https://github.com/SimiaCryptus/tartlet",
  installCmd: "pnpm install && pnpm --filter playground dev",
  tokensCssPath: TOKENS_CSS_PATH,
});

export const {
  DEMO_ROOT,
  SERIES_DIR,
  showIntroSplash,
  showOutroSplash,
  buildSeriesIndex,
} = harness;

async function startStaticAppServer(app: TartletApp): Promise<StaticServer> {
  const distDir = path.join(REPO_ROOT, "apps", app, "dist");
  const indexHtml = path.join(distDir, "index.html");
  if (!existsSync(indexHtml)) {
    throw new Error(
      `Built app bundle not found at ${indexHtml}. Run "pnpm build" in tools/tartlet first.`,
    );
  }
  return startStaticServer({
    rootDir: distDir,
    mimeTypes: {
      ".webmanifest": "application/manifest+json; charset=utf-8",
      ".txt": "text/plain; charset=utf-8",
    },
  });
}

export interface EpisodeContext {
  slug: string;
  title: string;
  app: TartletApp;
  appUrl: string;
  demo: DemoReport;
  narrator: DemoNarrator;
  timeline: DemoTimeline;
  audio: PageAudioCapture;
  stopAll: (passed: boolean, rawVideoPath?: string) => Promise<void>;
}

export async function setupEpisode(options: {
  slug: string;
  title: string;
  app: TartletApp;
  narrationLines: readonly string[];
}): Promise<EpisodeContext> {
  const episodeDir = path.join(SERIES_DIR, options.slug);
  const timeline = new DemoTimeline({
    slug: options.slug,
    title: options.title,
    projectName: PROJECT_NAME,
  });
  const demo = new DemoReport({
    demoDir: episodeDir,
    demoRoot: DEMO_ROOT,
    slug: options.slug,
    title: options.title,
    projectName: PROJECT_NAME,
    tokensCssPath: TOKENS_CSS_PATH,
    timeline,
  });
  const narrator = new DemoNarrator({ timeline });
  const audio = new PageAudioCapture(narrator.enabled);

  demo.init();
  setActiveTimeline(timeline);
  // Prerender all TTS clips BEFORE Playwright starts recording video
  await narrator.prerender(options.narrationLines);

  if (process.env.DEMO_THEME?.trim()) {
    demo.setTheme(process.env.DEMO_THEME.trim());
  }

  const server = await startStaticAppServer(options.app);

  return {
    slug: options.slug,
    title: options.title,
    app: options.app,
    appUrl: server.url,
    demo,
    narrator,
    timeline,
    audio,
    stopAll: async (passed: boolean, rawVideoPath?: string) => {
      try {
        if (passed && narrator.enabled && rawVideoPath) {
          const pageTracks = audio.writeTracks(
            narrator.getTempDir(),
            narrator.getStartEpochMs(),
          );
          if (pageTracks.length > 0) {
            const summary = pageTracks
              .map(
                (t) =>
                  `${t.durationSec.toFixed(1)}s @+${(t.startMs / 1000).toFixed(1)}s (peak ${t.peakAbs.toFixed(2)})`,
              )
              .join(", ");
            console.log(
              `[audio] Captured ${String(pageTracks.length)} page audio track(s): ${summary}`,
            );
          } else {
            console.warn(
              `[audio] Warning: no non-silent Web Audio captured for ${options.slug}`,
            );
          }
          const composed = narrator.composeVideo(
            rawVideoPath,
            demo.demoDir,
            "video",
            pageTracks,
          );
          demo.setVideo({
            videoRelPath: path.basename(composed.videoPath),
            srtRelPath: path.basename(composed.srtPath),
            vttRelPath: path.basename(composed.vttPath),
            ttsProvider: composed.provider,
            ttsVoice: composed.voice,
            ttsModel: composed.model,
            durationSec: composed.durationSec,
            cueCount: composed.cueCount,
          });
          timeline.setVideoInfo({
            videoRelPath: path.basename(composed.videoPath),
            srtRelPath: path.basename(composed.srtPath),
            vttRelPath: path.basename(composed.vttPath),
            durationMs: Math.round(composed.durationSec * 1000),
            rawVideoDurationMs: composed.rawVideoDurationMs,
          });
        }
      } finally {
        const timelinePath = timeline.write(demo.demoDir, "timeline.json");
        demo.setTimelineFile(path.basename(timelinePath));
        setActiveTimeline(null);
        narrator.cleanup();
        demo.write();
        await server.stop();
      }
    },
  };
}
