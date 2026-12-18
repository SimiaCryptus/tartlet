import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parseWav } from '@tartlet/samples';
import { CLI_VERSION, renderAudio, runCli } from '../src/main';

const SAMPLE_TRACK = `setcpm(120 / 4);
$: s("bd ~ sd ~, hh*4").gain(0.7);
$: note("<c3 e3 g3 b3>").s("sawtooth").lpf(1200).room(0.25).gain(0.5);
`;

const BROKEN_TRACK = `setcpm(120 / 4);
$: note("c3").nonexistentTransform(42);
`;

const SYNTAX_ERROR_TRACK = `for (let i = 0; i < 3; i++) {}`;

const temps: string[] = [];
function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tartlet-cli-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length > 0) {
    const dir = temps.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function invoke(
  argv: string[],
  stdinText = '',
): { code: number; stdout: string; stdoutBytes: Uint8Array; stderr: string } {
  const outChunks: Uint8Array[] = [];
  let errText = '';
  const code = runCli(argv, {
    readStdin: () => stdinText,
    stdout: (chunk) => {
      outChunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
    },
    stderr: (chunk) => {
      errText += chunk;
    },
  });
  const merged = Buffer.concat(outChunks);
  return {
    code,
    stdout: merged.toString('utf8'),
    stdoutBytes: new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength),
    stderr: errText,
  };
}

