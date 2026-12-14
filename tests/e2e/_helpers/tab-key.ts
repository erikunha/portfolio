const WEBKIT = 'webkit';
const MACOS = 'darwin';
const FORWARD = 'Tab';
const BACKWARD = 'Shift+Tab';
const FORWARD_WITH_OPTION = 'Alt+Tab';
const BACKWARD_WITH_OPTION = 'Shift+Alt+Tab';

export type TabDirection = 'forward' | 'backward';

export function tabKey(browserName: string, direction: TabDirection = 'forward'): string {
  const optionWalk = browserName === WEBKIT && process.platform === MACOS;
  if (direction === 'forward') return optionWalk ? FORWARD_WITH_OPTION : FORWARD;
  return optionWalk ? BACKWARD_WITH_OPTION : BACKWARD;
}
