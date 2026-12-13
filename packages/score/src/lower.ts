import {
  type Rational,
  type TempoPoint,
  ONE,
  ZERO,
  add,
  div,
  eq,
  floor,
  gt,
  lt,
  lte,
  mul,
  rat,
  sub,
  toNumber,
} from '@tartlet/time';
import {
  DEFAULT_LIMITS,
  type ControlNode,
  type Diagnostic,
  type LimitsConfig,
  type Output,
  type PatternNode,
  type Program,
  type ScoreEventIR,
  type ScoreNode,
  type SourceRange,
} from '@tartlet/ir';
import { midiToSpelled, spelledToMidi } from './pitch';
import type {
  ClefKind,
  DynamicMark,
  KeySignature,
  Measure,
  NoteItem,
  Part,
  RestItem,
  ScoreDiagnostic,
  ScoreDocument,
  ScoreId,
  TimeSignature,
  TupletSpec,
  VoiceItem,
} from './types';

const ZERO_RANGE: SourceRange = {
  start: { line: 0, col: 0, byte: 0 },
  end: { line: 0, col: 0, byte: 0 },
};

export const DYNAMIC_VELOCITY: ReadonlyMap<DynamicMark, number> = new Map<DynamicMark, number>([
  ['ppp', 0.18],
  ['pp', 0.28],
  ['p', 0.4],
  ['mp', 0.54],
  ['mf', 0.68],
  ['f', 0.82],
  ['ff', 0.92],
  ['fff', 1.0],
]);

/** Compute exact rational duration in whole-note units from baseDuration, dots, and optional tuplet. */
export function computeDuration(baseDuration: Rational, dots: 0 | 1 | 2, tuplet?: TupletSpec): Rational {
  let d = baseDuration;
  if (dots === 1) d = mul(d, rat(3, 2));
  else if (dots === 2) d = mul(d, rat(7, 4));
  if (tuplet && tuplet.actual > 0 && tuplet.normal > 0) {
    d = mul(d, rat(tuplet.normal, tuplet.actual));
  }
  return d;
}

/** Exact rational length of a measure in whole-note units (4/4 = 1, 3/4 = 3/4, 6/8 = 3/4). */
export function measureLength(ts: TimeSignature): Rational {
  return rat(ts.beats, ts.beatUnit);
}

/** Convert quarter-note BPM to Tartlet cycles-per-second (1 whole-note = 1 cycle = 4 quarters). */
export function bpmToCps(bpm: Rational): Rational {
  return div(bpm, rat(240));
}

export interface LowerPartResult {
  readonly node: ScoreNode;
  readonly diagnostics: readonly ScoreDiagnostic[];
  readonly tempoPoints: readonly TempoPoint[];
}

interface PendingTie {
  readonly eventIndex: number;
  readonly midi: number;
  readonly voiceKey: string;
}