describe('tartlet CLI', () => {
  it('prints help and version', () => {
    const h = invoke(['--help']);
    expect(h.code).toBe(0);
    expect(h.stdout).toContain('render <file|->');
    expect(h.stdout).toContain('validate <file|->');
    expect(h.stdout).toContain('parse <file|->');

    const rh = invoke(['render', '--help']);
    expect(rh.code).toBe(0);
    expect(rh.stdout).toContain('--format <wav|mp3>');

    const v = invoke(['--version']);
    expect(v.code).toBe(0);
    expect(v.stdout.trim()).toBe(CLI_VERSION);

    const bad = invoke(['nope']);
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain('unknown command');
  });

  it('parses valid and invalid source via stdin and --json', () => {
    const ok = invoke(['parse', '-', '--json'], SAMPLE_TRACK);
    expect(ok.code).toBe(0);
    const parsed = JSON.parse(ok.stdout) as { ok: boolean; statements: unknown[]; diagnostics: unknown[] };
    expect(parsed.ok).toBe(true);
    expect(parsed.statements.length).toBeGreaterThanOrEqual(3);
    expect(parsed.diagnostics).toHaveLength(0);

    const bad = invoke(['parse', '-', '--json'], SYNTAX_ERROR_TRACK);
    expect(bad.code).toBe(1);
    const badParsed = JSON.parse(bad.stdout) as { ok: boolean; diagnostics: { id: string }[] };
    expect(badParsed.ok).toBe(false);
    expect(badParsed.diagnostics.length).toBeGreaterThan(0);
  });

  it('validates compositions with check / validate, --sanity, and --json', () => {
    const ok = invoke(['validate', '-', '--sanity', '--cycles', '2', '--json'], SAMPLE_TRACK);
    expect(ok.code).toBe(0);
    const report = JSON.parse(ok.stdout) as {
      ok: boolean;
      diagnostics: unknown[];
      sanity: { ok: boolean; totalEvents: number };
    };
    expect(report.ok).toBe(true);
    expect(report.sanity.ok).toBe(true);
    expect(report.sanity.totalEvents).toBeGreaterThan(0);

    const bad = invoke(['check', '-', '--json'], BROKEN_TRACK);
    expect(bad.code).toBe(1);
    const diags = JSON.parse(bad.stdout) as { severity: string }[];
    expect(diags.some((d) => d.severity === 'error')).toBe(true);
  });

  it('generates Playground share links and queries events / ir / prompt', () => {
    const shared = invoke(['share', '-', '--json'], SAMPLE_TRACK);
    expect(shared.code).toBe(0);
    const payload = JSON.parse(shared.stdout) as { url: string; bytes: number };
    expect(payload.url.startsWith('https://tartlet.cognotik.com/#src=')).toBe(true);
    const encoded = payload.url.split('#src=')[1] ?? '';
    const decoded = Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    expect(decoded).toBe(SAMPLE_TRACK);

    const ev = invoke(['events', '-', '0', '1', '--json'], SAMPLE_TRACK);
    expect(ev.code).toBe(0);
    const rows = JSON.parse(ev.stdout) as unknown[];
    expect(rows.length).toBeGreaterThan(0);

    const ir = invoke(['ir', '-'], SAMPLE_TRACK);
    expect(ir.code).toBe(0);
    expect(ir.stdout).toContain('tartlet/');

    const prompt = invoke(['prompt']);
    expect(prompt.code).toBe(0);
    expect(prompt.stdout.length).toBeGreaterThan(100);
  });

  it('renders deterministic stereo WAV files (file output and stdout pipe)', () => {
    const dir = makeTmpDir();
    const srcPath = join(dir, 'track.tartlet');
    const wavPath = join(dir, 'track.wav');
    writeFileSync(srcPath, SAMPLE_TRACK, 'utf8');

    const res = invoke([
      'render',
      srcPath,
      '-o',
      wavPath,
      '--cycles',
      '2',
      '--sample-rate',
      '22050',
      '--normalize',
      '--json',
    ]);
    expect(res.code).toBe(0);
    const meta = JSON.parse(res.stdout) as {
      format: string;
      sampleRate: number;
      channels: number;
      eventCount: number;
      peak: number;
      rms: number;
      bytes: number;
    };
    expect(meta.format).toBe('wav');
    expect(meta.sampleRate).toBe(22050);
    expect(meta.channels).toBe(2);
    expect(meta.eventCount).toBeGreaterThan(0);
    expect(meta.peak).toBeGreaterThan(0.2);
    expect(meta.rms).toBeGreaterThan(0.01);

    const wavBytes = readFileSync(wavPath);
    expect(wavBytes.byteLength).toBe(meta.bytes);
    const parsed = parseWav(wavBytes);
    expect(parsed.sampleRate).toBe(22050);
    expect(parsed.channels).toHaveLength(2);
    expect(parsed.channels[0]!.length).toBeGreaterThan(22050);

    // Determinism check: identical inputs produce identical PCM samples
    const a = renderAudio(SAMPLE_TRACK, { cycles: 1, sampleRate: 16000 });
    const b = renderAudio(SAMPLE_TRACK, { cycles: 1, sampleRate: 16000 });
    expect(a.channels[0]).toEqual(b.channels[0]);
    expect(a.channels[1]).toEqual(b.channels[1]);

    // Stdout binary piping
    const piped = invoke(['render', '-', '--cycles', '1', '--sample-rate', '16000'], SAMPLE_TRACK);
    expect(piped.code).toBe(0);
    expect(Buffer.from(piped.stdoutBytes.subarray(0, 4)).toString('ascii')).toBe('RIFF');
  });

  it('refuses to render broken compositions unless --force is given', () => {
    const dir = makeTmpDir();
    const wavPath = join(dir, 'broken.wav');
    const fail = invoke(['render', '-', '-o', wavPath, '--cycles', '1'], BROKEN_TRACK);
    expect(fail.code).toBe(1);
    expect(fail.stderr).toContain('error(s)');

    const forced = invoke(['render', '-', '-o', wavPath, '--cycles', '1', '--force'], BROKEN_TRACK);
    expect(forced.code).toBe(0);
  });

  it('renders MP3 files when ffmpeg is available on PATH', () => {
    const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
    if (!hasFfmpeg) return;

    const dir = makeTmpDir();
    const mp3Path = join(dir, 'track.mp3');
    const res = invoke(
      ['render', '-', '-o', mp3Path, '--seconds', '2', '--sample-rate', '22050', '--bitrate', '128k', '--json'],
      SAMPLE_TRACK,
    );
    expect(res.code).toBe(0);
    const meta = JSON.parse(res.stdout) as { format: string; bitrate: string; bytes: number };
    expect(meta.format).toBe('mp3');
    expect(meta.bitrate).toBe('128k');
    expect(meta.bytes).toBeGreaterThan(1000);
    const bytes = readFileSync(mp3Path);
    // MP3 starts with ID3 tag or MPEG frame sync (0xFF 0xE0..0xFF)
    const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
    const isFrameSync = bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0;
    expect(isId3 || isFrameSync).toBe(true);
  });

  it('validates and renders individual .tartlet files from the root albums/ catalog', () => {
    const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
    const dir = makeTmpDir();

    for (const rel of ['albums/presets/groove.tartlet', 'albums/binaural/beat-or-pulse.tartlet']) {
      const filePath = join(repoRoot, rel);
      const val = invoke(['validate', filePath, '--sanity', '--cycles', '4', '--json']);
      expect(val.code).toBe(0);
      const report = JSON.parse(val.stdout) as { ok: boolean; sanity: { ok: boolean; totalEvents: number } };
      expect(report.ok).toBe(true);
      expect(report.sanity.ok).toBe(true);
      expect(report.sanity.totalEvents).toBeGreaterThan(0);

      const wavPath = join(dir, `${rel.replace(/\//g, '-')}.wav`);
      const ren = invoke([
        'render',
        filePath,
        '-o',
        wavPath,
        '--cycles',
        '1',
        '--sample-rate',
        '16000',
        '--normalize',
        '--json',
      ]);
      expect(ren.code).toBe(0);
      const meta = JSON.parse(ren.stdout) as { format: string; bytes: number; eventCount: number };
      expect(meta.format).toBe('wav');
      expect(meta.eventCount).toBeGreaterThan(0);
      expect(meta.bytes).toBeGreaterThan(44);
      const parsed = parseWav(readFileSync(wavPath));
      expect(parsed.sampleRate).toBe(16000);
      expect(parsed.channels).toHaveLength(2);
    }
  });
});
