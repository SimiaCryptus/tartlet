import { type Rational, rat, toNumber } from '@tartlet/time';
import {
  type Articulation,
  type ClefKind,
  type DynamicMark,
  type KeySignature,
  type PitchLetter,
  type ScoreDocument,
  type ScoreId,
  type TimeSignature,
  ScoreHistory,
  addChordPitch,
  addMeasure,
  addPart,
  createBlankScore,
  createSampleMelodyScore,
  decodeScore,
  deleteItem,
  deleteMeasure,
  effectiveKeyAt,
  encodeScore,
  findItem,
  formatPitch,
  insertNote,
  insertRest,
  keySignatureAccidentals,
  midiToSpelled,
  removePart,
  respellNote,
  setDynamic,
  setItemDuration,
  setKeySignature,
  setLyric,
  setNotePitches,
  setStaffClef,
  setTempoBpm,
  setTimeSignature,
  shiftNotePitch,
  spelledToMidi,
  staffPositionToPitch,
  toggleArticulation,
  toggleDot,
  toggleTie,
  updatePart,
} from '@tartlet/score';
import { parseAbc, printAbc } from '@tartlet/abc';
import { exportScoreToMidi, exportScoreToMusicXml, importMidiToScore, importMusicXmlToScore } from '@tartlet/exchange';
import { type LayoutIndex, type StaffGeometry, engraveScore, yToStaffStep } from './engraver';
import { type PianoRollLayout, renderPianoRoll } from './pianoroll';

export type ScoreViewMode = 'sheet' | 'pianoroll' | 'abc' | 'json';

export interface ScoreEditorOptions {
  readonly initialScore?: ScoreDocument;
  /** Called whenever the ScoreDocument changes (for live playback or persistence). */
  readonly onChange?: (score: ScoreDocument) => void;
  /** Called to audition a single MIDI note (e.g. wired to `player.noteOn` / `noteOff`). */
  readonly onAudition?: (midi: number, sound: string) => void;
  /** Called when the user clicks "Play Score" / "Stop". */
  readonly onPlayScore?: (score: ScoreDocument) => void;
  /** Called when the user clicks "Send to Tartlet Code" to push generated `abc(...)` Tartlet source. */
  readonly onSendToCode?: (tartletSource: string) => void;
  /** Called when the user clicks "Freeze Pattern → Score" to capture current Strudel output. */
  readonly onRequestFreeze?: () => ScoreDocument | null;
}

export interface ScoreEditorHandle {
  getScore(): ScoreDocument;
  setScore(doc: ScoreDocument, opts?: { resetHistory?: boolean }): void;
  setPlayheadCycle(cycle: number | null): void;
  setViewMode(mode: ScoreViewMode): void;
  destroy(): void;
}

