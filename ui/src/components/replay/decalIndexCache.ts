export const DECAL_INDEX_BYTES = 4 * 1024 * 1024;

/** Byte offsets into one reusable element buffer. Entries are valid until reset. */
export function decalIndexCache(maxBytes = DECAL_INDEX_BYTES, maxEntries = 512) {
  let surface: object | undefined;
  let offset = 0;
  type Range = { offset: number; count: number; overflow?: Uint32Array };
  const entries = new Map<string, Range>();
  function clear() {
    entries.clear();
    offset = 0;
  }
  return {
    clear() { surface = undefined; clear(); },
    get(owner: object, bounds: readonly number[], query: () => number[], upload: (offset: number, indices: Uint32Array) => void): Range {
      if (surface !== owner) { surface = owner; clear(); }
      // Number strings preserve the exact finite double values used by trianglesIn.
      const key = bounds.join(',');
      const hit = entries.get(key);
      if (hit) return hit;
      const triangles = query();
      const bytes = triangles.length * Uint32Array.BYTES_PER_ELEMENT;
      if (bytes > maxBytes) return { offset: 0, count: triangles.length, overflow: new Uint32Array(triangles) };
      if (offset + bytes > maxBytes || entries.size >= maxEntries) clear();
      const entry = { offset, count: triangles.length };
      if (bytes) upload(offset, new Uint32Array(triangles));
      offset += bytes;
      entries.set(key, entry);
      return entry;
    },
  };
}
