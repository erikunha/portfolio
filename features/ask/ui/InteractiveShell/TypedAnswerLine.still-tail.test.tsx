import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { shellUi } from '@/content/shell-ui';
import { TypedAnswerLine } from './TypedAnswerLine.client';
import type { TypedAnswer } from './typed-answer';

type Frame = Parameters<Parameters<TypedAnswer['watch']>[0]>[0];

function renderFrames() {
  let draw: (frame: Frame) => void = () => undefined;
  const answer = {
    watch: (listener: (frame: Frame) => void) => {
      draw = listener;
      return () => undefined;
    },
  } as unknown as TypedAnswer;
  render(<TypedAnswerLine answer={answer} ui={shellUi.en} onGrow={vi.fn()} />);
  return (frame: Frame) => act(() => draw(frame));
}

const decoding = (glyph: string | null) => [{ at: 2, letter: 'c', glyph }];

describe('letters still decoding', () => {
  it('keeps the same element while no letter changes', () => {
    const drawFrame = renderFrames();
    drawFrame({ text: 'ab', decoding: decoding('カ') });
    const first = screen.getByText('c');

    drawFrame({ text: 'ab', decoding: decoding('カ') });

    expect(screen.getByText('c')).toBe(first);
  });

  it('shows the next glyph, then the plain letter', () => {
    const drawFrame = renderFrames();
    drawFrame({ text: 'ab', decoding: decoding('カ') });
    drawFrame({ text: 'ab', decoding: decoding('キ') });
    expect(screen.getByText('c')).toHaveAttribute('data-glyph', 'キ');

    drawFrame({ text: 'ab', decoding: decoding(null) });

    expect(screen.getByText('c')).not.toHaveAttribute('data-glyph');
  });
});
