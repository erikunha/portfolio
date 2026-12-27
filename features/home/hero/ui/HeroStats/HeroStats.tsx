import { StatTile, type StatTileProps } from '@/design-system';
import { keepTail, keepUnits } from '@/lib/format/keep-tail';

type HeroStatsProps = {
  stats: readonly Pick<StatTileProps, 'value' | 'label'>[];
  label: string;
};

export function HeroStats({ stats, label }: HeroStatsProps) {
  return (
    <section className="hero-stats" aria-label={label} data-testid="hero-stats">
      {stats.map((stat) => (
        <div key={stat.label} data-testid="hero-stats-item">
          <StatTile value={stat.value} label={keepTail(keepUnits(stat.label))} />
        </div>
      ))}
    </section>
  );
}
