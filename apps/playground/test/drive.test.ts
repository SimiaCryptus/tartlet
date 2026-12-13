import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Provide build-time Google defines before dynamically importing the Drive modules.
Object.assign(globalThis, {
  __GOOGLE_CLIENT_ID__: 'test-client-id.apps.googleusercontent.com',
  __GOOGLE_API_KEY__: 'test-api-key',
  __GOOGLE_APP_ID__: '123456789012',
});

const { ALBUM_EXT, ALBUM_MIME, SCOPES, SKETCH_EXT, SKETCH_MIME, driveAvailable } = await import('../src/drive/config');
const { accessToken, clearToken, connect, hasToken, signOut } = await import('../src/drive/auth');
const { AuthError, createFile, download, getMeta, updateFile } = await import('../src/drive/api');
const { parseDriveContent, parseState } = await import('../src/drive/index');

describe('Google Drive config (drive/config.ts)', () => {
  const origLocation = globalThis.location;

  afterEach(() => {
    Object.defineProperty(globalThis, 'location', { value: origLocation, configurable: true, writable: true });
  });

  it('exposes expected MIME types, extensions, and drive.file scope', () => {
    expect(SKETCH_MIME).toBe('application/vnd.tartlet+text');
    expect(SKETCH_EXT).toBe('.tartlet');
    expect(ALBUM_MIME).toBe('application/vnd.tartlet.album+json');
    expect(ALBUM_EXT).toBe('.json');
    expect(SCOPES).toBe('https://www.googleapis.com/auth/drive.file');
  });

  it('driveAvailable allows https, localhost, 127.0.0.1, and [::1], and rejects file:// and plain http', () => {
    const setLoc = (protocol: string, hostname: string): void => {
      Object.defineProperty(globalThis, 'location', {
        value: { protocol, hostname },
        configurable: true,
        writable: true,
      });
    };

    setLoc('https:', 'tartlet.cognotik.com');
    expect(driveAvailable()).toBe(true);

    setLoc('http:', 'localhost');
    expect(driveAvailable()).toBe(true);

    setLoc('http:', '127.0.0.1');
    expect(driveAvailable()).toBe(true);

    setLoc('http:', '[::1]');
    expect(driveAvailable()).toBe(true);

    setLoc('file:', '');
    expect(driveAvailable()).toBe(false);

    setLoc('http:', 'example.com');
    expect(driveAvailable()).toBe(false);
  });
});

describe('Google Drive auth (drive/auth.ts)', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;

  beforeEach(() => {
    clearToken();
    const fakeDocument = {
      createElement: () => {
        const el: { src: string; async: boolean; onload?: () => void; onerror?: () => void } = {
          src: '',
          async: false,
        };
        return el;
      },
      head: {
        append(el: { onload?: () => void }) {
          queueMicrotask(() => {
            el.onload?.();
          });
        },
      },
    };
    Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true, writable: true });
  });

  afterEach(() => {
    clearToken();
    Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
  });

  it('connect caches token, supports login_hint, and signOut revokes it', async () => {
    let capturedHint: string | undefined;
    let revokedToken: string | null = null;
    const fakeWindow = {
      google: {
        accounts: {
          oauth2: {
            initTokenClient(cfg: { login_hint?: string; callback: (res: Record<string, unknown>) => void }) {
              capturedHint = cfg.login_hint;
              return {
                requestAccessToken() {
                  cfg.callback({ access_token: 'tok-123', expires_in: 3600 });
                },
              };
            },
            hasGrantedAllScopes: () => true,
            revoke(tok: string, cb: () => void) {
              revokedToken = tok;
              cb();
            },
          },
        },
      },
    };
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true });

    const t1 = await connect('user@example.com');
    expect(t1).toBe('tok-123');
    expect(capturedHint).toBe('user@example.com');
    expect(hasToken()).toBe(true);
    expect(accessToken()).toBe('tok-123');

    // Second connect returns cached token
    capturedHint = undefined;
    const t2 = await connect();
    expect(t2).toBe('tok-123');
    expect(capturedHint).toBeUndefined();

    signOut();
    expect(revokedToken).toBe('tok-123');
    expect(hasToken()).toBe(false);
    expect(accessToken()).toBeNull();
  });
});

