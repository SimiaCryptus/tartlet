import { defineConfig, type Plugin } from 'vite';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { getAllDocAssets, getDocAsset } from '../../scripts/docs-render';
import { buildStandaloneCli, buildStandalonePlayer } from '../../scripts/standalone-bundles';

// Load Google Drive build configuration in priority order:
//   1. process.env (CLI / CI environment variables)
//   2. .env (optional gitignored local override at repo root)
//   3. .env.defaults (committed public defaults for tartlet.cognotik.com)
function loadEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const parsed: Record<string, string> = {};
  for (const rawLine of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    parsed[key] = val;
  }
  return parsed;
}

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const driveEnv: Record<string, string | undefined> = {
  ...loadEnvFile(`${repoRoot}.env.defaults`),
  ...loadEnvFile(`${repoRoot}.env`),
  ...process.env,
};
const googleDefine = {
  __GOOGLE_CLIENT_ID__: JSON.stringify(driveEnv.GOOGLE_CLIENT_ID ?? ''),
  __GOOGLE_API_KEY__: JSON.stringify(driveEnv.GOOGLE_API_KEY ?? ''),
  __GOOGLE_APP_ID__: JSON.stringify(driveEnv.GOOGLE_APP_ID ?? ''),
};
// Mirror tsconfig.base.json `paths` so the build never depends on workspace linking.
const pkgs = fileURLToPath(new URL('../../packages/', import.meta.url));
const alias = Object.fromEntries(
  readdirSync(pkgs)
    .filter((name) => existsSync(`${pkgs}${name}/src/index.ts`))
    .map((name) => [`@tartlet/${name}`, `${pkgs}${name}/src/index.ts`]),
);
// Album catalog: repo-root albums/manifest.json lists the album files the playground fetches at
// runtime, along with dedicated .tartlet files referenced by album JSON entries.
const albumsDir = fileURLToPath(new URL('../../albums/', import.meta.url));
function albumFile(rel: string): string | undefined {
  if (rel.split('/').includes('..')) return undefined;
  const file = `${albumsDir}${rel}`;
  return existsSync(file) && statSync(file).isFile() ? file : undefined;
}
function albums(): Plugin {
  return {
    name: 'tartlet-albums',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0] ?? '';
        const rel = /\/albums\/([\w./-]+)$/.exec(path)?.[1];
        const file = rel === undefined ? undefined : albumFile(rel);
        if (rel === undefined || file === undefined) {
          next();
          return;
        }
        res.setHeader(
          'Content-Type',
          rel.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
        );
        res.end(readFileSync(file, 'utf8'));
      });
    },
    generateBundle() {
      if (!existsSync(albumsDir)) return;
      for (const rel of walkFiles(albumsDir)) {
        if (!rel.endsWith('.json') && !rel.endsWith('.tartlet')) continue;
        const file = albumFile(rel);
        if (file) {
          this.emitFile({
            type: 'asset',
            fileName: `albums/${rel}`,
            source: readFileSync(file, 'utf8'),
          });
        }
      }
    },
  };
}
// The shared sample collection (docs/samples.md §3.3): repo-root collection/ is served and
// copied under /samples/, next to the playground. Nothing is uploaded from the browser.
const collectionDir = fileURLToPath(new URL('../../collection/', import.meta.url));
function collectionFile(rel: string): string | undefined {
  if (rel.split('/').includes('..')) return undefined;
  const file = `${collectionDir}${rel}`;
  return existsSync(file) && statSync(file).isFile() ? file : undefined;
}
/** Every file under `dir` (which ends in `/`), as paths relative to it with `/` separators. */
function walkFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir).flatMap((name) => {
    const rel = `${prefix}${name}`;
    return statSync(`${dir}${name}`).isDirectory() ? walkFiles(`${dir}${name}/`, `${rel}/`) : [rel];
  });
}
function collection(): Plugin {
  return {
    name: 'tartlet-samples',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0] ?? '';
        const rel = /\/samples\/([\w./-]+)$/.exec(path)?.[1];
        const file = rel === undefined ? undefined : collectionFile(rel);
        if (rel === undefined || file === undefined) {
          next();
          return;
        }
        res.setHeader('Content-Type', rel.endsWith('.json') ? 'application/json' : 'audio/wav');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      if (!existsSync(collectionDir)) return;
      for (const rel of walkFiles(collectionDir)) {
        const file = collectionFile(rel);
        if (file) this.emitFile({ type: 'asset', fileName: `samples/${rel}`, source: readFileSync(file) });
      }
    },
  };
}

