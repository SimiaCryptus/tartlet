#!/usr/bin/env node
// Tartlet standalone Node.js CLI:
// parse | check | validate | render | sanity | events | ir | share | prompt | samples | corpus
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, formatDuration, locator, pieceLength, repairPayload } from '@tartlet/check';
import { compile, sanity } from '@tartlet/core';
import { encodeProgram } from '@tartlet/ir';
import { systemPrompt } from '@tartlet/registry';
import { parse } from '@tartlet/syntax';
import { parseDecimal, rat, toJson } from '@tartlet/time';
import { classify, extractCode, summarise, type Classification } from './corpus';
import { encodeMp3FromWav, renderAudio, renderToWavBytes } from './render';
import { importSamples, listCollection, verifyCollection } from './samples';

export const CLI_VERSION = '0.2.0';
const DEFAULT_PLAYGROUND_BASE = 'https://tartlet.cognotik.com/';

export interface CliIo {
  readonly readStdin?: () => string;
  readonly stdout?: (chunk: string | Uint8Array) => void;
  readonly stderr?: (chunk: string) => void;
}

const OPTS = { documentId: 'cli', blobIndex: '0' };

const HELP_TEXT = `Tartlet CLI v${CLI_VERSION} — deterministic Strudel-family music toolchain

Usage:
  tartlet <command> [file|-] [options]

Commands:
  parse <file|->        Parse source into syntax tree (AST) & syntax diagnostics
  check <file|->        Type-check & diagnose a composition (alias: validate)
  validate <file|->     Validate a composition (supports --strict and --sanity)
  render <file|->       Synthesize audio offline to WAV or MP3
  sanity <file|->       Compile & check event density, silence, pitch range & length
  events <file|->       Query discrete musical events in cycle interval [begin, end)
  ir <file|->           Emit canonical encoded Music IR JSON
  share <file|->        Generate a clickable Tartlet Playground URL (#src=...)
  prompt                Print registry-generated LLM language cheatsheet
  samples <subcmd>      Manage local sample collections (import | verify | list)
  corpus <runs-dir>     Classify LLM generation corpus outputs

Common options:
  -o, --out <path>      Write output to <path> instead of stdout ("-" for stdout)
  --json                Emit machine-readable JSON on stdout
  -h, --help            Print help text and exit 0
  -v, --version         Print version and exit 0

Pass "-" as <file> to read Tartlet source from stdin.

Examples:
  tartlet parse song.tartlet --json
  tartlet validate song.tartlet --strict --sanity --json
  tartlet render song.tartlet -o song.wav --cycles 4 --normalize
  tartlet render song.tartlet -o song.mp3 --seconds 15 --bitrate 192k
  tartlet share song.tartlet
  tartlet prompt
`;

