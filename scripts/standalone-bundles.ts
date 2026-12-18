// Builds Tartlet's two zero-dependency standalone ES module bundles using Vite's library mode:
//   - tartlet.mjs        (Node 22+ CLI: check, sanity, events, ir, prompt, samples, corpus)
//   - tartlet-player.mjs (Browser runtime: <tartlet-player>, core pipeline, Web Audio, samples)
import { build as viteBuild } from 'vite';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PKGS_DIR = fileURLToPath(new URL('../packages/', import.meta.url));
const CLI_ENTRY = fileURLToPath(new URL('../packages/cli/src/main.ts', import.meta.url));
const PLAYER_ENTRY = fileURLToPath(new URL('./player-entry.ts', import.meta.url));

function packageAliases(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(PKGS_DIR)
      .filter((name) => existsSync(`${PKGS_DIR}${name}/src/index.ts`))
      .map((name) => [`@tartlet/${name}`, `${PKGS_DIR}${name}/src/index.ts`]),
  );
}

interface RollupOutputItemLike {
  readonly type: string;
  readonly fileName?: string;
  readonly code?: string;
  readonly source?: string | Uint8Array;
}

interface RollupOutputLike {
  readonly output: readonly RollupOutputItemLike[];
}

function collectOutputs(result: unknown): readonly RollupOutputItemLike[] {
  const outputs = Array.isArray(result) ? (result as RollupOutputLike[]) : [result as RollupOutputLike];
  return outputs.flatMap((out) => out.output);
}

function extractCode(result: unknown, label: string): string {
  for (const item of collectOutputs(result)) {
    if (item.type === 'chunk' && typeof item.code === 'string') return item.code;
  }
  throw new Error(`Failed to extract bundled code for ${label}`);
}

const WORKER_BLOB_HELPER = [
  'const __tartletWorkerBlobUrls = new Map();',
  'function __tartletWorkerBlobUrl(key, source) {',
  '  let url = __tartletWorkerBlobUrls.get(key);',
  '  if (!url) {',
  '    url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));',
  '    __tartletWorkerBlobUrls.set(key, url);',
  '  }',
  '  return url;',
  '}',
].join('\n');

function inlineEmittedWorkers(result: unknown, code: string): string {
  const assets = new Map<string, string>();
  for (const item of collectOutputs(result)) {
    if (item.type === 'asset' && typeof item.fileName === 'string' && item.source !== undefined) {
      const text = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8');
      assets.set(item.fileName, text);
    }
  }
  if (assets.size === 0) return code;

  const rewritten = code.replace(
    /new URL\(\s*(?:\/\*[\s\S]*?\*\/\s*)?["']\/(assets\/[^"']+)["']\s*,\s*import\.meta\.url\s*\)/g,
    (match, assetPath: string) => {
      const source = assets.get(assetPath);
      if (source === undefined) return match;
      return `__tartletWorkerBlobUrl(${JSON.stringify(assetPath)}, ${JSON.stringify(source)})`;
    },
  );

  if (/["']\/assets\/[^"']*worker[^"']*\.js["']/.test(rewritten)) {
    throw new Error('Standalone tartlet-player.mjs still references an external /assets/ worker');
  }

  return rewritten !== code ? `${WORKER_BLOB_HELPER}\n${rewritten}` : rewritten;
}

export async function buildStandaloneCli(): Promise<string> {
  const result = await viteBuild({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: packageAliases() },
    build: {
      write: false,
      target: 'node22',
      minify: false,
      lib: {
        entry: CLI_ENTRY,
        formats: ['es'],
        fileName: () => 'tartlet.mjs',
      },
      rollupOptions: {
        external: [/^node:/],
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });
  const code = extractCode(result, 'tartlet.mjs').replace(/^#!.*\r?\n/, '');
  const banner = [
    '#!/usr/bin/env node',
    '// Tartlet Standalone Node.js CLI & Offline Audio Renderer — single-file zero-dependency bundle.',
    '// Download: https://tartlet.cognotik.com/tartlet.mjs',
    '// Docs:     https://tartlet.cognotik.com/cli.html (raw: https://tartlet.cognotik.com/cli.md)',
    '// Usage:    node tartlet.mjs --help',
    '',
  ].join('\n');
  return `${banner}${code}`;
}

export async function buildStandalonePlayer(): Promise<string> {
  const result = await viteBuild({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: packageAliases() },
    build: {
      write: false,
      target: 'es2022',
      minify: 'esbuild',
      lib: {
        entry: PLAYER_ENTRY,
        formats: ['es'],
        fileName: () => 'tartlet-player.mjs',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });
  const code = extractCode(result, 'tartlet-player.mjs');
  return inlineEmittedWorkers(result, code);
}
