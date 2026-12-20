// Zero-dependency Markdown-to-HTML generator for Tartlet's root documentation pages
// (onboarding.md -> onboarding.html, language.md -> language.html, etc.).
// Produces semantic, accessible static HTML readable by both humans and AI agents,
// with <link rel="alternate" type="text/markdown"> and a direct "Raw .md" link.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface DocSpec {
  readonly slug: string;
  readonly sourceFile: string;
  readonly title: string;
  readonly description: string;
  readonly navLabel: string;
}

export const DOCS: readonly DocSpec[] = [
  {
    slug: 'onboarding',
    sourceFile: 'onboarding.md',
    title: 'Tartlet — Onboarding Reference',
    description:
      'Quick start, standalone Node.js CLI, zero-install browser runtime (<tartlet-player>), composition repair loop, and album sharing for Tartlet.',
    navLabel: 'Agent Onboarding',
  },
  {
    slug: 'cli',
    sourceFile: 'cli.md',
    title: 'Tartlet — Node.js CLI Reference',
    description:
      'Standalone zero-dependency Node.js CLI (tartlet.mjs) reference: parse, validate, check, offline WAV/MP3 render, sanity, events, IR, share links, and sample banks.',
    navLabel: 'Node.js CLI',
  },
  {
    slug: 'model',
    sourceFile: 'model.md',
    title: 'Tartlet — Synthesis, Timing & Determinism Model',
    description:
      'Conceptual model of Tartlet: exact rational musical time, pure pattern queries, hierarchical seed determinism, budgets, DSP, and acoustic rendering.',
    navLabel: 'Model & DSP',
  },
  {
    slug: 'format',
    sourceFile: 'format.md',
    title: 'Tartlet — Data & File Format Specification',
    description:
      'Specification of Tartlet composition syntax, mini-notation, Music IR JSON, album catalogs, and WAV sample bank manifests.',
    navLabel: 'File Format',
  },
  {
    slug: 'language',
    sourceFile: 'language.md',
    title: 'Tartlet — Language Reference',
    description:
      'Complete reference for the Tartlet Strudel-family music language: mini-notation, constructors, controls, transforms, long-form composition, and limits.',
    navLabel: 'Language Reference',
  },
  {
    slug: 'embedding',
    sourceFile: 'embedding.md',
    title: 'Tartlet — Embedding Guide',
    description:
      'Guide to embedding <tartlet-player>, loading samples, worker evaluation, headless usage, theming, and Content Security Policy.',
    navLabel: 'Embedding Guide',
  },
  {
    slug: 'diagnostics',
    sourceFile: 'diagnostics.md',
    title: 'Tartlet — Diagnostics & Recovery',
    description:
      'Complete catalogue of Tartlet checker, runtime, and host diagnostic codes, muting rules, and model repair payloads.',
    navLabel: 'Diagnostics',
  },
  {
    slug: 'samples',
    sourceFile: 'samples.md',
    title: 'Tartlet — Samples & Banks',
    description:
      'Guide to declaring, importing, verifying, and hosting WAV sample banks and manifests for Tartlet compositions.',
    navLabel: 'Samples & Banks',
  },
];

const DOC_SLUGS = new Set(DOCS.map((d) => d.slug));
const DOCS_DIR = fileURLToPath(new URL('../docs/', import.meta.url));

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function slugify(s: string): string {
  const out = s
    .toLowerCase()
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return out || 'section';
}

const REPO_BLOB_BASE = 'https://github.com/SimiaCryptus/tartlet/blob/main';

function rewriteDocHref(href: string): string {
  const m = /^(?:\.\/)?([a-z0-9_-]+)\.md(#.*)?$/i.exec(href);
  if (m?.[1]) {
    if (DOC_SLUGS.has(m[1])) {
      return `./${m[1]}.html${m[2] ?? ''}`;
    }
    return `${REPO_BLOB_BASE}/docs/${m[1]}.md${m[2] ?? ''}`;
  }
  const ex = /^(?:\.\.\/|\.\/)?(examples\/[^#?]+)(#.*)?$/i.exec(href);
  if (ex?.[1]) {
    return `${REPO_BLOB_BASE}/${ex[1]}${ex[2] ?? ''}`;
  }
  return href;
}

function renderInline(text: string): string {
  const codeSpans: string[] = [];
  let s = text.replace(/`([^`]+)`/g, (_match, code: string) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${escHtml(code)}</code>`);
    return `\u0000CODE${String(idx)}\u0000`;
  });

  s = escHtml(s);

  // Links: [label](href)
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, href: string) => {
    const cleanHref = rewriteDocHref(href.replace(/&amp;/g, '&'));
    return `<a href="${escHtml(cleanHref)}">${label}</a>`;
  });

  // Bold & italic
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_\w])_([^_]+)_(?=$|[^_\w])/g, '$1<em>$2</em>');

  // Restore code spans
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_match, idx: string) => codeSpans[Number(idx)] ?? '');
  return s;
}

