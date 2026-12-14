const WEBKIT = 'webkit';
const MACOS = 'darwin';
const FORWARD = 'Tab';
const BACKWARD = 'Shift+Tab';
const FORWARD_WITH_OPTION = 'Alt+Tab';
const BACKWARD_WITH_OPTION = 'Shift+Alt+Tab';

export type TabDirection = 'forward' | 'backward';

// WebKit on macOS leaves links and buttons out of the Tab order unless the system asks for full
// keyboard access. Its users reach them with Option+Tab, which walks every control, so the
// chord that moves focus the way a keyboard user of that engine does is the one to press.
// WebKit on Linux and every other engine tab to links and buttons without it.
export function tabKey(browserName: string, direction: TabDirection = 'forward'): string {
  const optionWalk = browserName === WEBKIT && process.platform === MACOS;
  if (direction === 'forward') return optionWalk ? FORWARD_WITH_OPTION : FORWARD;
  return optionWalk ? BACKWARD_WITH_OPTION : BACKWARD;
}
