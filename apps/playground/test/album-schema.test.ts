import { describe, expect, it } from 'vitest';
import { ALBUM_FORMAT, parseAlbum, resolveAlbum } from '../src/album-schema';

describe('album-schema', () => {
  it('parses inline sketches synchronously', () => {
    const album = parseAlbum({
      format: ALBUM_FORMAT,
      version: 2,
      id: 'demo',
      name: 'Demo Album',
      sketches: [
        {
          id: 'beat',
          name: 'Beat',
          source: 'setcpm(120/4)\n$: s("bd sd")',
          savedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    });
    expect(album.name).toBe('Demo Album');
    expect(album.meta.id).toBe('demo');
    expect(album.sketches).toHaveLength(1);
    expect(album.sketches[0]?.source).toContain('bd sd');
  });

  it('resolves external .tartlet file references and preserves mixed inline sketches', async () => {
    const files: Record<string, string> = {
      'demo/one.tartlet': 'setcpm(110/4)\n$: note("c3 e3 g3").s("triangle")\n',
      'demo/two.tartlet': 'setcpm(90/4)\n$: s("bd ~ sd ~")\n',
    };
    const album = await resolveAlbum(
      {
        format: ALBUM_FORMAT,
        version: 2,
        id: 'demo',
        name: 'External Demo',
        sketches: [
          { id: 'one', name: 'One', file: 'demo/one.tartlet', savedAt: '2026-11-01T00:00:00.000Z' },
          {
            id: 'inline',
            name: 'Inline',
            source: 'setcpm(100/4)\n$: s("hh*4")',
            savedAt: '2026-11-01T00:00:00.000Z',
          },
          { id: 'two', name: 'Two', file: 'demo/two.tartlet', savedAt: '2026-11-01T00:00:00.000Z' },
        ],
      },
      async (file) => {
        const text = files[file];
        if (text === undefined) throw new Error(`missing ${file}`);
        return Promise.resolve(text);
      },
    );
    expect(album.sketches).toHaveLength(3);
    expect(album.sketches[0]?.file).toBe('demo/one.tartlet');
    expect(album.sketches[0]?.source).toContain('note("c3 e3 g3")');
    expect(album.sketches[1]?.source).toContain('s("hh*4")');
    expect(album.sketches[1]?.file).toBeUndefined();
    expect(album.sketches[2]?.file).toBe('demo/two.tartlet');
    expect(album.sketches[2]?.source).toContain('s("bd ~ sd ~")');
  });

  it('propagates errors when a referenced .tartlet file fails to load', async () => {
    await expect(
      resolveAlbum(
        {
          format: ALBUM_FORMAT,
          version: 2,
          name: 'Broken',
          sketches: [{ id: 'missing', name: 'Missing', file: 'broken/missing.tartlet' }],
        },
        () => Promise.reject(new Error('HTTP 404')),
      ),
    ).rejects.toThrow('HTTP 404');
  });
});