/** Lower a single Part from a ScoreDocument into a flat, sorted ScoreNode + diagnostics. */
export function lowerPartToScoreNode(
  doc: ScoreDocument,
  part: Part,
  opts?: { loop?: boolean; limits?: Partial<LimitsConfig> },
): LowerPartResult {
  const maxMeasures = opts?.limits?.maxMeasures ?? DEFAULT_LIMITS.maxMeasures ?? 1024;
  const maxScoreEvents = opts?.limits?.maxScoreEvents ?? DEFAULT_LIMITS.maxScoreEvents ?? 32_768;
  const diagnostics: ScoreDiagnostic[] = [];
  const rawEvents: {
    begin: Rational;
    end: Rational;
    midi?: number;
    sound?: string;
    controls?: Record<string, number | string>;
    itemId?: string;
  }[] = [];
  const tempoPoints: TempoPoint[] = [];

  // Map itemId -> onset cycle so hairpins can resolve their start/end times.
  const itemOnsets = new Map<ScoreId, Rational>();
  const itemEventIndices = new Map<ScoreId, number[]>();

  let maxPartCycles = ZERO;

  for (let staffIdx = 0; staffIdx < part.staves.length; staffIdx++) {
    const staff = part.staves[staffIdx];
    if (!staff) continue;
    if (staff.measures.length > maxMeasures) {
      diagnostics.push({
        id: 'E-SCORE-LIMIT',
        severity: 'error',
        message: `Part "${part.name}" exceeds maxMeasures (${String(maxMeasures)}).`,
        partId: part.id,
        staffIndex: staffIdx,
      });
      continue;
    }

    let cursor = ZERO;
    let activeTs: TimeSignature = { beats: 4, beatUnit: 4 };
    let activeDynamic: DynamicMark = 'mf';
    const openTies = new Map<string, PendingTie>();

    for (let mIdx = 0; mIdx < staff.measures.length; mIdx++) {
      const m = staff.measures[mIdx];
      if (!m) continue;
      if (m.timeSignature) activeTs = m.timeSignature;
      if (m.tempoBpm && staffIdx === 0) {
        tempoPoints.push({ cycle: cursor, cps: bpmToCps(m.tempoBpm) });
      }
      const mLen = measureLength(activeTs);
      const mEnd = add(cursor, mLen);

      for (let vIdx = 0; vIdx < m.voices.length; vIdx++) {
        const voice = m.voices[vIdx];
        if (!voice) continue;
        let vCursor = cursor;
        const voiceKey = `${String(staffIdx)}:${String(vIdx)}`;

        for (const item of voice.items) {
          const itemBegin = vCursor;
          const itemEnd = add(vCursor, item.duration);
          itemOnsets.set(item.id, itemBegin);

          if (item.kind === 'note') {
            if (item.dynamic) activeDynamic = item.dynamic;
            const baseVel = DYNAMIC_VELOCITY.get(activeDynamic) ?? 0.68;
            let vel = baseVel;
            let legato: number | undefined;
            if (item.articulations) {
              for (const art of item.articulations) {
                if (art === 'staccato') legato = 0.45;
                else if (art === 'staccatissimo') legato = 0.25;
                else if (art === 'tenuto') legato = 0.98;
                else if (art === 'accent') vel = Math.min(1, vel * 1.25);
                else if (art === 'marcato') {
                  vel = Math.min(1, vel * 1.35);
                  legato = 0.65;
                }
              }
            }

            const indices: number[] = [];
            for (const pitch of item.pitches) {
              const midi = spelledToMidi(pitch);
              const tieKey = `${voiceKey}:${String(Math.round(midi * 100))}`;

              // If this note ends a tie from an earlier note of the same pitch, extend that event!
              if (item.tieEnd) {
                const pending = openTies.get(tieKey);
                if (pending) {
                  const target = rawEvents[pending.eventIndex];
                  if (target) {
                    target.end = itemEnd;
                    indices.push(pending.eventIndex);
                    if (!item.tieStart) openTies.delete(tieKey);
                    continue;
                  }
                }
              }

              if (rawEvents.length >= maxScoreEvents) {
                diagnostics.push({
                  id: 'E-SCORE-LIMIT',
                  severity: 'error',
                  message: `Part "${part.name}" exceeds maxScoreEvents (${String(maxScoreEvents)}).`,
                  partId: part.id,
                  staffIndex: staffIdx,
                  measureIndex: mIdx,
                });
                break;
              }

              const controls = Object.create(null) as Record<string, number | string>;
              controls.velocity = Math.round(vel * 1000) / 1000;
              if (legato !== undefined) controls.legato = legato;
              if (item.lyric) {
                if (item.lyric.melisma) controls.syl = '_';
                else {
                  const syl = (item.lyric.phoneme ?? item.lyric.text).replace(/[^a-zA-Z_]/g, '').toLowerCase();
                  if (syl.length > 0) controls.syl = syl;
                }
              }
              if (item.controls) {
                for (const [k, v] of Object.entries(item.controls)) controls[k] = v;
              }

              const evIdx = rawEvents.length;
              rawEvents.push({
                begin: itemBegin,
                end: itemEnd,
                midi,
                controls,
                itemId: item.id,
              });
              indices.push(evIdx);

              if (item.tieStart) {
                openTies.set(tieKey, { eventIndex: evIdx, midi, voiceKey });
              } else {
                openTies.delete(tieKey);
              }
            }
            itemEventIndices.set(item.id, indices);
          }

          vCursor = itemEnd;
        }

        if (gt(vCursor, mEnd)) {
          diagnostics.push({
            id: 'W-SCORE-MEASURE-OVERFLOW',
            severity: 'warning',
            message: `Measure ${String(mIdx + 1)} in "${part.name}" exceeds ${String(activeTs.beats)}/${String(activeTs.beatUnit)}.`,
            partId: part.id,
            staffIndex: staffIdx,
            measureIndex: mIdx,
          });
        } else if (lt(vCursor, mEnd) && voice.items.length > 0) {
          diagnostics.push({
            id: 'W-SCORE-MEASURE-UNDERFLOW',
            severity: 'warning',
            message: `Measure ${String(mIdx + 1)} in "${part.name}" is shorter than ${String(activeTs.beats)}/${String(activeTs.beatUnit)}.`,
            partId: part.id,
            staffIndex: staffIdx,
            measureIndex: mIdx,
          });
        }
      }

      cursor = mEnd;
    }
    if (lt(maxPartCycles, cursor)) maxPartCycles = cursor;
  }

  // Apply hairpins (crescendo / decrescendo) across event onsets.
  for (const hp of doc.hairpins) {
    if (hp.partId !== part.id) continue;
    const startT = itemOnsets.get(hp.startItemId);
    const endT = itemOnsets.get(hp.endItemId);
    if (!startT || !endT || lte(endT, startT)) continue;
    const spanLen = sub(endT, startT);
    const startEv = itemEventIndices.get(hp.startItemId)?.[0];
    const startVel =
      startEv !== undefined && typeof rawEvents[startEv]?.controls?.velocity === 'number'
        ? rawEvents[startEv].controls.velocity
        : 0.54;
    const targetVel = hp.targetDynamic
      ? (DYNAMIC_VELOCITY.get(hp.targetDynamic) ?? 0.82)
      : hp.kind === 'crescendo'
        ? Math.min(1, startVel + 0.28)
        : Math.max(0.18, startVel - 0.28);

    for (const ev of rawEvents) {
      if (lt(ev.begin, startT) || gt(ev.begin, endT)) continue;
      const t = toNumber(div(sub(ev.begin, startT), spanLen));
      const v = Math.max(0.1, Math.min(1, startVel + (targetVel - startVel) * t));
      if (!ev.controls) ev.controls = Object.create(null) as Record<string, number | string>;
      ev.controls.velocity = Math.round(v * 1000) / 1000;
    }
  }

  const totalCycles = gt(maxPartCycles, ZERO) ? maxPartCycles : ONE;
  const events: ScoreEventIR[] = rawEvents
    .filter((e) => lt(e.begin, e.end))
    .sort((a, b) =>
      lt(a.begin, b.begin) ? -1 : lt(b.begin, a.begin) ? 1 : lt(a.end, b.end) ? -1 : lt(b.end, a.end) ? 1 : 0,
    )
    .map((e) => ({
      begin: e.begin,
      end: e.end,
      ...(e.midi !== undefined ? { midi: e.midi } : undefined),
      ...(e.sound !== undefined ? { sound: e.sound } : undefined),
      ...(e.controls !== undefined ? { controls: e.controls } : undefined),
      ...(e.itemId !== undefined ? { itemId: e.itemId } : undefined),
    }));

  const node: ScoreNode = {
    id: `score:${part.id}`,
    kind: 'score',
    range: ZERO_RANGE,
    type: { kind: 'pattern', of: 'controls' },
    totalCycles,
    loop: opts?.loop ?? true,
    events,
  };

  return { node, diagnostics, tempoPoints };
}

