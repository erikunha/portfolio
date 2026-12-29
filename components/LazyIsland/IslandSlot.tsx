const EMPTY = { __html: '' };

export function IslandSlot() {
  return (
    <div
      className="island-slot"
      suppressHydrationWarning
      // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant empty string, which leaves the children of this node to the status portal
      dangerouslySetInnerHTML={EMPTY}
    />
  );
}
