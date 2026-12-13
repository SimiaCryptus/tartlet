// Google Drive integration: Drive "Open with" / "New", Picker, and autosave back to the Drive file.
// Sketches are saved as plain .tartlet text files; personal libraries can be saved/opened as .json albums.
import { parseAlbum, slugify, type ParsedAlbum } from '../album-schema';
import { ALBUM_EXT, ALBUM_MIME, driveAvailable, SKETCH_EXT, SKETCH_MIME } from './config';
import { connect, hasToken, loadGis, signOut } from './auth';
import { createFile, download, getMeta, isAuthError, updateFile, type DriveFileMeta } from './api';
import { pickFile, preloadPicker } from './picker';

export { driveAvailable };

export type DriveSyncStatus = '' | 'saved' | 'dirty' | 'saving' | 'signin' | 'readonly' | 'error';

export interface DriveLinkState {
  readonly fileId: string;
  name: string;
  rev: string | null;
  mimeType: string;
  canEdit: boolean;
  savedSeq: number;
  status: DriveSyncStatus;
  error: string;
}

export interface DriveLaunchState {
  readonly action?: string;
  readonly ids?: readonly string[];
  readonly exportIds?: readonly string[];
  readonly folderId?: string;
  readonly userId?: string;
}

export type ParsedDriveFile =
  | { readonly kind: 'sketch'; readonly source: string; readonly fresh: boolean }
  | { readonly kind: 'album'; readonly album: ParsedAlbum };

export interface DriveUi {
  readonly banner: HTMLElement;
  readonly bannerMsg: HTMLElement;
  readonly bannerAction: HTMLButtonElement;
  readonly bannerDismiss: HTMLButtonElement;
  readonly statusEl: HTMLElement;
  readonly menuEl: HTMLDetailsElement;
  readonly unlinkBtn: HTMLButtonElement;
  readonly signOutBtn: HTMLButtonElement;
  readonly statusDot: HTMLElement;
}

export interface DriveHost {
  getSource(): string;
  getTitle(): string;
  loadSketch(source: string, title: string): void;
  exportLibraryAlbum(): { readonly name: string; readonly json: string } | null;
  importLibraryAlbum(album: ParsedAlbum): void;
  flash(msg: string): void;
}

export interface DriveHandle {
  readonly available: boolean;
  active(): boolean;
  markDirty(): void;
  detach(): void;
  openFromDrive(opts?: { readonly albumsOnly?: boolean }): Promise<void>;
  saveToDrive(opts?: { readonly manual?: boolean }): Promise<void>;
  createInDrive(folderId?: string | null, opts?: { readonly fresh?: boolean }): Promise<void>;
  saveAlbumToDrive(): Promise<void>;
  signOutDrive(): void;
}

const AUTOSAVE_MS = 2500;
const NEW_SKETCH_TEMPLATE = '// New Tartlet sketch\nnote("c4 e4 g4 b4").s("sine")\n';

function stripExt(name: string): string {
  return name.replace(/\.(tartlet|txt)$/i, '').trim() || 'Untitled';
}

export function parseDriveContent(
  text: string,
  meta?: { readonly name?: string; readonly mimeType?: string },
): ParsedDriveFile {
  const raw = text || '';
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'sketch', source: '', fresh: true };

  const lowerName = (meta?.name ?? '').toLowerCase();
  const lowerMime = (meta?.mimeType ?? '').toLowerCase();
  const explicitlyJson = lowerName.endsWith('.json') || lowerMime.includes('json');
  const looksJson = explicitlyJson || trimmed.startsWith('{') || trimmed.startsWith('[');

  if (looksJson) {
    try {
      const data = JSON.parse(trimmed) as unknown;
      const album = parseAlbum(data);
      return { kind: 'album', album };
    } catch (e) {
      if (explicitlyJson) {
        const detail = e instanceof Error ? e.message : 'invalid JSON';
        throw new Error(`Not a valid Tartlet album: ${detail}`);
      }
    }
  }
  return { kind: 'sketch', source: raw, fresh: false };
}

