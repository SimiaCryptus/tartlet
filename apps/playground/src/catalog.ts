// Bundled album catalog: discovers albums through albums/manifest.json and shows them in the
// Albums window with album, category, search and tag filters. Extra albums can be mounted from
// any URL (the playground passes the ?album= parameters), which makes them shareable as links.
import { parseAlbumMetadata, slugify, type ParsedAlbum } from './album-schema';
import { hasRating, starText, type Rating } from './ratings';

export interface CatalogSketch {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly tags: readonly string[];
  readonly author: string;
  source: string;
  readonly file?: string;
  readonly fileUrl?: string;
  readonly seed?: string;
  /** Rating and comment stored in the album file (the user's own ratings take precedence). */
  readonly rating?: number;
  readonly comment?: string;
  readonly album: CatalogAlbum;
}

export interface CatalogAlbum {
  readonly id: string;
  name: string;
  description: string;
  author: string;
  license: string;
  category: string;
  tags: readonly string[];
  readonly sketches: CatalogSketch[];
  /** Absolute URL of the album file; mounting this URL elsewhere shares the album. */
  readonly url: string;
  /** True when the album was mounted from a link rather than listed in the manifest. */
  readonly mounted: boolean;
  /** True once the album's JSON metadata has been fetched. */
  loaded: boolean;
}

export interface Catalog {
  readonly albums: readonly CatalogAlbum[];
  readonly sketches: readonly CatalogSketch[];
  byId(id: string): CatalogSketch | undefined;
  bySource(source: string): CatalogSketch | undefined;
  ensureAlbum(id: string): Promise<boolean>;
  ensureAllAlbums(): Promise<boolean>;
  registerSource(sketch: CatalogSketch): void;
}

const inflightSketches = new WeakMap<CatalogSketch, Promise<string>>();

/** Lazily fetches a sketch's external `.tartlet` source file once and caches it on `sketch.source`. */
export async function ensureSketchSource(sketch: CatalogSketch): Promise<string> {
  if (sketch.source) return sketch.source;
  if (!sketch.fileUrl) return '';
  let pending = inflightSketches.get(sketch);
  if (!pending) {
    pending = fetchText(sketch.fileUrl)
      .then((text) => {
        sketch.source = text;
        return text;
      })
      .finally(() => {
        inflightSketches.delete(sketch);
      });
    inflightSketches.set(sketch, pending);
  }
  return pending;
}

function makeCatalog(albums: CatalogAlbum[], loadAlbumJson?: (album: CatalogAlbum) => Promise<boolean>): Catalog {
  const ids = new Map<string, CatalogSketch>();
  const sources = new Map<string, CatalogSketch>();
  const sketches: CatalogSketch[] = [];
  const indexSketch = (s: CatalogSketch): void => {
    if (!ids.has(s.id)) {
      ids.set(s.id, s);
      sketches.push(s);
    }
    if (s.source && !sources.has(s.source)) sources.set(s.source, s);
  };
  for (const a of albums) for (const s of a.sketches) indexSketch(s);

  const albumLoads = new Map<string, Promise<boolean>>();
  const ensureAlbum = async (id: string): Promise<boolean> => {
    const album = albums.find((a) => a.id === id);
    if (!album || album.loaded || !loadAlbumJson) return false;
    let p = albumLoads.get(id);
    if (!p) {
      p = loadAlbumJson(album)
        .then((ok) => {
          if (ok) {
            for (const s of album.sketches) indexSketch(s);
          }
          return ok;
        })
        .finally(() => {
          albumLoads.delete(id);
        });
      albumLoads.set(id, p);
    }
    return p;
  };

  return {
    albums,
    sketches,
    byId: (id) => ids.get(id),
    bySource: (source) => (source ? sources.get(source) : undefined),
    ensureAlbum,
    async ensureAllAlbums(): Promise<boolean> {
      const pending = albums.filter((a) => !a.loaded);
      if (pending.length === 0) return false;
      const results = await Promise.all(pending.map((a) => ensureAlbum(a.id)));
      return results.some(Boolean);
    },
    registerSource(sketch: CatalogSketch) {
      if (sketch.source && !sources.has(sketch.source)) sources.set(sketch.source, sketch);
    },
  };
}

