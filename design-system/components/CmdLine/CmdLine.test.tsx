import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CmdLine } from './CmdLine';

describe('CmdLine', () => {
  it('renders user, prompt, and command', () => {
    render(<CmdLine user="erik@portfolio" command="ls -la" />);
    expect(screen.getByText(/erik@portfolio/)).toBeVisible();
    expect(screen.getByText(':~$')).toBeVisible();
    expect(screen.getByText('ls -la')).toBeVisible();
  });
  it('renders custom user and prompt', () => {
    render(<CmdLine user="root@box" prompt="#" command="whoami" />);
    expect(screen.getByText(/root@box/)).toBeVisible();
    expect(screen.getByText('#')).toBeVisible();
  });
  it('renders output slot when output provided', () => {
    render(<CmdLine user="root@box" command="echo hi" output={<span>hi</span>} />);
    expect(screen.getByText('hi')).toBeVisible();
  });
  it('does not render output wrapper when output is undefined', () => {
    const { container } = render(<CmdLine user="root@box" command="ls" />);
    expect(container.firstElementChild?.childElementCount).toBe(1);
  });
  it('merges a consumer className and forwards id, aria and data attributes to the root', () => {
    const { container } = render(
      <CmdLine
        user="root@box"
        command="ls"
        className="extra"
        id="cmd-1"
        aria-label="shell"
        data-testid="cmd"
      />,
    );
    const root = screen.getByLabelText('shell');
    expect(root).toBe(container.firstElementChild);
    expect(root.id).toBe('cmd-1');
    expect(root.getAttribute('aria-label')).toBe('shell');
    expect(root.getAttribute('data-testid')).toBe('cmd');
    expect(root.classList.contains('extra')).toBe(true);
    expect(root.classList.contains('cmd-line')).toBe(true);
  });
  it('renders two instances without sharing identity', () => {
    const { container } = render(
      <>
        <CmdLine user="root@box" command="a" id="one" />
        <CmdLine user="root@box" command="b" id="two" />
      </>,
    );
    expect(container.querySelector('#one')).not.toBeNull();
    expect(container.querySelector('#two')).not.toBeNull();
  });
});
