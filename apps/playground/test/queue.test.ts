import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initQueue, type QueueEntry, type QueueHost } from '../src/queue';

class FakeElement {
  className = '';
  textContent = '';
  title = '';
  hidden = false;
  disabled = false;
  value = '';
  checked = false;
  type = '';
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  listeners = new Map<string, (() => void)[]>();

  setAttribute(k: string, v: string): void {
    this.attributes.set(k, v);
  }
  addEventListener(ev: string, fn: () => void): void {
    const list = this.listeners.get(ev) ?? [];
    list.push(fn);
    this.listeners.set(ev, list);
  }
  dispatch(ev: string): void {
    for (const fn of this.listeners.get(ev) ?? []) fn();
  }
  click(): void {
    this.dispatch('click');
  }
  append(...nodes: (FakeElement | string)[]): void {
    for (const n of nodes) {
      if (typeof n !== 'string') this.children.push(n);
    }
  }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [...nodes];
  }
}

class FakeButton extends FakeElement {}
class FakeInput extends FakeElement {}
class FakeSelect extends FakeElement {}
class FakeProgress extends FakeElement {
  numericValue = 0;
}
class FakeUList extends FakeElement {}

function installDomStubs(): {
  root: HTMLElement;
  els: Record<string, FakeElement>;
  cleanup: () => void;
} {
  const prev = {
    HTMLElement: globalThis.HTMLElement,
    HTMLButtonElement: globalThis.HTMLButtonElement,
    HTMLInputElement: globalThis.HTMLInputElement,
    HTMLSelectElement: globalThis.HTMLSelectElement,
    HTMLProgressElement: globalThis.HTMLProgressElement,
    HTMLUListElement: globalThis.HTMLUListElement,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
  };

  Object.assign(globalThis, {
    HTMLElement: FakeElement,
    HTMLButtonElement: FakeButton,
    HTMLInputElement: FakeInput,
    HTMLSelectElement: FakeSelect,
    HTMLProgressElement: FakeProgress,
    HTMLUListElement: FakeUList,
    document: {
      createElement(tag: string) {
        if (tag === 'button') return new FakeButton();
        if (tag === 'input') return new FakeInput();
        if (tag === 'select') return new FakeSelect();
        if (tag === 'progress') return new FakeProgress();
        if (tag === 'ul') return new FakeUList();
        return new FakeElement();
      },
    },
    localStorage: {
      getItem: () => null,
      setItem: () => undefined,
    },
  });

  const els: Record<string, FakeElement> = {
    '#q-now': new FakeElement(),
    '#q-countdown': new FakeElement(),
    '#q-progress': new FakeProgress(),
    '#q-prev': new FakeButton(),
    '#q-play': new FakeButton(),
    '#q-next': new FakeButton(),
    '#q-interval': new FakeInput(),
    '#q-unit': new FakeSelect(),
    '#q-order': new FakeSelect(),
    '#q-repeat': new FakeSelect(),
    '#q-auto': new FakeInput(),
    '#q-list': new FakeUList(),
    '#q-empty': new FakeElement(),
    '#q-add-current': new FakeButton(),
    '#q-add-shown': new FakeButton(),
    '#q-clear': new FakeButton(),
  };

  const root = {
    querySelector: (sel: string) => els[sel] ?? null,
  } as unknown as HTMLElement;

  return {
    root,
    els,
    cleanup: () => {
      Object.assign(globalThis, prev);
    },
  };
}

const TRACKS: readonly QueueEntry[] = [
  { name: 'Song 1', source: 'song("a@4", "once")\nnote("c4")' },
  { name: 'Song 2', source: 'song("a@4", "once")\nnote("e4")' },
  { name: 'Song 3', source: 'song("a@4", "once")\nnote("g4")' },
];