export const EMPTY_CATALOG: Catalog = makeCatalog([]);

// ---- loading

interface ManifestEntry {
  readonly id?: string;
  readonly file: string;
}

interface AlbumSource extends ManifestEntry {
  readonly url: string;
  readonly mounted: boolean;
}

function obj(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Turns a user-supplied album link into an absolute http(s) URL, or null if it is not one.
 * GitHub file pages (github.com/user/repo/blob/branch/path) are rewritten to the raw file.
 */
export function resolveAlbumUrl(raw: string, base: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  let u: URL;
  try {
    u = new URL(text, base);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const gh = /^\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(u.pathname);
  if (u.hostname === 'github.com' && gh) {
    return `https://raw.githubusercontent.com/${gh[1] ?? ''}/${gh[2] ?? ''}/${gh[3] ?? ''}`;
  }
  u.hash = '';
  return u.href;
}

/** Accepts { albums: [...] } or a bare array; entries are file names or { id?, file }. */
function readManifest(data: unknown): ManifestEntry[] {
  const list: unknown = Array.isArray(data) ? data : obj(data).albums;
  if (!Array.isArray(list)) throw new Error('it lists no albums');
  const out: ManifestEntry[] = [];
  for (const v of list as unknown[]) {
    if (typeof v === 'string') {
      out.push({ file: v });
      continue;
    }
    const r = obj(v);
    const file = typeof r.file === 'string' ? r.file : typeof r.url === 'string' ? r.url : undefined;
    if (file) out.push({ file, ...(typeof r.id === 'string' ? { id: r.id } : {}) });
  }
  return out;
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
  return (await res.json()) as unknown;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
  return await res.text();
}

function unique(base: string, used: Set<string>): string {
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${String(n)}`;
  used.add(id);
  return id;
}

function titleFromId(id: string): string {
  return id
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function populateAlbum(album: CatalogAlbum, parsed: ParsedAlbum, sketchIds: Set<string>): void {
  const m = parsed.meta;
  if (parsed.name) album.name = parsed.name;
  album.description = m.description ?? '';
  album.author = m.author ?? '';
  album.license = m.license ?? '';
  album.category = m.category ?? '';
  album.tags = m.tags ?? [];
  album.sketches.length = 0;
  for (const s of parsed.sketches) {
    const base = s.id ?? `${album.id}-${slugify(s.name) || 'sketch'}`;
    const fileUrl = s.file ? new URL(s.file, album.url).href : undefined;
    album.sketches.push({
      id: unique(base, sketchIds),
      name: s.name,
      description: s.description ?? '',
      category: s.category ?? album.category,
      tags: s.tags ?? [],
      author: s.author ?? album.author,
      source: s.source,
      ...(s.file ? { file: s.file } : {}),
      ...(fileUrl ? { fileUrl } : {}),
      ...(s.seed ? { seed: s.seed } : {}),
      ...(s.rating ? { rating: s.rating } : {}),
      ...(s.comment ? { comment: s.comment } : {}),
      album,
    });
  }
  album.loaded = true;
}

function buildAlbum(
  src: AlbumSource,
  parsed: ParsedAlbum,
  albumIds: Set<string>,
  sketchIds: Set<string>,
): CatalogAlbum {
  const m = parsed.meta;
  const fallback = src.file
    .replace(/[?#].*$/, '')
    .replace(/^.*\//, '')
    .replace(/\.json$/i, '');
  const id = unique(slugify(src.id ?? m.id ?? (parsed.name || fallback)) || 'album', albumIds);
  const album: CatalogAlbum = {
    id,
    name: parsed.name || fallback || id,
    description: '',
    author: '',
    license: '',
    category: '',
    tags: [],
    sketches: [],
    url: src.url,
    mounted: src.mounted,
    loaded: false,
  };
  populateAlbum(album, parsed, sketchIds);
  return album;
}

function buildStubAlbum(src: AlbumSource, albumIds: Set<string>): CatalogAlbum {
  const fallback = src.file
    .replace(/[?#].*$/, '')
    .replace(/^.*\//, '')
    .replace(/\.json$/i, '');
  const id = unique(slugify(src.id ?? fallback) || 'album', albumIds);
  return {
    id,
    name: titleFromId(src.id ?? fallback) || id,
    description: '',
    author: '',
    license: '',
    category: '',
    tags: [],
    sketches: [],
    url: src.url,
    mounted: src.mounted,
    loaded: false,
  };
}

/**
 * Discovers albums through the manifest without eagerly downloading all album JSONs or `.tartlet` files.
 * Only the initial/active album (plus any explicitly mounted `?album=` URLs) is fetched on boot;
 * remaining albums and `.tartlet` track files are lazy-loaded on selection.
 */
export async function loadCatalog(
  manifestUrl: string,
  mounted: readonly string[] = [],
  fallback?: ParsedAlbum,
): Promise<{ catalog: Catalog; errors: string[] }> {
  const errors: string[] = [];
  const sources: AlbumSource[] = [];
  try {
    for (const entry of readManifest(await fetchJson(manifestUrl))) {
      sources.push({ ...entry, url: new URL(entry.file, manifestUrl).href, mounted: false });
    }
  } catch (e) {
    if (!fallback) errors.push(`Could not read the album manifest: ${message(e)}.`);
  }
  for (const url of mounted) {
    if (!sources.some((s) => s.url === url)) sources.push({ file: url, url, mounted: true });
  }

  const albumIds = new Set<string>();
  const sketchIds = new Set<string>();
  const albums: CatalogAlbum[] = sources.map((src) => buildStubAlbum(src, albumIds));

  let prefAlbum = '';
  try {
    prefAlbum = localStorage.getItem(ALBUM_PREF_KEY) ?? '';
  } catch {
    prefAlbum = '';
  }

  const loadAlbumJson = async (album: CatalogAlbum): Promise<boolean> => {
    try {
      const parsed = parseAlbumMetadata(await fetchJson(album.url));
      populateAlbum(album, parsed, sketchIds);
      return true;
    } catch (e) {
      errors.push(`Could not load ${album.mounted ? album.url : album.id}: ${message(e)}.`);
      album.loaded = true;
      return false;
    }
  };

  // Eagerly fetch only the initial album (saved preference or first manifest album) + mounted albums
  const initialTargets = new Set<CatalogAlbum>();
  for (const a of albums) if (a.mounted) initialTargets.add(a);
  const preferred = prefAlbum ? albums.find((a) => a.id === prefAlbum) : undefined;
  if (preferred) initialTargets.add(preferred);
  else if (albums[0]) initialTargets.add(albums[0]);

  const initialResults = await Promise.all([...initialTargets].map((a) => loadAlbumJson(a)));
  const listedLoaded = initialResults.some(Boolean);
  if (fallback && !listedLoaded) {
    const src: AlbumSource = { id: 'examples', file: 'examples', url: `${manifestUrl}#builtin`, mounted: false };
    albums.unshift(buildAlbum(src, fallback, albumIds, sketchIds));
  }
  return { catalog: makeCatalog(albums, loadAlbumJson), errors };
}

// ---- UI

export interface CatalogActions {
  /** Mounts the album at a user-entered link; resolves true on success. */
  mount(url: string): Promise<boolean>;
  /** Removes a mounted album. */
  unmount(album: CatalogAlbum): void;
  /** Copies or shares a link that mounts and opens the album. */
  shareAlbum(album: CatalogAlbum): void;
  /** Downloads the album as a JSON file that includes the user's ratings and comments. */
  downloadAlbum(album: CatalogAlbum): void;
  /** The user's rating and comment for a sketch source. */
  ratingOf(source: string): Rating | undefined;
}

export interface CatalogView {
  setCatalog(catalog: Catalog, errors?: readonly string[]): void;
  /** Highlights the sketch that is in the editor (undefined for none). */
  markActive(id: string | undefined): void;
  /** Shows one album in the browser. */
  selectAlbum(id: string): void;
  /** Sketches currently listed, after the album, category, tag and search filters. */
  shown(): readonly CatalogSketch[];
  /** Re-renders the list (for example after ratings change). */
  refresh(): void;
}

const MAX_CHIPS = 24;
const ALBUM_PREF_KEY = 'tartlet.catalog.album';

function count(n: number): string {
  return `${String(n)} ${n === 1 ? 'sketch' : 'sketches'}`;
}

export function initCatalog(root: HTMLElement, onPick: (s: CatalogSketch) => void, host: CatalogActions): CatalogView {
  function q<T extends HTMLElement>(sel: string, type: new () => T): T {
    const e = root.querySelector(sel);
    if (!(e instanceof type)) throw new Error(`missing ${sel}`);
    return e;
  }
  const albumSel = q('#cat-album', HTMLSelectElement);
  const categorySel = q('#cat-category', HTMLSelectElement);
  const searchInput = q('#cat-search', HTMLInputElement);
  const tagsEl = q('#cat-tags', HTMLElement);
  const infoEl = q('#cat-info', HTMLElement);
  const statusEl = q('#cat-status', HTMLElement);
  const grid = q('#presets', HTMLElement);
  const mountForm = q('#cat-mount-form', HTMLFormElement);
  const mountInput = q('#cat-mount', HTMLInputElement);
  const mountBtn = q('#cat-mount-btn', HTMLButtonElement);

  let catalog = EMPTY_CATALOG;
  let problems: readonly string[] = [];
  let activeId: string | undefined;
  let shownList: readonly CatalogSketch[] = [];
  const activeTags = new Set<string>();
  const key = (t: string): string => t.toLowerCase();

  function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function selectedAlbum(): CatalogAlbum | undefined {
    return catalog.albums.find((a) => a.id === albumSel.value);
  }

  function scope(): readonly CatalogSketch[] {
    return selectedAlbum()?.sketches ?? catalog.sketches;
  }

  function loadPref(): string {
    try {
      return localStorage.getItem(ALBUM_PREF_KEY) ?? '';
    } catch {
      return '';
    }
  }

  function savePref(v: string): void {
    try {
      localStorage.setItem(ALBUM_PREF_KEY, v);
    } catch {
      // storage unavailable
    }
  }

  function fillCategories(): void {
    const keep = categorySel.value;
    const cats = [
      ...new Set(
        scope()
          .map((s) => s.category)
          .filter(Boolean),
      ),
    ];
    categorySel.replaceChildren(new Option('All categories', ''), ...cats.map((c) => new Option(c, c)));
    categorySel.value = cats.includes(keep) ? keep : '';
    categorySel.disabled = cats.length === 0;
  }

  function haystack(s: CatalogSketch): string {
    return [s.name, s.description, s.category, s.album.name, s.author, ...s.tags].join(' ').toLowerCase();
  }

  function filtersActive(): boolean {
    return activeTags.size > 0 || searchInput.value.trim() !== '' || categorySel.value !== '';
  }

  function renderTags(pool: readonly CatalogSketch[]): void {
    const counts = new Map<string, { label: string; n: number }>();
    for (const s of pool) {
      for (const t of s.tags) {
        const c = counts.get(key(t));
        if (c) c.n++;
        else counts.set(key(t), { label: t, n: 1 });
      }
    }
    for (const k of activeTags) if (!counts.has(k)) counts.set(k, { label: k, n: 0 });
    const list = [...counts.entries()]
      .sort(
        (a, b) =>
          Number(activeTags.has(b[0])) - Number(activeTags.has(a[0])) ||
          b[1].n - a[1].n ||
          a[1].label.localeCompare(b[1].label),
      )
      .slice(0, Math.max(MAX_CHIPS, activeTags.size));
    const chips: HTMLButtonElement[] = list.map(([k, { label, n }]) => {
      const b = make('button', 'tag-chip', label);
      b.type = 'button';
      b.dataset.tag = k;
      b.setAttribute('aria-pressed', String(activeTags.has(k)));
      b.title = count(n);
      b.addEventListener('click', () => {
        if (activeTags.has(k)) activeTags.delete(k);
        else activeTags.add(k);
        render();
        tagsEl.querySelector<HTMLButtonElement>(`[data-tag="${CSS.escape(k)}"]`)?.focus();
      });
      return b;
    });
    if (filtersActive()) {
      const clear = make('button', 'tag-chip tag-clear', 'Clear filters');
      clear.type = 'button';
      clear.addEventListener('click', () => {
        activeTags.clear();
        searchInput.value = '';
        categorySel.value = '';
        render();
        searchInput.focus();
      });
      chips.push(clear);
    }
    tagsEl.replaceChildren(...chips);
    tagsEl.hidden = chips.length === 0;
  }

  function renderInfo(): void {
    const a = selectedAlbum();
    if (!a) {
      infoEl.hidden = true;
      infoEl.replaceChildren();
      return;
    }
    const parts: HTMLElement[] = [make('h3', 'catalog-info-name', a.name)];
    if (a.description) parts.push(make('p', 'catalog-info-desc', a.description));
    const meta = [
      count(a.sketches.length),
      a.category,
      a.author ? `by ${a.author}` : '',
      a.license,
      a.mounted ? 'linked album' : '',
    ].filter(Boolean);
    parts.push(make('p', 'catalog-info-meta', meta.join(' · ')));
    if (a.tags.length > 0) {
      const tags = make('span', 'preset-tags');
      for (const t of a.tags) tags.append(make('span', 'tag', t));
      parts.push(tags);
    }
    const actions = make('div', 'catalog-info-actions');
    const share = make('button', 'catalog-action', 'Copy album link');
    share.type = 'button';
    share.title = 'A link that opens the playground with this album mounted';
    share.addEventListener('click', () => {
      host.shareAlbum(a);
    });
    actions.append(share);
    const save = make('button', 'catalog-action', 'Download with my ratings');
    save.type = 'button';
    save.title = 'Save this album as a JSON file, including your star ratings and comments';
    save.addEventListener('click', () => {
      host.downloadAlbum(a);
    });
    actions.append(save);
    if (a.mounted) {
      const remove = make('button', 'catalog-action', 'Unmount');
      remove.type = 'button';
      remove.title = 'Remove this linked album from the page';
      remove.addEventListener('click', () => {
        host.unmount(a);
      });
      actions.append(remove);
    }
    parts.push(actions);
    infoEl.replaceChildren(...parts);
    infoEl.hidden = false;
  }

  function card(s: CatalogSketch, showAlbum: boolean): HTMLButtonElement {
    const b = make('button', 'preset');
    b.type = 'button';
    b.dataset.id = s.id;
    b.setAttribute('aria-pressed', String(s.id === activeId));
    b.append(make('span', 'preset-name', s.name));
    const rating = host.ratingOf(s.source);
    if (hasRating(rating)) {
      const badge = make('span', 'preset-rating', rating.stars > 0 ? starText(rating.stars) : '✎ note');
      badge.title = rating.comment || `Your rating: ${String(rating.stars)} of 5`;
      b.append(badge);
    }
    if (s.description) b.append(make('span', 'preset-blurb', s.description));
    const tags = make('span', 'preset-tags');
    if (showAlbum) tags.append(make('span', 'tag tag-album', s.album.name));
    for (const t of s.tags) tags.append(make('span', activeTags.has(key(t)) ? 'tag is-match' : 'tag', t));
    if (tags.childElementCount > 0) b.append(tags);
    if (s.author && s.author !== s.album.author) b.title = `by ${s.author}`;
    b.addEventListener('click', () => {
      onPick(s);
    });
    return b;
  }

  function render(): void {
    const cat = categorySel.value;
    const query = searchInput.value.trim().toLowerCase();
    const pool = scope().filter((s) => !cat || s.category === cat);
    const shown = pool.filter(
      (s) => [...activeTags].every((k) => s.tags.some((t) => key(t) === k)) && (!query || haystack(s).includes(query)),
    );
    shownList = shown;
    renderTags(pool);
    renderInfo();

    const showAlbum = !albumSel.value && catalog.albums.length > 1;
    const groups = new Map<string, CatalogSketch[]>();
    for (const s of shown) {
      const g = s.category || 'Other';
      const list = groups.get(g);
      if (list) list.push(s);
      else groups.set(g, [s]);
    }
    const nodes: HTMLElement[] = [];
    for (const [g, list] of groups) nodes.push(make('h3', 'preset-group', g), ...list.map((s) => card(s, showAlbum)));
    grid.replaceChildren(...nodes);

    let status = '';
    if (problems.length > 0) status = problems.join(' ');
    else if (catalog.sketches.length === 0) status = 'No albums are available.';
    else if (shown.length === 0) status = 'No sketches match these filters.';
    else if (shown.length < scope().length) status = `Showing ${String(shown.length)} of ${count(scope().length)}.`;
    statusEl.textContent = status;
    statusEl.classList.toggle('error', problems.length > 0);
  }

  function updateAlbumOptions(): void {
    const currentVal = albumSel.value;
    albumSel.replaceChildren(
      new Option('All albums', ''),
      ...catalog.albums.map((a) => {
        const suffix = a.loaded ? ` (${String(a.sketches.length)})` : '';
        return new Option(`${a.name}${a.mounted ? ' · linked' : ''}${suffix}`, a.id);
      }),
    );
    albumSel.value = catalog.albums.some((a) => a.id === currentVal) ? currentVal : '';
    albumSel.disabled = catalog.albums.length === 0;
  }

  function selectAlbum(id: string): void {
    const nextId = catalog.albums.some((a) => a.id === id) ? id : '';
    albumSel.value = nextId;
    savePref(albumSel.value);
    const target = nextId ? catalog.albums.find((a) => a.id === nextId) : undefined;
    if (target && !target.loaded) {
      statusEl.textContent = `Loading "${target.name}"…`;
      void catalog.ensureAlbum(target.id).then((changed) => {
        if (changed) updateAlbumOptions();
        fillCategories();
        render();
      });
      return;
    }
    if (!nextId && catalog.albums.some((a) => !a.loaded)) {
      statusEl.textContent = 'Loading albums…';
      void catalog.ensureAllAlbums().then((changed) => {
        if (changed) updateAlbumOptions();
        fillCategories();
        render();
      });
      return;
    }
    fillCategories();
    render();
  }

  albumSel.addEventListener('change', () => {
    selectAlbum(albumSel.value);
  });
  categorySel.addEventListener('change', render);
  searchInput.addEventListener('input', () => {
    if (!albumSel.value && searchInput.value.trim() && catalog.albums.some((a) => !a.loaded)) {
      void catalog.ensureAllAlbums().then((changed) => {
        if (changed) updateAlbumOptions();
        fillCategories();
        render();
      });
    }
    render();
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && searchInput.value) {
      e.preventDefault();
      searchInput.value = '';
      render();
    }
  });
  mountForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = mountInput.value.trim();
    if (!value) {
      mountInput.focus();
      return;
    }
    mountBtn.disabled = true;
    void host.mount(value).then((ok) => {
      mountBtn.disabled = false;
      if (ok) mountInput.value = '';
    });
  });

  return {
    setCatalog(c, errors = []) {
      catalog = c;
      problems = errors;
      const keep = albumSel.value || loadPref() || c.albums.find((a) => a.loaded)?.id || '';
      albumSel.replaceChildren(
        new Option('All albums', ''),
        ...c.albums.map((a) => {
          const suffix = a.loaded ? ` (${String(a.sketches.length)})` : '';
          return new Option(`${a.name}${a.mounted ? ' · linked' : ''}${suffix}`, a.id);
        }),
      );
      albumSel.value = c.albums.some((a) => a.id === keep) ? keep : '';
      albumSel.disabled = c.albums.length === 0;
      fillCategories();
      render();
    },
    markActive(id) {
      activeId = id;
      for (const b of grid.querySelectorAll<HTMLButtonElement>('button.preset')) {
        b.setAttribute('aria-pressed', String(b.dataset.id === id));
      }
    },
    selectAlbum,
    shown: () => shownList,
    refresh: render,
  };
}