const SOUND_OPTIONS: readonly string[] = [
  'triangle',
  'sine',
  'sawtooth',
  'square',
  'voice',
  'choir',
  'aah',
  'ooh',
  'hum',
  'rhodes',
  'piano',
  'bass',
];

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
export function scoreToTartletSource(score: ScoreDocument): string {
  const bpm = Math.round(toNumber(score.defaultTempoBpm));
  const abcText = printAbc(score).replace(/`/g, "'");
  const lines: string[] = [];
  if (score.title) lines.push(`// ${score.title}`);
  lines.push(`setcpm(${String(bpm)} / 4);`);
  lines.push('');
  lines.push('const scoreAbc = `');
  lines.push(abcText);
  lines.push('`;');
  lines.push('');
  for (let i = 0; i < score.parts.length; i++) {
    const part = score.parts[i];
    if (!part || part.muted) continue;
    const safeLabel =
      part.name
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^[^a-z]+/, '') || `part_${String(i + 1)}`;
    let chain = `abc(scoreAbc, ${String(i + 1)}).s('${part.instrument.sound}')`;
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

  let viewMode: ScoreViewMode = 'sheet';
  let activePartIdx = 0;
  let selectedItemId: ScoreId | null = null;
  let activeDuration: Rational = rat(1, 4);
  let activeDots: 0 | 1 | 2 = 0;
  let noteEntryMode = true;
  let playheadCycle: number | null = null;
  let ghost: { partIndex: number; staffIndex: number; measureIndex: number; x: number; step: number } | null = null;
  let draggingItemId: ScoreId | null = null;
  let draggingStaff: StaffGeometry | null = null;
  let lastAuditionMidi: number | null = null;

  container.classList.add('ts-editor-root');
  container.tabIndex = 0;

  // Build static chrome
  const toolbar = document.createElement('div');
  toolbar.className = 'ts-toolbar';

  const subbar = document.createElement('div');
  subbar.className = 'ts-subbar';

  const partsBar = document.createElement('div');
  partsBar.className = 'ts-parts-bar';

  const stage = document.createElement('div');
  stage.className = 'ts-stage';

  const statusBar = document.createElement('div');
  statusBar.className = 'ts-status-bar';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.mid,.midi,.xml,.musicxml,.abc,.json';
  fileInput.hidden = true;

  container.replaceChildren(toolbar, subbar, partsBar, stage, statusBar, fileInput);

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
          opts.onSendToCode?.(scoreToTartletSource(history.doc));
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
        commit(createBlankScore(), 'Created blank score.');
      }),
    );
    io.appendChild(
      btn('Sample', 'Load Evening Nocturne sample score', () => {
        commit(createSampleMelodyScore(), 'Loaded sample D minor score.');
      }),
    );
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
    toolbar.appendChild(io);
  };

  const renderSubbar = (): void => {
    subbar.replaceChildren();
    const doc = history.doc;

    // Entry toggle & Duration palette
    const pal = document.createElement('div');
    pal.className = 'ts-group';
    pal.appendChild(
      btn(
        noteEntryMode ? '✎ Entry: ON' : '✎ Entry: OFF',
        'Toggle keyboard/click note entry mode (N)',
        () => {
          noteEntryMode = !noteEntryMode;
          renderSubbar();
        },
        noteEntryMode ? 'ts-btn-active' : '',
      ),
    );
    for (const d of DURATION_PALETTE) {
      const isCur = toNumber(activeDuration) === toNumber(d.rat);
      pal.appendChild(
        btn(
          d.glyph,
          `${d.label} note (key ${d.key})`,
          () => {
            activeDuration = d.rat;
            if (selectedItemId)
              commit(setItemDuration(history.doc, selectedItemId, d.rat, activeDots), `Set duration to ${d.label}.`);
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
          if (selectedItemId) commit(toggleDot(history.doc, selectedItemId), 'Toggled dot.');
          else renderSubbar();
        },
        activeDots > 0 ? 'ts-btn-active' : '',
      ),
    );
    pal.appendChild(
      btn('⌒ Tie', 'Toggle tie to next note (T)', () => {
        if (selectedItemId) commit(toggleTie(history.doc, selectedItemId), 'Toggled tie.');
      }),
    );
    pal.appendChild(
      btn('♯/♭', 'Respell enharmonically (J)', () => {
        if (selectedItemId) commit(respellNote(history.doc, selectedItemId), 'Respelled pitch.');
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
          if (selectedItemId) commit(toggleArticulation(history.doc, selectedItemId, a.id), `Toggled ${a.id}.`);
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
      if (!selectedItemId) return;
      const val = dynSel.value as DynamicMark | '';
      commit(
        setDynamic(history.doc, selectedItemId, val || undefined),
        val ? `Set dynamic ${val}.` : 'Cleared dynamic.',
      );
      dynSel.value = '';
    });
    expr.appendChild(dynSel);

    // Lyric input for selected note (wired to Tartlet `syl`)
    const lyricInput = document.createElement('input');
    lyricInput.type = 'text';
    lyricInput.className = 'ts-input ts-lyric-input';
    lyricInput.placeholder = 'Lyric / syl…';
    lyricInput.title = 'Attach vocal syllable to selected note (press Enter)';
    const selLoc = selectedItemId ? findItem(doc, selectedItemId) : null;
    if (selLoc?.item.kind === 'note' && selLoc.item.lyric) {
      lyricInput.value = selLoc.item.lyric.text;
    }
    lyricInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && selectedItemId) {
        const txt = lyricInput.value.trim();
        commit(
          setLyric(history.doc, selectedItemId, txt ? { text: txt } : undefined),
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

  const renderPartsBar = (): void => {
    partsBar.replaceChildren();
    const doc = history.doc;
    for (let i = 0; i < doc.parts.length; i++) {
      const part = doc.parts[i];
      if (!part) continue;
      const chip = document.createElement('div');
      chip.className = i === activePartIdx ? 'ts-part-chip ts-part-active' : 'ts-part-chip';

      const nameBtn = btn(
        part.name,
        'Select active part for editing / Piano Roll',
        () => {
          activePartIdx = i;
          renderAll();
        },
        'ts-part-select',
      );
      chip.appendChild(nameBtn);

      const soundSel = document.createElement('select');
      soundSel.className = 'ts-select ts-sound-sel';
      soundSel.title = 'Tartlet synthesis/vocal instrument';
      for (const s of SOUND_OPTIONS) {
        const o = document.createElement('option');
        o.value = s;
        o.textContent = s;
        if (part.instrument.sound === s) o.selected = true;
        soundSel.appendChild(o);
      }
      soundSel.addEventListener('change', () => {
        commit(
          updatePart(history.doc, i, { instrument: { ...part.instrument, sound: soundSel.value } }),
          `Set ${part.name} sound to ${soundSel.value}.`,
        );
      });
      chip.appendChild(soundSel);

      const clefSel = document.createElement('select');
      clefSel.className = 'ts-select ts-clef-sel';
      clefSel.title = 'Staff clef';
      for (const c of ['treble', 'bass', 'alto', 'tenor'] as const) {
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
      if (doc.parts.length > 1) {
        chip.appendChild(
          btn('×', 'Remove part', () => {
            commit(removePart(history.doc, i), `Removed ${part.name}.`);
          }),
        );
      }
      partsBar.appendChild(chip);
    }

    partsBar.appendChild(
      btn('+ Part', 'Add a new instrument/vocal part', () => {
        const n = history.doc.parts.length + 1;
        commit(
          addPart(history.doc, { name: `Part ${String(n)}`, sound: 'triangle', clef: 'treble' }),
          `Added Part ${String(n)}.`,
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

  const renderStage = (): void => {
    stage.replaceChildren();
    const doc = history.doc;

    if (viewMode === 'sheet') {
      const stageWidth = Math.max(680, stage.clientWidth - 20);
      const { svg, layout } = engraveScore(doc, {
        selectedItemId,
        playheadCycle,
        ghost,
        width: stageWidth,
      });

      const findStaffAt = (x: number, y: number): StaffGeometry | null => {
        for (const s of layout.staves) {
          if (x >= s.x && x <= s.x + s.width && y >= s.yTop - 32 && y <= s.yBottom + 32) return s;
        }
        return null;
      };

      svg.addEventListener('pointermove', (e) => {
        const pt = clientToSvg(svg, e.clientX, e.clientY);
        if (draggingItemId && draggingStaff) {
          const step = yToStaffStep(pt.y, draggingStaff);
          const pitch = staffPositionToPitch(step, draggingStaff.clef, draggingStaff.key);
          const midi = Math.round(spelledToMidi(pitch));
          if (midi !== lastAuditionMidi) {
            lastAuditionMidi = midi;
            audition(midi, draggingStaff.partIndex);
            commit(setNotePitches(history.doc, draggingItemId, [pitch]), `Pitch: ${formatPitch(pitch)}`);
          }
          return;
        }
        if (!noteEntryMode) {
          if (ghost) {
            ghost = null;
            renderStage();
          }
          return;
        }
        const st = findStaffAt(pt.x, pt.y);
        if (!st) {
          if (ghost) {
            ghost = null;
            renderStage();
          }
          return;
        }
        const step = yToStaffStep(pt.y, st);
        const clampedX = Math.max(st.x + 14, Math.min(st.x + st.width - 14, pt.x));
        if (
          !ghost ||
          ghost.measureIndex !== st.measureIndex ||
          ghost.partIndex !== st.partIndex ||
          ghost.step !== step ||
          Math.abs(ghost.x - clampedX) > 6
        ) {
          ghost = {
            partIndex: st.partIndex,
            staffIndex: st.staffIndex,
            measureIndex: st.measureIndex,
            x: clampedX,
            step,
          };
          const previewPitch = staffPositionToPitch(step, st.clef, st.key);
          setStatus(
            `Insert ${formatPitch(previewPitch)} in bar ${String(st.measureIndex + 1)} (click to place, drag note to change pitch)`,
          );
          renderStage();
        }
      });

      svg.addEventListener('pointerleave', () => {
        draggingItemId = null;
        draggingStaff = null;
        if (ghost) {
          ghost = null;
          renderStage();
        }
      });

      svg.addEventListener('pointerdown', (e) => {
        container.focus();
        const pt = clientToSvg(svg, e.clientX, e.clientY);

        // 1. Check if user clicked an existing item
        const hitItem = layout.items.find(
          (it) => pt.x >= it.x && pt.x <= it.x + it.width && pt.y >= it.y && pt.y <= it.y + it.height,
        );
        if (hitItem) {
          selectedItemId = hitItem.itemId;
          activePartIdx = hitItem.partIndex;
          const loc = findItem(history.doc, hitItem.itemId);
          if (loc?.item.kind === 'note') {
            const st = layout.staves.find(
              (s) => s.partIndex === hitItem.partIndex && s.measureIndex === hitItem.measureIndex,
            );
            draggingItemId = hitItem.itemId;
            draggingStaff = st ?? null;
            const firstP = loc.item.pitches[0];
            if (firstP) {
              const midi = Math.round(spelledToMidi(firstP));
              lastAuditionMidi = midi;
              audition(midi, hitItem.partIndex);
            }
          } else if (loc?.item.kind === 'rest' && noteEntryMode) {
            // Clicking a rest in entry mode replaces it with a note at the clicked staff pitch!
            const st = layout.staves.find(
              (s) => s.partIndex === hitItem.partIndex && s.measureIndex === hitItem.measureIndex,
            );
            if (st) {
              const step = yToStaffStep(pt.y, st);
              const pitch = staffPositionToPitch(step, st.clef, st.key);
              audition(Math.round(spelledToMidi(pitch)), st.partIndex);
              const { doc: nextDoc, itemId } = insertNote(
                history.doc,
                {
                  partIndex: hitItem.partIndex,
                  staffIndex: hitItem.staffIndex,
                  measureIndex: hitItem.measureIndex,
                  voiceIndex: hitItem.voiceIndex,
                  itemIndex: hitItem.itemIndex,
                },
                { pitches: [pitch], baseDuration: activeDuration, dots: activeDots, replaceAt: true },
              );
              selectedItemId = itemId;
              commit(nextDoc, `Inserted ${formatPitch(pitch)}.`);
              return;
            }
          }
          renderAll();
          return;
        }

        // 2. Otherwise insert note into the clicked measure at the clicked staff pitch
        if (noteEntryMode) {
          const st = findStaffAt(pt.x, pt.y);
          if (st) {
            const step = yToStaffStep(pt.y, st);
            const pitch = staffPositionToPitch(step, st.clef, st.key);
            audition(Math.round(spelledToMidi(pitch)), st.partIndex);
            const voice = history.doc.parts[st.partIndex]?.staves[st.staffIndex]?.measures[st.measureIndex]?.voices[0];
            const firstItem = voice?.items[0];
            const replaceWholeRest =
              voice?.items.length === 1 && firstItem?.kind === 'rest' && firstItem.wholeMeasure === true;
            const insertIdx = replaceWholeRest ? 0 : (voice?.items.length ?? 0);
            const { doc: nextDoc, itemId } = insertNote(
              history.doc,
              {
                partIndex: st.partIndex,
                staffIndex: st.staffIndex,
                measureIndex: st.measureIndex,
                voiceIndex: 0,
                itemIndex: insertIdx,
              },
              { pitches: [pitch], baseDuration: activeDuration, dots: activeDots, replaceAt: replaceWholeRest },
            );
            selectedItemId = itemId;
            activePartIdx = st.partIndex;
            commit(nextDoc, `Inserted ${formatPitch(pitch)} in bar ${String(st.measureIndex + 1)}.`);
          }
        }
      });

      svg.addEventListener('pointerup', () => {
        draggingItemId = null;
        draggingStaff = null;
        lastAuditionMidi = null;
      });

      stage.appendChild(svg);
    } else if (viewMode === 'pianoroll') {
      const { svg, layout } = renderPianoRoll(doc, activePartIdx, {
        selectedItemId,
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
          selectedItemId = hitId;
          const loc = findItem(history.doc, hitId);
          if (loc?.item.kind === 'note' && loc.item.pitches[0]) {
            audition(Math.round(spelledToMidi(loc.item.pitches[0])), activePartIdx);
          }
          renderAll();
          return;
        }
        // Click empty grid cell to append note in that measure
        if (pt.x > layout.keyWidth && pt.y > 22) {
          const midi = layout.maxMidi - Math.floor((pt.y - 22) / layout.rowHeight);
          const cycle = (pt.x - layout.keyWidth) / layout.pxPerCycle;
          const staff = history.doc.parts[activePartIdx]?.staves[0];
          if (!staff) return;
          const mIdx = Math.max(0, Math.min(staff.measures.length - 1, Math.floor(cycle)));
          const key = effectiveKeyAt(staff, mIdx);
          const pitch = midiToSpelled(midi, key);
          audition(midi, activePartIdx);
          const voice = staff.measures[mIdx]?.voices[0];
          const firstItem = voice?.items[0];
          const replaceWholeRest =
            voice?.items.length === 1 && firstItem?.kind === 'rest' && firstItem.wholeMeasure === true;
          const { doc: nextDoc, itemId } = insertNote(
            history.doc,
            {
              partIndex: activePartIdx,
              staffIndex: 0,
              measureIndex: mIdx,
              voiceIndex: 0,
              itemIndex: replaceWholeRest ? 0 : (voice?.items.length ?? 0),
            },
            { pitches: [pitch], baseDuration: activeDuration, dots: activeDots, replaceAt: replaceWholeRest },
          );
          selectedItemId = itemId;
          commit(nextDoc, `Piano Roll: inserted ${formatPitch(pitch)} in bar ${String(mIdx + 1)}.`);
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

  // Keyboard-first note entry & navigation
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
    if (e.key === ' ') {
      e.preventDefault();
      opts.onPlayScore?.(history.doc);
      return;
    }
    if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey) {
      noteEntryMode = !noteEntryMode;
      renderSubbar();
      setStatus(noteEntryMode ? 'Note entry mode ON (A-G to insert, 1-6 duration, R rest).' : 'Note entry mode OFF.');
      return;
    }
    // Duration hotkeys 1-6
    const durMatch = DURATION_PALETTE.find((d) => d.key === e.key);
    if (durMatch && !e.ctrlKey && !e.metaKey) {
      activeDuration = durMatch.rat;
      if (selectedItemId)
        commit(setItemDuration(history.doc, selectedItemId, durMatch.rat, activeDots), `Duration: ${durMatch.label}`);
      else renderSubbar();
      return;
    }
    if (e.key === '.') {
      activeDots = activeDots === 0 ? 1 : 0;
      if (selectedItemId) commit(toggleDot(history.doc, selectedItemId), 'Toggled dot.');
      else renderSubbar();
      return;
    }
    if (e.key.toLowerCase() === 't' && selectedItemId) {
      commit(toggleTie(history.doc, selectedItemId), 'Toggled tie.');
      return;
    }
    if (e.key.toLowerCase() === 'j' && selectedItemId) {
      commit(respellNote(history.doc, selectedItemId), 'Respelled pitch.');
      return;
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && selectedItemId) {
      e.preventDefault();
      const dir = e.key === 'ArrowUp' ? 1 : -1;
      const next =
        e.ctrlKey || e.metaKey
          ? shiftNotePitch(history.doc, selectedItemId, dir * 12, 'chromatic')
          : e.altKey
            ? shiftNotePitch(history.doc, selectedItemId, dir, 'chromatic')
            : shiftNotePitch(history.doc, selectedItemId, dir, 'diatonic');
      const loc = findItem(next, selectedItemId);
      if (loc?.item.kind === 'note' && loc.item.pitches[0]) {
        audition(Math.round(spelledToMidi(loc.item.pitches[0])), loc.partIndex);
      }
      commit(next);
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && selectedItemId) {
      e.preventDefault();
      commit(
        deleteItem(history.doc, selectedItemId, !e.shiftKey),
        e.shiftKey ? 'Removed item.' : 'Converted note to rest.',
      );
      return;
    }
    // Pitch entry A-G or Rest R
    if (noteEntryMode && !e.ctrlKey && !e.metaKey) {
      const upper = e.key.toUpperCase();
      if (upper === 'R') {
        const staff = history.doc.parts[activePartIdx]?.staves[0];
        if (!staff) return;
        const loc = selectedItemId ? findItem(history.doc, selectedItemId) : null;
        const mIdx = loc ? loc.measureIndex : 0;
        const insIdx = loc ? loc.itemIndex + 1 : (staff.measures[mIdx]?.voices[0]?.items.length ?? 0);
        const { doc: nextDoc, itemId } = insertRest(
          history.doc,
          { partIndex: activePartIdx, staffIndex: 0, measureIndex: mIdx, voiceIndex: 0, itemIndex: insIdx },
          { baseDuration: activeDuration, dots: activeDots },
        );
        selectedItemId = itemId;
        commit(nextDoc, 'Inserted rest.');
        return;
      }
      if (/^[A-G]$/.test(upper)) {
        const letter = upper as PitchLetter;
        const staff = history.doc.parts[activePartIdx]?.staves[0];
        if (!staff) return;
        const loc = selectedItemId ? findItem(history.doc, selectedItemId) : null;
        const mIdx = loc ? loc.measureIndex : 0;
        const key = effectiveKeyAt(staff, mIdx);
        const acc = keySignatureAccidentals(key).get(letter) ?? 0;
        const defaultOct = staff.clef === 'bass' ? 3 : 4;
        const pitch = { letter, accidental: acc, octave: defaultOct };
        audition(Math.round(spelledToMidi(pitch)), activePartIdx);

        // Shift+A..G stacks a chord tone on the selected note!
        if (e.shiftKey && selectedItemId && loc?.item.kind === 'note') {
          commit(addChordPitch(history.doc, selectedItemId, pitch), `Added ${formatPitch(pitch)} to chord.`);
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
        selectedItemId = itemId;
        commit(nextDoc, `Inserted ${formatPitch(pitch)}.`);
      }
    }
  };
  container.addEventListener('keydown', onKeyDown);

  renderAll();
  setStatus(
    'Sheet-Music Editor ready — click staff to place notes, drag vertically to change pitch, or press A–G / 1–6 / R / T.',
  );

  return {
    getScore: () => history.doc,
    setScore: (doc, setOpts) => {
      if (setOpts?.resetHistory) history.reset(doc);
      else history.commit(doc);
      selectedItemId = null;
      activePartIdx = 0;
      renderAll();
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
      container.removeEventListener('keydown', onKeyDown);
      container.replaceChildren();
    },
  };
}

export type { LayoutIndex, PianoRollLayout };