const COMMAND_HELP: Readonly<Record<string, string>> = {
  parse: `Usage: tartlet parse <file|-> [--json] [-o <path>]

Parse a Tartlet source file into its concrete syntax tree (AST) and lexer/parser diagnostics.
Exits 0 if there are no syntax diagnostics, 1 if syntax errors are present, 2 on usage/IO error.
`,
  check: `Usage: tartlet check <file|-> [--min-seconds <n>] [--all] [--strict] [--sanity] [--cycles <n>] [--json] [-o <path>]
Alias: tartlet validate <file|-> [...]

Parse, type-check, and diagnose a Tartlet composition.
  --min-seconds <n>   Require piece duration >= <n> seconds (surfaces W-SONG-SHORT)
  --all               Include benign/informational diagnostics in repair payload
  --strict            Treat warning diagnostics as failures (exit 1)
  --sanity            Also run the sanity checker over --cycles (default 4)
  --cycles <n>        Cycles to inspect when --sanity is set (default 4, max 4096)
  --json              Emit structured JSON diagnostics (or { diagnostics, length, sanity } with --sanity)
`,
  validate: `Usage: tartlet validate <file|-> [--min-seconds <n>] [--all] [--strict] [--sanity] [--cycles <n>] [--json] [-o <path>]

Alias for "tartlet check". Parse, type-check, and optionally sanity-check a composition.
`,
  render: `Usage: tartlet render <file|-> [-o <path>] [options]

Synthesize a Tartlet composition offline to stereo WAV (pure JS) or MP3 (via ffmpeg on PATH).
  -o, --out <path>       Output file path (.wav or .mp3). Omit or use "-" to write audio bytes to stdout
  --format <wav|mp3>     Output format (auto-detected from -o extension, default: wav)
  --cycles <n>           Render exactly <n> cycles (overrides piece length)
  --seconds <n>          Render exactly <n> seconds of content (overrides piece length)
  --tail <seconds>       Release/reverb tail appended after content (default: 1.0, max 10)
  --sample-rate <hz>     Sample rate in Hz (default: 44100, range 8000..96000)
  --bit-depth <16|24|32> WAV bit depth (16/24-bit PCM or 32-bit float; default: 16)
  --bitrate <rate>       MP3 bitrate passed to ffmpeg (default: 192k)
  --normalize            Peak-normalize output to -1 dBFS before safety limiting
  --seed <str>           Override deterministic seed
  --samples <dir>        Base directory for resolving local sample() WAV files
  --param <name=value>   Set a live param(...) control value (repeatable)
  --force                Render even if check reports error diagnostics
  --json                 Print render metadata JSON to stdout (requires -o <file>)
`,
  sanity: `Usage: tartlet sanity <file|-> [--cycles <n>] [-o <path>]

Compile and run the Tartlet sanity checker over <n> cycles (default 4, max 4096).
Exits 0 if report.ok is true, 1 otherwise.
`,
  events: `Usage: tartlet events <file|-> [begin] [end] [--json] [-o <path>]

Compile and query discrete musical events in [begin, end) (defaults: 0 to 1).
Prints NDJSON by default, or a single JSON array when --json is passed.
`,
  ir: `Usage: tartlet ir <file|-> [-o <path>]

Compile and emit canonical encoded Music IR JSON.
`,
  share: `Usage: tartlet share <file|-> [--base <url>] [--json]

Encode a Tartlet composition into a clickable Playground URL (#src=<base64url>).
  --base <url>   Override base URL (default: ${DEFAULT_PLAYGROUND_BASE})
  --json         Emit { url, bytes } as JSON
`,
  prompt: `Usage: tartlet prompt [-o <path>]

Print the registry-generated Tartlet LLM system prompt.
`,
  samples: `Usage:
  tartlet samples import <dir> --into <collection> [--bank <name>] [--license <spdx>] [--root <note>]
  tartlet samples verify <dir>
  tartlet samples list <dir> [--json]
`,
  corpus: `Usage: tartlet corpus <runs-dir>

Walk <runs-dir> for .json files with string "output", extract Tartlet code blocks, and print classification summary JSON.
`,
};

function walkJson(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walkJson(p) : p.endsWith('.json') ? [p] : [];
  });
}

function encodeBase64Url(source: string): string {
  return Buffer.from(source, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function getFlagValue(args: readonly string[], names: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === undefined) continue;
    for (const name of names) {
      if (a === name) return args[i + 1];
      if (a.startsWith(`${name}=`)) return a.slice(name.length + 1);
    }
  }
  return undefined;
}

function getAllFlagValues(args: readonly string[], names: readonly string[]): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === undefined) continue;
    for (const name of names) {
      if (a === name) {
        const next = args[i + 1];
        if (next !== undefined) values.push(next);
      } else if (a.startsWith(`${name}=`)) {
        values.push(a.slice(name.length + 1));
      }
    }
  }
  return values;
}

function hasFlag(args: readonly string[], names: readonly string[]): boolean {
  return args.some((a) => names.includes(a));
}

function getPositionals(args: readonly string[], valueFlags: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === undefined) continue;
    if (a === '--') {
      out.push(...args.slice(i + 1));
      break;
    }
    if (a === '-' || !a.startsWith('-')) {
      out.push(a);
      continue;
    }
    const eqIdx = a.indexOf('=');
    const flagName = eqIdx >= 0 ? a.slice(0, eqIdx) : a;
    if (eqIdx < 0 && valueFlags.has(flagName)) {
      i++; // skip flag's argument
    }
  }
  return out;
}

function parseParamOverrides(pairs: readonly string[]): ReadonlyMap<string, unknown> | undefined {
  if (pairs.length === 0) return undefined;
  const map = new Map<string, unknown>();
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) throw new Error(`Invalid --param "${pair}" (expected name=value)`);
    const key = pair.slice(0, eqIdx).trim();
    const raw = pair.slice(eqIdx + 1).trim();
    if (!key) throw new Error(`Invalid --param "${pair}" (empty parameter name)`);
    if (raw === 'true') map.set(key, true);
    else if (raw === 'false') map.set(key, false);
    else {
      const n = Number(raw);
      map.set(key, Number.isFinite(n) && raw !== '' ? n : raw);
    }
  }
  return map;
}

