// CLI & AI Agent Onboarding dialog: download tartlet.mjs, copy ready-to-run commands for the
// current sketch (parse, validate, WAV/MP3 render, share), and copy an agent onboarding prompt.

export interface CliDialogHost {
  fileStem(): string;
  source(): string;
  flash(msg: string): void;
}

const DEFAULT_ORIGIN = 'https://tartlet.cognotik.com';

function resolvedBaseUrl(): string {
  if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) {
    const dir = location.pathname.replace(/[^/]*$/, '');
    return `${location.origin}${dir}`.replace(/\/+$/, '');
  }
  return DEFAULT_ORIGIN;
}

function buildCommands(stem: string): string {
  const file = `${stem}.tartlet`;
  return [
    `# Parse AST & syntax diagnostics`,
    `node tartlet.mjs parse ${file} --json`,
    ``,
    `# Validate types, diagnostics & event sanity`,
    `node tartlet.mjs validate ${file} --strict --sanity --cycles 8 --json`,
    ``,
    `# Render offline to stereo WAV (pure JS, zero external tools)`,
    `node tartlet.mjs render ${file} -o ${stem}.wav --cycles 4 --normalize --json`,
    ``,
    `# Render offline to MP3 (uses ffmpeg on PATH)`,
    `node tartlet.mjs render ${file} -o ${stem}.mp3 --seconds 15 --bitrate 192k`,
    ``,
    `# Generate a clickable Playground share URL`,
    `node tartlet.mjs share ${file}`,
  ].join('\n');
}

function buildAgentPrompt(baseUrl: string): string {
  return [
    `Use the standalone zero-dependency Tartlet Node.js CLI (Node 22+) to author, validate, and render Tartlet music compositions:`,
    ``,
    `1. Fetch the CLI once: curl -fsSL ${baseUrl}/tartlet.mjs -o .tartlet/tartlet.mjs`,
    `2. Read full CLI docs if needed: ${baseUrl}/cli.md (and onboarding: ${baseUrl}/onboarding.md)`,
    `3. Print the exact language cheatsheet: node .tartlet/tartlet.mjs prompt`,
    `4. Validate and sanity-check after edits (exit 0 = clean):`,
    `   node .tartlet/tartlet.mjs validate track.tartlet --strict --sanity --cycles 8 --json`,
    `5. Render offline audio to WAV (pure JS) or MP3 (ffmpeg):`,
    `   node .tartlet/tartlet.mjs render track.tartlet -o preview.wav --cycles 4 --normalize --json`,
    `6. Generate a clickable Playground link for auditioning:`,
    `   node .tartlet/tartlet.mjs share track.tartlet`,
  ].join('\n');
}

export function initCliDialog(dialog: HTMLDialogElement, host: CliDialogHost): () => void {
  function q<T extends HTMLElement>(sel: string, type: new () => T): T {
    const e = dialog.querySelector(sel);
    if (!(e instanceof type)) throw new Error(`missing ${sel}`);
    return e;
  }

  const installCode = q('#cli-install-cmd', HTMLElement);
  const copyInstallBtn = q('#cli-copy-install', HTMLButtonElement);
  const commandsCode = q('#cli-sketch-cmds', HTMLElement);
  const copyCommandsBtn = q('#cli-copy-cmds', HTMLButtonElement);
  const downloadSketchBtn = q('#cli-download-sketch', HTMLButtonElement);
  const agentPromptCode = q('#cli-agent-prompt', HTMLElement);
  const copyAgentBtn = q('#cli-copy-agent', HTMLButtonElement);

  async function copy(text: string, okMsg: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      host.flash(okMsg);
    } catch {
      host.flash('Copy failed — select the text to copy');
    }
  }

  let currentInstall = '';
  let currentCommands = '';
  let currentAgentPrompt = '';

  const refresh = (): void => {
    const base = resolvedBaseUrl();
    const stem = host.fileStem() || 'track';
    currentInstall = `curl -fsSL ${base}/tartlet.mjs -o tartlet.mjs && node tartlet.mjs --help`;
    currentCommands = buildCommands(stem);
    currentAgentPrompt = buildAgentPrompt(base);
    installCode.textContent = currentInstall;
    commandsCode.textContent = currentCommands;
    agentPromptCode.textContent = currentAgentPrompt;
  };

  copyInstallBtn.addEventListener('click', () => void copy(currentInstall, 'Install command copied'));
  copyCommandsBtn.addEventListener('click', () => void copy(currentCommands, 'CLI commands copied'));
  copyAgentBtn.addEventListener('click', () => void copy(currentAgentPrompt, 'Agent onboarding prompt copied'));
  downloadSketchBtn.addEventListener('click', () => {
    const stem = host.fileStem() || 'track';
    const blob = new Blob([host.source()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stem}.tartlet`;
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
    host.flash(`Saved ${stem}.tartlet`);
  });

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  return () => {
    refresh();
    dialog.showModal();
    copyInstallBtn.focus();
  };
}
