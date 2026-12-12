import { rat, toNumber } from '@tartlet/time';
import { type ScoreDocument, freezeEventsToScore, lowerPartToScoreNode } from '@tartlet/score';

export interface MidiExportResult {
  readonly bytes: Uint8Array;
  readonly ppq: number;
  readonly roundedOnsets: number;
  readonly maxTickError: number;
}

function writeVarLen(out: number[], value: number): void {
  let v = Math.max(0, Math.floor(value));
  const buf: number[] = [v & 0x7f];
  v >>>= 7;
  while (v > 0) {
    buf.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  for (let i = buf.length - 1; i >= 0; i--) {
    const b = buf[i];
    if (b !== undefined) out.push(b);
  }
}

function pushU16BE(out: number[], v: number): void {
  out.push((v >>> 8) & 0xff, v & 0xff);
}

function pushU32BE(out: number[], v: number): void {
  out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

function pushAscii(out: number[], s: string): void {
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0x7f);
}

function buildTrackChunk(events: readonly { tick: number; data: readonly number[] }[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick);
  const body: number[] = [];
  let prevTick = 0;
  for (const ev of sorted) {
    const dt = Math.max(0, ev.tick - prevTick);
    writeVarLen(body, dt);
    for (const b of ev.data) body.push(b);
    prevTick = ev.tick;
  }
  // End of track meta event
  body.push(0x00, 0xff, 0x2f, 0x00);

  const chunk: number[] = [];
  pushAscii(chunk, 'MTrk');
  pushU32BE(chunk, body.length);
  for (const b of body) chunk.push(b);
  return chunk;
}

/** Export a ScoreDocument as a Standard MIDI File (SMF Type 1). Pure, deterministic. */
export function exportScoreToMidi(score: ScoreDocument, opts?: { ppq?: number }): MidiExportResult {
  const ppq = opts?.ppq ?? 480;
  const ticksPerWhole = ppq * 4;
  let roundedOnsets = 0;
  let maxTickError = 0;

  const tracks: number[][] = [];

  // Track 0: tempo + title meta track
  const metaEvents: { tick: number; data: number[] }[] = [];
  if (score.title) {
    const nameBytes: number[] = [];
    pushAscii(nameBytes, score.title);
    metaEvents.push({ tick: 0, data: [0xff, 0x03, nameBytes.length, ...nameBytes] });
  }
  const bpm = Math.max(20, Math.min(360, toNumber(score.defaultTempoBpm)));
  const usecPerQuarter = Math.round(60_000_000 / bpm);
  metaEvents.push({
    tick: 0,
    data: [0xff, 0x51, 0x03, (usecPerQuarter >>> 16) & 0xff, (usecPerQuarter >>> 8) & 0xff, usecPerQuarter & 0xff],
  });
  tracks.push(buildTrackChunk(metaEvents));

  // One track per part
  for (let pi = 0; pi < score.parts.length; pi++) {
    const part = score.parts[pi];
    if (!part) continue;
    const channel = pi >= 9 ? (pi + 1) % 16 : pi % 16; // skip GM channel 10 unless percussion
    const { node } = lowerPartToScoreNode(score, part, { loop: false });
    const evs: { tick: number; data: number[] }[] = [];
    const nameBytes: number[] = [];
    pushAscii(nameBytes, part.name || `Part ${String(pi + 1)}`);
    evs.push({ tick: 0, data: [0xff, 0x03, nameBytes.length, ...nameBytes] });

    for (const ev of node.events) {
      if (ev.midi === undefined) continue;
      const midi = Math.max(0, Math.min(127, Math.round(ev.midi)));
      const exactStart = toNumber(ev.begin) * ticksPerWhole;
      const exactEnd = toNumber(ev.end) * ticksPerWhole;
      const startTick = Math.round(exactStart);
      const endTick = Math.max(startTick + 1, Math.round(exactEnd));
      const err = Math.abs(exactStart - startTick);
      if (err > 1e-6) {
        roundedOnsets++;
        if (err > maxTickError) maxTickError = err;
      }
      const rawVel = typeof ev.controls?.velocity === 'number' ? ev.controls.velocity : 0.72;
      const vel = Math.max(1, Math.min(127, Math.round(rawVel * 127)));
      evs.push({ tick: startTick, data: [0x90 | channel, midi, vel] });
      evs.push({ tick: endTick, data: [0x80 | channel, midi, 0] });
    }
    tracks.push(buildTrackChunk(evs));
  }

  const out: number[] = [];
  pushAscii(out, 'MThd');
  pushU32BE(out, 6);
  pushU16BE(out, 1); // format 1
  pushU16BE(out, tracks.length);
  pushU16BE(out, ppq);
  for (const tr of tracks) {
    for (const b of tr) out.push(b);
  }

  return { bytes: new Uint8Array(out), ppq, roundedOnsets, maxTickError };
}

/** Import a Standard MIDI File (SMF Type 0 or 1) into an editable ScoreDocument. */
export function importMidiToScore(bytes: Uint8Array, opts?: { title?: string }): ScoreDocument {
  let pos = 0;
  const readU16 = (): number => {
    const v = ((bytes[pos] ?? 0) << 8) | (bytes[pos + 1] ?? 0);
    pos += 2;
    return v;
  };
  const readU32 = (): number => {
    const v =
      (((bytes[pos] ?? 0) << 24) >>> 0) |
      ((bytes[pos + 1] ?? 0) << 16) |
      ((bytes[pos + 2] ?? 0) << 8) |
      (bytes[pos + 3] ?? 0);
    pos += 4;
    return v >>> 0;
  };
  const readVarLen = (limit: number): number => {
    let val = 0;
    for (let i = 0; i < 4 && pos < limit; i++) {
      const b = bytes[pos++] ?? 0;
      val = (val << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return val;
  };

  if (bytes.length < 14 || bytes[0] !== 0x4d || bytes[1] !== 0x54 || bytes[2] !== 0x68 || bytes[3] !== 0x64) {
    throw new Error('Invalid MIDI file header');
  }
  pos = 4;
  const hdrLen = readU32();
  readU16(); // format
  const numTracks = readU16();
  const ppq = Math.max(1, readU16() & 0x7fff);
  pos = 8 + hdrLen;

  let bpm = 120;
  const ticksPerWhole = ppq * 4;
  const collected: {
    whole: { begin: ReturnType<typeof rat>; end: ReturnType<typeof rat> };
    value: Record<string, unknown>;
  }[] = [];

  for (let t = 0; t < numTracks && pos + 8 <= bytes.length; t++) {
    pos += 4; // 'MTrk'
    const trLen = readU32();
    const trEnd = Math.min(bytes.length, pos + trLen);
    let tick = 0;
    let runningStatus = 0;
    const active = new Map<number, { startTick: number; velocity: number }>();

    while (pos < trEnd) {
      tick += readVarLen(trEnd);
      let status = bytes[pos] ?? 0;
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos++;
        if (status < 0xf0) runningStatus = status;
      }
      if (status === 0xff) {
        const metaType = bytes[pos++] ?? 0;
        const len = readVarLen(trEnd);
        if (metaType === 0x51 && len === 3 && pos + 3 <= trEnd) {
          const usec = ((bytes[pos] ?? 0) << 16) | ((bytes[pos + 1] ?? 0) << 8) | (bytes[pos + 2] ?? 0);
          if (usec > 0) bpm = Math.round(60_000_000 / usec);
        }
        pos = Math.min(trEnd, pos + len);
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVarLen(trEnd);
        pos = Math.min(trEnd, pos + len);
      } else {
        const type = status & 0xf0;
        const d1 = bytes[pos++] ?? 0;
        const d2 = type === 0xc0 || type === 0xd0 ? 0 : (bytes[pos++] ?? 0);
        if (type === 0x90 && d2 > 0) {
          active.set(d1, { startTick: tick, velocity: d2 / 127 });
        } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
          const on = active.get(d1);
          if (on) {
            active.delete(d1);
            const endTick = Math.max(on.startTick + 1, tick);
            const val = Object.create(null) as Record<string, unknown>;
            val.note = { kind: 'midi', value: d1 };
            val.velocity = Math.round(on.velocity * 100) / 100;
            collected.push({
              whole: { begin: rat(on.startTick, ticksPerWhole), end: rat(endTick, ticksPerWhole) },
              value: val,
            });
          }
        }
      }
    }
    pos = trEnd;
  }

  let maxEndWhole = 1;
  for (const ev of collected) {
    const e = toNumber(ev.whole.end);
    if (e > maxEndWhole) maxEndWhole = e;
  }

  return freezeEventsToScore(collected, {
    title: opts?.title ?? 'Imported MIDI',
    measures: Math.max(1, Math.ceil(maxEndWhole)),
    tempoBpm: rat(bpm),
  });
}
