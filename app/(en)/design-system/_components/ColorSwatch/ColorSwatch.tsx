import { getThemeColors } from '@/app/(en)/design-system/_lib/theme-tokens';

type Props = { token: string; usage?: string };

export function ColorSwatch({ token, usage }: Props) {
  const resolved = getThemeColors()[token];
  if (!resolved) return null;

  return (
    <div className="ds-swatch flex items-center gap-3 py-2 border-b border-(color:--color-border) last:border-0">
      <div
        className="w-8 h-8 flex-shrink-0 border border-(color:--color-border)"
        style={{
          background: `linear-gradient(${resolved}, ${resolved}), var(--color-surface)`,
        }}
        aria-hidden="true"
      />
      <div className="flex flex-col gap-0.5">
        <code className="text-xs font-mono text-(color:--color-text) tracking-widest">
          --color-{token}
        </code>
        <span className="text-xs font-mono text-(color:--color-text)">{resolved}</span>
        {usage ? (
          <span className="text-xs font-mono text-(color:--color-text-secondary)">{usage}</span>
        ) : null}
      </div>
    </div>
  );
}
