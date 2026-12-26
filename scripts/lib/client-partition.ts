export const CHUNKS_DIR = '.next/static/chunks';

const CHUNK_REFERENCE = /static\/(?:immutable\/)?chunks\/([\w.~-]+\.js)/g;

export interface ChunkSize {
  name: string;
  bytes: number;
}

export interface RouteChunks {
  route: string;
  firstLoadChunkPaths?: readonly string[];
}

interface ClientPartition {
  homeFirstLoad: ChunkSize[];
  homeOnDemand: ChunkSize[];
  outsideHome: ChunkSize[];
}

export function chunkReferences(source: string): string[] {
  return Array.from(source.matchAll(CHUNK_REFERENCE), (match) => String(match[1]));
}

export function chunkClosure(
  seed: readonly string[],
  referencesOf: (chunk: string) => readonly string[],
): Set<string> {
  const reached = new Set(seed);
  for (const chunk of reached) {
    for (const reference of referencesOf(chunk)) reached.add(reference);
  }
  return reached;
}

const scriptNames = ({ firstLoadChunkPaths = [] }: RouteChunks): string[] =>
  firstLoadChunkPaths
    .filter((path) => path.startsWith(`${CHUNKS_DIR}/`) && path.endsWith('.js'))
    .map((path) => path.slice(CHUNKS_DIR.length + 1));

export function partitionClientChunks({
  chunks,
  routes,
  homeRoutes,
  referencesOf,
}: {
  chunks: readonly ChunkSize[];
  routes: readonly RouteChunks[];
  homeRoutes: readonly string[];
  referencesOf: (chunk: string) => readonly string[];
}): ClientPartition {
  const onDisk = new Set(chunks.map(({ name }) => name));
  const missing = routes.flatMap(scriptNames).find((name) => !onDisk.has(name));
  if (missing) throw new Error(`The route manifest names a chunk that is not on disk: ${missing}`);

  const seed = homeRoutes.flatMap((home) => {
    const row = routes.find(({ route }) => route === home);
    if (!row) throw new Error(`The route manifest has no route "${home}"`);
    const names = scriptNames(row);
    if (names.length === 0) throw new Error(`The route "${home}" lists no client chunk`);
    return names;
  });
  const firstLoad = new Set(seed);
  const reachable = chunkClosure(seed, (chunk) =>
    referencesOf(chunk).filter((name) => onDisk.has(name)),
  );

  return {
    homeFirstLoad: chunks.filter(({ name }) => firstLoad.has(name)),
    homeOnDemand: chunks.filter(({ name }) => reachable.has(name) && !firstLoad.has(name)),
    outsideHome: chunks.filter(({ name }) => !reachable.has(name)),
  };
}