export function runCli(argv: readonly string[], io: CliIo = {}): number {
  const out = io.stdout ?? ((chunk: string | Uint8Array): void => void process.stdout.write(chunk));
  const err = io.stderr ?? ((chunk: string): void => void process.stderr.write(chunk));
  const readStdin = io.readStdin ?? ((): string => readFileSync(0, 'utf8'));

  const writeLine = (s: string): void => {
    out(`${s}\n`);
  };
  const errLine = (s: string): void => {
    err(`${s}\n`);
  };
  const writeTextOutput = (text: string, outPath: string | undefined): void => {
    if (outPath && outPath !== '-') {
      writeFileSync(outPath, `${text}\n`, 'utf8');
    } else {
      writeLine(text);
    }
  };
  const loadSource = (file: string | undefined): string | null => {
    if (!file) {
      errLine('missing file argument (pass a file path or "-" for stdin)');
      return null;
    }
    if (file === '-') return readStdin();
    return readFileSync(file, 'utf8');
  };

  const cmd = argv[0];
  const cmdArgs = argv.slice(1);

  if (!cmd || cmd === '-h' || cmd === '--help') {
    writeLine(HELP_TEXT.trimEnd());
    return 0;
  }
  if (cmd === '-v' || cmd === '--version') {
    writeLine(CLI_VERSION);
    return 0;
  }
  if (cmd === 'help') {
    const topic = cmdArgs[0];
    if (topic && topic in COMMAND_HELP) {
      writeLine((COMMAND_HELP[topic] ?? HELP_TEXT).trimEnd());
      return 0;
    }
    writeLine(HELP_TEXT.trimEnd());
    return 0;
  }
  if (hasFlag(cmdArgs, ['-h', '--help']) && cmd in COMMAND_HELP) {
    writeLine((COMMAND_HELP[cmd] ?? HELP_TEXT).trimEnd());
    return 0;
  }

  try {
    switch (cmd) {
      case 'parse': {
        const valueFlags = new Set(['-o', '--out']);
        const pos = getPositionals(cmdArgs, valueFlags);
        const src = loadSource(pos[0]);
        if (src === null) return 2;
        const outPath = getFlagValue(cmdArgs, ['-o', '--out']);
        const tree = parse(src);
        if (hasFlag(cmdArgs, ['--json'])) {
          const payload = {
            ok: tree.diagnostics.length === 0,
            statements: tree.statements,
            comments: tree.comments,
            diagnostics: tree.diagnostics,
          };
          writeTextOutput(JSON.stringify(payload, null, 2), outPath);
        } else {
          const lines = [
            `statements: ${String(tree.statements.length)}`,
            `comments: ${String(tree.comments.length)}`,
            `diagnostics: ${String(tree.diagnostics.length)}`,
          ];
          for (const d of tree.diagnostics) {
            lines.push(`  [${d.id}] ${d.message} (offset ${String(d.range.start)}..${String(d.range.end)})`);
          }
          writeTextOutput(lines.join('\n'), outPath);
        }
        return tree.diagnostics.length > 0 ? 1 : 0;
      }

      case 'check':
      case 'validate': {
        const valueFlags = new Set(['--min-seconds', '--cycles', '-o', '--out']);
        const pos = getPositionals(cmdArgs, valueFlags);
        const src = loadSource(pos[0]);
        if (src === null) return 2;
        const outPath = getFlagValue(cmdArgs, ['-o', '--out']);
        const minRaw = getFlagValue(cmdArgs, ['--min-seconds']);
        const min = minRaw !== undefined ? Number(minRaw) : NaN;
        const target = Number.isFinite(min) && min > 0 ? min : undefined;
        const strict = hasFlag(cmdArgs, ['--strict']);
        const runSanity = hasFlag(cmdArgs, ['--sanity']);
        const cyclesRaw = getFlagValue(cmdArgs, ['--cycles']);
        const askedCycles = cyclesRaw !== undefined ? Number(cyclesRaw) : 4;
        const cycles = Number.isInteger(askedCycles) && askedCycles > 0 ? Math.min(askedCycles, 4096) : 4;

        const r = check(src, { ...OPTS, ...(target !== undefined ? { minSeconds: target } : {}) });
        const sanityReport = runSanity
          ? sanity(compile(r.program, { locate: locator(src), ...OPTS }), cycles)
          : undefined;
        const len = pieceLength(r.program, sanityReport?.periods);

        if (hasFlag(cmdArgs, ['--json'])) {
          if (runSanity) {
            writeTextOutput(
              JSON.stringify(
                {
                  ok:
                    !r.diagnostics.some((d) => d.severity === 'error' || (strict && d.severity === 'warning')) &&
                    (sanityReport?.ok ?? true),
                  diagnostics: r.diagnostics,
                  length: len && { ...len, text: formatDuration(len.seconds) },
                  sanity: sanityReport,
                },
                null,
                2,
              ),
              outPath,
            );
          } else {
            writeTextOutput(JSON.stringify(r.diagnostics, null, 2), outPath);
          }
        } else {
          const parts: string[] = [
            repairPayload(r, {
              includeBenign: hasFlag(cmdArgs, ['--all']),
              ...(target !== undefined ? { show: ['W-SONG-SHORT'] } : {}),
            }),
          ];
          if (len) {
            parts.push(`piece: ${String(Math.round(len.cycles * 1000) / 1000)} cycles, ${formatDuration(len.seconds)}`);
          }
          if (sanityReport) {
            parts.push(
              `sanity (${String(cycles)} cycles): ${sanityReport.ok ? 'ok' : 'failed'} (${String(sanityReport.totalEvents)} events)`,
            );
          }
          writeTextOutput(parts.join('\n'), outPath);
        }

        const hasError = r.diagnostics.some((d) => d.severity === 'error');
        const hasWarn = strict && r.diagnostics.some((d) => d.severity === 'warning');
        const sanityFailed = sanityReport !== undefined && !sanityReport.ok;
        return hasError || hasWarn || sanityFailed ? 1 : 0;
      }

      case 'render': {
        const valueFlags = new Set([
          '-o',
          '--out',
          '--format',
          '--cycles',
          '--seconds',
          '--tail',
          '--sample-rate',
          '--bit-depth',
          '--bitrate',
          '--seed',
          '--samples',
          '--param',
        ]);
        const pos = getPositionals(cmdArgs, valueFlags);
        const src = loadSource(pos[0]);
        if (src === null) return 2;

        const outPath = getFlagValue(cmdArgs, ['-o', '--out']);
        const formatArg = getFlagValue(cmdArgs, ['--format'])?.toLowerCase();
        const ext = outPath && outPath !== '-' ? extname(outPath).toLowerCase() : '';
        const format = formatArg ?? (ext === '.mp3' ? 'mp3' : 'wav');
        if (format !== 'wav' && format !== 'mp3') {
          errLine(`unsupported --format "${format}" (expected wav or mp3)`);
          return 2;
        }

        const parseOptNum = (flag: string): number | undefined => {
          const raw = getFlagValue(cmdArgs, [flag]);
          if (raw === undefined) return undefined;
          const n = Number(raw);
          if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid ${flag} value "${raw}"`);
          return n;
        };

        const cycles = parseOptNum('--cycles');
        const seconds = parseOptNum('--seconds');
        const tailSeconds = parseOptNum('--tail');
        const sampleRate = parseOptNum('--sample-rate');
        const bitDepthRaw = getFlagValue(cmdArgs, ['--bit-depth']);
        let bitDepth: 16 | 24 | 32 = 16;
        if (bitDepthRaw !== undefined) {
          if (bitDepthRaw === '16') bitDepth = 16;
          else if (bitDepthRaw === '24') bitDepth = 24;
          else if (bitDepthRaw === '32') bitDepth = 32;
          else {
            errLine(`unsupported --bit-depth "${bitDepthRaw}" (expected 16, 24, or 32)`);
            return 2;
          }
        }
        const bitrate = getFlagValue(cmdArgs, ['--bitrate']) ?? '192k';
        const seed = getFlagValue(cmdArgs, ['--seed']);
        const samplesDir = getFlagValue(cmdArgs, ['--samples']);
        const controls = parseParamOverrides(getAllFlagValues(cmdArgs, ['--param']));
        const normalize = hasFlag(cmdArgs, ['--normalize']);
        const force = hasFlag(cmdArgs, ['--force']);
        const json = hasFlag(cmdArgs, ['--json']);

        const rendered = renderAudio(src, {
          ...(sampleRate !== undefined ? { sampleRate } : {}),
          ...(cycles !== undefined ? { cycles } : {}),
          ...(seconds !== undefined ? { seconds } : {}),
          ...(tailSeconds !== undefined ? { tailSeconds } : {}),
          ...(seed !== undefined ? { seed } : {}),
          ...(samplesDir !== undefined ? { samplesDir } : {}),
          ...(controls !== undefined ? { controls } : {}),
          normalize,
          ...OPTS,
        });

        const errors = rendered.diagnostics.filter((d) => d.severity === 'error');
        if (errors.length > 0 && !force) {
          errLine(
            `composition has ${String(errors.length)} error(s); fix them or pass --force to render muted/partial output`,
          );
          for (const d of errors) errLine(`  [${d.id}] ${d.message}`);
          return 1;
        }

        const wavBytes = renderToWavBytes(rendered, bitDepth);
        const audioBytes = format === 'mp3' ? encodeMp3FromWav(wavBytes, { bitrate }) : wavBytes;

        if (!outPath || outPath === '-') {
          if (json) {
            errLine('--json requires -o <path> so audio bytes do not collide with JSON on stdout');
            return 2;
          }
          out(audioBytes);
          return 0;
        }

        writeFileSync(outPath, audioBytes);
        const meta = {
          output: outPath,
          format,
          sampleRate: rendered.sampleRate,
          channels: 2,
          ...(format === 'wav' ? { bitDepth } : { bitrate }),
          durationSeconds: Math.round(rendered.durationSeconds * 1000) / 1000,
          contentSeconds: Math.round(rendered.contentSeconds * 1000) / 1000,
          cycles: Math.round(rendered.cycles * 1000) / 1000,
          eventCount: rendered.eventCount,
          peak: Math.round(rendered.peak * 10000) / 10000,
          rms: Math.round(rendered.rms * 10000) / 10000,
          bytes: audioBytes.byteLength,
          diagnostics: rendered.diagnostics.length,
        };
        if (json) {
          writeLine(JSON.stringify(meta, null, 2));
        } else {
          writeLine(
            `rendered ${outPath} (${format.toUpperCase()}, ${String(rendered.sampleRate)} Hz, ${formatDuration(rendered.durationSeconds)}, ${String(rendered.eventCount)} events, ${String(audioBytes.byteLength)} bytes)`,
          );
        }
        return 0;
      }

      case 'ir': {
        const valueFlags = new Set(['-o', '--out']);
        const pos = getPositionals(cmdArgs, valueFlags);
        const src = loadSource(pos[0]);
        if (src === null) return 2;
        const outPath = getFlagValue(cmdArgs, ['-o', '--out']);
        writeTextOutput(encodeProgram(check(src, OPTS).program), outPath);
        return 0;
      }

      case 'events': {
        const valueFlags = new Set(['-o', '--out']);
        const pos = getPositionals(cmdArgs, valueFlags);
        const src = loadSource(pos[0]);
        if (src === null) return 2;
        const outPath = getFlagValue(cmdArgs, ['-o', '--out']);
        const b = parseDecimal(pos[1] ?? '0') ?? rat(0);
        const e = parseDecimal(pos[2] ?? '1') ?? rat(1);
        const p = compile(check(src, OPTS).program, { locate: locator(src), ...OPTS });
        const rows = p.query({ begin: b, end: e }, { provenance: false }).events.map((ev) => ({
          whole: ev.whole && [toJson(ev.whole.begin), toJson(ev.whole.end)],
          part: [toJson(ev.part.begin), toJson(ev.part.end)],
          value: ev.value,
        }));
        if (hasFlag(cmdArgs, ['--json'])) {
          writeTextOutput(JSON.stringify(rows, null, 2), outPath);
        } else {
          const text = rows.map((row) => JSON.stringify(row)).join('\n');
          if (outPath && outPath !== '-') writeFileSync(outPath, text ? `${text}\n` : '', 'utf8');
          else if (text) writeLine(text);
        }
        return 0;
      }

      case 'sanity': {
        const valueFlags = new Set(['--cycles', '-o', '--out']);
        const pos = getPositionals(cmdArgs, valueFlags);
        const src = loadSource(pos[0]);
        if (src === null) return 2;
        const outPath = getFlagValue(cmdArgs, ['-o', '--out']);
        const cyclesRaw = getFlagValue(cmdArgs, ['--cycles']);
        const asked = cyclesRaw !== undefined ? Number(cyclesRaw) : 4;
        const cycles = Number.isInteger(asked) && asked > 0 ? Math.min(asked, 4096) : 4;
        const program = check(src, OPTS).program;
        const report = sanity(compile(program, { locate: locator(src), ...OPTS }), cycles);
        const len = pieceLength(program, report.periods);
        writeTextOutput(
          JSON.stringify({ ...report, length: len && { ...len, text: formatDuration(len.seconds) } }, null, 2),
          outPath,
        );
        return report.ok ? 0 : 1;
      }

      case 'share': {
        const valueFlags = new Set(['--base', '-o', '--out']);
        const pos = getPositionals(cmdArgs, valueFlags);
        const src = loadSource(pos[0]);
        if (src === null) return 2;
        const outPath = getFlagValue(cmdArgs, ['-o', '--out']);
        const baseRaw = getFlagValue(cmdArgs, ['--base']) ?? DEFAULT_PLAYGROUND_BASE;
        const base = baseRaw.endsWith('/') ? baseRaw : `${baseRaw}/`;
        const trimmed = src.trim();
        const url = trimmed ? `${base}#src=${encodeBase64Url(src)}` : base;
        if (hasFlag(cmdArgs, ['--json'])) {
          writeTextOutput(JSON.stringify({ url, bytes: Buffer.byteLength(src, 'utf8') }, null, 2), outPath);
        } else {
          writeTextOutput(url, outPath);
        }
        return 0;
      }

      case 'corpus': {
        const dir = cmdArgs[0];
        if (!dir) {
          errLine('usage: tartlet corpus <runs-dir>');
          return 2;
        }
        const results: Classification[] = [];
        for (const path of walkJson(dir)) {
          const rec = JSON.parse(readFileSync(path, 'utf8')) as { output?: unknown };
          if (typeof rec.output !== 'string') continue;
          results.push(classify(extractCode(rec.output)));
        }
        const s = summarise(results);
        writeLine(JSON.stringify({ total: s.total, buckets: s.buckets, top: s.ranking.slice(0, 50) }, null, 2));
        return 0;
      }

      case 'prompt': {
        const outPath = getFlagValue(cmdArgs, ['-o', '--out']);
        writeTextOutput(systemPrompt(), outPath);
        return 0;
      }

      case 'samples': {
        const sub = cmdArgs[0];
        const rest = cmdArgs.slice(1);
        const target = rest[0];
        const flag = (n: string): string | undefined => getFlagValue(rest, [`--${n}`]);
        if (sub === 'import') {
          const into = flag('into');
          if (!target || !into) {
            errLine(
              'usage: tartlet samples import <dir> --into <collection> [--bank b] [--license spdx] [--root note]',
            );
            return 2;
          }
          const bank = flag('bank');
          const license = flag('license');
          const root = flag('root');
          const lines = importSamples(target, {
            into,
            ...(bank !== undefined ? { bank } : {}),
            ...(license !== undefined ? { license } : {}),
            ...(root !== undefined ? { root } : {}),
          });
          for (const line of lines) writeLine(line);
          return 0;
        }
        if (sub === 'verify' && target) {
          const problems = verifyCollection(target);
          for (const p of problems) writeLine(p);
          writeLine(problems.length === 0 ? 'collection ok' : `${String(problems.length)} problem(s)`);
          return problems.length === 0 ? 0 : 1;
        }
        if (sub === 'list' && target) {
          const rows = listCollection(target);
          if (hasFlag(rest, ['--json'])) writeLine(JSON.stringify(rows, null, 2));
          else {
            for (const r of rows) {
              const roots = r.roots.length > 0 ? ` roots ${r.roots.join(',')}` : '';
              writeLine(`${r.bank}/${r.name}  ${r.kind}  ${String(r.takes)} take(s)${roots}  ${r.license}`);
            }
          }
          return 0;
        }
        errLine('usage: tartlet samples <import|verify|list> <dir> [...]');
        return 2;
      }

      default:
        errLine(`unknown command "${cmd}". Run "tartlet --help" for usage.`);
        return 2;
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    errLine(`error: ${msg}`);
    return 2;
  }
}

export { encodeMp3FromWav, renderAudio, renderToWavBytes } from './render';
export type { Mp3Options, RenderOptions, RenderResult } from './render';

function isDirectRun(): boolean {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(argv1) === resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectRun()) {
  process.exitCode = runCli(process.argv.slice(2));
}
