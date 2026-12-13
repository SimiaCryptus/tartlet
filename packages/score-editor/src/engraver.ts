import { type Rational, mul, rat, toNumber } from '@tartlet/time';
import {
  type Accidental,
  type ClefKind,
  type KeySignature,
  type NoteItem,
  type ScoreDocument,
  type ScoreId,
  type SpelledPitch,
  type TimeSignature,
  type VoiceItem,
  clefStaffPosition,
  effectiveClefAt,
  effectiveKeyAt,
  effectiveTimeAt,
  keySignatureAccidentals,
  measureLength,
} from '@tartlet/score';

export interface StaffGeometry {
  readonly partIndex: number;
  readonly staffIndex: number;
  readonly measureIndex: number;
  readonly x: number;
  readonly yTop: number; // top staff line (line 8)
  readonly yBottom: number; // bottom staff line (line 0)
  readonly width: number;
  readonly lineSpacing: number;
  readonly clef: ClefKind;
  readonly key: KeySignature;
  readonly timeSignature: TimeSignature;
  readonly startCycle: number;
  readonly endCycle: number;
}

export interface ItemLayoutBox {
  readonly itemId: ScoreId;
  readonly partIndex: number;
  readonly staffIndex: number;
  readonly measureIndex: number;
  readonly voiceIndex: number;
  readonly itemIndex: number;
  /** Index into `NoteItem.pitches` when this box represents a specific notehead. */
  readonly pitchIndex?: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly startCycle: number;
  readonly endCycle: number;
}

export interface LayoutIndex {
  readonly width: number;
  readonly height: number;
  readonly lineSpacing: number;
  readonly staves: readonly StaffGeometry[];
  readonly items: readonly ItemLayoutBox[];
  readonly totalCycles: number;
}

export interface EngraveOptions {
  readonly selectedItemId?: ScoreId | null;
  readonly activeItemIds?: ReadonlySet<ScoreId>;
  readonly playheadCycle?: number | null;
  readonly ghost?: {
    readonly partIndex: number;
    readonly staffIndex: number;
    readonly measureIndex: number;
    readonly x: number;
    readonly step: number;
  } | null;
  readonly measuresPerSystem?: number;
  readonly width?: number;
}

import {
  STATIC_TIPS,
  type NotationTip,
  tipForAccidental,
  tipForArticulation,
  tipForClef,
  tipForDynamic,
  tipForKeySignature,
  tipForNote,
  tipForRest,
  tipForTempo,
  tipForTimeSignature,
} from './tooltips';

const SVG_NS = 'http://www.w3.org/2000/svg';

function withTip<T extends SVGElement>(el: T, tip: NotationTip): T {
  el.setAttribute('data-tip-title', tip.title);
  el.setAttribute('data-tip-body', tip.body);
  if (tip.meta) el.setAttribute('data-tip-meta', tip.meta);
  return el;
}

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

const SHARP_POS_TREBLE = [8, 5, 9, 6, 3, 7, 4];
const FLAT_POS_TREBLE = [4, 7, 3, 6, 2, 5, 1];
const SHARP_POS_BASS = [6, 3, 7, 4, 1, 5, 2];
const FLAT_POS_BASS = [2, 5, 1, 4, 0, 3, -1];

function accidentalGlyph(acc: Accidental): string {
  if (acc === 2) return '𝄪';
  if (acc === 1) return '♯';
  if (acc === -1) return '♭';
  if (acc === -2) return '𝄫';
  return '♮';
}

function clefGlyph(clef: ClefKind): { text: string; dy: number; size: number } {
  switch (clef) {
    case 'bass':
      return { text: '𝄢', dy: 28, size: 32 };
    case 'alto':
      return { text: '𝄡', dy: 30, size: 32 };
    case 'tenor':
      return { text: '𝄡', dy: 20, size: 32 };
    case 'percussion':
      return { text: '𝄥', dy: 28, size: 28 };
    default:
      return { text: '𝄞', dy: 38, size: 46 };
  }
}

function stepToY(yBottom: number, step: number, lineSpacing: number): number {
  return yBottom - step * (lineSpacing / 2);
}

export function yToStaffStep(y: number, staff: StaffGeometry): number {
  return Math.round((staff.yBottom - y) / (staff.lineSpacing / 2));
}