export function parseState(
  search: string = typeof location !== 'undefined' ? location.search : '',
): DriveLaunchState | null {
  const raw = new URLSearchParams(search).get('state');
  if (!raw) return null;
  try {
    const st = JSON.parse(raw) as unknown;
    if (!st || typeof st !== 'object') return null;
    const r = st as DriveLaunchState;
    if (r.action === 'create' || r.ids?.[0] || r.exportIds?.[0]) return r;
    return null;
  } catch {
    return null;
  }
}

export function initDrive(ui: DriveUi, host: DriveHost): DriveHandle {
  const available = driveAvailable();
  let link: DriveLinkState | null = null;
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> | null = null;

  const dirty = (): boolean => !!link && link.savedSeq !== seq;

  function renderStatus(): void {
    ui.unlinkBtn.hidden = !link;
    ui.signOutBtn.disabled = !hasToken();
    if (!link) {
      ui.statusEl.hidden = true;
      ui.statusEl.textContent = '';
      ui.statusEl.className = 'drive-status';
      ui.statusDot.hidden = true;
      ui.statusDot.className = 'drive-dot';
      return;
    }
    const labelMap: Record<DriveSyncStatus, string> = {
      '': 'linked',
      saved: 'saved to Drive',
      dirty: 'unsaved changes',
      saving: 'saving to Drive…',
      signin: 'sign-in needed — click to save',
      readonly: 'read-only in Drive (click to save a copy)',
      error: `save failed${link.error ? ` — ${link.error}` : ''}`,
    };
    const cls =
      link.status === 'error' || link.status === 'signin'
        ? 'warn'
        : link.status === 'saving' || link.status === 'dirty'
          ? 'pending'
          : 'ok';
    ui.statusEl.hidden = false;
    ui.statusEl.className = `drive-status drive-status-${cls}`;
    ui.statusEl.textContent = `Drive: ${link.name} · ${labelMap[link.status]}`;
    ui.statusEl.title =
      link.status === 'signin' || link.status === 'error' || link.status === 'dirty' || link.status === 'readonly'
        ? 'Click to save to Google Drive'
        : `Linked to Google Drive file “${link.name}”`;
    ui.statusDot.hidden = false;
    ui.statusDot.className = `drive-dot drive-dot-${cls}`;
  }

  function setStatus(s: DriveSyncStatus, err = ''): void {
    if (link) {
      link.status = s;
      link.error = err;
    }
    renderStatus();
  }

  function showBanner(msg: string | null, label?: string, action?: () => void | Promise<void>): void {
    if (!msg) {
      ui.banner.hidden = true;
      return;
    }
    ui.bannerMsg.textContent = msg;
    ui.bannerAction.hidden = !action;
    if (action) {
      ui.bannerAction.textContent = label ?? 'Connect Google Drive';
      ui.bannerAction.onclick = () => {
        void action();
      };
    }
    ui.bannerDismiss.hidden = !action;
    ui.bannerDismiss.onclick = () => {
      ui.banner.hidden = true;
    };
    ui.banner.hidden = false;
    if (action) ui.bannerAction.focus();
  }

  function fail(e: unknown, retry: () => Promise<void>): void {
    const message = e instanceof Error ? e.message : 'Google Drive request failed.';
    if (isAuthError(e)) {
      showBanner(message, 'Connect Google Drive', async () => {
        try {
          await connect();
          await retry();
        } catch (x) {
          fail(x, retry);
        }
      });
    } else {
      showBanner(`⚠ ${message}`, 'Retry', retry);
    }
    host.flash(`⚠ ${message}`);
    renderStatus();
  }

  function schedule(): void {
    clearTimeout(timer);
    if (dirty() && link?.canEdit) {
      timer = setTimeout(() => {
        void saveToDrive();
      }, AUTOSAVE_MS);
    }
  }

  function writeStateParam(fileId: string | null): void {
    if (typeof location === 'undefined' || typeof history === 'undefined') return;
    const params = new URLSearchParams(location.search);
    if (fileId) {
      params.set('state', JSON.stringify({ action: 'open', ids: [fileId] }));
    } else {
      if (!params.has('state')) return;
      params.delete('state');
    }
    const qs = params.toString();
    history.replaceState(history.state, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
  }

  function attach(meta: DriveFileMeta, at: number): void {
    link = {
      fileId: meta.id,
      name: meta.name,
      rev: meta.headRevisionId ?? null,
      mimeType: meta.mimeType || SKETCH_MIME,
      canEdit: meta.capabilities?.canEdit !== false,
      savedSeq: at,
      status: '',
      error: '',
    };
    writeStateParam(meta.id);
    setStatus(!link.canEdit ? 'readonly' : dirty() ? 'dirty' : 'saved');
    schedule();
  }

  function detach(): void {
    clearTimeout(timer);
    if (!link) return;
    link = null;
    writeStateParam(null);
    renderStatus();
  }

  async function openFile(id: string): Promise<void> {
    if (link?.canEdit && dirty()) await saveToDrive();
    showBanner('Opening from Google Drive…');
    let meta: DriveFileMeta;
    let parsed: ParsedDriveFile;
    try {
      const [m, text] = await Promise.all([getMeta(id), download(id)]);
      meta = m;
      parsed = parseDriveContent(text, meta);
    } catch (e) {
      fail(e, () => openFile(id));
      return;
    }
    showBanner(null);

    if (parsed.kind === 'album') {
      host.importLibraryAlbum(parsed.album);
      host.flash(`Imported album “${meta.name}” from Google Drive.`);
      renderStatus();
      return;
    }

    const source = parsed.fresh ? NEW_SKETCH_TEMPLATE : parsed.source;
    const title = stripExt(meta.name);
    detach();
    host.loadSketch(source, title);
    attach(meta, parsed.fresh ? -1 : seq);
    host.flash(`Opened “${meta.name}” from Google Drive.`);
  }

  async function openFromDrive(opts?: { readonly albumsOnly?: boolean }): Promise<void> {
    try {
      const id = await pickFile(
        opts?.albumsOnly
          ? {
              title: 'Open a Tartlet album JSON',
              mimeTypes: [ALBUM_MIME, 'application/json', 'application/octet-stream'],
            }
          : undefined,
      );
      renderStatus();
      if (id) await openFile(id);
    } catch (e) {
      fail(e, () => openFromDrive(opts));
    }
  }

  async function createInDrive(folderId: string | null = null, opts: { readonly fresh?: boolean } = {}): Promise<void> {
    try {
      await connect();
      renderStatus();
    } catch (e) {
      fail(e, () => createInDrive(folderId, opts));
      return;
    }
    if (link?.canEdit && dirty()) await saveToDrive();
    detach();
    if (opts.fresh) {
      host.loadSketch(NEW_SKETCH_TEMPLATE, 'Untitled');
    }
    const at = seq;
    showBanner('Creating sketch in Google Drive…');
    try {
      const base = (host.getTitle() || '').trim() || 'Untitled sketch';
      const name = base.toLowerCase().endsWith(SKETCH_EXT) ? base : `${base}${SKETCH_EXT}`;
      const meta = await createFile({
        name,
        ...(folderId ? { parents: [folderId] } : {}),
        mimeType: SKETCH_MIME,
        text: host.getSource(),
      });
      showBanner(null);
      attach(meta, at);
      host.flash(`Saved as “${meta.name}” in Google Drive.`);
    } catch (e) {
      fail(e, () => createInDrive(folderId, opts));
    }
  }

  async function doSave(D: DriveLinkState, manual: boolean): Promise<void> {
    setStatus('saving');
    try {
      const meta = await getMeta(D.fileId);
      if (link !== D) return;
      if (meta.capabilities?.canEdit === false) {
        D.canEdit = false;
        setStatus('readonly');
        if (manual) host.flash(`“${meta.name}” is read-only in Google Drive.`);
        return;
      }
      if (D.rev && meta.headRevisionId && meta.headRevisionId !== D.rev) {
        if (
          !confirm(
            `“${meta.name}” was changed in Google Drive since you opened it.\n\nOK: overwrite it with your version.\nCancel: load the Drive version instead.`,
          )
        ) {
          D.savedSeq = seq;
          await openFile(D.fileId);
          return;
        }
      }
      const at = seq;
      const mimeType = D.mimeType || SKETCH_MIME;
      const res = await updateFile(D.fileId, host.getSource(), mimeType);
      if (link !== D) return;
      D.rev = res.headRevisionId ?? D.rev;
      D.name = res.name || D.name;
      D.savedSeq = at;
      setStatus(dirty() ? 'dirty' : 'saved');
      if (manual) host.flash('Saved to Google Drive.');
      schedule();
    } catch (e) {
      if (link !== D) return;
      const message = e instanceof Error ? e.message : 'Save failed';
      setStatus(isAuthError(e) ? 'signin' : 'error', message);
      if (manual) host.flash(`⚠ ${message}`);
    }
  }

  async function saveToDrive(opts: { readonly manual?: boolean } = {}): Promise<void> {
    const manual = !!opts.manual;
    const D = link;
    if (!D) {
      if (manual) await createInDrive(null);
      return;
    }
    if (!D.canEdit) {
      if (manual && confirm(`You can't edit “${D.name}”. Save a copy to your Drive?`)) {
        await createInDrive(null);
      }
      return;
    }
    if (saving) {
      await saving;
      if (dirty() || manual) await saveToDrive({ manual });
      return;
    }
    if (!manual && !dirty()) return;
    clearTimeout(timer);
    if (!hasToken()) {
      if (!manual) {
        setStatus('signin');
        return;
      }
      try {
        await connect();
        renderStatus();
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Sign-in failed';
        host.flash(`⚠ ${message}`);
        setStatus('signin', message);
        return;
      }
    }
    saving = doSave(D, manual).finally(() => {
      saving = null;
    });
    await saving;
  }

  async function saveAlbumToDrive(): Promise<void> {
    const exported = host.exportLibraryAlbum();
    if (!exported) {
      host.flash('Your library is empty — save at least one sketch first.');
      return;
    }
    try {
      await connect();
      renderStatus();
    } catch (e) {
      fail(e, saveAlbumToDrive);
      return;
    }
    showBanner('Saving library album to Google Drive…');
    try {
      const stem = slugify(exported.name) || 'tartlet-album';
      const name = stem.endsWith(ALBUM_EXT) ? stem : `${stem}${ALBUM_EXT}`;
      const meta = await createFile({
        name,
        mimeType: ALBUM_MIME,
        text: exported.json,
      });
      showBanner(null);
      host.flash(`Saved album “${meta.name}” to Google Drive.`);
    } catch (e) {
      fail(e, saveAlbumToDrive);
    }
  }

  function signOutDrive(): void {
    clearTimeout(timer);
    signOut();
    if (link) setStatus('signin');
    else renderStatus();
    host.flash('Signed out of Google Drive.');
  }

  async function handleState(st: DriveLaunchState): Promise<void> {
    try {
      await connect(st.userId);
      renderStatus();
    } catch (e) {
      fail(e, () => handleState(st));
      return;
    }
    if (st.action === 'create') {
      await createInDrive(st.folderId ?? null, { fresh: true });
      return;
    }
    const id = st.ids?.[0] ?? st.exportIds?.[0];
    if (id) {
      await openFile(id);
      return;
    }
    showBanner(null);
  }

  if (available) {
    ui.menuEl.hidden = false;
    void loadGis().catch(() => {
      // preload is best-effort
    });
    void preloadPicker();
    renderStatus();

    ui.statusEl.addEventListener('click', () => {
      if (
        link &&
        (link.status === 'dirty' || link.status === 'signin' || link.status === 'error' || link.status === 'readonly')
      ) {
        void saveToDrive({ manual: true });
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && dirty() && hasToken()) void saveToDrive();
    });
    window.addEventListener('beforeunload', (e) => {
      if (dirty() && link?.canEdit) {
        e.preventDefault();
      }
    });

    const st = parseState();
    if (st) {
      showBanner(
        st.action === 'create'
          ? 'Google Drive asked Tartlet to create a new sketch. Connect to continue.'
          : 'Google Drive asked Tartlet to open a file. Connect to load it (browsers need a click before the Google sign-in window).',
        'Connect Google Drive',
        () => handleState(st),
      );
    }
  } else {
    ui.menuEl.hidden = true;
    ui.statusEl.hidden = true;
    ui.banner.hidden = true;
  }

  return {
    available,
    active: () => !!link,
    markDirty() {
      seq++;
      if (!link) return;
      if (link.canEdit && link.status !== 'saving') setStatus('dirty');
      schedule();
    },
    detach,
    openFromDrive,
    saveToDrive,
    createInDrive,
    saveAlbumToDrive,
    signOutDrive,
  };
}
