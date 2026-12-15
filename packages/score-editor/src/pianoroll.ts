import { toNumber } from '@tartlet/time';
import {
  type ScoreDocument,
  type ScoreId,
  classifyInstrumentKind,
  clefStaffPosition,
  effectiveTimeAt,
  measureLength,
  midiToSpelled,
  percussionLaneForStep,
  spelledToMidi,
} from '@tartlet/score';

export interface PianoRollNoteBox {
  readonly itemId: ScoreId;
  readonly partIndex: number;
  readonly measureIndex: number;
  readonly midi: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PianoRollLayout {
  readonly width: number;
  readonly height: number;
  readonly keyWidth: number;
  readonly rowHeight: number;
  readonly minMidi: number;
  readonly maxMidi: number;
  readonly pxPerCycle: number;
  readonly totalCycles: number;
  readonly notes: readonly PianoRollNoteBox[];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const BLACK_PCS = new Set([1, 3, 6, 8, 10]);

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  }
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Render a synchronized interactive Piano Roll SVG for a specific part of ScoreDocument. */
export function renderPianoRoll(
  doc: ScoreDocument,
  partIndex: number,
  opts?: {
    selectedItemId?: ScoreId | null;
    selectedItemIds?: ReadonlySet<ScoreId>;
    playheadCycle?: number | null;
    width?: number;
  },
): { readonly svg: SVGSVGElement; readonly layout: PianoRollLayout } {
  const part = doc.parts[partIndex] ?? doc.parts[0];
  const staff = part?.staves[0];
  const renderKind = part ? classifyInstrumentKind(part.instrument.sound, staff?.clef) : 'melodic';
  const minMidi = 36; // C2
  const maxMidi = 84; // C6
  const numRows = maxMidi - minMidi + 1;
  const rowHeight = 12;
  const keyWidth = 44;
  const headerHeight = 22;

  let totalCycles = 0;
  const mStarts: number[] = [];
  if (staff) {
    for (let mi = 0; mi < staff.measures.length; mi++) {
      mStarts.push(totalCycles);
      totalCycles += toNumber(measureLength(effectiveTimeAt(staff, mi)));
    }
  }
  totalCycles = Math.max(1, totalCycles);

  const pxPerCycle = Math.max(140, Math.floor(((opts?.width ?? 860) - keyWidth - 16) / Math.min(4, totalCycles)));
  const width = keyWidth + Math.ceil(totalCycles * pxPerCycle) + 16;
  const height = headerHeight + numRows * rowHeight;

  const svg = svgEl('svg', {
    class: 'ts-roll-svg',
    viewBox: `0 0 ${String(width)} ${String(height)}`,
    width,
    height,
    role: 'img',
    'aria-label': `Piano Roll — ${part?.name ?? 'Part'}`,
  });

  // Rows + keyboard sidebar
  for (let midi = maxMidi; midi >= minMidi; midi--) {
    const row = maxMidi - midi;
    const y = headerHeight + row * rowHeight;
    const pc = midi % 12;
    const isBlack = BLACK_PCS.has(pc);
    svg.appendChild(
      svgEl('rect', {
        x: keyWidth,
        y,
        width: width - keyWidth,
        height: rowHeight,
        class: isBlack ? 'ts-roll-row-black' : 'ts-roll-row-white',
      }),
    );
    svg.appendChild(
      svgEl('rect', {
        x: 0,
        y,
        width: keyWidth,
        height: rowHeight,
        class: isBlack ? 'ts-roll-key-black' : 'ts-roll-key-white',
        'data-midi': midi,
      }),
    );
    if (renderKind === 'percussion') {
      const sp = midiToSpelled(midi);
      const step = clefStaffPosition(sp, 'percussion');
      if (step >= 1 && step <= 10 && sp.accidental === 0) {
        const lane = percussionLaneForStep(step);
        svg.appendChild(
          svgEl('text', { x: 4, y: y + rowHeight - 2, class: 'ts-roll-key-label' }, lane.code.toUpperCase()),
        );
      }
    } else if (pc === 0) {
      const oct = Math.floor(midi / 12) - 1;
      svg.appendChild(svgEl('text', { x: 4, y: y + rowHeight - 2, class: 'ts-roll-key-label' }, `C${String(oct)}`));
    }
  }

  // Measure & beat grid lines
  if (staff) {
    for (let mi = 0; mi < staff.measures.length; mi++) {
      const start = mStarts[mi] ?? mi;
      const ts = effectiveTimeAt(staff, mi);
      const mLen = toNumber(measureLength(ts));
      const x = keyWidth + start * pxPerCycle;
      svg.appendChild(svgEl('line', { x1: x, x2: x, y1: headerHeight, y2: height, class: 'ts-roll-bar' }));
      svg.appendChild(svgEl('text', { x: x + 4, y: 15, class: 'ts-meas-num' }, String(mi + 1)));
      const beatLen = mLen / Math.max(1, ts.beats);
      for (let b = 1; b < ts.beats; b++) {
        const bx = keyWidth + (start + b * beatLen) * pxPerCycle;
        svg.appendChild(svgEl('line', { x1: bx, x2: bx, y1: headerHeight, y2: height, class: 'ts-roll-beat' }));
      }
    }
  }

  // Note bars (all polyphonic voices)
  const notes: PianoRollNoteBox[] = [];
  if (staff) {
    for (let mi = 0; mi < staff.measures.length; mi++) {
      const m = staff.measures[mi];
      if (!m) continue;
      const mStart = mStarts[mi] ?? mi;
      for (let vi = 0; vi < m.voices.length; vi++) {
        const voice = m.voices[vi];
        if (!voice) continue;
        let offset = 0;
        for (const item of voice.items) {
          const dur = toNumber(item.duration);
          if (item.kind === 'note') {
            const selected = opts?.selectedItemId === item.id || opts?.selectedItemIds?.has(item.id) === true;
            for (const p of item.pitches) {
              const midi = Math.round(spelledToMidi(p));
              if (midi < minMidi || midi > maxMidi) continue;
              const x = keyWidth + (mStart + offset) * pxPerCycle + 1;
              const y = headerHeight + (maxMidi - midi) * rowHeight + 1;
              const w = Math.max(6, dur * pxPerCycle - 2);
              const h = rowHeight - 2;
              const voiceCls = vi > 0 ? ' ts-roll-note-alt' : '';
              svg.appendChild(
                svgEl('rect', {
                  x,
                  y,
                  width: w,
                  height: h,
                  rx: 2,
                  class: selected ? `ts-roll-note ts-roll-note-selected${voiceCls}` : `ts-roll-note${voiceCls}`,
                  'data-item-id': item.id,
                  'data-voice-index': vi,
                }),
              );
              notes.push({ itemId: item.id, partIndex, measureIndex: mi, midi, x, y, width: w, height: h });
            }
          }
          offset += dur;
        }
      }
    }
  }

  // Playhead
  if (opts?.playheadCycle !== undefined && opts.playheadCycle !== null && opts.playheadCycle >= 0) {
    const px = keyWidth + (opts.playheadCycle % totalCycles) * pxPerCycle;
    svg.appendChild(svgEl('line', { x1: px, x2: px, y1: headerHeight, y2: height, class: 'ts-playhead' }));
  }

  return {
    svg,
    layout: { width, height, keyWidth, rowHeight, minMidi, maxMidi, pxPerCycle, totalCycles, notes },
  };
}
