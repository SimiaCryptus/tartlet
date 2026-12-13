import { compile, type ControlMap, type Event } from '@tartlet/core';
import type { Program } from '@tartlet/ir';
import { parseSongLayout } from '@tartlet/registry';
import {
  formatPitch,
  freezeEventsToScoreWithReport,
  midiToSpelled,
  type FreezeReport,
  type KeySignature,
  type ScoreDocument,
} from '@tartlet/score';
import { rat, toNumber } from '@tartlet/time';

export interface SongSectionInfo {
  readonly name: string;
  readonly baseName: string;
  readonly primes: number;
  readonly cycles: number;
  readonly startCycle: number;
  readonly endCycle: number;
  readonly mode: 'loop' | 'once';
}

export interface TrackInfo {
  readonly id: string;
  readonly label: string;
  readonly muted: boolean;
}

export interface PreviewNote {
  readonly begin: number;
  readonly end: number;
  readonly midi: number | null;
  readonly label: string;
  readonly sound: string;
  readonly velocity: number;
}

export interface ChoreographyOptions {
  getSource(): string;
  getProgram(): Program | null;
  getSeed(): string;
  onBakeToScore(score: ScoreDocument, report: FreezeReport, trackLabel: string): void;
  flash(msg: string): void;
}

export interface ChoreographyHandle {
  sync(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

interface KeyPreset {
  readonly id: string;
  readonly label: string;
  readonly key: KeySignature;
}

const KEY_PRESETS: readonly KeyPreset[] = [
  { id: 'C:major', label: 'C major', key: { fifths: 0, mode: 'major' } },
  { id: 'G:major', label: 'G major', key: { fifths: 1, mode: 'major' } },
  { id: 'D:major', label: 'D major', key: { fifths: 2, mode: 'major' } },
  { id: 'F:major', label: 'F major', key: { fifths: -1, mode: 'major' } },
  { id: 'Bb:major', label: 'Bb major', key: { fifths: -2, mode: 'major' } },
  { id: 'D:minor', label: 'D minor', key: { fifths: -1, mode: 'minor' } },
  { id: 'A:minor', label: 'A minor', key: { fifths: 0, mode: 'minor' } },
];

const GRID_OPTIONS: readonly { readonly div: number; readonly label: string }[] = [
  { div: 8, label: '1/8' },
  { div: 12, label: '1/12' },
  { div: 16, label: '1/16' },
  { div: 32, label: '1/32' },
];

const SECTION_COLORS: readonly string[] = [
  'var(--choreo-sec-0, #4f8cff)',
  'var(--choreo-sec-1, #2fb886)',
  'var(--choreo-sec-2, #e89b3c)',
  'var(--choreo-sec-3, #c06cf0)',
  'var(--choreo-sec-4, #e45c7a)',
  'var(--choreo-sec-5, #38b2c4)',
];

/** Strip JS-style line and block comments while preserving string literals. */
function stripComments(source: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < source.length) {
    const ch = source[i] ?? '';
    const next = source[i + 1] ?? '';
    if (quote !== null) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

const SONG_CALL_RE = /\bsong\s*\(\s*(['"`])([\s\S]*?)\1(?:\s*,\s*(['"])(loop|once)\3)?\s*\)/;

/**
 * Parse a `song("intro@4 verse@8 ...", 'once' | 'loop')` directive from Tartlet source into
 * flat section timing descriptors. Returns an empty array when absent or invalid.
 */
export function parseSongSections(source: string): readonly SongSectionInfo[] {
  const cleaned = stripComments(source);
  const m = SONG_CALL_RE.exec(cleaned);
  if (!m) return [];
  const layoutText = m[2] ?? '';
  const mode: 'loop' | 'once' = m[4] === 'once' ? 'once' : 'loop';
  const parsed = parseSongLayout(layoutText);
  if ('error' in parsed) return [];

  const result: SongSectionInfo[] = [];
  let cursor = 0;
  for (const sec of parsed.sections) {
    const cycles = toNumber(sec.len);
    const startCycle = cursor;
    const endCycle = cursor + cycles;
    result.push({
      name: `${sec.name}${"'".repeat(sec.primes)}`,
      baseName: sec.name,
      primes: sec.primes,
      cycles,
      startCycle,
      endCycle,
      mode,
    });
    cursor = endCycle;
  }
  return result;
}

/** Extract track metadata from a checked Tartlet IR Program. */
export function listProgramTracks(program: Program | null): readonly TrackInfo[] {
  if (!program) return [];
  return program.outputs.map((out, idx) => ({
    id: out.id,
    label: out.label ?? `track_${String(idx + 1)}`,
    muted: out.status !== 'ok',
  }));
}

function readMidi(value: ControlMap): number | null {
  const raw = value.note;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'object' && raw !== null && 'value' in raw && typeof raw.value === 'number') {
    return Number.isFinite(raw.value) ? raw.value : null;
  }
  return null;
}

function readVelocity(value: ControlMap): number {
  const raw = typeof value.velocity === 'number' ? value.velocity : typeof value.gain === 'number' ? value.gain : 0.75;
  if (!Number.isFinite(raw)) return 0.75;
  return Math.max(0.05, Math.min(1, raw));
}

/**
 * Project queried Tartlet events over `[startCycle, startCycle + spanCycles)` into normalized
 * preview notes (`begin`/`end` relative to `startCycle`) for SVG Piano Roll rendering.
 */
export function extractPreviewNotes(
  events: readonly Event<ControlMap>[],
  startCycle: number,
  spanCycles: number,
): readonly PreviewNote[] {
  if (!Number.isFinite(spanCycles) || spanCycles <= 0) return [];
  const winEnd = startCycle + spanCycles;
  const notes: PreviewNote[] = [];

  for (const ev of events) {
    if (!ev.whole) continue;
    const rawBegin = toNumber(ev.whole.begin);
    const rawEnd = toNumber(ev.whole.end);
    if (rawEnd <= startCycle || rawBegin >= winEnd) continue;

    const begin = Math.max(0, rawBegin - startCycle);
    const end = Math.min(spanCycles, rawEnd - startCycle);
    if (end <= begin) continue;

    const midi = readMidi(ev.value);
    const sound = typeof ev.value.s === 'string' && ev.value.s.length > 0 ? ev.value.s : '';
    if (midi === null && sound.length === 0) continue;

    const label = midi !== null ? formatPitch(midiToSpelled(midi)) : sound;
    notes.push({
      begin,
      end,
      midi,
      label,
      sound: sound || 'tone',
      velocity: readVelocity(ev.value),
    });
  }

  notes.sort((a, b) => (a.begin !== b.begin ? a.begin - b.begin : (a.midi ?? -1) - (b.midi ?? -1)));
  return notes;
}

function colorForSection(baseName: string): string {
  let h = 0;
  for (let i = 0; i < baseName.length; i++) {
    h = (h * 31 + baseName.charCodeAt(i)) >>> 0;
  }
  return SECTION_COLORS[h % SECTION_COLORS.length] ?? '#4f8cff';
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  }
  return el;
}

function renderPreviewSvg(notes: readonly PreviewNote[], startCycle: number, spanCycles: number): SVGSVGElement {
  const width = 640;
  const height = 116;
  const padTop = 18;
  const padBottom = 8;
  const padLeft = 28;
  const padRight = 8;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${String(width)} ${String(height)}`,
    class: 'choreo-preview-svg',
    role: 'img',
    'aria-label': 'Procedural piano roll preview',
  });

  // Measure & beat grid lines
  const numMeasures = Math.max(1, Math.ceil(spanCycles));
  for (let m = 0; m <= numMeasures; m++) {
    const x = padLeft + (m / spanCycles) * plotW;
    if (x > width - padRight + 0.5) break;
    svg.appendChild(
      svgEl('line', {
        x1: x.toFixed(1),
        y1: padTop,
        x2: x.toFixed(1),
        y2: height - padBottom,
        stroke: 'currentColor',
        'stroke-opacity': '0.24',
        'stroke-width': '1',
      }),
    );
    if (m < numMeasures) {
      const lbl = svgEl('text', {
        x: (x + 3).toFixed(1),
        y: 12,
        fill: 'currentColor',
        'fill-opacity': '0.55',
        'font-size': '10',
        'font-family': 'monospace',
      });
      lbl.textContent = String(startCycle + m + 1);
      svg.appendChild(lbl);

      // Quarter-cycle beat subdivisions
      for (let b = 1; b < 4; b++) {
        const bx = padLeft + ((m + b / 4) / spanCycles) * plotW;
        if (bx >= width - padRight) break;
        svg.appendChild(
          svgEl('line', {
            x1: bx.toFixed(1),
            y1: padTop,
            x2: bx.toFixed(1),
            y2: height - padBottom,
            stroke: 'currentColor',
            'stroke-opacity': '0.08',
            'stroke-width': '1',
          }),
        );
      }
    }
  }

  const pitched = notes.filter((n): n is PreviewNote & { readonly midi: number } => n.midi !== null);
  const unpitched = notes.filter((n) => n.midi === null);

  if (notes.length === 0) {
    const empty = svgEl('text', {
      x: width / 2,
      y: padTop + plotH / 2 + 4,
      'text-anchor': 'middle',
      fill: 'currentColor',
      'fill-opacity': '0.45',
      'font-size': '11',
    });
    empty.textContent = 'No events in this cycle window';
    svg.appendChild(empty);
    return svg;
  }

  const hasPerc = unpitched.length > 0;
  const percH = hasPerc ? (pitched.length > 0 ? 22 : plotH) : 0;
  const pitchH = plotH - percH;

  if (pitched.length > 0 && pitchH > 8) {
    let minMidi = Infinity;
    let maxMidi = -Infinity;
    for (const n of pitched) {
      if (n.midi < minMidi) minMidi = n.midi;
      if (n.midi > maxMidi) maxMidi = n.midi;
    }
    const lo = Math.floor(minMidi) - 1;
    const hi = Math.max(lo + 12, Math.ceil(maxMidi) + 1);
    const range = hi - lo;
    const rowH = Math.max(3, Math.min(9, pitchH / range));

    // Left axis min/max pitch labels
    const hiLbl = svgEl('text', {
      x: 2,
      y: padTop + 8,
      fill: 'currentColor',
      'fill-opacity': '0.5',
      'font-size': '9',
      'font-family': 'monospace',
    });
    hiLbl.textContent = formatPitch(midiToSpelled(hi));
    svg.appendChild(hiLbl);

    const loLbl = svgEl('text', {
      x: 2,
      y: padTop + pitchH - 2,
      fill: 'currentColor',
      'fill-opacity': '0.5',
      'font-size': '9',
      'font-family': 'monospace',
    });
    loLbl.textContent = formatPitch(midiToSpelled(lo));
    svg.appendChild(loLbl);

    for (const n of pitched) {
      const x = padLeft + (n.begin / spanCycles) * plotW;
      const w = Math.max(2.5, ((n.end - n.begin) / spanCycles) * plotW - 1);
      const normY = 1 - (n.midi - lo) / range;
      const y = padTop + normY * (pitchH - rowH);
      const rect = svgEl('rect', {
        x: x.toFixed(1),
        y: y.toFixed(1),
        width: w.toFixed(1),
        height: rowH.toFixed(1),
        rx: '1.5',
        fill: 'var(--accent, #4f8cff)',
        'fill-opacity': (0.45 + n.velocity * 0.55).toFixed(2),
      });
      const title = svgEl('title');
      title.textContent = `${n.label} · ${(startCycle + n.begin).toFixed(2)}–${(startCycle + n.end).toFixed(2)} · ${n.sound}`;
      rect.appendChild(title);
      svg.appendChild(rect);
    }
  }

  if (hasPerc) {
    const percTop = padTop + pitchH + (pitched.length > 0 ? 3 : 0);
    const percAvail = Math.max(8, percH - (pitched.length > 0 ? 3 : 0));
    const sounds = [...new Set(unpitched.map((u) => u.sound))];
    const laneH = Math.max(4, percAvail / Math.max(1, sounds.length));

    const pLbl = svgEl('text', {
      x: 2,
      y: percTop + Math.min(10, percAvail),
      fill: 'currentColor',
      'fill-opacity': '0.5',
      'font-size': '9',
      'font-family': 'monospace',
    });
    pLbl.textContent = 'perc';
    svg.appendChild(pLbl);

    for (const u of unpitched) {
      const laneIdx = sounds.indexOf(u.sound);
      const x = padLeft + (u.begin / spanCycles) * plotW;
      const y = percTop + laneIdx * laneH + laneH * 0.15;
      const h = Math.max(3, laneH * 0.7);
      const rect = svgEl('rect', {
        x: x.toFixed(1),
        y: y.toFixed(1),
        width: '4',
        height: h.toFixed(1),
        rx: '1',
        fill: 'var(--choreo-perc, #e89b3c)',
        'fill-opacity': (0.45 + u.velocity * 0.55).toFixed(2),
      });
      const title = svgEl('title');
      title.textContent = `${u.sound} · ${(startCycle + u.begin).toFixed(2)}`;
      rect.appendChild(title);
      svg.appendChild(rect);
    }
  }

  return svg;
}

/**
 * Mount the collapsible Choreography Bar (Song & Section Timeline Strip + Live Procedural Preview
 * & Bake Drawer) inside `root`.
 */
export function initChoreography(root: HTMLElement, opts: ChoreographyOptions): ChoreographyHandle {
  const bar = document.createElement('div');
  bar.className = 'choreo-bar';

  // ---- Song & Section Timeline Strip
  const songStrip = document.createElement('div');
  songStrip.className = 'choreo-song-strip';
  songStrip.hidden = true;
  bar.appendChild(songStrip);

  // ---- Procedural Preview & Bake Drawer
  const drawer = document.createElement('details');
  drawer.className = 'choreo-drawer';

  const summary = document.createElement('summary');
  summary.className = 'choreo-summary';
  const summaryTitle = document.createElement('span');
  summaryTitle.textContent = 'Procedural Preview & Bake';
  const summaryBadge = document.createElement('span');
  summaryBadge.className = 'choreo-summary-badge';
  summaryBadge.textContent = 'Ready';
  summary.append(summaryTitle, summaryBadge);
  drawer.appendChild(summary);

  const body = document.createElement('div');
  body.className = 'choreo-body';

  const controls = document.createElement('div');
  controls.className = 'choreo-controls';

  // Track selector
  const trackSel = document.createElement('select');
  trackSel.className = 'choreo-select';
  trackSel.setAttribute('aria-label', 'Track');

  // Start cycle input
  const startWrap = document.createElement('label');
  startWrap.className = 'choreo-field';
  startWrap.textContent = 'Start ';
  const startInput = document.createElement('input');
  startInput.type = 'number';
  startInput.min = '0';
  startInput.step = '1';
  startInput.value = '0';
  startInput.className = 'choreo-num';
  startWrap.appendChild(startInput);

  // Measures selector (1-8)
  const measWrap = document.createElement('label');
  measWrap.className = 'choreo-field';
  measWrap.textContent = 'Bars ';
  const measSel = document.createElement('select');
  measSel.className = 'choreo-select';
  for (const m of [1, 2, 3, 4, 6, 8]) {
    const o = document.createElement('option');
    o.value = String(m);
    o.textContent = String(m);
    if (m === 4) o.selected = true;
    measSel.appendChild(o);
  }
  measWrap.appendChild(measSel);

  // Grid selector
  const gridWrap = document.createElement('label');
  gridWrap.className = 'choreo-field';
  gridWrap.textContent = 'Grid ';
  const gridSel = document.createElement('select');
  gridSel.className = 'choreo-select';
  for (const g of GRID_OPTIONS) {
    const o = document.createElement('option');
    o.value = String(g.div);
    o.textContent = g.label;
    if (g.div === 16) o.selected = true;
    gridSel.appendChild(o);
  }
  gridWrap.appendChild(gridSel);

  // Key Signature selector
  const keyWrap = document.createElement('label');
  keyWrap.className = 'choreo-field';
  keyWrap.textContent = 'Key ';
  const keySel = document.createElement('select');
  keySel.className = 'choreo-select';
  for (const kp of KEY_PRESETS) {
    const o = document.createElement('option');
    o.value = kp.id;
    o.textContent = kp.label;
    keySel.appendChild(o);
  }
  keyWrap.appendChild(keySel);

  // Bake button
  const bakeBtn = document.createElement('button');
  bakeBtn.type = 'button';
  bakeBtn.className = 'choreo-bake-btn';
  bakeBtn.textContent = 'Bake to Score Editor';

  controls.append(trackSel, startWrap, measWrap, gridWrap, keyWrap, bakeBtn);
  body.appendChild(controls);

  const previewMeta = document.createElement('div');
  previewMeta.className = 'choreo-preview-meta';
  body.appendChild(previewMeta);

  const previewHost = document.createElement('div');
  previewHost.className = 'choreo-preview';
  body.appendChild(previewHost);

  drawer.appendChild(body);
  bar.appendChild(drawer);
  root.replaceChildren(bar);

  const getStartCycle = (): number => {
    const v = Number(startInput.value);
    return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  };

  const getMeasures = (): number => {
    const v = Number(measSel.value);
    return Number.isFinite(v) && v >= 1 ? Math.min(8, Math.floor(v)) : 4;
  };

  const getGridDiv = (): number => {
    const v = Number(gridSel.value);
    return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 16;
  };

  const getKeySignature = (): KeySignature => {
    const found = KEY_PRESETS.find((k) => k.id === keySel.value);
    return found ? found.key : { fifths: 0, mode: 'major' };
  };

  const queryWindowEvents = (): {
    readonly events: readonly Event<ControlMap>[];
    readonly trackLabel: string;
    readonly bpm: number;
  } => {
    const prog = opts.getProgram();
    if (!prog) return { events: [], trackLabel: 'All tracks', bpm: 120 };
    const startCycle = getStartCycle();
    const measures = getMeasures();
    const compiled = compile(prog, { seed: opts.getSeed() });
    const res = compiled.query({ begin: rat(startCycle), end: rat(startCycle + measures) }, { provenance: false });
    const selectedId = trackSel.value;
    const bpm = Math.round(toNumber(prog.settings.cps) * 240 * 100) / 100;
    if (selectedId && selectedId !== '__all__') {
      const trackEvents = res.byOutput.get(selectedId) ?? [];
      const trackLabel = compiled.labels.get(selectedId) ?? selectedId;
      return { events: trackEvents, trackLabel, bpm: bpm > 0 ? bpm : 120 };
    }
    return { events: res.events, trackLabel: 'All tracks', bpm: bpm > 0 ? bpm : 120 };
  };

  const refreshPreview = (): void => {
    const startCycle = getStartCycle();
    const measures = getMeasures();
    const { events } = queryWindowEvents();
    const notes = extractPreviewNotes(events, startCycle, measures);
    const pitched = notes.filter((n): n is PreviewNote & { readonly midi: number } => n.midi !== null);

    let summaryText: string;
    if (notes.length === 0) {
      summaryText = 'No events';
    } else if (pitched.length > 0) {
      let minM = Infinity;
      let maxM = -Infinity;
      for (const p of pitched) {
        if (p.midi < minM) minM = p.midi;
        if (p.midi > maxM) maxM = p.midi;
      }
      const rangeStr = `${formatPitch(midiToSpelled(minM))}–${formatPitch(midiToSpelled(maxM))}`;
      summaryText = `${String(pitched.length)} notes · ${rangeStr}`;
    } else {
      summaryText = `${String(notes.length)} hits`;
    }

    summaryBadge.textContent = summaryText;
    previewMeta.textContent = `${summaryText} · cycles [${String(startCycle)}, ${String(startCycle + measures)})`;
    previewHost.replaceChildren(renderPreviewSvg(notes, startCycle, measures));
  };

  const renderSongStrip = (): void => {
    const sections = parseSongSections(opts.getSource());
    if (sections.length === 0) {
      songStrip.hidden = true;
      songStrip.replaceChildren();
      return;
    }
    songStrip.hidden = false;
    const totalCycles = sections[sections.length - 1]?.endCycle ?? 0;
    const mode = sections[0]?.mode ?? 'loop';

    const header = document.createElement('div');
    header.className = 'choreo-song-header';
    header.textContent = `Song · ${String(totalCycles)}c · ${mode}`;

    const pills = document.createElement('div');
    pills.className = 'choreo-song-pills';
    for (const sec of sections) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choreo-section-pill';
      btn.style.flex = `${String(sec.cycles)} 1 0`;
      btn.style.setProperty('--pill-color', colorForSection(sec.baseName));
      btn.title = `${sec.name}: cycles [${String(sec.startCycle)}, ${String(sec.endCycle)}) — click to preview & bake`;
      btn.textContent = `${sec.name} · ${String(sec.cycles)}c`;
      btn.addEventListener('click', () => {
        startInput.value = String(Math.floor(sec.startCycle));
        const clampedBars = Math.max(1, Math.min(8, Math.round(sec.cycles)));
        // Choose closest available option or set value
        const closest = [1, 2, 3, 4, 6, 8].reduce((best, cur) =>
          Math.abs(cur - clampedBars) < Math.abs(best - clampedBars) ? cur : best,
        );
        measSel.value = String(closest);
        drawer.open = true;
        refreshPreview();
      });
      pills.appendChild(btn);
    }

    songStrip.replaceChildren(header, pills);
  };

  const syncTrackOptions = (): void => {
    const prev = trackSel.value || '__all__';
    const tracks = listProgramTracks(opts.getProgram());
    const optsEls: HTMLOptionElement[] = [];

    const allOpt = document.createElement('option');
    allOpt.value = '__all__';
    allOpt.textContent = tracks.length > 0 ? `All tracks (${String(tracks.length)})` : 'All tracks';
    optsEls.push(allOpt);

    for (const t of tracks) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.muted ? `${t.label} (muted)` : t.label;
      optsEls.push(o);
    }

    trackSel.replaceChildren(...optsEls);
    const hasPrev = optsEls.some((o) => o.value === prev);
    trackSel.value = hasPrev ? prev : '__all__';
  };

  const sync = (): void => {
    renderSongStrip();
    syncTrackOptions();
    refreshPreview();
  };

  trackSel.addEventListener('change', refreshPreview);
  startInput.addEventListener('input', refreshPreview);
  measSel.addEventListener('change', refreshPreview);
  gridSel.addEventListener('change', refreshPreview);
  keySel.addEventListener('change', refreshPreview);

  bakeBtn.addEventListener('click', () => {
    const prog = opts.getProgram();
    if (!prog) {
      opts.flash('No compiled program to bake');
      return;
    }
    const startCycle = getStartCycle();
    const measures = getMeasures();
    const quantizeDiv = getGridDiv();
    const keySignature = getKeySignature();
    const { events, trackLabel, bpm } = queryWindowEvents();

    const { score, report } = freezeEventsToScoreWithReport(events, {
      title: `${trackLabel} (Baked ${String(startCycle)}–${String(startCycle + measures)})`,
      partName: trackLabel,
      startCycle: rat(startCycle),
      measures,
      quantizeDiv,
      keySignature,
      bpm,
    });

    if (report.totalNotes === 0) {
      opts.flash('No pitched notes in this window to bake');
      return;
    }

    opts.onBakeToScore(score, report, trackLabel);
  });

  sync();

  return { sync };
}
