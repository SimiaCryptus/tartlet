import { type Rational, ZERO, eq, mul, rat, sub, toNumber } from '@tartlet/time';
import {
  type Articulation,
  type ClefKind,
  type DynamicMark,
  type InstrumentRenderKind,
  type KeySignature,
  type PitchLetter,
  type ScoreDocument,
  type ScoreId,
  type SpelledPitch,
  type TimeSignature,
  SCORE_LIBRARY,
  ScoreHistory,
  addChordPitch,
  addMeasure,
  addPart,
  applyVoiceScript,
  classifyInstrumentKind,
  createBlankScore,
  createSampleMelodyScore,
  decodeScore,
  deleteItem,
  deleteItems,
  deleteMeasure,
  effectiveKeyAt,
  encodeScore,
  ensureVoiceCount,
  extractSelectionScore,
  findItem,
  formatPitch,
  getItemOnset,
  getScoreLibraryEntry,
  getVoiceScript,
  insertNote,
  insertRest,
  keySignatureAccidentals,
  midiToSpelled,
  moveNoteToTime,
  percussionLaneForStep,
  placeNoteAtTime,
  removePart,
  removePitchFromNote,
  respellNote,
  setDynamic,
  setItemDuration,
  setKeySignature,
  setLyric,
  setScoreTitle,
  setStaffClef,
  setTempoBpm,
  setTimeSignature,
  shiftItemsPitch,
  shiftItemsTime,
  spelledToMidi,
  staffPositionToPitch,
  toggleArticulation,
  toggleDot,
  toggleTie,
  updatePart,
} from '@tartlet/score';
import { parseAbc, printAbc } from '@tartlet/abc';
import { exportScoreToMidi, exportScoreToMusicXml, importMidiToScore, importMusicXmlToScore } from '@tartlet/exchange';
import {
  type LayoutIndex,
  type SheetTool,
  type StaffGeometry,
  engraveScore,
  xToQuantizedBeat,
  yToStaffStep,
} from './engraver';
import { type PianoRollLayout, renderPianoRoll } from './pianoroll';

export type ScoreViewMode = 'sheet' | 'pianoroll' | 'abc' | 'json';

export interface CustomInstrumentOption {
  /** Unique identifier stored in `part.instrument.sound` (e.g. `custom:mySynth`). */
  readonly id: string;
  /** Display name in the Sheet Music part instrument dropdown. */
  readonly name: string;
  /** Tartlet `const <fnName> = (x) => ...` definition emitted in `scoreToTartletSource`. */
  readonly patchSource: string;
  /** Tartlet function identifier called as `.<fnName>()` in `scoreToTartletSource`. */
  readonly fnName: string;
}

export interface ScoreEditorOptions {
  readonly initialScore?: ScoreDocument;
  /** Custom user-designed instruments available in the part instrument selector. */
  readonly customInstruments?: readonly CustomInstrumentOption[];
  /** Called whenever the ScoreDocument changes (for live playback or persistence). */
  readonly onChange?: (score: ScoreDocument) => void;
  /** Called to audition a single MIDI note (e.g. wired to `player.noteOn` / `noteOff`). */
  readonly onAudition?: (midi: number, sound: string) => void;
  /** Called when the user clicks "Play Score" / "Stop". */
  readonly onPlayScore?: (score: ScoreDocument) => void;
  /** Called when the user plays the current window/cursor selection. */
  readonly onPlaySelection?: (selectionScore: ScoreDocument) => void;
  /** Called when the user clicks "Send to Tartlet Code" to push generated `abc(...)` Tartlet source. */
  readonly onSendToCode?: (tartletSource: string) => void;
  /** Called when the user clicks "Freeze Pattern → Score" to capture current Strudel output. */
  readonly onRequestFreeze?: () => ScoreDocument | null;
}

export interface ScoreEditorHandle {
  getScore(): ScoreDocument;
  setScore(doc: ScoreDocument, opts?: { resetHistory?: boolean }): void;
  setCustomInstruments(instruments: readonly CustomInstrumentOption[]): void;
  setPlayheadCycle(cycle: number | null): void;
  setViewMode(mode: ScoreViewMode): void;
  destroy(): void;
}

const MELODIC_SOUND_OPTIONS: readonly string[] = ['triangle', 'sine', 'sawtooth', 'square', 'rhodes', 'piano', 'bass'];

const VOCAL_SOUND_OPTIONS: readonly string[] = ['voice', 'choir', 'aah', 'ooh', 'hum', 'whisper'];

const PERCUSSION_SOUND_OPTIONS: readonly string[] = [
  'drums',
  'bd',
  'sd',
  'hh',
  'oh',
  'cp',
  'rim',
  'lt',
  'mt',
  'ht',
  'cr',
  'rd',
];

const ALL_CLEFS: readonly ClefKind[] = ['treble', 'bass', 'alto', 'tenor', 'treble-8vb', 'percussion'];

function instrumentBadge(kind: InstrumentRenderKind): string {
  switch (kind) {
    case 'percussion':
      return '🥁';
    case 'voice':
      return '🎤';
    case 'bass':
      return '🎸';
    default:
      return '🎹';
  }
}

const KEY_PRESETS: readonly { label: string; key: KeySignature }[] = [
  { label: 'C major', key: { fifths: 0, mode: 'major' } },
  { label: 'G major (1♯)', key: { fifths: 1, mode: 'major' } },
  { label: 'D major (2♯)', key: { fifths: 2, mode: 'major' } },
  { label: 'A major (3♯)', key: { fifths: 3, mode: 'major' } },
  { label: 'F major (1♭)', key: { fifths: -1, mode: 'major' } },
  { label: 'B♭ major (2♭)', key: { fifths: -2, mode: 'major' } },
  { label: 'E♭ major (3♭)', key: { fifths: -3, mode: 'major' } },
  { label: 'A minor', key: { fifths: 0, mode: 'minor' } },
  { label: 'D minor (1♭)', key: { fifths: -1, mode: 'minor' } },
  { label: 'E minor (1♯)', key: { fifths: 1, mode: 'minor' } },
  { label: 'G minor (2♭)', key: { fifths: -2, mode: 'minor' } },
  { label: 'C minor (3♭)', key: { fifths: -3, mode: 'minor' } },
];

const TIME_PRESETS: readonly { label: string; ts: TimeSignature }[] = [
  { label: '4/4', ts: { beats: 4, beatUnit: 4 } },
  { label: '3/4', ts: { beats: 3, beatUnit: 4 } },
  { label: '6/8', ts: { beats: 6, beatUnit: 8 } },
  { label: '2/4', ts: { beats: 2, beatUnit: 4 } },
  { label: '5/4', ts: { beats: 5, beatUnit: 4 } },
  { label: '7/8', ts: { beats: 7, beatUnit: 8 } },
];

const DURATION_PALETTE: readonly { key: string; label: string; glyph: string; rat: Rational }[] = [
  { key: '1', label: '32nd', glyph: '𝅘𝅥𝅰', rat: rat(1, 32) },
  { key: '2', label: '16th', glyph: '𝅘𝅥𝅯', rat: rat(1, 16) },
  { key: '3', label: '8th', glyph: '♪', rat: rat(1, 8) },
  { key: '4', label: 'Quarter', glyph: '♩', rat: rat(1, 4) },
  { key: '5', label: 'Half', glyph: '𝅗𝅥', rat: rat(1, 2) },
  { key: '6', label: 'Whole', glyph: '𝅝', rat: rat(1, 1) },
];

