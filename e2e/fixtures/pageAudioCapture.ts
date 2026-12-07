import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";

export interface CapturedAudioTrack {
  audioPath: string;
  startMs: number;
  sampleRate: number;
  durationSec: number;
  peakAbs: number;
}

interface ContextBuffer {
  ctxId: number;
  sampleRate: number;
  startEpochMs: number;
  chunks: Buffer[];
  totalSamples: number; // stereo frames
  peakAbs: number;
}

function encodeStereoWav(sampleRate: number, pcmChunks: Buffer[]): Buffer {
  const dataLen = pcmChunks.reduce((sum, b) => sum + b.length, 0);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataLen, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(2, 22); // stereo
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 4, 28); // byte rate = sr * 2ch * 2bytes
  header.writeUInt16LE(4, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataLen, 40);
  return Buffer.concat([header, ...pcmChunks]);
}

/**
 * Captures all Web Audio API output routed to any AudioContext.destination on a
 * Playwright page. Uses a transparent AudioNode.prototype.connect tap installed
 * via page.addInitScript so it works with any Web Audio app without modifying
 * application source code.
 */
export class PageAudioCapture {
  private readonly enabled: boolean;
  private readonly buffers = new Map<number, ContextBuffer>();
  private installed = false;

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  async install(page: Page): Promise<void> {
    if (!this.enabled || this.installed) return;
    this.installed = true;

    await page.exposeFunction(
      "__tartletDemoAudioPush",
      (
        ctxId: number,
        sampleRate: number,
        blockStartWallMs: number,
        pcmBase64: string,
        peakAbs: number,
      ) => {
        const raw = Buffer.from(pcmBase64, "base64");
        let buf = this.buffers.get(ctxId);
        if (!buf) {
          buf = {
            ctxId,
            sampleRate,
            startEpochMs: blockStartWallMs,
            chunks: [],
            totalSamples: 0,
            peakAbs: 0,
          };
          this.buffers.set(ctxId, buf);
        }
        buf.chunks.push(raw);
        buf.totalSamples += raw.length / 4; // 2 channels * 2 bytes
        if (peakAbs > buf.peakAbs) {
          buf.peakAbs = peakAbs;
        }
      },
    );

    await page.addInitScript(() => {
      if (
        typeof AudioNode === "undefined" ||
        typeof AudioContext === "undefined"
      ) {
        return;
      }
      const win = window as unknown as {
        __tartletDemoAudioInstalled?: boolean;
        __tartletDemoAudioFlush?: () => void;
        __tartletDemoAudioPush?: (
          ctxId: number,
          sampleRate: number,
          blockStartWallMs: number,
          pcmBase64: string,
          peakAbs: number,
        ) => Promise<void>;
      };
      if (win.__tartletDemoAudioInstalled) return;
      win.__tartletDemoAudioInstalled = true;

      const proto = AudioNode.prototype as unknown as {
        connect: (this: AudioNode, ...args: unknown[]) => unknown;
        disconnect: (this: AudioNode, ...args: unknown[]) => unknown;
      };
      const origConnect = proto.connect;
      const origDisconnect = proto.disconnect;

      interface TapState {
        ctxId: number;
        bus: GainNode;
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- ScriptProcessorNode is used intentionally for headless demo audio capture
        proc: ScriptProcessorNode;
        pending: Int16Array[];
        pendingFrames: number;
        pendingStartWallMs: number;
        pendingPeak: number;
      }

      let nextCtxId = 1;
      const taps = new WeakMap<AudioContext, TapState>();
      const activeTaps = new Set<TapState>();

      function int16ToBase64(chunks: Int16Array[], totalFrames: number): string {
        const totalSamples = totalFrames * 2;
        const merged = new Int16Array(totalSamples);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.length;
        }
        const bytes = new Uint8Array(
          merged.buffer,
          merged.byteOffset,
          merged.byteLength,
        );
        let binary = "";
        const step = 0x8000;
        for (let i = 0; i < bytes.length; i += step) {
          binary += String.fromCharCode(...bytes.subarray(i, i + step));
        }
        return btoa(binary);
      }

      function flushTap(state: TapState, sampleRate: number): void {
        if (state.pendingFrames === 0 || !win.__tartletDemoAudioPush) return;
        const chunks = state.pending;
        const frames = state.pendingFrames;
        const startMs = state.pendingStartWallMs;
        const peak = state.pendingPeak;
        state.pending = [];
        state.pendingFrames = 0;
        state.pendingStartWallMs = 0;
        state.pendingPeak = 0;
        const b64 = int16ToBase64(chunks, frames);
        void win.__tartletDemoAudioPush(
          state.ctxId,
          sampleRate,
          startMs,
          b64,
          peak,
        );
      }

      function getOrCreateTap(ctx: AudioContext): TapState {
        let state = taps.get(ctx);
        if (state) return state;

        const ctxId = nextCtxId++;
        const bus = ctx.createGain();
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- ScriptProcessorNode is used intentionally for headless demo audio capture
        const proc = ctx.createScriptProcessor(4096, 2, 2);

        state = {
          ctxId,
          bus,
          proc,
          pending: [],
          pendingFrames: 0,
          pendingStartWallMs: 0,
          pendingPeak: 0,
        };
        taps.set(ctx, state);
        activeTaps.add(state);

        // Route bus -> speakers AND bus -> script processor -> speakers (silent output)
        origConnect.call(bus, ctx.destination);
        origConnect.call(bus, proc);
        origConnect.call(proc, ctx.destination);

        const tapRef = state;
        const flushThresholdFrames = Math.round(ctx.sampleRate * 0.4); // ~400ms batches

        // eslint-disable-next-line @typescript-eslint/no-deprecated -- ScriptProcessorNode callback for demo capture
        proc.onaudioprocess = (ev: AudioProcessingEvent) => {
          // eslint-disable-next-line @typescript-eslint/no-deprecated -- AudioProcessingEvent outputBuffer
          const out = ev.outputBuffer;
          for (let ch = 0; ch < out.numberOfChannels; ch++) {
            out.getChannelData(ch).fill(0);
          }

          // eslint-disable-next-line @typescript-eslint/no-deprecated -- AudioProcessingEvent inputBuffer
          const inp = ev.inputBuffer;
          const frames = inp.length;
          const inL = inp.getChannelData(0);
          const inR = inp.numberOfChannels > 1 ? inp.getChannelData(1) : inL;

          const interleaved = new Int16Array(frames * 2);
          let peak = 0;
          for (let i = 0; i < frames; i++) {
            const l = Math.max(-1, Math.min(1, inL[i] ?? 0));
            const r = Math.max(-1, Math.min(1, inR[i] ?? 0));
            const absL = Math.abs(l);
            const absR = Math.abs(r);
            if (absL > peak) peak = absL;
            if (absR > peak) peak = absR;
            interleaved[i * 2] = l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff);
            interleaved[i * 2 + 1] = r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff);
          }

          if (tapRef.pendingFrames === 0) {
            const blockDurMs = (frames / ctx.sampleRate) * 1000;
            tapRef.pendingStartWallMs = Date.now() - blockDurMs;
          }
          tapRef.pending.push(interleaved);
          tapRef.pendingFrames += frames;
          if (peak > tapRef.pendingPeak) tapRef.pendingPeak = peak;

          if (tapRef.pendingFrames >= flushThresholdFrames) {
            flushTap(tapRef, ctx.sampleRate);
          }
        };

        return state;
      }

