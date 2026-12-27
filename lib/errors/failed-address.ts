export const FAILED_ADDRESS_MARK = '?error=1';

export const UNMARK_FAILED_ADDRESS_SCRIPT = `location.search==="${FAILED_ADDRESS_MARK}"&&history.replaceState(history.state,"",location.pathname+location.hash);`;