/** Map a beat offset (in whole-note units, 0 <= beatOffset < measureLen) to an exact SVG X coordinate. */
export function beatToX(beatOffset: number, staff: StaffGeometry): number {
  const mDur = Math.max(0.001, staff.endCycle - staff.startCycle);
  const usable = Math.max(1, staff.width - 28);
  const frac = Math.max(0, Math.min(0.96, beatOffset / mDur));
  return staff.x + 14 + frac * usable;
}

/**
 * Inverse of `beatToX`: snap an SVG X coordinate inside `staff` to the nearest rational beat
 * multiple of `gridStep`, returning both the exact rational `onset` and its pixel `snappedX`.
 */
export function xToQuantizedBeat(
  x: number,
  staff: StaffGeometry,
  gridStep: Rational,
): { readonly onset: Rational; readonly snappedX: number } {
  const mLen = measureLength(staff.timeSignature);
  const mDur = Math.max(0.001, toNumber(mLen));
  const stepNum = Math.max(1 / 64, toNumber(gridStep));
  const usable = Math.max(1, staff.width - 28);
  const frac = Math.max(0, Math.min(0.999, (x - (staff.x + 14)) / usable));
  const rawBeat = frac * mDur;
  const maxSlot = Math.max(0, Math.floor((mDur - 1e-9) / stepNum));
  const slot = Math.max(0, Math.min(maxSlot, Math.round(rawBeat / stepNum)));
  const onset = mul(rat(slot), gridStep);
  return { onset, snappedX: beatToX(toNumber(onset), staff) };
}

function drawNotehead(
  parent: SVGGElement,
  cx: number,
  cy: number,
  baseDur: number,
  selected: boolean,
  active: boolean,
  ghost = false,
  tip?: NotationTip,
): void {
  const filled = baseDur < 0.49;
  const rx = baseDur >= 0.99 ? 6.5 : 5.6;
  const ry = 4.1;
  const cls = ghost
    ? 'ts-notehead ts-ghost'
    : active
      ? 'ts-notehead ts-active'
      : selected
        ? 'ts-notehead ts-selected'
        : 'ts-notehead';
  const el = svgEl('ellipse', {
    cx,
    cy,
    rx,
    ry,
    transform: baseDur >= 0.99 ? '' : `rotate(-18 ${String(cx)} ${String(cy)})`,
    class: filled ? `${cls} ts-filled` : `${cls} ts-hollow`,
  });
  if (tip) withTip(el, tip);
  parent.appendChild(el);
}

function drawLedgerLines(parent: SVGGElement, cx: number, step: number, yBottom: number, lineSpacing: number): void {
  if (step <= -2) {
    for (let s = -2; s >= step; s -= 2) {
      const y = stepToY(yBottom, s, lineSpacing);
      parent.appendChild(
        withTip(svgEl('line', { x1: cx - 9, x2: cx + 9, y1: y, y2: y, class: 'ts-ledger' }), STATIC_TIPS.ledger),
      );
    }
  } else if (step >= 10) {
    for (let s = 10; s <= step; s += 2) {
      const y = stepToY(yBottom, s, lineSpacing);
      parent.appendChild(
        withTip(svgEl('line', { x1: cx - 9, x2: cx + 9, y1: y, y2: y, class: 'ts-ledger' }), STATIC_TIPS.ledger),
      );
    }
  }
}

function drawRest(
  parent: SVGGElement,
  x: number,
  yMid: number,
  baseDur: number,
  wholeMeasure?: boolean,
  tip?: NotationTip,
): void {
  let el: SVGElement;
  if (wholeMeasure || baseDur >= 0.99) {
    el = svgEl('rect', { x: x - 6, y: yMid - 10, width: 12, height: 5, class: 'ts-rest-bar' });
  } else if (baseDur >= 0.49) {
    el = svgEl('rect', { x: x - 6, y: yMid - 5, width: 12, height: 5, class: 'ts-rest-bar' });
  } else if (baseDur >= 0.24) {
    el = svgEl('text', { x: x - 5, y: yMid + 8, class: 'ts-rest-glyph' }, '𝄽');
  } else if (baseDur >= 0.12) {
    el = svgEl('text', { x: x - 5, y: yMid + 7, class: 'ts-rest-glyph' }, '𝄾');
  } else {
    el = svgEl('text', { x: x - 5, y: yMid + 7, class: 'ts-rest-glyph' }, '𝄿');
  }
  if (tip) withTip(el, tip);
  parent.appendChild(el);
}