      win.__tartletDemoAudioFlush = () => {
        for (const tap of activeTaps) {
          flushTap(tap, tap.bus.context.sampleRate);
        }
      };

      proto.connect = function (this: AudioNode, ...args: unknown[]): unknown {
        const dest = args[0];
        const ctx = this.context;
        if (
          dest instanceof AudioDestinationNode &&
          ctx instanceof AudioContext &&
          dest.context === ctx
        ) {
          try {
            const tap = getOrCreateTap(ctx);
            if (this !== tap.bus && this !== tap.proc) {
              origConnect.call(
                this,
                tap.bus,
                typeof args[1] === "number" ? args[1] : 0,
              );
              return dest;
            }
          } catch {
            // Fall through to original connect
          }
        }
        return origConnect.apply(this, args);
      };

      proto.disconnect = function (this: AudioNode, ...args: unknown[]): unknown {
        if (
          args[0] instanceof AudioDestinationNode &&
          this.context instanceof AudioContext
        ) {
          const tap = taps.get(this.context);
          if (tap && this !== tap.bus && this !== tap.proc) {
            try {
              if (typeof args[1] === "number") {
                origDisconnect.call(this, tap.bus, args[1]);
              } else {
                origDisconnect.call(this, tap.bus);
              }
              return undefined;
            } catch {
              // Fall through
            }
          }
        }
        return origDisconnect.apply(this, args);
      };
    });
  }

  /**
   * Flushes any buffered PCM samples from the browser page before navigating
   * away (e.g. before showOutroSplash replaces the DOM).
   */
  async flush(page: Page): Promise<void> {
    if (!this.enabled || !this.installed) return;
    try {
      await page.evaluate(() => {
        const w = window as unknown as { __tartletDemoAudioFlush?: () => void };
        w.__tartletDemoAudioFlush?.();
      });
      // Allow exposed-function microtasks to settle
      await page.waitForTimeout(100);
    } catch {
      // Page may already be closed
    }
  }

  /**
   * Writes captured stereo WAV track(s) to `outputDir` with offsets aligned to
   * `narratorStartEpochMs`.
   */
  writeTracks(
    outputDir: string,
    narratorStartEpochMs: number,
  ): CapturedAudioTrack[] {
    if (!this.enabled || this.buffers.size === 0) return [];
    mkdirSync(outputDir, { recursive: true });
    const tracks: CapturedAudioTrack[] = [];

    for (const buf of this.buffers.values()) {
      if (buf.totalSamples === 0 || buf.peakAbs < 1e-5) continue;
      const wavPath = path.join(outputDir, `page-audio-${String(buf.ctxId)}.wav`);
      writeFileSync(wavPath, encodeStereoWav(buf.sampleRate, buf.chunks));
      const startMs = Math.max(0, buf.startEpochMs - narratorStartEpochMs);
      const durationSec = buf.totalSamples / buf.sampleRate;
      tracks.push({
        audioPath: wavPath,
        startMs,
        sampleRate: buf.sampleRate,
        durationSec,
        peakAbs: buf.peakAbs,
      });
    }
    return tracks;
  }
}