// Demo audio clips for URL clip import + runtime calibration (resample & retune).
// Generated deterministically as PCM16 WAVs so there are no binary fixtures in the repo.
function encodeDemoWav(sampleRate: number, samples: Float32Array): Buffer {
  const dataLen = samples.length * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i] ?? 0));
    buf.writeInt16LE(Math.round(x < 0 ? x * 0x8000 : x * 0x7fff), 44 + i * 2);
  }
  return buf;
}

function makeDetunedKalimbaWav(): Buffer {
  // 22050 Hz, quiet, 18 ms leading silence, DC offset, 334.5 Hz (E4 + 25.4 cents sharp).
  const sr = 22050;
  const lead = Math.round(sr * 0.018);
  const body = Math.round(sr * 0.65);
  const out = new Float32Array(lead + body);
  for (let i = 0; i < body; i++) {
    const t = i / sr;
    const env = Math.exp(-t * 4.5) * Math.min(1, t / 0.004);
    const tone =
      Math.sin(2 * Math.PI * 334.5 * t) +
      0.32 * Math.sin(2 * Math.PI * 669 * t) * Math.exp(-t * 7) +
      0.14 * Math.sin(2 * Math.PI * 1003.5 * t) * Math.exp(-t * 11);
    out[lead + i] = tone * env * 0.32 + 0.05;
  }
  return encodeDemoWav(sr, out);
}

function makeFlatBrassWav(): Buffer {
  // 32000 Hz, warm brass harmonic tone at 257.0 Hz (C4 - 30.9 cents flat).
  const sr = 32000;
  const body = Math.round(sr * 0.75);
  const out = new Float32Array(body);
  for (let i = 0; i < body; i++) {
    const t = i / sr;
    const attack = Math.min(1, t / 0.035);
    const decay = Math.exp(-t * 1.8);
    const tone =
      Math.sin(2 * Math.PI * 257 * t) +
      0.55 * Math.sin(2 * Math.PI * 514 * t) +
      0.3 * Math.sin(2 * Math.PI * 771 * t) +
      0.15 * Math.sin(2 * Math.PI * 1028 * t);
    out[i] = tone * attack * decay * 0.28;
  }
  return encodeDemoWav(sr, out);
}

function makeVinylPercWav(): Buffer {
  // 22050 Hz, unpitched crisp percussive hit with 12 ms leading silence.
  const sr = 22050;
  const lead = Math.round(sr * 0.012);
  const body = Math.round(sr * 0.22);
  const out = new Float32Array(lead + body);
  let s = 0x51a7c3d1;
  for (let i = 0; i < body; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const noise = ((s >>> 0) / 0xffffffff) * 2 - 1;
    const t = i / sr;
    out[lead + i] = noise * Math.exp(-t * 28) * 0.55;
  }
  return encodeDemoWav(sr, out);
}

const DEMO_CLIPS: Record<string, () => Buffer> = {
  'detuned-kalimba.wav': makeDetunedKalimbaWav,
  'flat-brass.wav': makeFlatBrassWav,
  'vinyl-perc.wav': makeVinylPercWav,
};

function demoClips(): Plugin {
  const cache = new Map<string, Buffer>();
  const get = (name: string): Buffer | undefined => {
    const make = DEMO_CLIPS[name];
    if (!make) return undefined;
    let wav = cache.get(name);
    if (!wav) {
      wav = make();
      cache.set(name, wav);
    }
    return wav;
  };
  return {
    name: 'tartlet-demo-clips',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0] ?? '';
        const name = /\/clips\/([\w-]+\.wav)$/.exec(path)?.[1];
        const wav = name ? get(name) : undefined;
        if (!wav) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'audio/wav');
        res.end(wav);
      });
    },
    generateBundle() {
      for (const name of Object.keys(DEMO_CLIPS)) {
        const wav = get(name);
        if (wav) this.emitFile({ type: 'asset', fileName: `clips/${name}`, source: wav });
      }
    },
  };
}

// ---- PWA: sw.js gets a precache list (app icons live in public/).

