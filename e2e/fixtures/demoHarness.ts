import { createServer, type Server } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { DemoReport } from "../demoReport";
import { DemoNarrator } from "../narrator";
import { PageAudioCapture } from "./pageAudioCapture";
import { createSplashHelpers } from "./splash";
import { demoClick, demoSelect, demoType, installDemoCursor } from "./uiMotion";

export { demoClick, demoSelect, demoType, installDemoCursor };

export type TartletApp = "playground" | "sfx-demo" | "synth-keyboard" | "theremin";

const PROJECT_NAME = "Tartlet";
const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
export const DEMO_ROOT = path.join(REPO_ROOT, "demo");
export const SERIES_DIR = path.join(DEMO_ROOT, "series");
const TOKENS_CSS_PATH = path.join(
  REPO_ROOT,
  "apps",
  "playground",
  "src",
  "tokens.css",
);

const splash = createSplashHelpers({
  brandLabel: "Tartlet · Music Runtime",
  repoUrl: "https://github.com/SimiaCryptus/tartlet",
  installCmd: "pnpm install && pnpm --filter playground dev",
  tokensCssPath: TOKENS_CSS_PATH,
});

export const showIntroSplash: typeof splash.showIntroSplash = (...args) =>
  splash.showIntroSplash(...args);
export const showOutroSplash: typeof splash.showOutroSplash = (...args) =>
  splash.showOutroSplash(...args);

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wasm": "application/wasm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

interface StaticServerHandle {
  url: string;
  stop: () => Promise<void>;
}

async function startStaticAppServer(app: TartletApp): Promise<StaticServerHandle> {
  const distDir = path.join(REPO_ROOT, "apps", app, "dist");
  const indexHtml = path.join(distDir, "index.html");
  if (!existsSync(indexHtml)) {
    throw new Error(
      `Built app bundle not found at ${indexHtml}. Run "pnpm build" in tools/tartlet first.`,
    );
  }

  const server: Server = createServer((req, res) => {
    const rawUrl = (req.url ?? "/").split("?")[0] ?? "/";
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(rawUrl);
    } catch {
      res.writeHead(400);
      res.end("Bad Request");
      return;
    }

    const relPath = decodedPath.replace(/^\/+/, "");
    let filePath = path.resolve(distDir, relPath || "index.html");

    // Prevent directory traversal outside distDir
    if (!filePath.startsWith(distDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    if (existsSync(filePath) && statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }

    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(`Not found: ${decodedPath}`);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-cache",
    });
    res.end(readFileSync(filePath));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${String(addr.port)}/`;

  return {
    url,
    stop: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}

export interface EpisodeContext {
  slug: string;
  title: string;
  app: TartletApp;
  appUrl: string;
  demo: DemoReport;
  narrator: DemoNarrator;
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
  const demo = new DemoReport({
    demoDir: episodeDir,
    demoRoot: DEMO_ROOT,
    title: options.title,
    projectName: PROJECT_NAME,
    tokensCssPath: TOKENS_CSS_PATH,
  });
  const narrator = new DemoNarrator();
  const audio = new PageAudioCapture(narrator.enabled);

  demo.init();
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
            durationSec: composed.durationSec,
            cueCount: composed.cueCount,
          });
        }
      } finally {
        narrator.cleanup();
        demo.write();
        await server.stop();
      }
    },
  };
}
