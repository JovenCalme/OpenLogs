import { describe, expect, it, vi } from 'vitest';
import { decalIndexCache } from './decalIndexCache';

describe('decal index cache', () => {
  it('reuses uploads for exact bounds and surface identity', () => {
    const cache = decalIndexCache(100, 4);
    const surface = {};
    const query = vi.fn(() => [1, 2, 3]);
    const upload = vi.fn();
    const bounds = [1, 2, 3, 4, 5];
    expect(cache.get(surface, bounds, query, upload)).toEqual({ offset: 0, count: 3 });
    expect(cache.get(surface, bounds, query, upload)).toEqual({ offset: 0, count: 3 });
    expect(query).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(cache.get(surface, [1.0000001, 2, 3, 4, 5], query, upload).offset).toBe(12);
    expect(cache.get(surface, [1, 2, 3, 4, 6], query, upload)?.offset).toBe(24);
    expect(cache.get({}, bounds, query, upload)?.offset).toBe(0);
    expect(upload).toHaveBeenCalledTimes(4);
  });

  it('bounds moving footprints by bytes and entries, and bypasses oversized queries', () => {
    const cache = decalIndexCache(24, 2);
    const surface = {};
    const upload = vi.fn();
    const query = () => [1, 2, 3];
    cache.get(surface, [1], query, upload);
    cache.get(surface, [2], query, upload);
    expect(cache.get(surface, [3], query, upload)?.offset).toBe(0);
    expect(cache.get(surface, [4], () => Array(7).fill(0), upload)).toEqual({ count: 7, offset: 0, overflow: new Uint32Array(7) });
    expect(upload).toHaveBeenCalledTimes(3);
    cache.clear();
    expect(cache.get(surface, [3], query, upload)?.offset).toBe(0);
  });
});
