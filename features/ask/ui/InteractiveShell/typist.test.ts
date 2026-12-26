import { describe, expect, it } from 'vitest';
import { createTypist, type TypedFrame } from './typist';

const FRAME_MS = 16;
const LONGEST_ANSWER_MS = 15_000;

const lettersOf = ({ text, decoding }: TypedFrame) =>
  text + decoding.map(({ letter }) => letter).join('');

function typeOut(answer: string) {
  const typist = createTypist();
  typist.receive(answer, 0);
  const frames: { now: number; frame: TypedFrame }[] = [];
  for (let now = 0; now < LONGEST_ANSWER_MS; now += FRAME_MS) {
    frames.push({ now, frame: typist.advance(now) });
    if (typist.isResting()) break;
  }
  return { typist, frames };
}

function msToType(answer: string): number {
  return typeOut(answer).frames.at(-1)?.now ?? 0;
}

describe('typist', () => {
  it('types an answer in order, each frame extending the one before', () => {
    const answer = 'Erik tests before he ships.';
    const { frames } = typeOut(answer);
    const lengths = frames.map(({ frame }) => lettersOf(frame).length);
    for (const { frame } of frames) expect(answer.startsWith(lettersOf(frame))).toBe(true);
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
    expect(new Set(lengths).size).toBeGreaterThan(answer.length / 2);
    expect(frames.at(-1)?.frame).toEqual({ text: answer, decoding: [] });
  });

  it('shows a fresh letter as a symbol that resolves to the letter', () => {
    const { frames } = typeOut('Matrix');
    const first = frames.flatMap(({ frame }) => frame.decoding).find(({ at }) => at === 0);
    expect(first).toMatchObject({ letter: 'M', glyph: expect.stringMatching(/^[^M]$/) });
    expect(frames.at(-1)?.frame.text).toBe('Matrix');
  });

  it('pauses after a sentence and after a clause, longer after the sentence', () => {
    const plain = msToType('one two three');
    const clause = msToType('one, two three');
    const sentence = msToType('one. two three');
    expect(clause).toBeGreaterThan(plain + 100);
    expect(sentence).toBeGreaterThan(clause + 100);
  });

  it('keeps a version number or a file name free of sentence pauses', () => {
    expect(msToType('Next.js 16.5')).toBeLessThan(msToType('Next. js 165') - 200);
  });

  it('speeds up when a long answer is waiting', () => {
    const words = 'word '.repeat(400).trim();
    const msPerLetter = msToType(words) / words.length;
    expect(msPerLetter).toBeLessThan(msToType('word word word') / 14 / 2);
  });

  it('starts the next chunk from the moment it arrives', () => {
    const { typist, frames } = typeOut('one');
    const later = (frames.at(-1)?.now ?? 0) + 5_000;
    typist.receive('one two three four', later);
    expect(lettersOf(typist.advance(later + FRAME_MS)).length).toBeLessThan('one two'.length);
  });

  it('never splits an emoji', () => {
    const { frames } = typeOut('ok 🎸 go');
    for (const { frame } of frames) expect(lettersOf(frame).isWellFormed()).toBe(true);
  });

  it('follows an answer that comes back shorter', () => {
    const { typist, frames } = typeOut('one two three');
    const now = (frames.at(-1)?.now ?? 0) + FRAME_MS;
    typist.receive('one', now);
    expect(typist.advance(now)).toEqual({ text: 'one', decoding: [] });
  });
});