function wrapControl(target: PatternNode, control: string, value: number | string, idSuffix: string): ControlNode {
  return {
    id: `${target.id}.${idSuffix}`,
    kind: 'control',
    range: ZERO_RANGE,
    type: { kind: 'pattern', of: 'controls' },
    control,
    target,
    value:
      typeof value === 'number'
        ? { kind: 'const', value: { t: 'num', v: rat(Math.round(value * 10_000), 10_000) } }
        : { kind: 'const', value: { t: 'str', v: value } },
  };
}

/** Lower an entire ScoreDocument into a playable Tartlet Program IR (`tartlet/2`). */
export function scoreToProgram(
  doc: ScoreDocument,
  opts?: { loop?: boolean; limits?: Partial<LimitsConfig> },
): { readonly program: Program; readonly scoreDiagnostics: readonly ScoreDiagnostic[] } {
  const maxParts = opts?.limits?.maxParts ?? DEFAULT_LIMITS.maxParts ?? 32;
  const scoreDiagnostics: ScoreDiagnostic[] = [];
  const outputs: Output[] = [];
  const allTempoPoints: TempoPoint[] = [];

  const anySolo = doc.parts.some((p) => p.solo === true);

  for (let i = 0; i < doc.parts.length; i++) {
    const part = doc.parts[i];
    if (!part) continue;
    if (i >= maxParts) {
      scoreDiagnostics.push({
        id: 'E-SCORE-LIMIT',
        severity: 'error',
        message: `Score exceeds maxParts (${String(maxParts)}).`,
        partId: part.id,
      });
      break;
    }

    const lowered = lowerPartToScoreNode(doc, part, opts);
    scoreDiagnostics.push(...lowered.diagnostics);
    if (i === 0) allTempoPoints.push(...lowered.tempoPoints);

    let expr: PatternNode = lowered.node;
    if (part.instrument.sound) {
      expr = wrapControl(expr, 's', part.instrument.sound, 's');
    }
    if (part.instrument.controls) {
      for (const [k, v] of Object.entries(part.instrument.controls)) {
        expr = wrapControl(expr, k, v, `c_${k}`);
      }
    }

    const hasError = lowered.diagnostics.some((d) => d.severity === 'error');
    const isMuted = part.muted === true || (anySolo && part.solo !== true);
    outputs.push({
      id: `out:${part.id}`,
      label: part.name || `part_${String(i + 1)}`,
      expr,
      status: hasError ? 'muted-error' : isMuted ? 'muted-user' : 'ok',
    });
  }

  const diagnostics: Diagnostic[] = scoreDiagnostics.map((d) => ({
    id: d.id,
    severity: d.severity,
    message: d.message,
    range: ZERO_RANGE,
    ...(d.partId !== undefined ? { output: d.partId } : undefined),
    effect: d.severity === 'error' ? 'output-muted' : 'none',
  }));

  const meta = Object.create(null) as Record<string, string>;
  if (doc.title) meta.title = doc.title;
  if (doc.composer) meta.composer = doc.composer;

  const baseCps = bpmToCps(doc.defaultTempoBpm);
  const tempoMap =
    allTempoPoints.length > 0
      ? allTempoPoints[0] && eq(allTempoPoints[0].cycle, ZERO)
        ? allTempoPoints
        : [{ cycle: ZERO, cps: baseCps }, ...allTempoPoints]
      : undefined;

  const program: Program = {
    irVersion: 'tartlet/2',
    settings: {
      cps: baseCps,
      ...(tempoMap ? { tempoMap } : undefined),
      meta,
    },
    bindings: [],
    outputs,
    resources: [],
    diagnostics,
  };

  return { program, scoreDiagnostics };
}