/** Generate idiomatic Tartlet source embedding this ScoreDocument via `abc(...)`. */
export function scoreToTartletSource(
  score: ScoreDocument,
  customInstruments: readonly CustomInstrumentOption[] = [],
): string {
  const bpm = Math.round(toNumber(score.defaultTempoBpm));
  const customById = new Map(customInstruments.map((c) => [c.id, c]));
  const lines: string[] = [];
  if (score.title) lines.push(`// ${score.title}`);
  lines.push(`setcpm(${String(bpm)} / 4);`);
  lines.push('');

  const emittedPatches = new Set<string>();
  for (const part of score.parts) {
    if (part.muted) continue;
    const custom = customById.get(part.instrument.sound);
    if (custom && !emittedPatches.has(custom.fnName)) {
      emittedPatches.add(custom.fnName);
      lines.push(custom.patchSource);
    }
  }
  if (emittedPatches.size > 0) lines.push('');

  for (let i = 0; i < score.parts.length; i++) {
    const part = score.parts[i];
    if (!part || part.muted) continue;
    const safeLabel =
      part.name
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^[^a-z]+/, '') || `part_${String(i + 1)}`;
    const singlePartDoc: ScoreDocument = {
      ...score,
      parts: [part],
      hairpins: score.hairpins.filter((h) => h.partId === part.id),
    };
    const partAbc = printAbc(singlePartDoc).replace(/`/g, "'");
    const custom = customById.get(part.instrument.sound);
    let chain = custom
      ? `abc(\`\n${partAbc}\n\`).${custom.fnName}()`
      : `abc(\`\n${partAbc}\n\`).s('${part.instrument.sound}')`;
    if (part.instrument.controls) {
      for (const [k, v] of Object.entries(part.instrument.controls)) {
        chain += typeof v === 'string' ? `.${k}('${v}')` : `.${k}(${String(v)})`;
      }
    }
    if (part.instrument.fxChain) chain += part.instrument.fxChain;
    lines.push(`${safeLabel}: ${chain};`);
  }
  return lines.join('\n');
}

function downloadBlob(data: BlobPart, mime: string, filename: string): void {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/** Mount the full interactive Sheet-Music Editor + Piano Roll + ABC + JSON workbench into `container`. */
export function mountScoreEditor(container: HTMLElement, opts: ScoreEditorOptions = {}): ScoreEditorHandle {
  const history = new ScoreHistory(opts.initialScore ?? createSampleMelodyScore());
  let customInstruments: readonly CustomInstrumentOption[] = opts.customInstruments ?? [];

  let viewMode: ScoreViewMode = 'sheet';
  let activePartIdx = 0;
  let activeVoiceIdx = 0;
  let selectedItemIds = new Set<ScoreId>();
  let selectedPitchIndex: number | undefined = undefined;
  let activeDuration: Rational = rat(1, 4);
  let activeDots: 0 | 1 | 2 = 0;
  let activeTool: SheetTool = 'cursor';
  let openSettingsPartIdx: number | null = null;
  let teachMode = true;
  let playheadCycle: number | null = null;
  let currentSheetSvg: SVGSVGElement | null = null;
  let currentSheetLayout: LayoutIndex | null = null;
  let selectionPlayTimers: ReturnType<typeof setTimeout>[] = [];

  const getPrimarySelectedId = (): ScoreId | null => {
    for (const id of selectedItemIds) return id;
    return null;
  };
  const setSingleSelection = (id: ScoreId | null, pitchIdx?: number): void => {
    selectedItemIds = id ? new Set([id]) : new Set();
    selectedPitchIndex = pitchIdx;
  };
  const clearSelection = (): void => {
    selectedItemIds = new Set();
    selectedPitchIndex = undefined;
  };

  let dragState:
    | {
        readonly mode: 'single';
        readonly itemId: ScoreId;
        readonly partIndex: number;
        readonly pitchIndex: number;
        readonly origDoc: ScoreDocument;
        readonly origMeasureIndex: number;
        readonly origOnset: Rational;
        readonly origPitches: readonly SpelledPitch[];
        lastMeasureIndex: number;
        lastOnset: Rational;
        lastMidi: number;
        previewDoc: ScoreDocument;
        moved: boolean;
      }
    | {
        readonly mode: 'group';
        readonly anchorItemId: ScoreId;
        readonly partIndex: number;
        readonly origDoc: ScoreDocument;
        readonly itemIds: ReadonlySet<ScoreId>;
        readonly origMeasureIndex: number;
        readonly origOnset: Rational;
        readonly origStep: number;
        lastDeltaTime: Rational;
        lastDeltaStep: number;
        previewDoc: ScoreDocument;
        moved: boolean;
      }
    | null = null;

  let marqueeState: {
    readonly startX: number;
    readonly startY: number;
    curX: number;
    curY: number;
    readonly additive: boolean;
    readonly baseSelection: ReadonlySet<ScoreId>;
  } | null = null;

  let deleteSweepState: {
    readonly origDoc: ScoreDocument;
    readonly hitIds: Set<ScoreId>;
    previewDoc: ScoreDocument;
  } | null = null;

  const snapGrid = (): Rational => (toNumber(activeDuration) <= 1 / 8 ? activeDuration : rat(1, 8));
  const formatBeat = (onset: Rational, ts: TimeSignature): string => {
    const beatNum = toNumber(onset) * ts.beatUnit + 1;
    return Number.isInteger(beatNum) ? String(beatNum) : beatNum.toFixed(1);
  };

  const stopSelectionAudition = (): void => {
    for (const t of selectionPlayTimers) clearTimeout(t);
    selectionPlayTimers = [];
  };

  const playCurrentSelection = (): void => {
    if (selectedItemIds.size === 0) return;
    const subScore = extractSelectionScore(history.doc, selectedItemIds);
    if (!subScore) {
      setStatus('Select one or more notes to play selection.');
      return;
    }
    if (opts.onPlaySelection) {
      opts.onPlaySelection(subScore);
      setStatus(`Playing selection (${String(selectedItemIds.size)} note${selectedItemIds.size === 1 ? '' : 's'}).`);
      return;
    }
    if (opts.onAudition) {
      stopSelectionAudition();
      const bpm = Math.max(20, toNumber(subScore.defaultTempoBpm));
      const secPerWhole = 240 / bpm;
      const scheduled: { delayMs: number; midi: number; sound: string }[] = [];
      for (const part of subScore.parts) {
        const staff = part.staves[0];
        if (!staff) continue;
        let mStart = 0;
        for (const m of staff.measures) {
          const ts = m.timeSignature ?? { beats: 4, beatUnit: 4 };
          const mLen = ts.beats / ts.beatUnit;
          for (const v of m.voices) {
            let off = 0;
            for (const it of v.items) {
              if (it.kind === 'note') {
                for (const p of it.pitches) {
                  scheduled.push({
                    delayMs: Math.round((mStart + off) * secPerWhole * 1000),
                    midi: Math.round(spelledToMidi(p)),
                    sound: part.instrument.sound,
                  });
                }
              }
              off += toNumber(it.duration);
            }
          }
          mStart += mLen;
        }
      }
      if (scheduled.length > 0) {
        const minDelay = Math.min(...scheduled.map((s) => s.delayMs));
        for (const ev of scheduled) {
          const t = setTimeout(() => {
            opts.onAudition?.(ev.midi, ev.sound);
          }, ev.delayMs - minDelay);
          selectionPlayTimers.push(t);
        }
        setStatus(`Playing selection (${String(selectedItemIds.size)} note${selectedItemIds.size === 1 ? '' : 's'}).`);
        return;
      }
    }
    opts.onPlayScore?.(subScore);
    setStatus(`Playing selection (${String(selectedItemIds.size)} note${selectedItemIds.size === 1 ? '' : 's'}).`);
  };

  container.classList.add('ts-editor-root');
  container.tabIndex = 0;

  // Build static chrome
  const toolbar = document.createElement('div');
  toolbar.className = 'ts-toolbar';

  const subbar = document.createElement('div');
  subbar.className = 'ts-subbar';

  const partsBar = document.createElement('div');
  partsBar.className = 'ts-parts-bar';

  const selectionBar = document.createElement('div');
  selectionBar.className = 'ts-selection-bar';
  selectionBar.hidden = true;

  const stage = document.createElement('div');
  stage.className = 'ts-stage';

  const statusBar = document.createElement('div');
  statusBar.className = 'ts-status-bar';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.mid,.midi,.xml,.musicxml,.abc,.json';
  fileInput.hidden = true;

  const tooltipEl = document.createElement('div');
  tooltipEl.className = 'ts-tooltip';
  tooltipEl.setAttribute('role', 'tooltip');
  tooltipEl.hidden = true;
  const tipHeader = document.createElement('div');
  tipHeader.className = 'ts-tooltip-head';
  const tipTitle = document.createElement('strong');
  tipTitle.className = 'ts-tooltip-title';
  const tipMeta = document.createElement('span');
  tipMeta.className = 'ts-tooltip-meta';
  tipHeader.append(tipTitle, tipMeta);
  const tipBody = document.createElement('div');
  tipBody.className = 'ts-tooltip-body';
  tooltipEl.append(tipHeader, tipBody);

  const showTooltip = (title: string, body: string, meta: string | null, clientX: number, clientY: number): void => {
    tipTitle.textContent = title;
    tipMeta.textContent = meta ?? '';
    tipMeta.hidden = !meta;
    tipBody.textContent = body;
    tooltipEl.hidden = false;
    const pad = 14;
    const w = tooltipEl.offsetWidth || 260;
    const h = tooltipEl.offsetHeight || 72;
    const left = Math.min(window.innerWidth - w - 10, Math.max(10, clientX + pad));
    const top = clientY + pad + h > window.innerHeight ? Math.max(10, clientY - h - pad) : clientY + pad;
    tooltipEl.style.left = `${String(left)}px`;
    tooltipEl.style.top = `${String(top)}px`;
  };

  const hideTooltip = (): void => {
    tooltipEl.hidden = true;
  };

  container.replaceChildren(toolbar, subbar, partsBar, selectionBar, stage, statusBar, fileInput, tooltipEl);

  const setStatus = (msg: string): void => {
    statusBar.textContent = msg;
  };

  const commit = (next: ScoreDocument, msg?: string): void => {
    history.commit(next);
    if (activePartIdx >= history.doc.parts.length) activePartIdx = Math.max(0, history.doc.parts.length - 1);
    opts.onChange?.(history.doc);
    renderAll();
    if (msg) setStatus(msg);
  };

  const audition = (midi: number, partIdx = activePartIdx): void => {
    const sound = history.doc.parts[partIdx]?.instrument.sound ?? 'triangle';
    opts.onAudition?.(midi, sound);
  };

  const btn = (label: string, title: string, onClick: () => void, cls = ''): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ts-btn ${cls}`.trim();
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  };

  const renderToolbar = (): void => {
    toolbar.replaceChildren();

    // View tabs
    const tabs = document.createElement('div');
    tabs.className = 'ts-seg';
    const modes: readonly { id: ScoreViewMode; label: string }[] = [
      { id: 'sheet', label: 'Sheet Music' },
      { id: 'pianoroll', label: 'Piano Roll' },
      { id: 'abc', label: 'ABC' },
      { id: 'json', label: 'Score JSON' },
    ];
    for (const m of modes) {
      tabs.appendChild(
        btn(
          m.label,
          `Switch to ${m.label} view`,
          () => {
            viewMode = m.id;
            renderAll();
          },
          viewMode === m.id ? 'ts-btn-active' : '',
        ),
      );
    }
    toolbar.appendChild(tabs);

    // Editable Melody / Score title
    const titleIn = document.createElement('input');
    titleIn.type = 'text';
    titleIn.className = 'ts-input ts-title-input';
    titleIn.value = history.doc.title ?? 'Untitled Melody';
    titleIn.setAttribute('aria-label', 'Score or melody title');
    titleIn.title = 'Rename melody / score title (Enter to save)';
    titleIn.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') titleIn.blur();
    });
    titleIn.addEventListener('change', () => {
      const next = setScoreTitle(history.doc, titleIn.value);
      if (next !== history.doc) commit(next, `Renamed score to "${next.title ?? ''}".`);
    });
    toolbar.appendChild(titleIn);

    // Transport & Tartlet bridge
    const actions = document.createElement('div');
    actions.className = 'ts-group';
    actions.appendChild(
      btn(
        '▶ Play Score',
        'Play this score through Tartlet engine (Space)',
        () => {
          opts.onPlayScore?.(history.doc);
        },
        'ts-btn-primary',
      ),
    );
    if (opts.onSendToCode) {
      actions.appendChild(
        btn('→ Tartlet Code', 'Send this score as abc(...) into the Tartlet code editor', () => {
          opts.onSendToCode?.(scoreToTartletSource(history.doc, customInstruments));
          setStatus('Sent score as abc(...) into Tartlet Code editor.');
        }),
      );
    }
    if (opts.onRequestFreeze) {
      actions.appendChild(
        btn('❄ Freeze Pattern', 'Capture current Strudel pattern into editable sheet music', () => {
          const frozen = opts.onRequestFreeze?.();
          if (frozen) commit(frozen, 'Froze current pattern into editable score.');
          else setStatus('No pitched events available to freeze.');
        }),
      );
    }
    toolbar.appendChild(actions);

    // Undo / Redo / File I/O
    const io = document.createElement('div');
    io.className = 'ts-group';
    const undoB = btn('↶', 'Undo (Ctrl+Z)', () => {
      history.undo();
      opts.onChange?.(history.doc);
      renderAll();
      setStatus('Undid last edit.');
    });
    undoB.disabled = !history.canUndo;
    const redoB = btn('↷', 'Redo (Ctrl+Y)', () => {
      history.redo();
      opts.onChange?.(history.doc);
      renderAll();
      setStatus('Redid edit.');
    });
    redoB.disabled = !history.canRedo;
    io.appendChild(undoB);
    io.appendChild(redoB);

    io.appendChild(
      btn('New', 'Create blank 4-bar score', () => {
        clearSelection();
        activePartIdx = 0;
        openSettingsPartIdx = null;
        commit(createBlankScore(), 'Created blank score.');
      }),
    );
    const libSel = document.createElement('select');
    libSel.className = 'ts-select ts-library-sel';
    libSel.setAttribute('aria-label', 'Sheet music library');
    libSel.title = 'Load a pre-shipped score from the Sheet Music Library';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = `Library (${String(SCORE_LIBRARY.length)})…`;
    libSel.appendChild(placeholder);
    const categories = [...new Set(SCORE_LIBRARY.map((e) => e.category))];
    for (const cat of categories) {
      const group = document.createElement('optgroup');
      group.label = cat;
      for (const entry of SCORE_LIBRARY) {
        if (entry.category !== cat) continue;
        const opt = document.createElement('option');
        opt.value = entry.id;
        opt.textContent = `${entry.title} (${entry.meterLabel} · ${entry.keyLabel})`;
        if (history.doc.title === entry.title) opt.selected = true;
        group.appendChild(opt);
      }
      libSel.appendChild(group);
    }
    libSel.addEventListener('change', () => {
      const entry = getScoreLibraryEntry(libSel.value);
      if (!entry) return;
      clearSelection();
      activePartIdx = 0;
      openSettingsPartIdx = null;
      commit(entry.create(), `Loaded "${entry.title}" (${entry.composer} · ${entry.meterLabel} · ${entry.keyLabel}).`);
    });
    io.appendChild(libSel);
    io.appendChild(
      btn('Import…', 'Import MIDI, MusicXML, ABC, or Score JSON', () => {
        fileInput.click();
      }),
    );
    io.appendChild(
      btn('MIDI ↓', 'Export Standard MIDI File (.mid)', () => {
        const res = exportScoreToMidi(history.doc);
        const ab = res.bytes.buffer.slice(
          res.bytes.byteOffset,
          res.bytes.byteOffset + res.bytes.byteLength,
        ) as ArrayBuffer;
        downloadBlob(ab, 'audio/midi', `${(history.doc.title ?? 'score').toLowerCase().replace(/\s+/g, '-')}.mid`);
        setStatus(`Exported MIDI (${String(res.bytes.length)} bytes, ${String(res.roundedOnsets)} rounded onsets).`);
      }),
    );
    io.appendChild(
      btn('XML ↓', 'Export MusicXML 4.0 (.musicxml)', () => {
        const xml = exportScoreToMusicXml(history.doc);
        downloadBlob(
          xml,
          'application/vnd.recordare.musicxml+xml',
          `${(history.doc.title ?? 'score').toLowerCase().replace(/\s+/g, '-')}.musicxml`,
        );
        setStatus('Exported MusicXML 4.0.');
      }),
    );
    io.appendChild(
      btn(
        '? Teach',
        'Toggle interactive mouseover notation tooltips',
        () => {
          teachMode = !teachMode;
          if (!teachMode) hideTooltip();
          renderToolbar();
          setStatus(
            teachMode
              ? 'Notation tooltips ON — hover over any symbol to learn what it means.'
              : 'Notation tooltips OFF.',
          );
        },
        teachMode ? 'ts-btn-active' : '',
      ),
    );
    toolbar.appendChild(io);
  };

  const buildSoundSelect = (currentSound: string, onChange: (sound: string) => void): HTMLSelectElement => {
    const soundSel = document.createElement('select');
    soundSel.className = 'ts-select ts-sound-sel';
    soundSel.title = 'Tartlet instrument (melodic, vocal, percussion, or custom)';

    const addGroup = (label: string, items: readonly { value: string; text: string }[]): void => {
      if (items.length === 0) return;
      const g = document.createElement('optgroup');
      g.label = label;
      for (const it of items) {
        const o = document.createElement('option');
        o.value = it.value;
        o.textContent = it.text;
        if (currentSound === it.value) o.selected = true;
        g.appendChild(o);
      }
      soundSel.appendChild(g);
    };

    if (customInstruments.length > 0) {
      addGroup(
        'My Instruments',
        customInstruments.map((c) => ({ value: c.id, text: c.name })),
      );
    }
    addGroup(
      'Melodic / Synth',
      MELODIC_SOUND_OPTIONS.map((s) => ({ value: s, text: s })),
    );
    addGroup(
      'Voice / Vocal',
      VOCAL_SOUND_OPTIONS.map((s) => ({ value: s, text: s })),
    );
    addGroup(
      'Percussion / Drums',
      PERCUSSION_SOUND_OPTIONS.map((s) => ({ value: s, text: s })),
    );

    // Preserve any unknown/custom sound not listed above
    const known = new Set([
      ...customInstruments.map((c) => c.id),
      ...MELODIC_SOUND_OPTIONS,
      ...VOCAL_SOUND_OPTIONS,
      ...PERCUSSION_SOUND_OPTIONS,
    ]);
    if (!known.has(currentSound)) {
      const o = document.createElement('option');
      o.value = currentSound;
      o.textContent = currentSound;
      o.selected = true;
      soundSel.appendChild(o);
    }

    soundSel.addEventListener('change', () => {
      onChange(soundSel.value);
    });
    return soundSel;
  };

  const changePartSound = (partIndex: number, newSound: string): void => {
    const part = history.doc.parts[partIndex];
    if (!part) return;
    const chosenCustom = customInstruments.find((c) => c.id === newSound);
    const label = chosenCustom ? chosenCustom.name : newSound;
    const curClef = part.staves[0]?.clef ?? 'treble';
    const nextKind = classifyInstrumentKind(newSound);
    let nextDoc = updatePart(history.doc, partIndex, { instrument: { ...part.instrument, sound: newSound } });
    if (nextKind === 'percussion' && curClef !== 'percussion') {
      nextDoc = setStaffClef(nextDoc, partIndex, 0, 'percussion');
    } else if (nextKind === 'bass' && curClef !== 'bass') {
      nextDoc = setStaffClef(nextDoc, partIndex, 0, 'bass');
    } else if (nextKind !== 'percussion' && curClef === 'percussion') {
      nextDoc = setStaffClef(nextDoc, partIndex, 0, 'treble');
    }
    commit(nextDoc, `Set ${part.name} instrument to ${label} (${nextKind}).`);
  };

  const renderSubbar = (): void => {
    subbar.replaceChildren();
    const doc = history.doc;
    const primarySel = getPrimarySelectedId();

    // Tool selector: Cursor / Insert / Delete
    const toolsSeg = document.createElement('div');
    toolsSeg.className = 'ts-seg ts-tools-seg';
    const tools: readonly { id: SheetTool; label: string; title: string }[] = [
      { id: 'cursor', label: '↖ Cursor', title: 'Cursor & Window Selection tool (V) — click/drag notes or box-select' },
      { id: 'insert', label: '✎ Insert', title: 'Insert tool (I) — click staff or press A–G to place notes' },
      { id: 'delete', label: '✕ Delete', title: 'Delete tool (D) — click or sweep across notes to erase' },
    ];
    for (const t of tools) {
      toolsSeg.appendChild(
        btn(
          t.label,
          t.title,
          () => {
            activeTool = t.id;
            renderSubbar();
            renderStage();
            setStatus(
              t.id === 'cursor'
                ? 'Cursor tool — click/drag notes, or drag empty space to window-select multiple notes.'
                : t.id === 'insert'
                  ? 'Insert tool — click staff to place/stack notes at exact beat, or press A–G / R.'
                  : 'Delete tool — click or sweep over notes to erase them.',
            );
          },
          activeTool === t.id ? 'ts-btn-active' : '',
        ),
      );
    }
    subbar.appendChild(toolsSeg);

    // Voice selector & Duration palette
    const pal = document.createElement('div');
    pal.className = 'ts-group';
    const activePartVoices = doc.parts[activePartIdx]?.staves[0]?.measures[0]?.voices.length ?? 1;
    const voiceCount = Math.max(activePartVoices, activeVoiceIdx + 1);
    for (let vi = 0; vi < voiceCount; vi++) {
      pal.appendChild(
        btn(
          `V${String(vi + 1)}`,
          `Edit polyphonic Voice ${String(vi + 1)} on this staff (allows independent simultaneous rhythms)`,
          () => {
            activeVoiceIdx = vi;
            renderSubbar();
            setStatus(
              `Editing Voice ${String(vi + 1)} — click same beat to stack chords, or switch voices for independent rhythms.`,
            );
          },
          activeVoiceIdx === vi ? 'ts-btn-active' : '',
        ),
      );
    }
    if (voiceCount < 4) {
      pal.appendChild(
        btn('+V', 'Add an independent polyphonic voice to this staff', () => {
          const nextV = voiceCount;
          activeVoiceIdx = nextV;
          commit(
            ensureVoiceCount(history.doc, activePartIdx, 0, nextV + 1),
            `Added Voice ${String(nextV + 1)} for simultaneous independent rhythms.`,
          );
        }),
      );
    }
    for (const d of DURATION_PALETTE) {
      const isCur = toNumber(activeDuration) === toNumber(d.rat);
      pal.appendChild(
        btn(
          d.glyph,
          `${d.label} note (key ${d.key})`,
          () => {
            activeDuration = d.rat;
            if (primarySel)
              commit(setItemDuration(history.doc, primarySel, d.rat, activeDots), `Set duration to ${d.label}.`);
            else renderSubbar();
          },
          isCur ? 'ts-btn-active' : '',
        ),
      );
    }
    pal.appendChild(
      btn(
        '•',
        'Toggle dotted duration (.)',
        () => {
          activeDots = activeDots === 0 ? 1 : 0;
          if (primarySel) commit(toggleDot(history.doc, primarySel), 'Toggled dot.');
          else renderSubbar();
        },
        activeDots > 0 ? 'ts-btn-active' : '',
      ),
    );
    pal.appendChild(
      btn('⌒ Tie', 'Toggle tie to next note (T)', () => {
        if (primarySel) commit(toggleTie(history.doc, primarySel), 'Toggled tie.');
      }),
    );
    pal.appendChild(
      btn('♯/♭', 'Respell enharmonically (J)', () => {
        if (primarySel) commit(respellNote(history.doc, primarySel), 'Respelled pitch.');
      }),
    );
    subbar.appendChild(pal);

    // Articulations & Dynamics
    const expr = document.createElement('div');
    expr.className = 'ts-group';
    const arts: readonly { id: Articulation; label: string }[] = [
      { id: 'staccato', label: '• Stacc' },
      { id: 'tenuto', label: '— Ten' },
      { id: 'accent', label: '> Acc' },
    ];
    for (const a of arts) {
      expr.appendChild(
        btn(a.label, `Toggle ${a.id} on selected note`, () => {
          if (primarySel) commit(toggleArticulation(history.doc, primarySel, a.id), `Toggled ${a.id}.`);
        }),
      );
    }

    const dynSel = document.createElement('select');
    dynSel.className = 'ts-select';
    dynSel.title = 'Set dynamic on selected note';
    dynSel.innerHTML =
      '<option value="">Dyn…</option>' +
      (['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'] as const)
        .map((d) => `<option value="${d}">${d}</option>`)
        .join('');
    dynSel.addEventListener('change', () => {
      if (!primarySel) return;
      const val = dynSel.value as DynamicMark | '';
      commit(setDynamic(history.doc, primarySel, val || undefined), val ? `Set dynamic ${val}.` : 'Cleared dynamic.');
      dynSel.value = '';
    });
    expr.appendChild(dynSel);

    // Lyric input for selected note (wired to Tartlet `syl`)
    const lyricInput = document.createElement('input');
    lyricInput.type = 'text';
    lyricInput.className = 'ts-input ts-lyric-input';
    lyricInput.placeholder = 'Lyric / syl…';
    lyricInput.title = 'Attach vocal syllable to selected note (press Enter)';
    const selLoc = primarySel ? findItem(doc, primarySel) : null;
    if (selLoc?.item.kind === 'note' && selLoc.item.lyric) {
      lyricInput.value = selLoc.item.lyric.text;
    }
    lyricInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && primarySel) {
        const txt = lyricInput.value.trim();
        commit(
          setLyric(history.doc, primarySel, txt ? { text: txt } : undefined),
          txt ? `Set lyric "${txt}".` : 'Cleared lyric.',
        );
      }
    });
    expr.appendChild(lyricInput);
    subbar.appendChild(expr);

    // Tempo, Key, Time, Measure controls
    const meta = document.createElement('div');
    meta.className = 'ts-group';

    const tempoIn = document.createElement('input');
    tempoIn.type = 'number';
    tempoIn.className = 'ts-input ts-tempo-input';
    tempoIn.min = '30';
    tempoIn.max = '280';
    tempoIn.value = String(Math.round(toNumber(doc.defaultTempoBpm)));
    tempoIn.title = 'Tempo (BPM)';
    tempoIn.addEventListener('change', () => {
      const v = Number(tempoIn.value);
      if (Number.isFinite(v) && v >= 20 && v <= 360)
        commit(setTempoBpm(history.doc, rat(Math.round(v))), `Tempo ${String(Math.round(v))} BPM.`);
    });
    const bpmLbl = document.createElement('label');
    bpmLbl.className = 'ts-label';
    bpmLbl.append('♩=', tempoIn);
    meta.appendChild(bpmLbl);

    const firstM = doc.parts[0]?.staves[0]?.measures[0];
    const curTs = firstM?.timeSignature ?? { beats: 4, beatUnit: 4 };
    const tsSel = document.createElement('select');
    tsSel.className = 'ts-select';
    tsSel.title = 'Time signature';
    for (const t of TIME_PRESETS) {
      const o = document.createElement('option');
      o.value = t.label;
      o.textContent = t.label;
      if (t.ts.beats === curTs.beats && t.ts.beatUnit === curTs.beatUnit) o.selected = true;
      tsSel.appendChild(o);
    }
    tsSel.addEventListener('change', () => {
      const found = TIME_PRESETS.find((t) => t.label === tsSel.value);
      if (found) commit(setTimeSignature(history.doc, 0, found.ts), `Time signature ${found.label}.`);
    });
    meta.appendChild(tsSel);

    const curKs = firstM?.keySignature ?? { fifths: 0, mode: 'major' };
    const ksSel = document.createElement('select');
    ksSel.className = 'ts-select';
    ksSel.title = 'Key signature';
    for (const k of KEY_PRESETS) {
      const o = document.createElement('option');
      o.value = k.label;
      o.textContent = k.label;
      if (k.key.fifths === curKs.fifths && k.key.mode === curKs.mode) o.selected = true;
      ksSel.appendChild(o);
    }
    ksSel.addEventListener('change', () => {
      const found = KEY_PRESETS.find((k) => k.label === ksSel.value);
      if (found) commit(setKeySignature(history.doc, 0, found.key), `Key signature ${found.label}.`);
    });
    meta.appendChild(ksSel);

    meta.appendChild(
      btn('+ Bar', 'Add a measure', () => {
        commit(addMeasure(history.doc), 'Added measure.');
      }),
    );
    meta.appendChild(
      btn('− Bar', 'Delete last measure', () => {
        const count = history.doc.parts[0]?.staves[0]?.measures.length ?? 1;
        commit(deleteMeasure(history.doc, count - 1), 'Removed last measure.');
      }),
    );
    subbar.appendChild(meta);
  };

  const renderSelectionBar = (): void => {
    selectionBar.replaceChildren();
    if (selectedItemIds.size === 0) {
      selectionBar.hidden = true;
      return;
    }
    selectionBar.hidden = false;
    const count = selectedItemIds.size;
    const badge = document.createElement('span');
    badge.className = 'ts-sel-badge';
    badge.textContent = `${String(count)} note${count === 1 ? '' : 's'} selected`;
    selectionBar.appendChild(badge);

    const moveGroup = document.createElement('div');
    moveGroup.className = 'ts-group';
    moveGroup.appendChild(
      btn('↑ Tone', 'Move selection up 1 step (↑)', () => {
        commit(shiftItemsPitch(history.doc, selectedItemIds, 1, 'diatonic'), 'Shifted selection pitch up.');
      }),
    );
    moveGroup.appendChild(
      btn('↓ Tone', 'Move selection down 1 step (↓)', () => {
        commit(shiftItemsPitch(history.doc, selectedItemIds, -1, 'diatonic'), 'Shifted selection pitch down.');
      }),
    );
    moveGroup.appendChild(
      btn('← Time', 'Move selection earlier by 1 grid step (←)', () => {
        const delta = sub(ZERO, snapGrid());
        commit(shiftItemsTime(history.doc, selectedItemIds, delta), 'Moved selection earlier.');
      }),
    );
    moveGroup.appendChild(
      btn('→ Time', 'Move selection later by 1 grid step (→)', () => {
        commit(shiftItemsTime(history.doc, selectedItemIds, snapGrid()), 'Moved selection later.');
      }),
    );
    selectionBar.appendChild(moveGroup);

    const actGroup = document.createElement('div');
    actGroup.className = 'ts-group';
    actGroup.appendChild(
      btn(
        '▶ Play Selection',
        'Play only the selected notes (Shift+Space)',
        () => {
          playCurrentSelection();
        },
        'ts-btn-primary',
      ),
    );
    actGroup.appendChild(
      btn(
        '✕ Delete Selection',
        'Delete selected notes (Delete / Backspace)',
        () => {
          const ids = new Set(selectedItemIds);
          clearSelection();
          commit(deleteItems(history.doc, ids, true), `Deleted ${String(ids.size)} selected note(s).`);
        },
        'ts-btn-warn',
      ),
    );
    actGroup.appendChild(
      btn('Clear', 'Clear selection (Esc)', () => {
        clearSelection();
        renderAll();
      }),
    );
    selectionBar.appendChild(actGroup);
  };

  const renderPartsBar = (): void => {
    partsBar.replaceChildren();
    const doc = history.doc;
    for (let i = 0; i < doc.parts.length; i++) {
      const part = doc.parts[i];
      if (!part) continue;
      const renderKind = classifyInstrumentKind(part.instrument.sound, part.staves[0]?.clef);
      const chip = document.createElement('div');
      chip.className = i === activePartIdx ? 'ts-part-chip ts-part-active' : 'ts-part-chip';

      const badge = document.createElement('span');
      badge.className = 'ts-part-badge';
      badge.textContent = instrumentBadge(renderKind);
      badge.title = `Instrument type: ${renderKind}`;
      chip.appendChild(badge);

      const nameIn = document.createElement('input');
      nameIn.type = 'text';
      nameIn.className = 'ts-part-name-input';
      nameIn.value = part.name;
      nameIn.setAttribute('aria-label', `Rename part ${part.name}`);
      nameIn.title = 'Click to select part · type to rename';
      nameIn.addEventListener('focus', () => {
        if (activePartIdx !== i) {
          activePartIdx = i;
          renderSubbar();
          if (viewMode === 'pianoroll') renderStage();
        }
      });
      nameIn.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') nameIn.blur();
      });
      nameIn.addEventListener('change', () => {
        const trimmed = nameIn.value.trim();
        if (trimmed && trimmed !== part.name) {
          commit(updatePart(history.doc, i, { name: trimmed }), `Renamed part to "${trimmed}".`);
        } else {
          nameIn.value = part.name;
        }
      });
      chip.appendChild(nameIn);

      const soundSel = buildSoundSelect(part.instrument.sound, (nextSound) => {
        changePartSound(i, nextSound);
      });
      chip.appendChild(soundSel);

      const clefSel = document.createElement('select');
      clefSel.className = 'ts-select ts-clef-sel';
      clefSel.title = 'Staff clef';
      for (const c of ALL_CLEFS) {
        const o = document.createElement('option');
        o.value = c;
        o.textContent = c;
        if (part.staves[0]?.clef === c) o.selected = true;
        clefSel.appendChild(o);
      }
      clefSel.addEventListener('change', () => {
        commit(
          setStaffClef(history.doc, i, 0, clefSel.value as ClefKind),
          `Set ${part.name} clef to ${clefSel.value}.`,
        );
      });
      chip.appendChild(clefSel);

      chip.appendChild(
        btn(
          'M',
          'Mute part',
          () => {
            commit(updatePart(history.doc, i, { muted: !part.muted }));
          },
          part.muted ? 'ts-btn-warn' : '',
        ),
      );
      chip.appendChild(
        btn(
          'S',
          'Solo part',
          () => {
            commit(updatePart(history.doc, i, { solo: !part.solo }));
          },
          part.solo ? 'ts-btn-active' : '',
        ),
      );
      chip.appendChild(
        btn(
          '⚙',
          'Open part settings',
          () => {
            activePartIdx = i;
            openSettingsPartIdx = openSettingsPartIdx === i ? null : i;
            renderAll();
          },
          openSettingsPartIdx === i ? 'ts-btn-active' : '',
        ),
      );
      if (doc.parts.length > 1) {
        chip.appendChild(
          btn('×', 'Remove part', () => {
            if (openSettingsPartIdx === i) openSettingsPartIdx = null;
            commit(removePart(history.doc, i), `Removed ${part.name}.`);
          }),
        );
      }
      partsBar.appendChild(chip);
    }

    partsBar.appendChild(
      btn('+ Part', 'Add a new melodic part', () => {
        const n = history.doc.parts.length + 1;
        commit(
          addPart(history.doc, { name: `Part ${String(n)}`, sound: 'triangle', clef: 'treble' }),
          `Added Part ${String(n)}.`,
        );
      }),
    );
    partsBar.appendChild(
      btn('+ Drums', 'Add a percussion / drum kit part', () => {
        commit(
          addPart(history.doc, { name: 'Drums', sound: 'drums', clef: 'percussion' }),
          'Added Percussion / Drums part.',
        );
      }),
    );
    partsBar.appendChild(
      btn('+ Voice', 'Add a vocal / voice script part', () => {
        commit(
          addPart(history.doc, { name: 'Voice', sound: 'voice', clef: 'treble' }),
          'Added Voice part with vocal script lane.',
        );
      }),
    );
  };

  const clientToSvg = (svg: SVGSVGElement, clientX: number, clientY: number): { x: number; y: number } => {
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const inv = ctm.inverse();
    const res = pt.matrixTransform(inv);
    return { x: res.x, y: res.y };
  };

  const buildPartSettingsPopover = (partIdx: number, topPx: number, leftPx: number): HTMLElement | null => {
    const part = history.doc.parts[partIdx];
    if (!part) return null;
    const staff = part.staves[0];
    const renderKind = classifyInstrumentKind(part.instrument.sound, staff?.clef);

    const pop = document.createElement('div');
    pop.className = 'ts-part-popover';
    pop.style.top = `${String(Math.max(8, topPx))}px`;
    pop.style.left = `${String(leftPx)}px`;
    pop.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });

    const head = document.createElement('div');
    head.className = 'ts-popover-head';
    const headTitle = document.createElement('strong');
    headTitle.textContent = `${instrumentBadge(renderKind)} Part Settings`;
    const closeBtn = btn(
      '×',
      'Close settings',
      () => {
        openSettingsPartIdx = null;
        renderAll();
      },
      'ts-btn-ghost',
    );
    head.append(headTitle, closeBtn);
    pop.appendChild(head);

    const addRow = (labelText: string, control: HTMLElement): void => {
      const row = document.createElement('label');
      row.className = 'ts-popover-row';
      const lbl = document.createElement('span');
      lbl.className = 'ts-popover-lbl';
      lbl.textContent = labelText;
      row.append(lbl, control);
      pop.appendChild(row);
    };

    // Name
    const nameIn = document.createElement('input');
    nameIn.type = 'text';
    nameIn.className = 'ts-input';
    nameIn.value = part.name;
    nameIn.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') nameIn.blur();
    });
    nameIn.addEventListener('change', () => {
      const trimmed = nameIn.value.trim();
      if (trimmed && trimmed !== part.name) {
        commit(updatePart(history.doc, partIdx, { name: trimmed }), `Renamed part to "${trimmed}".`);
      }
    });
    addRow('Name', nameIn);

    // Instrument / Sound
    const soundSel = buildSoundSelect(part.instrument.sound, (nextSound) => {
      changePartSound(partIdx, nextSound);
    });
    addRow('Instrument', soundSel);

    // Clef
    const clefSel = document.createElement('select');
    clefSel.className = 'ts-select';
    for (const c of ALL_CLEFS) {
      const o = document.createElement('option');
      o.value = c;
      o.textContent = c;
      if (staff?.clef === c) o.selected = true;
      clefSel.appendChild(o);
    }
    clefSel.addEventListener('change', () => {
      commit(
        setStaffClef(history.doc, partIdx, 0, clefSel.value as ClefKind),
        `Set ${part.name} clef to ${clefSel.value}.`,
      );
    });
    addRow('Clef', clefSel);

    // Voice Script editor (for vocal parts)
    if (renderKind === 'voice') {
      const scriptWrap = document.createElement('div');
      scriptWrap.className = 'ts-popover-script';
      const scriptIn = document.createElement('textarea');
      scriptIn.className = 'ts-input ts-script-area';
      scriptIn.rows = 2;
      scriptIn.placeholder = 'e.g. la la shee _ oh ah (use _ for melisma)';
      scriptIn.value = getVoiceScript(history.doc, partIdx);
      scriptIn.addEventListener('keydown', (e) => {
        e.stopPropagation();
      });
      const applyScriptBtn = btn(
        'Apply Voice Script',
        'Map space-separated syllables onto this part’s notes',
        () => {
          commit(applyVoiceScript(history.doc, partIdx, scriptIn.value), `Applied voice script to ${part.name}.`);
        },
        'ts-btn-primary',
      );
      scriptWrap.append(scriptIn, applyScriptBtn);
      addRow('Voice Script', scriptWrap);
    }

    // Gain slider
    const curGain = typeof part.instrument.controls?.gain === 'number' ? part.instrument.controls.gain : 0.7;
    const gainIn = document.createElement('input');
    gainIn.type = 'range';
    gainIn.min = '0.1';
    gainIn.max = '1.2';
    gainIn.step = '0.05';
    gainIn.value = String(curGain);
    gainIn.addEventListener('change', () => {
      const v = Number(gainIn.value);
      commit(
        updatePart(history.doc, partIdx, {
          instrument: { ...part.instrument, controls: { ...part.instrument.controls, gain: v } },
        }),
        `Set ${part.name} gain to ${v.toFixed(2)}.`,
      );
    });
    addRow(`Gain (${curGain.toFixed(2)})`, gainIn);

    // Room reverb slider
    const curRoom = typeof part.instrument.controls?.room === 'number' ? part.instrument.controls.room : 0.3;
    const roomIn = document.createElement('input');
    roomIn.type = 'range';
    roomIn.min = '0';
    roomIn.max = '1';
    roomIn.step = '0.05';
    roomIn.value = String(curRoom);
    roomIn.addEventListener('change', () => {
      const v = Number(roomIn.value);
      commit(
        updatePart(history.doc, partIdx, {
          instrument: { ...part.instrument, controls: { ...part.instrument.controls, room: v } },
        }),
        `Set ${part.name} room reverb to ${v.toFixed(2)}.`,
      );
    });
    addRow(`Room (${curRoom.toFixed(2)})`, roomIn);

    // FX chain
    const fxIn = document.createElement('input');
    fxIn.type = 'text';
    fxIn.className = 'ts-input';
    fxIn.placeholder = '.lpf(900).delay(0.2)';
    fxIn.value = part.instrument.fxChain ?? '';
    fxIn.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') fxIn.blur();
    });
    fxIn.addEventListener('change', () => {
      const trimmed = fxIn.value.trim();
      const nextInstr = trimmed
        ? { ...part.instrument, fxChain: trimmed }
        : {
            sound: part.instrument.sound,
            ...(part.instrument.controls ? { controls: part.instrument.controls } : undefined),
          };
      commit(updatePart(history.doc, partIdx, { instrument: nextInstr }), `Updated ${part.name} FX chain.`);
    });
    addRow('FX Chain', fxIn);

    // Footer actions: Mute / Solo / Remove
    const foot = document.createElement('div');
    foot.className = 'ts-popover-foot';
    foot.appendChild(
      btn(
        part.muted ? 'Unmute' : 'Mute',
        'Toggle mute',
        () => {
          commit(updatePart(history.doc, partIdx, { muted: !part.muted }));
        },
        part.muted ? 'ts-btn-warn' : '',
      ),
    );
    foot.appendChild(
      btn(
        part.solo ? 'Unsolo' : 'Solo',
        'Toggle solo',
        () => {
          commit(updatePart(history.doc, partIdx, { solo: !part.solo }));
        },
        part.solo ? 'ts-btn-active' : '',
      ),
    );
    if (history.doc.parts.length > 1) {
      foot.appendChild(
        btn(
          'Remove Part',
          'Remove this part from score',
          () => {
            openSettingsPartIdx = null;
            commit(removePart(history.doc, partIdx), `Removed ${part.name}.`);
          },
          'ts-btn-warn',
        ),
      );
    }
    pop.appendChild(foot);
    return pop;
  };

  const renderStage = (): void => {
    stage.replaceChildren();
    const doc = history.doc;

    if (viewMode === 'sheet') {
      const stageWidth = Math.max(680, stage.clientWidth - 20);
      const displayDoc = deleteSweepState ? deleteSweepState.previewDoc : dragState ? dragState.previewDoc : doc;
      const marqueeRect = marqueeState
        ? {
            x: Math.min(marqueeState.startX, marqueeState.curX),
            y: Math.min(marqueeState.startY, marqueeState.curY),
            width: Math.abs(marqueeState.curX - marqueeState.startX),
            height: Math.abs(marqueeState.curY - marqueeState.startY),
          }
        : null;

      const { svg, layout } = engraveScore(displayDoc, {
        selectedItemId: getPrimarySelectedId(),
        selectedItemIds,
        playheadCycle,
        marquee: marqueeRect,
        tool: activeTool,
        hidePartLabels: true,
        leftMargin: 152,
        width: stageWidth,
      });
      currentSheetSvg = svg;
      currentSheetLayout = layout;

      const SVG_NS = 'http://www.w3.org/2000/svg';
      const ghostLayer = document.createElementNS(SVG_NS, 'g');
      ghostLayer.setAttribute('class', 'ts-ghost-group');
      ghostLayer.style.pointerEvents = 'none';
      svg.appendChild(ghostLayer);

      const drawGhost = (st: StaffGeometry | null, cx: number, step: number): void => {
        ghostLayer.replaceChildren();
        if (!st) return;
        const gy = st.yBottom - step * (st.lineSpacing / 2);
        // Draw ledger lines for above/below-staff preview
        if (step <= -2) {
          for (let s = -2; s >= step; s -= 2) {
            const ly = st.yBottom - s * (st.lineSpacing / 2);
            const l = document.createElementNS(SVG_NS, 'line');
            l.setAttribute('x1', String(cx - 9));
            l.setAttribute('x2', String(cx + 9));
            l.setAttribute('y1', String(ly));
            l.setAttribute('y2', String(ly));
            l.setAttribute('class', 'ts-ledger');
            ghostLayer.appendChild(l);
          }
        } else if (step >= 10) {
          for (let s = 10; s <= step; s += 2) {
            const ly = st.yBottom - s * (st.lineSpacing / 2);
            const l = document.createElementNS(SVG_NS, 'line');
            l.setAttribute('x1', String(cx - 9));
            l.setAttribute('x2', String(cx + 9));
            l.setAttribute('y1', String(ly));
            l.setAttribute('y2', String(ly));
            l.setAttribute('class', 'ts-ledger');
            ghostLayer.appendChild(l);
          }
        }
        if (st.renderKind === 'percussion') {
          const lane = percussionLaneForStep(step);
          if (lane.notehead === 'x' || lane.notehead === 'x-circle') {
            const r = 4.8;
            const path = document.createElementNS(SVG_NS, 'path');
            path.setAttribute(
              'd',
              `M ${String(cx - r)} ${String(gy - r)} L ${String(cx + r)} ${String(gy + r)} M ${String(cx - r)} ${String(gy + r)} L ${String(cx + r)} ${String(gy - r)}`,
            );
            path.setAttribute('class', 'ts-notehead ts-ghost ts-perc-x');
            ghostLayer.appendChild(path);
            return;
          }
        }
        const head = document.createElementNS(SVG_NS, 'ellipse');
        head.setAttribute('cx', String(cx));
        head.setAttribute('cy', String(gy));
        head.setAttribute('rx', '5.6');
        head.setAttribute('ry', '4.1');
        head.setAttribute('transform', `rotate(-18 ${String(cx)} ${String(gy)})`);
        head.setAttribute('class', 'ts-notehead ts-ghost');
        ghostLayer.appendChild(head);
      };

      const findStaffAt = (x: number, y: number, partFilter?: number): StaffGeometry | null => {
        for (const s of layout.staves) {
          if (partFilter !== undefined && s.partIndex !== partFilter) continue;
          if (x >= s.x && x <= s.x + s.width && y >= s.yTop - 32 && y <= s.yBottom + 32) return s;
        }
        return null;
      };

      svg.addEventListener('pointermove', (e) => {
        if (dragState || marqueeState || deleteSweepState) {
          hideTooltip();
          return; // handled by window pointermove during active interaction
        }
        // Educational mouseover tooltip for any annotated musical symbol
        if (teachMode) {
          const tipTarget = (e.target as Element | null)?.closest('[data-tip-title]');
          const tTitle = tipTarget?.getAttribute('data-tip-title');
          const tBody = tipTarget?.getAttribute('data-tip-body');
          if (tTitle && tBody) {
            showTooltip(tTitle, tBody, tipTarget?.getAttribute('data-tip-meta') ?? null, e.clientX, e.clientY);
          } else {
            hideTooltip();
          }
        }
        if (activeTool !== 'insert') {
          drawGhost(null, 0, 0);
          return;
        }
        const pt = clientToSvg(svg, e.clientX, e.clientY);
        const st = findStaffAt(pt.x, pt.y);
        if (!st) {
          drawGhost(null, 0, 0);
          return;
        }
        const step = yToStaffStep(pt.y, st);
        const { onset, snappedX } = xToQuantizedBeat(pt.x, st, snapGrid());
        drawGhost(st, snappedX, step);
        if (st.renderKind === 'percussion') {
          const lane = percussionLaneForStep(step);
          setStatus(
            `Insert ${lane.label} at bar ${String(st.measureIndex + 1)}, beat ${formatBeat(onset, st.timeSignature)}`,
          );
        } else {
          const previewPitch = staffPositionToPitch(step, st.clef, st.key);
          setStatus(
            `Insert ${formatPitch(previewPitch)} at bar ${String(st.measureIndex + 1)}, beat ${formatBeat(onset, st.timeSignature)}`,
          );
        }
      });

      svg.addEventListener('pointerleave', () => {
        drawGhost(null, 0, 0);
        hideTooltip();
      });

      svg.addEventListener('pointerdown', (e) => {
        hideTooltip();
        container.focus();
        if (openSettingsPartIdx !== null) {
          openSettingsPartIdx = null;
        }
        const pt = clientToSvg(svg, e.clientX, e.clientY);

        // Clicking a lyric/placeholder in vocal script lane selects the note and focuses lyric input
        const lyricTarget = (e.target as Element | null)?.closest('[data-lyric-item-id]');
        const lyricId = lyricTarget?.getAttribute('data-lyric-item-id');
        if (lyricId && activeTool === 'cursor') {
          setSingleSelection(lyricId);
          renderAll();
          const lyricInput = subbar.querySelector<HTMLInputElement>('.ts-lyric-input');
          lyricInput?.focus();
          lyricInput?.select();
          return;
        }

        const hitItem = layout.items.find(
          (it) => pt.x >= it.x && pt.x <= it.x + it.width && pt.y >= it.y && pt.y <= it.y + it.height,
        );

        // ---- DELETE TOOL ----
        if (activeTool === 'delete') {
          if (hitItem) {
            const loc = findItem(history.doc, hitItem.itemId);
            if (loc?.item.kind === 'note') {
              if (!e.shiftKey && hitItem.pitchIndex !== undefined && loc.item.pitches.length > 1) {
                commit(
                  removePitchFromNote(history.doc, hitItem.itemId, hitItem.pitchIndex),
                  'Deleted pitch from chord.',
                );
                return;
              }
              const hitIds = new Set<ScoreId>([hitItem.itemId]);
              const nextDoc = deleteItems(history.doc, hitIds, !e.shiftKey);
              deleteSweepState = { origDoc: history.doc, hitIds, previewDoc: nextDoc };
              selectedItemIds.delete(hitItem.itemId);
              renderStage();
              return;
            }
          }
          // Start sweep-delete even from empty space
          deleteSweepState = { origDoc: history.doc, hitIds: new Set<ScoreId>(), previewDoc: history.doc };
          return;
        }

        // ---- INSERT TOOL ----
        if (activeTool === 'insert') {
          const st = hitItem
            ? (layout.staves.find(
                (s) => s.partIndex === hitItem.partIndex && s.measureIndex === hitItem.measureIndex,
              ) ?? findStaffAt(pt.x, pt.y))
            : findStaffAt(pt.x, pt.y);
          if (st) {
            const step = yToStaffStep(pt.y, st);
            const pitch = staffPositionToPitch(step, st.clef, st.key);
            const { onset } = xToQuantizedBeat(pt.x, st, snapGrid());
            audition(Math.round(spelledToMidi(pitch)), st.partIndex);
            const { doc: nextDoc, itemId } = placeNoteAtTime(
              history.doc,
              {
                partIndex: st.partIndex,
                staffIndex: st.staffIndex,
                measureIndex: st.measureIndex,
                voiceIndex: activeVoiceIdx,
              },
              { onset, pitches: [pitch], baseDuration: activeDuration, dots: activeDots },
            );
            setSingleSelection(itemId);
            activePartIdx = st.partIndex;
            const label = st.renderKind === 'percussion' ? percussionLaneForStep(step).label : formatPitch(pitch);
            commit(
              nextDoc,
              `Inserted ${label} (V${String(activeVoiceIdx + 1)}) at bar ${String(st.measureIndex + 1)}, beat ${formatBeat(onset, st.timeSignature)}.`,
            );
          }
          return;
        }

        // ---- CURSOR TOOL (Select, Multi-Select, Drag Note/Selection, Window Marquee) ----
        if (hitItem) {
          const loc = findItem(history.doc, hitItem.itemId);
          activePartIdx = hitItem.partIndex;
          activeVoiceIdx = hitItem.voiceIndex;

          if (loc?.item.kind === 'note') {
            if (e.shiftKey) {
              // Toggle item in multi-selection
              if (selectedItemIds.has(hitItem.itemId)) selectedItemIds.delete(hitItem.itemId);
              else selectedItemIds.add(hitItem.itemId);
              selectedPitchIndex = undefined;
              renderAll();
              return;
            }

            const pIdx = hitItem.pitchIndex ?? 0;
            const targetP = loc.item.pitches[pIdx] ?? loc.item.pitches[0];
            const midi = targetP ? Math.round(spelledToMidi(targetP)) : 60;
            const origOnset = getItemOnset(history.doc, hitItem.itemId) ?? ZERO;
            audition(midi, hitItem.partIndex);

            if (selectedItemIds.has(hitItem.itemId) && selectedItemIds.size > 1) {
              // Dragging a note inside an existing multi-note selection moves the ENTIRE selection!
              const st = layout.staves.find(
                (s) => s.partIndex === hitItem.partIndex && s.measureIndex === hitItem.measureIndex,
              );
              const origStep = st ? yToStaffStep(pt.y, st) : 0;
              dragState = {
                mode: 'group',
                anchorItemId: hitItem.itemId,
                partIndex: hitItem.partIndex,
                origDoc: history.doc,
                itemIds: new Set(selectedItemIds),
                origMeasureIndex: hitItem.measureIndex,
                origOnset,
                origStep,
                lastDeltaTime: ZERO,
                lastDeltaStep: 0,
                previewDoc: history.doc,
                moved: false,
              };
            } else {
              // Single note select & drag
              setSingleSelection(hitItem.itemId, hitItem.pitchIndex);
              dragState = {
                mode: 'single',
                itemId: hitItem.itemId,
                partIndex: hitItem.partIndex,
                pitchIndex: pIdx,
                origDoc: history.doc,
                origMeasureIndex: hitItem.measureIndex,
                origOnset,
                origPitches: loc.item.pitches,
                lastMeasureIndex: hitItem.measureIndex,
                lastOnset: origOnset,
                lastMidi: midi,
                previewDoc: history.doc,
                moved: false,
              };
            }
            renderAll();
            return;
          }
        }

        // Empty space in Cursor tool -> start Window Selection (Marquee)
        const baseSel = e.shiftKey ? new Set(selectedItemIds) : new Set<ScoreId>();
        if (!e.shiftKey) clearSelection();
        marqueeState = {
          startX: pt.x,
          startY: pt.y,
          curX: pt.x,
          curY: pt.y,
          additive: e.shiftKey,
          baseSelection: baseSel,
        };
        renderAll();
      });

      // Build wrapper with SVG + aside-the-bar Part Settings Widgets + optional anchored Popover
      const sheetWrap = document.createElement('div');
      sheetWrap.className = 'ts-sheet-wrap';
      sheetWrap.appendChild(svg);

      for (const hdr of layout.partHeaders) {
        if (hdr.systemIndex !== 0) continue;
        const part = doc.parts[hdr.partIndex];
        if (!part) continue;
        const widget = document.createElement('div');
        widget.className =
          hdr.partIndex === activePartIdx
            ? `ts-aside-widget ts-aside-active ts-aside-${hdr.renderKind}`
            : `ts-aside-widget ts-aside-${hdr.renderKind}`;
        widget.style.top = `${String(hdr.yTop - 6)}px`;
        widget.style.left = `${String(hdr.x)}px`;
        widget.style.width = `${String(hdr.width)}px`;

        const topRow = document.createElement('div');
        topRow.className = 'ts-aside-row';
        const icon = document.createElement('span');
        icon.className = 'ts-aside-icon';
        icon.textContent = instrumentBadge(hdr.renderKind);
        icon.title = `${hdr.renderKind} instrument`;

        const nameIn = document.createElement('input');
        nameIn.type = 'text';
        nameIn.className = 'ts-aside-name-input';
        nameIn.value = part.name;
        nameIn.setAttribute('aria-label', `Rename ${part.name}`);
        nameIn.title = 'Click to rename part';
        nameIn.addEventListener('pointerdown', (ev) => {
          ev.stopPropagation();
        });
        nameIn.addEventListener('focus', () => {
          if (activePartIdx !== hdr.partIndex) {
            activePartIdx = hdr.partIndex;
            renderSubbar();
          }
        });
        nameIn.addEventListener('keydown', (ev) => {
          ev.stopPropagation();
          if (ev.key === 'Enter') nameIn.blur();
        });
        nameIn.addEventListener('change', () => {
          const trimmed = nameIn.value.trim();
          if (trimmed && trimmed !== part.name) {
            commit(updatePart(history.doc, hdr.partIndex, { name: trimmed }), `Renamed part to "${trimmed}".`);
          } else {
            nameIn.value = part.name;
          }
        });
        topRow.append(icon, nameIn);

        const botRow = document.createElement('div');
        botRow.className = 'ts-aside-controls';
        const soundTag = document.createElement('span');
        soundTag.className = 'ts-aside-sound';
        const chosenCustom = customInstruments.find((c) => c.id === part.instrument.sound);
        soundTag.textContent = chosenCustom ? chosenCustom.name : part.instrument.sound;
        soundTag.title = `Instrument: ${soundTag.textContent}`;

        const mBtn = btn(
          'M',
          'Mute part',
          () => {
            commit(updatePart(history.doc, hdr.partIndex, { muted: !part.muted }));
          },
          `ts-aside-btn ${part.muted ? 'ts-btn-warn' : ''}`.trim(),
        );
        const sBtn = btn(
          'S',
          'Solo part',
          () => {
            commit(updatePart(history.doc, hdr.partIndex, { solo: !part.solo }));
          },
          `ts-aside-btn ${part.solo ? 'ts-btn-active' : ''}`.trim(),
        );
        const gearBtn = btn(
          '⚙',
          'Part settings (instrument, clef, voice script, gain, FX)',
          () => {
            activePartIdx = hdr.partIndex;
            openSettingsPartIdx = openSettingsPartIdx === hdr.partIndex ? null : hdr.partIndex;
            renderAll();
          },
          `ts-aside-btn ${openSettingsPartIdx === hdr.partIndex ? 'ts-btn-active' : ''}`.trim(),
        );
        botRow.append(soundTag, mBtn, sBtn, gearBtn);
        widget.append(topRow, botRow);
        sheetWrap.appendChild(widget);

        if (openSettingsPartIdx === hdr.partIndex) {
          const pop = buildPartSettingsPopover(hdr.partIndex, hdr.yTop - 6, hdr.x + hdr.width + 6);
          if (pop) sheetWrap.appendChild(pop);
        }
      }

      stage.appendChild(sheetWrap);
    } else if (viewMode === 'pianoroll') {
      currentSheetSvg = null;
      currentSheetLayout = null;
      const { svg, layout } = renderPianoRoll(doc, activePartIdx, {
        selectedItemId: getPrimarySelectedId(),
        selectedItemIds,
        playheadCycle,
        width: Math.max(680, stage.clientWidth - 20),
      });

      svg.addEventListener('pointerdown', (e) => {
        const pt = clientToSvg(svg, e.clientX, e.clientY);
        const target = e.target as SVGElement | null;
        // Click keyboard key to audition
        const keyMidi = target?.getAttribute('data-midi');
        if (keyMidi) {
          audition(Number(keyMidi), activePartIdx);
          return;
        }
        // Click existing note bar
        const hitId = target?.getAttribute('data-item-id');
        if (hitId) {
          if (activeTool === 'delete') {
            selectedItemIds.delete(hitId);
            commit(deleteItem(history.doc, hitId, true), 'Deleted note in Piano Roll.');
            return;
          }
          if (e.shiftKey) {
            if (selectedItemIds.has(hitId)) selectedItemIds.delete(hitId);
            else selectedItemIds.add(hitId);
          } else {
            setSingleSelection(hitId);
          }
          const loc = findItem(history.doc, hitId);
          if (loc?.item.kind === 'note' && loc.item.pitches[0]) {
            audition(Math.round(spelledToMidi(loc.item.pitches[0])), activePartIdx);
          }
          renderAll();
          return;
        }
        // Click empty grid cell in Insert tool to place note at exact quantized beat in that measure
        if (activeTool === 'insert' && pt.x > layout.keyWidth && pt.y > 22) {
          const midi = layout.maxMidi - Math.floor((pt.y - 22) / layout.rowHeight);
          const cycle = Math.max(0, (pt.x - layout.keyWidth) / layout.pxPerCycle);
          const staff = history.doc.parts[activePartIdx]?.staves[0];
          if (!staff) return;
          const mIdx = Math.max(0, Math.min(staff.measures.length - 1, Math.floor(cycle)));
          const localFrac = Math.max(0, cycle - mIdx);
          const grid = snapGrid();
          const stepNum = toNumber(grid);
          const slot = Math.max(0, Math.floor(localFrac / stepNum));
          const onset = mul(rat(slot), grid);
          const key = effectiveKeyAt(staff, mIdx);
          const pitch = midiToSpelled(midi, key);
          audition(midi, activePartIdx);
          const { doc: nextDoc, itemId } = placeNoteAtTime(
            history.doc,
            { partIndex: activePartIdx, staffIndex: 0, measureIndex: mIdx, voiceIndex: activeVoiceIdx },
            { onset, pitches: [pitch], baseDuration: activeDuration, dots: activeDots },
          );
          setSingleSelection(itemId);
          commit(
            nextDoc,
            `Piano Roll: placed/stacked ${formatPitch(pitch)} (V${String(activeVoiceIdx + 1)}) in bar ${String(mIdx + 1)}.`,
          );
        }
      });

      stage.appendChild(svg);
    } else if (viewMode === 'abc') {
      const wrap = document.createElement('div');
      wrap.className = 'ts-text-wrap';
      const ta = document.createElement('textarea');
      ta.className = 'ts-code-area';
      ta.spellcheck = false;
      ta.value = printAbc(doc);
      const diagBox = document.createElement('div');
      diagBox.className = 'ts-diag-box';
      const applyBtn = btn(
        'Apply ABC → Score',
        'Parse ABC notation into the Sheet Music model',
        () => {
          const res = parseAbc(ta.value);
          if (res.diagnostics.length > 0) {
            diagBox.textContent = res.diagnostics
              .map((d) => `[${d.id}] L${String(d.line + 1)}: ${d.message}`)
              .join('\n');
          } else {
            diagBox.textContent = 'ABC parsed cleanly.';
          }
          if (!res.diagnostics.some((d) => d.severity === 'error')) {
            commit(res.score, 'Updated score from ABC notation.');
          }
        },
        'ts-btn-primary',
      );
      wrap.append(applyBtn, ta, diagBox);
      stage.appendChild(wrap);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'ts-text-wrap';
      const ta = document.createElement('textarea');
      ta.className = 'ts-code-area';
      ta.spellcheck = false;
      ta.value = JSON.stringify(JSON.parse(encodeScore(doc)), null, 2);
      const diagBox = document.createElement('div');
      diagBox.className = 'ts-diag-box';
      const applyBtn = btn(
        'Apply JSON → Score',
        'Validate and load Score JSON',
        () => {
          try {
            const parsed = decodeScore(ta.value);
            diagBox.textContent = 'Score JSON validated.';
            commit(parsed, 'Updated score from canonical Score JSON.');
          } catch (err) {
            diagBox.textContent = err instanceof Error ? err.message : String(err);
          }
        },
        'ts-btn-primary',
      );
      wrap.append(applyBtn, ta, diagBox);
      stage.appendChild(wrap);
    }
  };

  const renderAll = (): void => {
    renderToolbar();
    renderSubbar();
    renderPartsBar();
    renderSelectionBar();
    renderStage();
  };

  // File import handler (MIDI / MusicXML / ABC / Score JSON)
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    fileInput.value = '';
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.mid') || lower.endsWith('.midi')) {
      void file.arrayBuffer().then((buf) => {
        const imported = importMidiToScore(new Uint8Array(buf), { title: file.name.replace(/\.(mid|midi)$/i, '') });
        commit(imported, `Imported MIDI: ${file.name}`);
      });
    } else {
      void file.text().then((txt) => {
        if (lower.endsWith('.xml') || lower.endsWith('.musicxml')) {
          commit(importMusicXmlToScore(txt), `Imported MusicXML: ${file.name}`);
        } else if (lower.endsWith('.abc')) {
          const res = parseAbc(txt);
          commit(res.score, `Imported ABC: ${file.name}`);
        } else {
          commit(decodeScore(txt), `Imported Score JSON: ${file.name}`);
        }
      });
    }
  });

  // Keyboard-first tools, selection manipulation & note entry
  const onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) history.redo();
      else history.undo();
      opts.onChange?.(history.doc);
      renderAll();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      history.redo();
      opts.onChange?.(history.doc);
      renderAll();
      return;
    }
    if (e.key === 'Escape') {
      if (openSettingsPartIdx !== null) {
        openSettingsPartIdx = null;
        renderAll();
        return;
      }
      if (selectedItemIds.size > 0) {
        clearSelection();
        renderAll();
        setStatus('Cleared selection.');
        return;
      }
      if (activeTool !== 'cursor') {
        activeTool = 'cursor';
        renderSubbar();
        renderStage();
        setStatus('Switched to Cursor tool.');
      }
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      if (e.shiftKey && selectedItemIds.size > 0) {
        playCurrentSelection();
      } else {
        opts.onPlayScore?.(history.doc);
      }
      return;
    }

    const lowerKey = e.key.toLowerCase();
    // Tool shortcuts: V = Cursor, I / N = Insert, X = Delete (and D when not in Insert mode)
    if (!e.ctrlKey && !e.metaKey) {
      if (lowerKey === 'v') {
        activeTool = 'cursor';
        renderSubbar();
        renderStage();
        setStatus('Cursor tool — click/drag notes or box-select a window of notes.');
        return;
      }
      if (lowerKey === 'i' || lowerKey === 'n') {
        activeTool = 'insert';
        renderSubbar();
        renderStage();
        setStatus('Insert tool — click staff or press A–G / R to place notes.');
        return;
      }
      if (lowerKey === 'x' || (lowerKey === 'd' && activeTool !== 'insert')) {
        activeTool = 'delete';
        renderSubbar();
        renderStage();
        setStatus('Delete tool — click or sweep over notes to erase.');
        return;
      }
    }

    const primarySel = getPrimarySelectedId();

    // Duration hotkeys 1-6
    const durMatch = DURATION_PALETTE.find((d) => d.key === e.key);
    if (durMatch && !e.ctrlKey && !e.metaKey) {
      activeDuration = durMatch.rat;
      if (primarySel)
        commit(setItemDuration(history.doc, primarySel, durMatch.rat, activeDots), `Duration: ${durMatch.label}`);
      else renderSubbar();
      return;
    }
    if (e.key === '.') {
      activeDots = activeDots === 0 ? 1 : 0;
      if (primarySel) commit(toggleDot(history.doc, primarySel), 'Toggled dot.');
      else renderSubbar();
      return;
    }
    if (lowerKey === 't' && primarySel) {
      commit(toggleTie(history.doc, primarySel), 'Toggled tie.');
      return;
    }
    if (lowerKey === 'j' && primarySel) {
      commit(respellNote(history.doc, primarySel), 'Respelled pitch.');
      return;
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && selectedItemIds.size > 0) {
      e.preventDefault();
      const dir = e.key === 'ArrowUp' ? 1 : -1;
      const next =
        e.ctrlKey || e.metaKey
          ? shiftItemsPitch(history.doc, selectedItemIds, dir * 12, 'chromatic')
          : e.altKey
            ? shiftItemsPitch(history.doc, selectedItemIds, dir, 'chromatic')
            : shiftItemsPitch(history.doc, selectedItemIds, dir, 'diatonic');
      if (primarySel) {
        const loc = findItem(next, primarySel);
        if (loc?.item.kind === 'note' && loc.item.pitches[0]) {
          audition(Math.round(spelledToMidi(loc.item.pitches[0])), loc.partIndex);
        }
      }
      commit(next);
      return;
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selectedItemIds.size > 0) {
      e.preventDefault();
      const grid = snapGrid();
      const delta = e.key === 'ArrowRight' ? grid : sub(ZERO, grid);
      commit(
        shiftItemsTime(history.doc, selectedItemIds, delta),
        e.key === 'ArrowRight' ? 'Moved selection later.' : 'Moved selection earlier.',
      );
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && selectedItemIds.size > 0) {
      e.preventDefault();
      if (selectedItemIds.size === 1 && primarySel && !e.shiftKey && selectedPitchIndex !== undefined) {
        const idx = selectedPitchIndex;
        selectedPitchIndex = undefined;
        commit(removePitchFromNote(history.doc, primarySel, idx), 'Removed pitch from chord.');
      } else {
        const ids = new Set(selectedItemIds);
        clearSelection();
        commit(
          deleteItems(history.doc, ids, !e.shiftKey),
          `Deleted ${String(ids.size)} selected item${ids.size === 1 ? '' : 's'}.`,
        );
      }
      return;
    }
    // Pitch entry A-G or Rest R (only in Insert tool)
    if (activeTool === 'insert' && !e.ctrlKey && !e.metaKey) {
      const upper = e.key.toUpperCase();
      if (upper === 'R') {
        const staff = history.doc.parts[activePartIdx]?.staves[0];
        if (!staff) return;
        const loc = primarySel ? findItem(history.doc, primarySel) : null;
        const mIdx = loc ? loc.measureIndex : 0;
        const insIdx = loc ? loc.itemIndex + 1 : (staff.measures[mIdx]?.voices[0]?.items.length ?? 0);
        const { doc: nextDoc, itemId } = insertRest(
          history.doc,
          { partIndex: activePartIdx, staffIndex: 0, measureIndex: mIdx, voiceIndex: 0, itemIndex: insIdx },
          { baseDuration: activeDuration, dots: activeDots },
        );
        setSingleSelection(itemId);
        commit(nextDoc, 'Inserted rest.');
        return;
      }
      if (/^[A-G]$/.test(upper)) {
        const letter = upper as PitchLetter;
        const staff = history.doc.parts[activePartIdx]?.staves[0];
        if (!staff) return;
        const loc = primarySel ? findItem(history.doc, primarySel) : null;
        const mIdx = loc ? loc.measureIndex : 0;
        const key = effectiveKeyAt(staff, mIdx);
        const acc = keySignatureAccidentals(key).get(letter) ?? 0;
        const defaultOct = staff.clef === 'bass' ? 3 : 4;
        const pitch = { letter, accidental: acc, octave: defaultOct };
        audition(Math.round(spelledToMidi(pitch)), activePartIdx);

        // Shift+A..G stacks a chord tone on the selected note!
        if (e.shiftKey && primarySel && loc?.item.kind === 'note') {
          commit(addChordPitch(history.doc, primarySel, pitch), `Added ${formatPitch(pitch)} to chord.`);
          return;
        }
        const voice = staff.measures[mIdx]?.voices[0];
        const firstItem = voice?.items[0];
        const replaceWholeRest =
          !loc && voice?.items.length === 1 && firstItem?.kind === 'rest' && firstItem.wholeMeasure === true;
        const insIdx = replaceWholeRest ? 0 : loc ? loc.itemIndex + 1 : (voice?.items.length ?? 0);
        const { doc: nextDoc, itemId } = insertNote(
          history.doc,
          { partIndex: activePartIdx, staffIndex: 0, measureIndex: mIdx, voiceIndex: 0, itemIndex: insIdx },
          { pitches: [pitch], baseDuration: activeDuration, dots: activeDots, replaceAt: replaceWholeRest },
        );
        setSingleSelection(itemId);
        commit(nextDoc, `Inserted ${formatPitch(pitch)}.`);
      }
    }
  };
  container.addEventListener('keydown', onKeyDown);

  // Global pointer listeners for dragging notes/selections, marquee window selection, and sweep-delete
  const onWindowPointerMove = (e: PointerEvent): void => {
    if (!currentSheetSvg || !currentSheetLayout) return;

    // 1. Delete-tool sweep
    if (deleteSweepState) {
      const pt = clientToSvg(currentSheetSvg, e.clientX, e.clientY);
      const hit = currentSheetLayout.items.find(
        (it) => pt.x >= it.x && pt.x <= it.x + it.width && pt.y >= it.y && pt.y <= it.y + it.height,
      );
      if (hit && !deleteSweepState.hitIds.has(hit.itemId)) {
        const loc = findItem(deleteSweepState.origDoc, hit.itemId);
        if (loc?.item.kind === 'note') {
          deleteSweepState.hitIds.add(hit.itemId);
          deleteSweepState.previewDoc = deleteItems(deleteSweepState.origDoc, deleteSweepState.hitIds, !e.shiftKey);
          setStatus(`Erasing ${String(deleteSweepState.hitIds.size)} note(s)…`);
          renderStage();
        }
      }
      return;
    }

    // 2. Window Selection (Marquee)
    if (marqueeState) {
      const pt = clientToSvg(currentSheetSvg, e.clientX, e.clientY);
      marqueeState.curX = pt.x;
      marqueeState.curY = pt.y;
      const rx1 = Math.min(marqueeState.startX, marqueeState.curX);
      const ry1 = Math.min(marqueeState.startY, marqueeState.curY);
      const rx2 = Math.max(marqueeState.startX, marqueeState.curX);
      const ry2 = Math.max(marqueeState.startY, marqueeState.curY);

      const nextSel = new Set<ScoreId>(marqueeState.baseSelection);
      for (const it of currentSheetLayout.items) {
        // Only select notes (skip rests)
        const loc = findItem(history.doc, it.itemId);
        if (loc?.item.kind !== 'note') continue;
        const overlaps = it.x + it.width >= rx1 && it.x <= rx2 && it.y + it.height >= ry1 && it.y <= ry2;
        if (overlaps) nextSel.add(it.itemId);
      }
      selectedItemIds = nextSel;
      selectedPitchIndex = undefined;
      renderSelectionBar();
      renderStage();
      return;
    }

    // 3. Note / Multi-Selection Drag
    if (!dragState) return;
    const pt = clientToSvg(currentSheetSvg, e.clientX, e.clientY);
    const partStaves = currentSheetLayout.staves.filter((s) => s.partIndex === dragState?.partIndex);
    if (partStaves.length === 0) return;

    // Pick staff measure under pointer (or nearest measure of this part)
    let targetStaff =
      partStaves.find((s) => pt.x >= s.x && pt.x <= s.x + s.width && pt.y >= s.yTop - 60 && pt.y <= s.yBottom + 60) ??
      partStaves.reduce((best, s) => {
        const bx = best.x + best.width / 2;
        const by = (best.yTop + best.yBottom) / 2;
        const sx = s.x + s.width / 2;
        const sy = (s.yTop + s.yBottom) / 2;
        const db = Math.hypot(pt.x - bx, (pt.y - by) * 2);
        const ds = Math.hypot(pt.x - sx, (pt.y - sy) * 2);
        return ds < db ? s : best;
      });

    const lockTime = e.shiftKey; // Shift-drag: time-locked (pitch only)
    const lockPitch = e.altKey; // Alt-drag: pitch-locked (time only)

    const origStaff = partStaves.find((s) => s.measureIndex === dragState?.origMeasureIndex) ?? targetStaff;
    if (lockTime) targetStaff = origStaff;

    if (dragState.mode === 'group') {
      const targetOnset = lockTime ? dragState.origOnset : xToQuantizedBeat(pt.x, targetStaff, snapGrid()).onset;
      const origGlobal = rat(Math.round((origStaff.startCycle + toNumber(dragState.origOnset)) * 64), 64);
      const targetGlobal = rat(Math.round((targetStaff.startCycle + toNumber(targetOnset)) * 64), 64);
      const deltaTime = lockTime ? ZERO : sub(targetGlobal, origGlobal);
      const deltaStep = lockPitch ? 0 : yToStaffStep(pt.y, targetStaff) - dragState.origStep;

      if (eq(deltaTime, dragState.lastDeltaTime) && deltaStep === dragState.lastDeltaStep) return;
      dragState.lastDeltaTime = deltaTime;
      dragState.lastDeltaStep = deltaStep;
      dragState.previewDoc = shiftItemsTime(dragState.origDoc, dragState.itemIds, deltaTime, deltaStep, 'diatonic');
      dragState.moved = true;
      setStatus(
        `Moving ${String(dragState.itemIds.size)} notes (pitch ${deltaStep >= 0 ? '+' : ''}${String(deltaStep)} steps, time ${toNumber(deltaTime) >= 0 ? '+' : ''}${toNumber(deltaTime).toFixed(2)} bars)`,
      );
      renderStage();
      return;
    }

    const targetMeasure = lockTime ? dragState.origMeasureIndex : targetStaff.measureIndex;
    const targetOnset = lockTime ? dragState.origOnset : xToQuantizedBeat(pt.x, targetStaff, snapGrid()).onset;

    let targetPitches = dragState.origPitches;
    const origGrabbed = dragState.origPitches[dragState.pitchIndex] ?? dragState.origPitches[0];
    let targetMidi = origGrabbed ? Math.round(spelledToMidi(origGrabbed)) : 60;
    if (!lockPitch) {
      const step = yToStaffStep(pt.y, targetStaff);
      const pitch = staffPositionToPitch(step, targetStaff.clef, targetStaff.key);
      const pIdx = dragState.pitchIndex;
      if (dragState.origPitches.length > 1) {
        targetPitches = dragState.origPitches.map((p, idx) => (idx === pIdx ? pitch : p));
      } else {
        targetPitches = [pitch];
      }
      targetMidi = Math.round(spelledToMidi(pitch));
    }

    const sameMeasure = targetMeasure === dragState.lastMeasureIndex;
    const sameOnset = eq(targetOnset, dragState.lastOnset);
    const sameMidi = targetMidi === dragState.lastMidi;
    if (sameMeasure && sameOnset && sameMidi) return;

    if (!sameMidi) audition(targetMidi, dragState.partIndex);

    dragState.lastMeasureIndex = targetMeasure;
    dragState.lastOnset = targetOnset;
    dragState.lastMidi = targetMidi;
    dragState.previewDoc = moveNoteToTime(
      dragState.origDoc,
      dragState.itemId,
      targetMeasure,
      targetOnset,
      targetPitches,
    );
    dragState.moved = true;

    const modeTag =
      lockTime && lockPitch
        ? '[Time & Pitch locked]'
        : lockTime
          ? '[Shift: Time locked]'
          : lockPitch
            ? '[Alt: Pitch locked]'
            : 'Shift: lock time · Alt: lock pitch';
    const pitchLabel = targetPitches[0] ? formatPitch(targetPitches[0]) : '';
    setStatus(
      `Move ${pitchLabel} → bar ${String(targetMeasure + 1)}, beat ${formatBeat(targetOnset, targetStaff.timeSignature)} (${modeTag})`,
    );
    renderStage();
  };

  const onWindowPointerUp = (): void => {
    if (deleteSweepState) {
      const finished = deleteSweepState;
      deleteSweepState = null;
      if (finished.hitIds.size > 0) {
        commit(
          finished.previewDoc,
          `Deleted ${String(finished.hitIds.size)} note${finished.hitIds.size === 1 ? '' : 's'}.`,
        );
      }
      return;
    }
    if (marqueeState) {
      marqueeState = null;
      renderAll();
      if (selectedItemIds.size > 0) {
        setStatus(
          `Selected ${String(selectedItemIds.size)} note${selectedItemIds.size === 1 ? '' : 's'} — drag to move pitch/time, use arrow keys, press Shift+Space to play, or Delete to erase.`,
        );
      }
      return;
    }
    if (!dragState) return;
    const finished = dragState;
    dragState = null;
    if (finished.moved) {
      commit(finished.previewDoc);
    }
  };

  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);

  renderAll();
  setStatus(
    'Sheet-Music Editor ready — Cursor (V) to select/box-select & drag notes, Insert (I) to place notes, Delete (D) to erase.',
  );

  return {
    getScore: () => history.doc,
    setScore: (doc, setOpts) => {
      if (setOpts?.resetHistory) history.reset(doc);
      else history.commit(doc);
      clearSelection();
      activePartIdx = 0;
      openSettingsPartIdx = null;
      renderAll();
    },
    setCustomInstruments: (instruments) => {
      customInstruments = [...instruments];
      renderPartsBar();
      if (viewMode === 'sheet') renderStage();
    },
    setPlayheadCycle: (cycle) => {
      playheadCycle = cycle;
      if (viewMode === 'sheet' || viewMode === 'pianoroll') renderStage();
    },
    setViewMode: (mode) => {
      viewMode = mode;
      renderAll();
    },
    destroy: () => {
      stopSelectionAudition();
      container.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      container.replaceChildren();
    },
  };
}

export type { LayoutIndex, PianoRollLayout, SheetTool };
