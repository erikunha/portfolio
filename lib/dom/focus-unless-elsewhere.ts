export function focusUnlessElsewhere(
  target: HTMLElement | null | undefined,
  scope: Element | null | undefined,
  options?: FocusOptions,
): void {
  const active = document.activeElement;
  if (
    active &&
    active !== document.body &&
    !scope?.contains(active) &&
    !active.contains(scope ?? null)
  )
    return;
  target?.focus(options);
}
