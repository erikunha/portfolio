export type ChunkRecovery = (error: unknown, onStays?: () => void, asked?: boolean) => void;

export type ChunkRecoveryHolder = typeof globalThis & { recoverChunk?: ChunkRecovery };

export const requestChunkRecovery: ChunkRecovery = (error, onStays, asked) => {
  (globalThis as ChunkRecoveryHolder).recoverChunk?.(error, onStays, asked);
};