const swSource = fileURLToPath(new URL('./sw.js', import.meta.url));
function pwa(): Plugin {
  return {
    name: 'tartlet-pwa',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const hash = createHash('sha256');
      const files: string[] = [
        './',
        'manifest.webmanifest',
        'favicon.svg',
        'favicon-32.png',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
        'maskable-512.png',
      ];
      for (const [fileName, item] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
        if (
          fileName.endsWith('.map') ||
          fileName === 'sw.js' ||
          fileName === 'tartlet.mjs' ||
          fileName === 'tartlet-player.mjs' ||
          fileName.startsWith('samples/') ||
          fileName.startsWith('clips/open/') ||
          fileName.endsWith('.tartlet')
        )
          continue;
        files.push(fileName === 'index.html' ? './' : fileName);
        hash.update(fileName);
        hash.update(item.type === 'chunk' ? item.code : item.source);
      }
      const precache = [...new Set(files)];
      const sw = readFileSync(swSource, 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('/*__PRECACHE__*/ []', JSON.stringify(precache));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw });
    },
  };
}

// Production headers mirror Markdown2 (plan.md §3). There is no unsafe-eval or unsafe-inline.
// blob: is allowed for the safety worklet (ADR-003). Trusted Types are enforced from T1, once
// the worklet URL goes through a TT policy.
// connect-src includes the default Cognotik proxy used by the optional AI assistant; add your own
// server here if you point the assistant elsewhere (that server must also allow this origin via CORS).
// Albums mounted with ?album=<url> are fetched too: raw.githubusercontent.com is allowed by default;
// add any other album hosts here (they must also send CORS headers).
// media-src allows blob: so a recorded ringtone can be previewed before download.
// The service worker (sw.js), manifest and icons are same-origin, so 'self' covers them.
// style-src allows 'unsafe-inline' (styles only, never scripts) because the Monaco code editor creates
// <style> elements at runtime for its theme and decorations. Its worker and fonts are same-origin.
// When Trusted Types are enforced, allow Monaco's policies (e.g. trusted-types tartlet editorViewLayer ...).
// Google Identity Services, Picker, and Drive v3 APIs are allowed for optional Drive integration.
const CSP = [
  "default-src 'self'",
  "script-src 'self' blob: https://accounts.google.com/gsi/client https://apis.google.com https://www.gstatic.com",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://*.gstatic.com",
  "media-src 'self' blob:",
  "connect-src 'self' blob: data: https:",
  'frame-src https://accounts.google.com/gsi/ https://docs.google.com https://drive.google.com https://content.googleapis.com',
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');

function docs(): Plugin {
  return {
    name: 'tartlet-docs',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0] ?? '';
        const name = /^\/([a-z0-9-]+\.(?:md|html))$/i.exec(path)?.[1];
        const asset = name ? getDocAsset(name) : undefined;
        if (!asset) {
          next();
          return;
        }
        res.setHeader('Content-Type', asset.contentType);
        res.end(asset.source);
      });
    },
    generateBundle() {
      for (const asset of getAllDocAssets()) {
        this.emitFile({ type: 'asset', fileName: asset.fileName, source: asset.source });
      }
    },
  };
}

function standaloneBundles(): Plugin {
  let cliCache: Promise<string> | undefined;
  let playerCache: Promise<string> | undefined;
  const getCli = (): Promise<string> => (cliCache ??= buildStandaloneCli());
  const getPlayer = (): Promise<string> => (playerCache ??= buildStandalonePlayer());
  return {
    name: 'tartlet-standalone-bundles',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0] ?? '';
        if (path === '/tartlet.mjs' || path === '/tartlet-player.mjs') {
          const loader = path === '/tartlet.mjs' ? getCli() : getPlayer();
          void loader.then(
            (code) => {
              res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
              res.end(code);
            },
            (err: unknown) => {
              next(err);
            },
          );
          return;
        }
        next();
      });
    },
    async generateBundle() {
      const [cli, player] = await Promise.all([buildStandaloneCli(), buildStandalonePlayer()]);
      this.emitFile({ type: 'asset', fileName: 'tartlet.mjs', source: cli });
      this.emitFile({ type: 'asset', fileName: 'tartlet-player.mjs', source: player });
    },
  };
}

export default defineConfig({
  resolve: { alias },
  define: googleDefine,
  plugins: [albums(), collection(), demoClips(), docs(), standaloneBundles(), pwa()],
  preview: {
    headers: {
      'Content-Security-Policy': CSP,
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    },
  },
  // Workers are created with { type: 'module' }, so build them as ES modules (IIFE cannot code-split).
  worker: { format: 'es' },
  // Monaco is loaded lazily as its own large chunk.
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
