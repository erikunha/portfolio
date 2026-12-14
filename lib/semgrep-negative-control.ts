import { exec } from 'node:child_process';

export function listDirectory(directory: string): void {
  exec(`ls ${directory}`, () => undefined);
}
