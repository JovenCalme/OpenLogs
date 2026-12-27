import { readFileSync } from 'node:fs';

// The existing tooltip shards contain full descriptions. Build a names-only
// index so English reports can look up spell IDs without fetching all 64 shards.
const games = ['forever', 'retail'];
const file = game => 'aura-spells/' + game + '-en-US/names.json';
function index(game) {
  const root = new URL('../public/aura-spells/', import.meta.url);
  const read = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  const { shardCount } = read(game + '.json');
  const spells = {};
  for (let i = 0; i < shardCount; i++) {
    const shard = read(game + '-en-US/' + i + '.json');
    for (const [id, entry] of Object.entries(shard)) {
      if (Array.isArray(entry) && entry[0]) spells[id] = entry[0];
    }
  }
  return JSON.stringify({ game, spells });
}

export function englishSpellNames() {
  return {
    name: 'openlogs-english-spell-names',
    generateBundle() {
      for (const game of games) this.emitFile({ type: 'asset', fileName: file(game), source: index(game) });
    },
    configureServer(server) {
      const cache = new Map();
      server.middlewares.use((request, response, next) => {
        const game = games.find(key => request.url === '/' + file(key));
        if (!game) return next();
        if (!cache.has(game)) cache.set(game, index(game));
        response.setHeader('Content-Type', 'application/json');
        response.end(cache.get(game));
      });
    },
  };
}
