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

interface RollupChunkLike {
  readonly type: string;
  readonly code?: string;
}

interface RollupOutputLike {
  readonly output: readonly RollupChunkLike[];
}

function extractCode(result: unknown, label: string): string {
  const outputs = Array.isArray(result) ? (result as RollupOutputLike[]) : [result as RollupOutputLike];
  for (const out of outputs) {
    for (const item of out.output) {
      if (item.type === 'chunk' && typeof item.code === 'string') return item.code;
    }
  }
  throw new Error(`Failed to extract bundled code for ${label}`);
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
  const code = extractCode(result, 'tartlet.mjs');
  return code.startsWith('#!') ? code : `#!/usr/bin/env node\n${code}`;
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
  return extractCode(result, 'tartlet-player.mjs');
}