interface TocEntry {
  readonly id: string;
  readonly html: string;
}

function parseMarkdown(md: string): { html: string; toc: TocEntry[] } {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  const toc: TocEntry[] = [];
  const usedIds = new Map<string, number>();
  let i = 0;

  const uniqueId = (raw: string): string => {
    const base = slugify(raw);
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${String(count)}`;
  };

  const isTableSep = (line: string): boolean => /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(line);
  const splitRow = (line: string): string[] =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());

  while (i < lines.length) {
    const line = lines[i] ?? '';

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = /^```([A-Za-z0-9_-]*)\s*$/.exec(line);
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? '';
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i] ?? '')) {
        buf.push(lines[i] ?? '');
        i++;
      }
      if (i < lines.length) i++;
      const cls = lang ? ` class="language-${escHtml(lang)}"` : '';
      out.push(`<pre><code${cls}>${escHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      out.push('<hr />');
      i++;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      const level = (headingMatch[1] ?? '#').length;
      const rawText = headingMatch[2] ?? '';
      const id = uniqueId(rawText);
      const rendered = renderInline(rawText);
      out.push(`<h${String(level)} id="${id}">${rendered}</h${String(level)}>`);
      if (level === 2) toc.push({ id, html: rendered });
      i++;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? '')) {
        buf.push((lines[i] ?? '').replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push(`<blockquote><p>${renderInline(buf.join(' '))}</p></blockquote>`);
      continue;
    }

    // Table
    const nextLine = lines[i + 1] ?? '';
    if (line.includes('|') && i + 1 < lines.length && isTableSep(nextLine)) {
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim()) {
        rows.push(splitRow(lines[i] ?? ''));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${headers.map((_, idx) => `<td>${renderInline(r[idx] ?? '')}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? '')) {
        const parts = [(lines[i] ?? '').replace(/^\s*[-*]\s+/, '')];
        i++;
        while (
          i < lines.length &&
          (lines[i] ?? '').trim() !== '' &&
          !/^\s*[-*]\s+/.test(lines[i] ?? '') &&
          !/^\s*\d+\.\s+/.test(lines[i] ?? '') &&
          !/^(#{1,6})\s+/.test(lines[i] ?? '') &&
          !/^```/.test(lines[i] ?? '')
        ) {
          parts.push((lines[i] ?? '').trim());
          i++;
        }
        items.push(`<li>${renderInline(parts.join(' '))}</li>`);
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) {
        const parts = [(lines[i] ?? '').replace(/^\s*\d+\.\s+/, '')];
        i++;
        while (
          i < lines.length &&
          (lines[i] ?? '').trim() !== '' &&
          !/^\s*\d+\.\s+/.test(lines[i] ?? '') &&
          !/^\s*[-*]\s+/.test(lines[i] ?? '') &&
          !/^(#{1,6})\s+/.test(lines[i] ?? '') &&
          !/^```/.test(lines[i] ?? '')
        ) {
          parts.push((lines[i] ?? '').trim());
          i++;
        }
        items.push(`<li>${renderInline(parts.join(' '))}</li>`);
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph
    const para: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? '').trim() !== '' &&
      !/^(#{1,6})\s+/.test(lines[i] ?? '') &&
      !/^```/.test(lines[i] ?? '') &&
      !/^\s*([-*_])\1{2,}\s*$/.test(lines[i] ?? '') &&
      !/^\s*>\s?/.test(lines[i] ?? '') &&
      !/^\s*[-*]\s+/.test(lines[i] ?? '') &&
      !/^\s*\d+\.\s+/.test(lines[i] ?? '') &&
      !((lines[i] ?? '').includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1] ?? ''))
    ) {
      para.push((lines[i] ?? '').trim());
      i++;
    }
    if (para.length > 0) {
      out.push(`<p>${renderInline(para.join(' '))}</p>`);
    } else {
      i++;
    }
  }

  return { html: out.join('\n'), toc };
}

export function renderDocHtml(doc: DocSpec, md: string): string {
  const { html, toc } = parseMarkdown(md);
  const navLinks = DOCS.map((d) => {
    const active = d.slug === doc.slug ? ' class="active" aria-current="page"' : '';
    return `<a${active} href="./${d.slug}.html">${escHtml(d.navLabel)}</a>`;
  }).join('\n          ');

  const tocHtml =
    toc.length > 0
      ? `<nav class="toc" aria-label="On this page"><h2>Contents</h2><ul>${toc
          .map((t) => `<li><a href="#${t.id}">${t.html}</a></li>`)
          .join('')}</ul></nav>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(doc.title)}</title>
  <meta name="description" content="${escHtml(doc.description)}" />
  <link rel="canonical" href="https://tartlet.cognotik.com/${doc.slug}.html" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Tartlet" />
  <meta property="og:title" content="${escHtml(doc.title)}" />
  <meta property="og:description" content="${escHtml(doc.description)}" />
  <meta property="og:url" content="https://tartlet.cognotik.com/${doc.slug}.html" />
  <meta property="og:image" content="https://tools.cognotik.com/companion/tartlet/og-image.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escHtml(doc.title)}" />
  <meta name="twitter:description" content="${escHtml(doc.description)}" />
  <meta name="twitter:image" content="https://tools.cognotik.com/companion/tartlet/og-image.png" />
  <meta name="color-scheme" content="light dark" />
  <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
  <link rel="icon" type="image/png" sizes="32x32" href="./favicon-32.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png" />
  <link rel="alternate" type="text/markdown" href="./${doc.slug}.md" />
  <style>
    :root {
      --canvas: #fff8f3;
      --surface: #f7efe8;
      --surface-2: #ffffff;
      --border: #dfd1c6;
      --text: #22181c;
      --muted: #6c5b62;
      --brand: #e8485f;
      --brand-2: #f59c5b;
      --link: #c9334b;
      --code-bg: #1e161d;
      --code-fg: #f3eaf0;
      --inline-code-bg: #f1e6de;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --canvas: #120d16;
        --surface: #1b1420;
        --surface-2: #241b2b;
        --border: #3d3145;
        --text: #f4edf2;
        --muted: #b0a0ad;
        --brand: #f2556b;
        --brand-2: #f9a26c;
        --link: #ff7e8e;
        --code-bg: #0e0912;
        --code-fg: #f0e6ed;
        --inline-code-bg: #261d2d;
      }
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--canvas);
      color: var(--text);
      font: 15px/1.65 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    }
    a { color: var(--link); text-decoration: none; }
    a:hover { text-decoration: underline; }
    header {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 10px 20px;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
      font-size: 15px;
      color: var(--text);
      text-decoration: none;
    }
    .brand:hover { text-decoration: none; }
    .logo {
      display: inline-grid;
      place-items: center;
      width: 26px;
      height: 26px;
      border-radius: 7px;
      background: linear-gradient(135deg, #8b5cf6, var(--brand), var(--brand-2));
      color: #fff;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: -0.04em;
    }
    .nav-group {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-left: auto;
      font-size: 13px;
    }
    .docs-menu { position: relative; }
    .docs-menu summary {
      list-style: none;
      cursor: pointer;
      padding: 4px 10px;
      border: 1px solid var(--border);
      border-radius: 7px;
      background: var(--surface-2);
      color: var(--text);
      font: 500 13px/1.4 inherit;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .docs-menu summary::-webkit-details-marker { display: none; }
    .docs-menu summary::after { content: '▾'; font-size: 11px; color: var(--muted); }
    .docs-menu summary:hover, .docs-menu[open] summary { border-color: var(--brand); color: var(--link); }
    .docs-dropdown {
      position: absolute;
      right: 0;
      top: calc(100% + 6px);
      min-width: 210px;
      padding: 6px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 9px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
      display: flex;
      flex-direction: column;
      gap: 2px;
      z-index: 50;
    }
    .docs-dropdown a {
      display: block;
      padding: 6px 10px;
      border-radius: 6px;
      color: var(--text);
      font-size: 13px;
      white-space: nowrap;
    }
    .docs-dropdown a:hover { background: var(--surface); color: var(--link); text-decoration: none; }
    .docs-dropdown a.active {
      background: color-mix(in srgb, var(--brand) 16%, transparent);
      color: var(--link);
      font-weight: 600;
    }
    .raw-md {
      padding: 4px 10px;
      border: 1px solid var(--border);
      border-radius: 7px;
      background: var(--surface-2);
      color: var(--text);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
    }
    .raw-md:hover { border-color: var(--brand); color: var(--link); text-decoration: none; }
    .layout {
      max-width: 1120px;
      margin: 0 auto;
      padding: 32px 24px 72px;
      display: grid;
      grid-template-columns: 230px minmax(0, 1fr);
      gap: 40px;
      align-items: start;
    }
    @media (max-width: 860px) {
      .layout { grid-template-columns: 1fr; gap: 24px; padding: 20px 16px 48px; }
      .toc { position: static !important; }
    }
    .toc {
      position: sticky;
      top: 66px;
      padding: 14px 16px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      font-size: 13px;
      max-height: calc(100vh - 88px);
      overflow-y: auto;
    }
    .toc h2 {
      margin: 0 0 8px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
    }
    .toc ul { list-style: none; margin: 0; padding: 0; }
    .toc li { margin: 5px 0; }
    .toc a { color: var(--muted); }
    .toc a:hover { color: var(--link); }
    article { min-width: 0; }
    article h1 { font-size: 28px; margin: 0 0 12px; line-height: 1.25; }
    article h2 {
      font-size: 20px;
      margin: 36px 0 12px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border);
      scroll-margin-top: 68px;
    }
    article h3 { font-size: 16px; margin: 24px 0 8px; scroll-margin-top: 68px; }
    article p { margin: 0 0 14px; }
    article ul, article ol { margin: 0 0 16px; padding-left: 24px; }
    article li { margin: 5px 0; }
    article hr { border: 0; border-top: 1px solid var(--border); margin: 28px 0; }
    blockquote {
      margin: 0 0 16px;
      padding: 10px 14px;
      border-left: 3px solid var(--brand);
      background: var(--surface);
      border-radius: 0 8px 8px 0;
      color: var(--muted);
    }
    blockquote p { margin: 0; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.88em;
      background: var(--inline-code-bg);
      padding: 2px 5px;
      border-radius: 4px;
      border: 1px solid var(--border);
    }
    pre {
      margin: 0 0 18px;
      padding: 14px 16px;
      background: var(--code-bg);
      color: var(--code-fg);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow-x: auto;
      line-height: 1.5;
    }
    pre code {
      background: none;
      border: 0;
      padding: 0;
      font-size: 13px;
      color: inherit;
    }
    .table-wrap { overflow-x: auto; margin: 0 0 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    th, td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    th {
      background: var(--surface);
      font-weight: 600;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <header>
    <a class="brand" href="./">
      <span class="logo" aria-hidden="true">TT</span>
      <span>Tartlet</span>
    </a>
    <div class="nav-group">
      <a href="./">Playground</a>
      <details class="docs-menu">
        <summary>Docs</summary>
        <nav class="docs-dropdown" aria-label="Documentation">
          ${navLinks}
        </nav>
      </details>
      <a class="raw-md" href="./tartlet.mjs" download="tartlet.mjs" title="Download standalone zero-dependency Node.js CLI (tartlet.mjs)">⬇ CLI (.mjs)</a>
      <a class="raw-md" href="./${doc.slug}.md" title="Raw Markdown source (ideal for AI agents)">Raw .md</a>
    </div>
  </header>
  <main class="layout">
    ${tocHtml}
    <article>
${html}
    </article>
  </main>
</body>
</html>
`;
}

export interface RenderedDocAsset {
  readonly fileName: string;
  readonly contentType: string;
  readonly source: string;
}

export function readDocMarkdown(doc: DocSpec): string {
  return readFileSync(`${DOCS_DIR}${doc.sourceFile}`, 'utf8');
}

export function getDocAsset(fileName: string): RenderedDocAsset | undefined {
  for (const doc of DOCS) {
    if (fileName === `${doc.slug}.md`) {
      return { fileName, contentType: 'text/markdown; charset=utf-8', source: readDocMarkdown(doc) };
    }
    if (fileName === `${doc.slug}.html`) {
      return {
        fileName,
        contentType: 'text/html; charset=utf-8',
        source: renderDocHtml(doc, readDocMarkdown(doc)),
      };
    }
  }
  return undefined;
}

export function getAllDocAssets(): RenderedDocAsset[] {
  const assets: RenderedDocAsset[] = [];
  for (const doc of DOCS) {
    const md = readDocMarkdown(doc);
    assets.push({ fileName: `${doc.slug}.md`, contentType: 'text/markdown; charset=utf-8', source: md });
    assets.push({
      fileName: `${doc.slug}.html`,
      contentType: 'text/html; charset=utf-8',
      source: renderDocHtml(doc, md),
    });
  }
  return assets;
}
