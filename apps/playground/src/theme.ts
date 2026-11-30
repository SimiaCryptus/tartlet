// Runtime theme manager built on top of the ThemeCAD-generated manifest (src/themes.js).
// Adding a new theme block to theme.themecad.js and running `pnpm run theme:solve`
// automatically exposes it in the top-bar Theme menu.
import {
  themes as GENERATED_THEMES,
  defaultTheme,
  getTheme as getThemeMeta,
  applyTheme as applyManifestTheme,
  type ThemeDescriptor,
} from './themes.js';

const STORAGE_KEY = 'tartlet.theme.v1';

export type ThemeId = string;

type ThemeListener = (resolved: ThemeDescriptor | null) => void;
const listeners = new Set<ThemeListener>();

function normalizeKey(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function findTheme(id: string | null | undefined): ThemeDescriptor | null {
  if (!id) return null;
  const q = normalizeKey(id);
  if (!q || q === 'auto' || q === 'system') return null;
  return GENERATED_THEMES.find((t) => normalizeKey(t.id) === q || normalizeKey(t.label) === q) ?? null;
}

export function getSavedTheme(): ThemeId {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const match = findTheme(stored);
      if (match) return match.id;
    }
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return 'auto';
}

export function resolveEffectiveTheme(id: ThemeId = getSavedTheme()): ThemeDescriptor | null {
  if (id !== 'auto') {
    const explicit = findTheme(id);
    if (explicit) return explicit;
  }
  const prefersDark = typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  if (prefersDark) {
    return (
      getThemeMeta('dark') ?? GENERATED_THEMES.find((t) => t.colorScheme === 'dark') ?? GENERATED_THEMES[0] ?? null
    );
  }
  return getThemeMeta(defaultTheme) ?? GENERATED_THEMES[0] ?? null;
}

function updateMetaThemeColor(meta: ThemeDescriptor | null): void {
  if (typeof document === 'undefined' || !meta?.swatches.canvas) return;
  const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  for (const tag of tags) {
    if (!tag.media) {
      tag.content = meta.swatches.canvas;
    }
  }
}

function notify(resolved: ThemeDescriptor | null): void {
  for (const fn of listeners) fn(resolved);
}

export function onThemeChange(fn: ThemeListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function applyTheme(id: ThemeId = getSavedTheme()): ThemeId {
  const match = findTheme(id);
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  if (root) {
    if (!match) {
      applyManifestTheme('system', root);
      delete root.dataset.colorScheme;
    } else {
      applyManifestTheme(match.id, root);
      root.dataset.colorScheme = match.colorScheme;
    }
  }
  const resolved = match ?? resolveEffectiveTheme('auto');
  updateMetaThemeColor(resolved);
  notify(resolved);
  return match ? match.id : 'auto';
}

export function setTheme(id: ThemeId): ThemeId {
  const valid = applyTheme(id);
  try {
    if (valid === 'auto') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, valid);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return valid;
}

let mediaInitialized = false;

export function initTheme(): ThemeId {
  const active = applyTheme();
  if (!mediaInitialized && typeof window !== 'undefined') {
    mediaInitialized = true;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    mql.addEventListener('change', () => {
      if (getSavedTheme() === 'auto') {
        const resolved = resolveEffectiveTheme('auto');
        updateMetaThemeColor(resolved);
        notify(resolved);
      }
    });
  }
  return active;
}

/** Wires a top-bar button to a dropdown theme picker built dynamically from themes.js. */
export function initThemeMenu(button: HTMLButtonElement): void {
  const menu = document.createElement('div');
  menu.className = 'panel-menu theme-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Color theme');
  menu.hidden = true;
  document.body.append(menu);

  let open = false;

  function close(): void {
    if (!open) return;
    open = false;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  }

  function addItem(label: string, id: ThemeId, activeId: ThemeId, swatches?: readonly string[]): void {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(id === activeId));

    const text = document.createElement('span');
    text.textContent = label;
    item.append(text);

    if (swatches && swatches.length > 0) {
      const strip = document.createElement('span');
      strip.className = 'theme-swatches';
      strip.setAttribute('aria-hidden', 'true');
      for (const hex of swatches) {
        const dot = document.createElement('span');
        dot.className = 'theme-swatch';
        dot.style.background = hex;
        strip.append(dot);
      }
      item.append(strip);
    }

    item.addEventListener('click', () => {
      setTheme(id);
      close();
    });
    menu.append(item);
  }

  function render(): void {
    menu.replaceChildren();
    const activeId = getSavedTheme();
    addItem('System (auto)', 'auto', activeId);
    menu.append(document.createElement('hr'));
    for (const t of GENERATED_THEMES) {
      const dots = [t.swatches.canvas, t.swatches.brand, t.swatches.text].filter(
        (c): c is string => typeof c === 'string' && c.length > 0,
      );
      addItem(t.label, t.id, activeId, dots);
    }
  }

  function position(): void {
    const rect = button.getBoundingClientRect();
    const mw = menu.offsetWidth || 210;
    const mh = menu.offsetHeight || 240;
    const left = Math.max(8, Math.min(rect.right - mw, window.innerWidth - mw - 8));
    const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - mh - 8));
    menu.style.left = `${String(Math.round(left))}px`;
    menu.style.top = `${String(Math.round(top))}px`;
  }

  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (open) {
      close();
      return;
    }
    render();
    menu.hidden = false;
    open = true;
    button.setAttribute('aria-expanded', 'true');
    position();
    menu.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  });

  document.addEventListener('pointerdown', (e) => {
    if (!open) return;
    if (e.target instanceof Node && (menu.contains(e.target) || button.contains(e.target))) return;
    close();
  });

  document.addEventListener('keydown', (e) => {
    if (open && e.key === 'Escape') {
      e.preventDefault();
      close();
      button.focus();
    }
  });

  window.addEventListener('resize', () => {
    if (open) position();
  });
}
