import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { isMain } from '../lib/is-main.ts';

const MAX_COLLECTIONS = 3;
const RECORDING_FAILURE = /^Runtime error encountered: .*\(NO_NAVSTART\)\s*$/m;

interface Collection {
  status: number;
  output: string;
}

async function autorun(args: string[]): Promise<Collection> {
  const child = spawn('lhci', ['autorun', ...args], { stdio: ['inherit', 'pipe', 'pipe'] });
  let output = '';
  const forward = (stream: NodeJS.ReadableStream, target: NodeJS.WriteStream): void => {
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      output += chunk;
      target.write(chunk);
    });
  };
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  const [code] = (await once(child, 'close')) as [number | null];
  return { status: code ?? 1, output };
}

async function measure(args: string[]): Promise<number> {
  for (let collection = 1; ; collection += 1) {
    const { status, output } = await autorun(args);
    if (status === 0 || !RECORDING_FAILURE.test(output) || collection === MAX_COLLECTIONS) {
      return status;
    }
    process.stdout.write(
      `::warning title=Lighthouse recording failed::Chrome recorded no navigation (NO_NAVSTART), so nothing was scored. Starting collection ${collection + 1} of ${MAX_COLLECTIONS}.\n`,
    );
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = await measure(process.argv.slice(2));
}