/** Engrave a ScoreDocument into an SVGSVGElement and return its spatial LayoutIndex. */
export function engraveScore(
  doc: ScoreDocument,
  opts: EngraveOptions = {},
): { readonly svg: SVGSVGElement; readonly layout: LayoutIndex } {
  const lineSpacing = 10;
  const staffHeight = lineSpacing * 4; // 40px
  const partGap = 78;
  const systemGap = 54;
  const leftMargin = 54;
  const rightMargin = 24;
  const topMargin = 48;
  const measuresPerSystem = opts.measuresPerSystem ?? 4;
  const totalWidth = Math.max(680, opts.width ?? 920);
  const usableWidth = totalWidth - leftMargin - rightMargin;

  const measureCount = doc.parts[0]?.staves[0]?.measures.length ?? 1;
  const numSystems = Math.max(1, Math.ceil(measureCount / measuresPerSystem));
  const systemHeight = doc.parts.length * (staffHeight + partGap);
  const totalHeight = topMargin + numSystems * (systemHeight + systemGap) + 32;

  const svg = svgEl('svg', {
    class: 'ts-sheet-svg',
    viewBox: `0 0 ${String(totalWidth)} ${String(totalHeight)}`,
    width: totalWidth,
    height: totalHeight,
    role: 'img',
    'aria-label': doc.title ?? 'Sheet Music Score',
  });

  // Title header
  if (doc.title) {
    svg.appendChild(svgEl('text', { x: totalWidth / 2, y: 24, 'text-anchor': 'middle', class: 'ts-title' }, doc.title));
  }
  const bpmVal = Math.round(toNumber(doc.defaultTempoBpm));
  const tempoText = `♩ = ${String(bpmVal)}`;
  svg.appendChild(withTip(svgEl('text', { x: leftMargin, y: 34, class: 'ts-tempo' }, tempoText), tipForTempo(bpmVal)));

  const staves: StaffGeometry[] = [];
  const items: ItemLayoutBox[] = [];
  const itemPosMap = new Map<ScoreId, { x: number; y: number; staffIdx: number; partIdx: number }>();

  // Precompute measure start cycles
  const measureCycles: { start: number; end: number }[] = [];
  let cyc = 0;
  const refStaff = doc.parts[0]?.staves[0];
  for (let m = 0; m < measureCount; m++) {
    const ts = refStaff ? effectiveTimeAt(refStaff, m) : { beats: 4, beatUnit: 4 };
    const len = toNumber(measureLength(ts));
    measureCycles.push({ start: cyc, end: cyc + len });
    cyc += len;
  }
  const totalCycles = Math.max(1, cyc);

  for (let sys = 0; sys < numSystems; sys++) {
    const mStart = sys * measuresPerSystem;
    const mEnd = Math.min(measureCount, mStart + measuresPerSystem);
    const cols = mEnd - mStart;
    const sysTop = topMargin + sys * (systemHeight + systemGap);

    // First measure of system gets extra space for clef + key + time signature
    const headerPad = 68;
    const mWidth = (usableWidth - headerPad) / Math.max(1, cols);

    // Draw system left barline connecting parts
    if (doc.parts.length > 1) {
      const yFirst = sysTop;
      const yLast = sysTop + (doc.parts.length - 1) * (staffHeight + partGap) + staffHeight;
      svg.appendChild(svgEl('line', { x1: leftMargin, x2: leftMargin, y1: yFirst, y2: yLast, class: 'ts-sys-bar' }));
    }

    for (let pi = 0; pi < doc.parts.length; pi++) {
      const part = doc.parts[pi];
      if (!part) continue;
      const staff = part.staves[0];
      if (!staff) continue;
      const yTop = sysTop + pi * (staffHeight + partGap);
      const yBottom = yTop + staffHeight;

      // Part name label on first system
      if (sys === 0) {
        svg.appendChild(svgEl('text', { x: 8, y: yTop + 24, class: 'ts-part-name' }, part.name.slice(0, 8)));
      }

      // 5 staff lines across the entire system width
      const sysEndX = leftMargin + headerPad + cols * mWidth;
      for (let l = 0; l < 5; l++) {
        const ly = yTop + l * lineSpacing;
        svg.appendChild(svgEl('line', { x1: leftMargin, x2: sysEndX, y1: ly, y2: ly, class: 'ts-staff-line' }));
      }

      // Draw Clef & Key Signature at start of system
      const firstClef = effectiveClefAt(staff, mStart);
      const firstKey = effectiveKeyAt(staff, mStart);
      const cg = clefGlyph(firstClef);
      svg.appendChild(
        withTip(
          svgEl('text', { x: leftMargin + 4, y: yTop + cg.dy, 'font-size': cg.size, class: 'ts-clef' }, cg.text),
          tipForClef(firstClef),
        ),
      );

      // Key signature sharps/flats
      let sigX = leftMargin + 32;
      const fifths = Math.max(-7, Math.min(7, Math.trunc(firstKey.fifths)));
      const positions =
        fifths > 0
          ? firstClef === 'bass'
            ? SHARP_POS_BASS
            : SHARP_POS_TREBLE
          : firstClef === 'bass'
            ? FLAT_POS_BASS
            : FLAT_POS_TREBLE;
      const glyph = fifths > 0 ? '♯' : '♭';
      const keyTip = tipForKeySignature(firstKey);
      for (let k = 0; k < Math.abs(fifths); k++) {
        const pos = positions[k] ?? 4;
        const ky = stepToY(yBottom, pos, lineSpacing) + 5;
        svg.appendChild(withTip(svgEl('text', { x: sigX, y: ky, class: 'ts-keysig' }, glyph), keyTip));
        sigX += 8;
      }

      // Time signature on first measure of piece (or when changed)
      const firstTs = effectiveTimeAt(staff, mStart);
      if (mStart === 0) {
        const tx = Math.max(sigX + 4, leftMargin + 48);
        const tsTip = tipForTimeSignature(firstTs);
        svg.appendChild(
          withTip(svgEl('text', { x: tx, y: yTop + 17, class: 'ts-timesig' }, String(firstTs.beats)), tsTip),
        );
        svg.appendChild(
          withTip(svgEl('text', { x: tx, y: yTop + 37, class: 'ts-timesig' }, String(firstTs.beatUnit)), tsTip),
        );
      }

      // Measures in this system
      let prevTiePoint: { x: number; y: number; midi: number } | null = null;
      for (let col = 0; col < cols; col++) {
        const mIdx = mStart + col;
        const measure = staff.measures[mIdx];
        if (!measure) continue;
        const mx = leftMargin + headerPad + col * mWidth;
        const mClef = effectiveClefAt(staff, mIdx);
        const mKey = effectiveKeyAt(staff, mIdx);
        const mTs = effectiveTimeAt(staff, mIdx);
        const mc = measureCycles[mIdx] ?? { start: mIdx, end: mIdx + 1 };

        // Measure number above first part
        if (pi === 0) {
          svg.appendChild(svgEl('text', { x: mx + 2, y: yTop - 8, class: 'ts-meas-num' }, String(mIdx + 1)));
        }

        // Barline at end of measure
        const barX = mx + mWidth;
        const isFinal = mIdx === measureCount - 1;
        svg.appendChild(
          svgEl('line', {
            x1: barX,
            x2: barX,
            y1: yTop,
            y2: yBottom,
            class: isFinal ? 'ts-barline-final' : 'ts-barline',
          }),
        );
        if (isFinal) {
          svg.appendChild(svgEl('line', { x1: barX - 5, x2: barX - 5, y1: yTop, y2: yBottom, class: 'ts-barline' }));
        }

        const staffGeo: StaffGeometry = {
          partIndex: pi,
          staffIndex: 0,
          measureIndex: mIdx,
          x: mx,
          yTop,
          yBottom,
          width: mWidth,
          lineSpacing,
          clef: mClef,
          key: mKey,
          timeSignature: mTs,
          startCycle: mc.start,
          endCycle: mc.end,
        };
        staves.push(staffGeo);

        // Draw playhead if inside this measure
        if (
          opts.playheadCycle !== undefined &&
          opts.playheadCycle !== null &&
          opts.playheadCycle >= mc.start &&
          opts.playheadCycle < mc.end
        ) {
          const frac = (opts.playheadCycle - mc.start) / Math.max(0.0001, mc.end - mc.start);
          const px = mx + 12 + frac * (mWidth - 20);
          svg.appendChild(svgEl('line', { x1: px, x2: px, y1: yTop - 12, y2: yBottom + 12, class: 'ts-playhead' }));
        }

        // Draw ghost note preview if hovering this measure
        if (
          opts.ghost &&
          opts.ghost.partIndex === pi &&
          opts.ghost.staffIndex === 0 &&
          opts.ghost.measureIndex === mIdx
        ) {
          const gGroup = svgEl('g', { class: 'ts-ghost-group' });
          const gy = stepToY(yBottom, opts.ghost.step, lineSpacing);
          drawLedgerLines(gGroup, opts.ghost.x, opts.ghost.step, yBottom, lineSpacing);
          drawNotehead(gGroup, opts.ghost.x, gy, 0.25, false, false, true);
          svg.appendChild(gGroup);
        }

        // Render all polyphonic voices in this measure
        const keyAcc = keySignatureAccidentals(mKey);
        const multiVoice = measure.voices.length > 1;

        for (let vi = 0; vi < measure.voices.length; vi++) {
          const voice = measure.voices[vi];
          if (!voice) continue;
          const measureAcc = new Map<string, Accidental>();
          let beatOffset = 0;

          // Track eighth/16th notes for beaming
          const beamRun: { x: number; stemTipY: number; stemUp: boolean; baseDur: number }[] = [];
          const flushBeam = (): void => {
            if (beamRun.length >= 2) {
              const first = beamRun[0];
              const last = beamRun[beamRun.length - 1];
              if (first && last) {
                svg.appendChild(
                  withTip(
                    svgEl('line', {
                      x1: first.x,
                      y1: first.stemTipY,
                      x2: last.x,
                      y2: last.stemTipY,
                      class: vi > 0 ? 'ts-beam ts-voice-alt' : 'ts-beam',
                    }),
                    STATIC_TIPS.beam,
                  ),
                );
              }
            } else if (beamRun.length === 1) {
              const only = beamRun[0];
              if (only) {
                const dir = only.stemUp ? 1 : -1;
                const d = `M ${String(only.x)} ${String(only.stemTipY)} Q ${String(only.x + 9)} ${String(only.stemTipY + dir * 7)} ${String(only.x + 6)} ${String(only.stemTipY + dir * 16)}`;
                svg.appendChild(
                  withTip(svgEl('path', { d, class: vi > 0 ? 'ts-flag ts-voice-alt' : 'ts-flag' }), STATIC_TIPS.flag),
                );
              }
            }
            beamRun.length = 0;
          };

          for (let ii = 0; ii < voice.items.length; ii++) {
            const item: VoiceItem | undefined = voice.items[ii];
            if (!item) continue;
            const durNum = toNumber(item.duration);
            const baseNum = toNumber(item.baseDuration);
            const ix = beatToX(beatOffset, staffGeo);
            const selected = opts.selectedItemId === item.id;
            const active = opts.activeItemIds?.has(item.id) === true;

            const itemGroup = svgEl('g', {
              class: `${selected ? 'ts-item ts-item-selected' : 'ts-item'}${vi > 0 ? ' ts-voice-alt' : ''}`,
              'data-item-id': item.id,
              'data-voice-index': vi,
            });

            if (item.kind === 'rest') {
              flushBeam();
              // Skip drawing redundant whole-measure rest on empty secondary voices
              if (!(vi > 0 && item.wholeMeasure)) {
                const ry = yTop + staffHeight / 2 + (multiVoice ? (vi === 0 ? -8 : 10) : 0);
                drawRest(
                  itemGroup,
                  ix,
                  ry,
                  baseNum,
                  item.wholeMeasure,
                  tipForRest(item.baseDuration, item.dots, item.wholeMeasure),
                );
                if (item.dots > 0) {
                  itemGroup.appendChild(
                    withTip(svgEl('circle', { cx: ix + 10, cy: ry - 4, r: 2, class: 'ts-dot' }), STATIC_TIPS.dot),
                  );
                }
                items.push({
                  itemId: item.id,
                  partIndex: pi,
                  staffIndex: 0,
                  measureIndex: mIdx,
                  voiceIndex: vi,
                  itemIndex: ii,
                  x: ix - 10,
                  y: ry - 12,
                  width: 20,
                  height: 24,
                  startCycle: mc.start + beatOffset,
                  endCycle: mc.start + beatOffset + durNum,
                });
                itemPosMap.set(item.id, { x: ix, y: ry, staffIdx: 0, partIdx: pi });
              }
            } else {
              const note: NoteItem = item;
              const steps = note.pitches.map((p: SpelledPitch, pIdx: number) => ({
                pitch: p,
                pitchIndex: pIdx,
                step: clefStaffPosition(p, mClef),
              }));
              steps.sort((a, b) => a.step - b.step);
              const avgStep = steps.reduce((s, x) => s + x.step, 0) / Math.max(1, steps.length);
              const stemUp =
                voice.stemDirection === 'up'
                  ? true
                  : voice.stemDirection === 'down'
                    ? false
                    : multiVoice
                      ? vi % 2 === 0
                      : avgStep < 4;

              let minY = Infinity;
              let maxY = -Infinity;
              let prevStep: number | null = null;
              let prevDisplaced = false;

              for (const { pitch, pitchIndex, step } of steps) {
                const ny = stepToY(yBottom, step, lineSpacing);
                if (ny < minY) minY = ny;
                if (ny > maxY) maxY = ny;

                // Displace adjacent seconds (e.g. C4 + D4) horizontally so both noteheads stay legible
                let displaced = false;
                if (prevStep !== null && step - prevStep === 1 && !prevDisplaced) {
                  displaced = true;
                }
                const headX = displaced ? ix + (stemUp ? 10 : -10) : ix;
                prevStep = step;
                prevDisplaced = displaced;

                drawLedgerLines(itemGroup, headX, step, yBottom, lineSpacing);

                // Accidental check
                const accKey = `${pitch.letter}${String(pitch.octave)}`;
                const activeAcc = measureAcc.get(accKey) ?? keyAcc.get(pitch.letter) ?? 0;
                if (pitch.accidental !== activeAcc || pitch.showAccidental) {
                  itemGroup.appendChild(
                    withTip(
                      svgEl(
                        'text',
                        { x: headX - 14, y: ny + 4, class: 'ts-accidental' },
                        accidentalGlyph(pitch.accidental),
                      ),
                      tipForAccidental(pitch.accidental),
                    ),
                  );
                  measureAcc.set(accKey, pitch.accidental);
                }

                drawNotehead(itemGroup, headX, ny, baseNum, selected, active, false, tipForNote(note, pitchIndex, vi));

                // Tight per-notehead hit box so clicking a different pitch at the same beat stacks a chord!
                items.push({
                  itemId: item.id,
                  partIndex: pi,
                  staffIndex: 0,
                  measureIndex: mIdx,
                  voiceIndex: vi,
                  itemIndex: ii,
                  pitchIndex,
                  x: headX - 8,
                  y: ny - 6,
                  width: 16,
                  height: 12,
                  startCycle: mc.start + beatOffset,
                  endCycle: mc.start + beatOffset + durNum,
                });

                // Dots
                for (let d = 0; d < note.dots; d++) {
                  const dotY = step % 2 === 0 ? ny - 3 : ny;
                  itemGroup.appendChild(
                    withTip(
                      svgEl('circle', { cx: headX + 10 + d * 5, cy: dotY, r: 2, class: 'ts-dot' }),
                      STATIC_TIPS.dot,
                    ),
                  );
                }
              }

              // Stem (for half notes and shorter)
              if (baseNum < 0.99) {
                const stemX = stemUp ? ix + 5.2 : ix - 5.2;
                const yStart = stemUp ? maxY : minY;
                const yEnd = stemUp ? minY - 30 : maxY + 30;
                itemGroup.appendChild(svgEl('line', { x1: stemX, x2: stemX, y1: yStart, y2: yEnd, class: 'ts-stem' }));

                if (baseNum <= 0.13) {
                  beamRun.push({ x: stemX, stemTipY: yEnd, stemUp, baseDur: baseNum });
                  if (beamRun.length >= 4) flushBeam();
                } else {
                  flushBeam();
                }
              } else {
                flushBeam();
              }

              // Ties (voice 0 primary tie rendering)
              const primaryY = steps[0] ? stepToY(yBottom, steps[0].step, lineSpacing) : yTop + 20;
              if (vi === 0 && note.tieEnd && prevTiePoint) {
                const midX = (prevTiePoint.x + ix) / 2;
                const arcY = Math.max(prevTiePoint.y, primaryY) + 12;
                const d = `M ${String(prevTiePoint.x + 4)} ${String(prevTiePoint.y + 4)} Q ${String(midX)} ${String(arcY)} ${String(ix - 4)} ${String(primaryY + 4)}`;
                svg.appendChild(withTip(svgEl('path', { d, class: 'ts-tie' }), STATIC_TIPS.tie));
                prevTiePoint = null;
              }
              if (vi === 0 && note.tieStart) {
                prevTiePoint = { x: ix, y: primaryY, midi: 0 };
              }

              // Articulations
              if (note.articulations) {
                const artY = stemUp ? maxY + 12 : minY - 10;
                for (const art of note.articulations) {
                  const artTip = tipForArticulation(art);
                  if (art === 'staccato') {
                    itemGroup.appendChild(
                      withTip(svgEl('circle', { cx: ix, cy: artY, r: 2, class: 'ts-art' }), artTip),
                    );
                  } else if (art === 'tenuto') {
                    itemGroup.appendChild(
                      withTip(
                        svgEl('line', { x1: ix - 5, x2: ix + 5, y1: artY, y2: artY, class: 'ts-art-line' }),
                        artTip,
                      ),
                    );
                  } else if (art === 'accent') {
                    itemGroup.appendChild(
                      withTip(svgEl('text', { x: ix - 4, y: artY + 4, class: 'ts-art-text' }, '>'), artTip),
                    );
                  } else if (art === 'marcato') {
                    itemGroup.appendChild(
                      withTip(svgEl('text', { x: ix - 4, y: artY + 4, class: 'ts-art-text' }, '^'), artTip),
                    );
                  } else if (art === 'fermata') {
                    itemGroup.appendChild(
                      withTip(svgEl('text', { x: ix - 6, y: yTop - 6, class: 'ts-art-text' }, '𝄐'), artTip),
                    );
                  }
                }
              }

              // Dynamic mark
              if (note.dynamic) {
                itemGroup.appendChild(
                  withTip(
                    svgEl('text', { x: ix - 6, y: yBottom + 22, class: 'ts-dynamic' }, note.dynamic),
                    tipForDynamic(note.dynamic),
                  ),
                );
              }

              // Lyric / syllable
              if (note.lyric) {
                itemGroup.appendChild(
                  withTip(
                    svgEl(
                      'text',
                      { x: ix, y: yBottom + 36, 'text-anchor': 'middle', class: 'ts-lyric' },
                      note.lyric.text,
                    ),
                    STATIC_TIPS.lyric,
                  ),
                );
              }

              itemPosMap.set(item.id, { x: ix, y: primaryY, staffIdx: 0, partIdx: pi });
            }

            svg.appendChild(itemGroup);
            beatOffset += durNum;
          }
          flushBeam();
        }
      }
    }
  }

  // Draw hairpins (crescendo / decrescendo)
  for (const hp of doc.hairpins) {
    const startP = itemPosMap.get(hp.startItemId);
    const endP = itemPosMap.get(hp.endItemId);
    if (!startP || !endP || endP.x <= startP.x) continue;
    const partStaves = staves.filter((s) => s.partIndex === startP.partIdx);
    const yBase = (partStaves[0]?.yBottom ?? 100) + 26;
    if (hp.kind === 'crescendo') {
      svg.appendChild(
        withTip(
          svgEl('path', {
            d: `M ${String(endP.x)} ${String(yBase - 4)} L ${String(startP.x)} ${String(yBase)} L ${String(endP.x)} ${String(yBase + 4)}`,
            class: 'ts-hairpin',
          }),
          STATIC_TIPS.crescendo,
        ),
      );
    } else {
      svg.appendChild(
        withTip(
          svgEl('path', {
            d: `M ${String(startP.x)} ${String(yBase - 4)} L ${String(endP.x)} ${String(yBase)} L ${String(startP.x)} ${String(yBase + 4)}`,
            class: 'ts-hairpin',
          }),
          STATIC_TIPS.decrescendo,
        ),
      );
    }
  }

  return {
    svg,
    layout: { width: totalWidth, height: totalHeight, lineSpacing, staves, items, totalCycles },
  };
}
