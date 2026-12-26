import { text } from 'node:stream/consumers';
import { wordDigest } from '@/evals/ask/retired-claims';

const USAGE =
  'Type or pipe the words on standard input, one per line. An argument stays in the shell history, so none is taken.';

if (process.argv.length > 2) {
  process.stderr.write(`${USAGE}\n`);
  process.exitCode = 1;
} else {
  if (process.stdin.isTTY) process.stderr.write(`${USAGE}\nEnd with Ctrl-D.\n`);
  const words = (await text(process.stdin)).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  process.stdout.write(words.map((word) => `${wordDigest(word)}\n`).join(''));
}