describe('Google Drive API client (drive/api.ts)', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origFetch = globalThis.fetch;

  beforeEach(async () => {
    clearToken();
    Object.defineProperty(globalThis, 'document', {
      value: {
        createElement: () => ({ src: '', async: false }),
        head: {
          append(el: { onload?: () => void }) {
            queueMicrotask(() => {
              el.onload?.();
            });
          },
        },
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: {
        google: {
          accounts: {
            oauth2: {
              initTokenClient(cfg: { callback: (res: Record<string, unknown>) => void }) {
                return {
                  requestAccessToken() {
                    cfg.callback({ access_token: 'api-tok', expires_in: 3600 });
                  },
                };
              },
              hasGrantedAllScopes: () => true,
              revoke: () => {},
            },
          },
        },
      },
      configurable: true,
      writable: true,
    });
    await connect();
  });

  afterEach(() => {
    clearToken();
    globalThis.fetch = origFetch;
    Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
  });

  it('throws AuthError when unauthenticated or on 401', async () => {
    clearToken();
    await expect(getMeta('f1')).rejects.toBeInstanceOf(AuthError);

    await connect();
    globalThis.fetch = vi.fn<typeof fetch>(() => Promise.resolve(new Response('', { status: 401 })));
    await expect(download('f1')).rejects.toBeInstanceOf(AuthError);
    expect(hasToken()).toBe(false);
  });

  it('creates and updates files with Bearer auth and supportsAllDrives', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    globalThis.fetch = vi.fn<typeof fetch>((url, init) => {
      const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      calls.push({ url: urlStr, init });
      return Promise.resolve(
        new Response(JSON.stringify({ id: 'file-1', name: 'groove.tartlet', headRevisionId: 'rev-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    });

    const created = await createFile({
      name: 'groove.tartlet',
      parents: ['folder-9'],
      mimeType: SKETCH_MIME,
      text: 'note("c4").s("sine")',
    });
    expect(created.id).toBe('file-1');
    expect(calls[0]?.url).toContain('uploadType=multipart');
    expect(calls[0]?.url).toContain('supportsAllDrives=true');
    expect((calls[0]?.init?.headers as Headers).get('authorization')).toBe('Bearer api-tok');

    const updated = await updateFile('file-1', 'note("e4").s("sine")', SKETCH_MIME);
    expect(updated.headRevisionId).toBe('rev-1');
    expect(calls[1]?.url).toContain('uploadType=media');
    expect(calls[1]?.init?.method).toBe('PATCH');
  });
});

describe('Google Drive content & state parsing (drive/index.ts)', () => {
  it('detects empty files, plain .tartlet sketches, and Tartlet album JSON files', () => {
    expect(parseDriveContent('   ')).toEqual({ kind: 'sketch', source: '', fresh: true });

    const sketch = parseDriveContent('note("c4 e4").s("sine")', { name: 'demo.tartlet', mimeType: SKETCH_MIME });
    expect(sketch).toEqual({ kind: 'sketch', source: 'note("c4 e4").s("sine")', fresh: false });

    const albumJson = JSON.stringify({
      format: 'tartlet-album',
      version: 2,
      name: 'My Album',
      sketches: [{ name: 'Lead', source: 'note("c4").s("sine")', savedAt: '2026-12-13T00:00:00Z' }],
    });
    const parsedAlbum = parseDriveContent(albumJson, { name: 'my-album.json', mimeType: 'application/json' });
    expect(parsedAlbum.kind).toBe('album');
    if (parsedAlbum.kind === 'album') {
      expect(parsedAlbum.album.name).toBe('My Album');
      expect(parsedAlbum.album.sketches).toHaveLength(1);
    }

    expect(() => parseDriveContent('{bad json', { name: 'broken.json', mimeType: 'application/json' })).toThrow(
      /Not a valid Tartlet album/,
    );
  });

  it('parses Google Drive ?state= launch parameters', () => {
    expect(parseState('')).toBeNull();
    expect(parseState('?state=not-json')).toBeNull();
    expect(parseState(`?state=${encodeURIComponent(JSON.stringify({ action: 'open', ids: ['abc'] }))}`)).toEqual({
      action: 'open',
      ids: ['abc'],
    });
    expect(
      parseState(`?state=${encodeURIComponent(JSON.stringify({ action: 'create', folderId: 'dir1', userId: 'u1' }))}`),
    ).toEqual({
      action: 'create',
      folderId: 'dir1',
      userId: 'u1',
    });
  });
});