export interface FreezeEventInput {
  readonly whole: { readonly begin: Rational; readonly end: Rational } | null;
  readonly value: Readonly<Record<string, unknown>>;
}

export interface FreezeOptions {
  readonly title?: string;
  readonly partName?: string;
  readonly sound?: string;
  readonly measures?: number;
  readonly startCycle?: Rational;
  readonly quantizeDiv?: number;
  /** Alias for `quantizeDiv` kept for backward compatibility. */
  readonly quantizeDenom?: number;
  readonly timeSignature?: TimeSignature;
  readonly keySignature?: KeySignature;
  readonly clef?: ClefKind;
  readonly bpm?: number;
  readonly tempoBpm?: Rational;
}

export interface FreezeReport {
  readonly totalNotes: number;
  readonly snappedCount: number;
  readonly tiedCount: number;
  readonly maxDriftCycles: number;
}

/**
 * Freeze a queried Tartlet event stream into an editable ScoreDocument, returning both the
 * score and quantization/tie metrics. Supports key-signature enharmonic spelling, start-cycle
 * offsets, rational quantization drift tracking, and barline tie-splitting.
 */
export function freezeEventsToScoreWithReport(
  events: readonly FreezeEventInput[],
  opts?: FreezeOptions,
): { readonly score: ScoreDocument; readonly report: FreezeReport } {
  const ts: TimeSignature = opts?.timeSignature ?? { beats: 4, beatUnit: 4 };
  const ks: KeySignature = opts?.keySignature ?? { fifths: 0, mode: 'major' };
  const clef: ClefKind = opts?.clef ?? 'treble';
  const mLen = measureLength(ts);
  const qDen = Math.max(1, Math.round(opts?.quantizeDiv ?? opts?.quantizeDenom ?? 16));
  const totalMeasures = Math.max(1, Math.trunc(opts?.measures ?? 4));
  const startCycle = opts?.startCycle ?? ZERO;
  const totalSpan = mul(rat(totalMeasures), mLen);
  const quantize = (r: Rational): Rational => rat(Math.round(toNumber(r) * qDen), qDen);

  const defaultTempoBpm: Rational =
    opts?.tempoBpm ??
    (opts?.bpm !== undefined && Number.isFinite(opts.bpm) && opts.bpm > 0
      ? Number.isInteger(opts.bpm)
        ? rat(opts.bpm)
        : rat(Math.round(opts.bpm * 100), 100)
      : rat(120));

  interface QNote {
    begin: Rational;
    end: Rational;
    midi: number;
    velocity?: number;
    syl?: string;
  }

  const pitched: QNote[] = [];
  let inferredSound = opts?.sound ?? 'triangle';
  let snappedCount = 0;
  let maxDriftCycles = 0;

  for (const ev of events) {
    if (!ev.whole) continue;
    const relBegin = sub(ev.whole.begin, startCycle);
    const relEnd = sub(ev.whole.end, startCycle);
    if (lt(relBegin, ZERO) || !lt(relBegin, totalSpan)) continue;

    const v = ev.value;
    if (typeof v.s === 'string' && !opts?.sound) inferredSound = v.s;
    let midi: number | undefined;
    if (typeof v.note === 'number') midi = v.note;
    else if (typeof v.note === 'object' && v.note !== null && 'value' in v.note && typeof v.note.value === 'number') {
      midi = v.note.value;
    }
    if (midi === undefined) continue;

    const b = quantize(relBegin);
    if (!lt(b, totalSpan)) continue;
    const driftRat = lt(b, relBegin) ? sub(relBegin, b) : sub(b, relBegin);
    if (!eq(driftRat, ZERO)) {
      snappedCount++;
      const driftNum = toNumber(driftRat);
      if (driftNum > maxDriftCycles) maxDriftCycles = driftNum;
    }

    let e = quantize(relEnd);
    if (lte(e, b)) e = add(b, rat(1, qDen));
    if (gt(e, totalSpan)) e = totalSpan;
    pitched.push({
      begin: b,
      end: e,
      midi,
      ...(typeof v.velocity === 'number' ? { velocity: v.velocity } : undefined),
      ...(typeof v.syl === 'string' ? { syl: v.syl } : undefined),
    });
  }

  const totalNotes = pitched.length;
  pitched.sort((a, b) => (lt(a.begin, b.begin) ? -1 : lt(b.begin, a.begin) ? 1 : a.midi - b.midi));

  // Group simultaneous onsets into chords, deduplicating identical MIDI pitches.
  const grouped: { begin: Rational; end: Rational; notes: QNote[] }[] = [];
  for (const n of pitched) {
    const last = grouped[grouped.length - 1];
    if (last && eq(last.begin, n.begin)) {
      const existing = last.notes.find((x) => x.midi === n.midi);
      if (existing) {
        if (gt(n.end, existing.end)) existing.end = n.end;
      } else {
        last.notes.push(n);
      }
      if (gt(n.end, last.end)) last.end = n.end;
    } else {
      grouped.push({ begin: n.begin, end: n.end, notes: [n] });
    }
  }

  // Prevent overlaps between consecutive homophonic groups before barline splitting.
  for (let i = 0; i < grouped.length - 1; i++) {
    const cur = grouped[i];
    const next = grouped[i + 1];
    if (cur && next && gt(cur.end, next.begin)) {
      cur.end = next.begin;
    }
  }

  interface MeasureSeg {
    readonly begin: Rational;
    readonly end: Rational;
    readonly notes: readonly QNote[];
    readonly tieStart: boolean;
    readonly tieEnd: boolean;
    readonly isFirst: boolean;
  }

  const measureSegs: MeasureSeg[][] = Array.from({ length: totalMeasures }, () => []);
  let tiedCount = 0;

  for (const g of grouped) {
    if (lte(g.end, g.begin)) continue;
    let segStart = g.begin;
    while (lt(segStart, g.end)) {
      const mIdx = toNumber(floor(div(segStart, mLen)));
      if (mIdx < 0 || mIdx >= totalMeasures) break;
      const mStart = mul(rat(mIdx), mLen);
      const mEnd = add(mStart, mLen);
      const segEnd = lt(g.end, mEnd) ? g.end : mEnd;
      const isFirst = eq(segStart, g.begin);
      const isLast = eq(segEnd, g.end);
      const tieStart = !isLast;
      const tieEnd = !isFirst;
      if (tieStart) tiedCount++;
      measureSegs[mIdx]?.push({
        begin: segStart,
        end: segEnd,
        notes: g.notes,
        tieStart,
        tieEnd,
        isFirst,
      });
      segStart = segEnd;
    }
  }

  const measures: Measure[] = [];
  let itemSeq = 1;
  const nextId = (prefix: string): ScoreId => `${prefix}_${String(itemSeq++)}`;

  for (let mIdx = 0; mIdx < totalMeasures; mIdx++) {
    const mStart = mul(rat(mIdx), mLen);
    const mEnd = add(mStart, mLen);
    const items: VoiceItem[] = [];
    let cur = mStart;

    const segs = measureSegs[mIdx] ?? [];
    for (const seg of segs) {
      if (gt(seg.begin, cur)) {
        const restDur = sub(seg.begin, cur);
        items.push(makeRest(nextId('r'), restDur));
        cur = seg.begin;
      }
      if (lt(seg.begin, cur)) continue;
      const dur = sub(seg.end, cur);
      if (lte(dur, ZERO)) continue;
      const pitches = seg.notes.map((x) => midiToSpelled(x.midi, ks));
      const first = seg.notes[0];
      const noteItem: NoteItem = {
        id: nextId('n'),
        kind: 'note',
        pitches,
        duration: dur,
        baseDuration: dur,
        dots: 0,
        ...(seg.tieStart ? { tieStart: true } : undefined),
        ...(seg.tieEnd ? { tieEnd: true } : undefined),
        ...(seg.isFirst && first?.syl ? { lyric: { text: first.syl, phoneme: first.syl } } : undefined),
      };
      items.push(noteItem);
      cur = seg.end;
    }

    if (lt(cur, mEnd)) {
      const rem = sub(mEnd, cur);
      items.push(makeRest(nextId('r'), rem, eq(rem, mLen)));
    }

    measures.push({
      id: `m_${String(mIdx + 1)}`,
      ...(mIdx === 0 ? { timeSignature: ts, keySignature: ks } : undefined),
      voices: [{ id: `v_${String(mIdx + 1)}_1`, items }],
    });
  }

  const score: ScoreDocument = {
    schemaVersion: 'tartlet-score/1',
    ...(opts?.title ? { title: opts.title } : undefined),
    defaultTempoBpm,
    parts: [
      {
        id: 'part_1',
        name: opts?.partName ?? 'Frozen Track',
        instrument: { sound: inferredSound },
        staves: [{ id: 'staff_1', clef, measures }],
      },
    ],
    hairpins: [],
  };

  return {
    score,
    report: {
      totalNotes,
      snappedCount,
      tiedCount,
      maxDriftCycles,
    },
  };
}

/**
 * Freeze a queried Tartlet event stream (e.g. from a Strudel pattern) into an editable ScoreDocument.
 * Quantizes onsets and durations onto a clean rational grid (default 1/16 whole-note).
 */
export function freezeEventsToScore(events: readonly FreezeEventInput[], opts?: FreezeOptions): ScoreDocument {
  return freezeEventsToScoreWithReport(events, opts).score;
}

function makeRest(id: ScoreId, duration: Rational, wholeMeasure = false): RestItem {
  return {
    id,
    kind: 'rest',
    duration,
    baseDuration: duration,
    dots: 0,
    ...(wholeMeasure ? { wholeMeasure: true } : undefined),
  };
}
