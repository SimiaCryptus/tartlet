#!/usr/bin/env node
/**
 * Splits inline sketch `source` strings in album JSON files into dedicated `.tartlet` files
 * under `<albumsDir>/<album-slug>/<sketch-slug>.tartlet` and rewrites each sketch entry to
 * reference the external file via `"file": "<album-slug>/<sketch-slug>.tartlet"`.
 *
 * Idempotent: sketches that already use `"file"` without inline `"source"` are left untouched.
 *
 * Usage:
 *   node scripts/split-albums.mjs                  # split repo-root albums/
 *   node scripts/split-albums.mjs --dir path/to    # split a custom directory
 *   node scripts/split-albums.mjs --dry-run        # preview without writing
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

const { values: args } = parseArgs({
  options: {
    dir: { type: 'string', default: join(root, 'albums') },
    'dry-run': { type: 'boolean', default: false },
  },
});

const albumsDir = resolve(args.dir);
const dryRun = Boolean(args['dry-run']);

function slugify(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function uniqueSlug(base, used) {
  const clean = base || 'sketch';
  let candidate = clean;
  for (let n = 2; used.has(candidate); n++) {
    candidate = `${clean}-${String(n)}`;
  }
  used.add(candidate);
  return candidate;
}

const files = readdirSync(albumsDir)
  .filter((f) => f.endsWith('.json') && f !== 'manifest.json')
  .sort();

let albumsUpdated = 0;
let filesWritten = 0;
let sketchesSkipped = 0;

for (const file of files) {
  const albumPath = join(albumsDir, file);
  const raw = readFileSync(albumPath, 'utf8');
  const album = JSON.parse(raw);

  if (!album || typeof album !== 'object' || !Array.isArray(album.sketches)) {
    continue;
  }

  const albumSlug = slugify(album.id || basename(file, '.json')) || 'album';
  const albumSubdir = join(albumsDir, albumSlug);
  const used = new Set();

  // Reserve any already-referenced filenames in this album first.
  for (const s of album.sketches) {
    if (s && typeof s === 'object' && typeof s.file === 'string') {
      const existing = basename(s.file, '.tartlet');
      if (existing) used.add(existing);
    }
  }

  let modified = false;
  const nextSketches = [];

  for (const sketch of album.sketches) {
    if (!sketch || typeof sketch !== 'object') {
      nextSketches.push(sketch);
      continue;
    }

    const source =
      typeof sketch.source === 'string' ? sketch.source : typeof sketch.code === 'string' ? sketch.code : undefined;

    if (source === undefined || !source.trim()) {
      sketchesSkipped++;
      nextSketches.push(sketch);
      continue;
    }

    const existingFile = typeof sketch.file === 'string' && sketch.file.trim() ? sketch.file.trim() : undefined;
    const relFile =
      existingFile ?? `${albumSlug}/${uniqueSlug(slugify(sketch.id || sketch.name || 'sketch'), used)}.tartlet`;
    const outPath = join(albumsDir, relFile);
    const content = source.endsWith('\n') ? source : `${source}\n`;

    if (!dryRun) {
      mkdirSync(albumSubdir, { recursive: true });
      writeFileSync(outPath, content, 'utf8');
    }

    // Preserve property order, replacing `source`/`code` in-place with `file`.
    const next = {};
    let placedFile = false;
    for (const [k, v] of Object.entries(sketch)) {
      if (k === 'source' || k === 'code') {
        if (!placedFile) {
          next.file = relFile;
          placedFile = true;
        }
        continue;
      }
      if (k === 'file') {
        if (!placedFile) {
          next.file = relFile;
          placedFile = true;
        }
        continue;
      }
      next[k] = v;
    }
    if (!placedFile) next.file = relFile;

    nextSketches.push(next);
    filesWritten++;
    modified = true;
  }

  if (modified) {
    album.sketches = nextSketches;
    if (!dryRun) {
      writeFileSync(albumPath, `${JSON.stringify(album, null, 2)}\n`, 'utf8');
    }
    albumsUpdated++;
  }
}

console.log(
  `${dryRun ? '[dry-run] ' : ''}Split ${String(albumsUpdated)} album(s), wrote ${String(filesWritten)} .tartlet file(s) (${String(sketchesSkipped)} already external/skipped) in ${albumsDir}`,
);