describe('play queue onEnded behavior (queue.ts)', () => {
  let cleanup = (): void => undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('advances to the next song when a clip ends while the queue is running', async () => {
    const dom = installDomStubs();
    cleanup = dom.cleanup;

    const played: string[] = [];
    let playing = false;
    const host: QueueHost = {
      current: () => null,
      shown: () => [],
      play: vi.fn((entry: QueueEntry) => {
        played.push(entry.name);
        playing = true;
        return Promise.resolve();
      }),
      stop: vi.fn(() => {
        playing = false;
      }),
      isPlaying: () => playing,
      flash: vi.fn(),
    };

    const queue = initQueue(dom.root, host);
    queue.add(TRACKS);

    // Start queue -> plays Song 1.
    dom.els['#q-play']?.click();
    await Promise.resolve();
    expect(played).toEqual(['Song 1']);
    expect(queue.running()).toBe(true);

    // Song 1 ends naturally -> plays Song 2.
    playing = false;
    queue.onEnded();
    await Promise.resolve();
    expect(played).toEqual(['Song 1', 'Song 2']);

    // Song 2 ends naturally -> plays Song 3.
    playing = false;
    queue.onEnded();
    await Promise.resolve();
    expect(played).toEqual(['Song 1', 'Song 2', 'Song 3']);

    // Song 3 ends naturally (repeat = all by default) -> wraps to Song 1.
    playing = false;
    queue.onEnded();
    await Promise.resolve();
    expect(played).toEqual(['Song 1', 'Song 2', 'Song 3', 'Song 1']);
  });

  it('advances on clip end even when timed auto-switch is unchecked', async () => {
    const dom = installDomStubs();
    cleanup = dom.cleanup;

    const played: string[] = [];
    let playing = false;
    const host: QueueHost = {
      current: () => null,
      shown: () => [],
      play: vi.fn((entry: QueueEntry) => {
        played.push(entry.name);
        playing = true;
        return Promise.resolve();
      }),
      stop: vi.fn(() => {
        playing = false;
      }),
      isPlaying: () => playing,
      flash: vi.fn(),
    };

    const queue = initQueue(dom.root, host);
    queue.add(TRACKS);

    // Turn off timed auto-switching.
    const autoEl = dom.els['#q-auto']!;
    autoEl.checked = false;
    autoEl.dispatch('change');

    dom.els['#q-play']?.click();
    await Promise.resolve();
    expect(played).toEqual(['Song 1']);

    playing = false;
    queue.onEnded();
    await Promise.resolve();
    expect(played).toEqual(['Song 1', 'Song 2']);
  });

  it('respects repeat=one and repeat=off when clips end', async () => {
    const dom = installDomStubs();
    cleanup = dom.cleanup;

    const played: string[] = [];
    const flash = vi.fn();
    let playing = false;
    const host: QueueHost = {
      current: () => null,
      shown: () => [],
      play: vi.fn((entry: QueueEntry) => {
        played.push(entry.name);
        playing = true;
        return Promise.resolve();
      }),
      stop: vi.fn(() => {
        playing = false;
      }),
      isPlaying: () => playing,
      flash,
    };

    const queue = initQueue(dom.root, host);
    queue.add(TRACKS.slice(0, 2));

    // repeat = one: replays Song 1.
    const repeatEl = dom.els['#q-repeat']!;
    repeatEl.value = 'one';
    repeatEl.dispatch('change');

    dom.els['#q-play']?.click();
    await Promise.resolve();
    expect(played).toEqual(['Song 1']);

    playing = false;
    queue.onEnded();
    await Promise.resolve();
    expect(played).toEqual(['Song 1', 'Song 1']);

    // repeat = off: advances to Song 2, then finishes the queue after Song 2 ends.
    repeatEl.value = 'off';
    repeatEl.dispatch('change');

    playing = false;
    queue.onEnded();
    await Promise.resolve();
    expect(played).toEqual(['Song 1', 'Song 1', 'Song 2']);
    expect(queue.running()).toBe(true);

    playing = false;
    queue.onEnded();
    await Promise.resolve();
    expect(played).toEqual(['Song 1', 'Song 1', 'Song 2']);
    expect(queue.running()).toBe(false);
    expect(flash).toHaveBeenCalledWith('Queue finished');
  });

  it('does not advance when the queue is not running', async () => {
    const dom = installDomStubs();
    cleanup = dom.cleanup;

    const played: string[] = [];
    const host: QueueHost = {
      current: () => null,
      shown: () => [],
      play: vi.fn((entry: QueueEntry) => {
        played.push(entry.name);
        return Promise.resolve();
      }),
      stop: vi.fn(),
      isPlaying: () => false,
      flash: vi.fn(),
    };

    const queue = initQueue(dom.root, host);
    queue.add(TRACKS);

    queue.onEnded();
    await Promise.resolve();
    expect(played).toEqual([]);
    expect(queue.running()).toBe(false);
  });
});
