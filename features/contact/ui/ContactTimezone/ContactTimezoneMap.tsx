import type { CSSProperties } from 'react';
import { DOT_GAP_PX, DOT_PX, type LandPaths } from '@/lib/timezone/land-paths';
import { MAP_HEIGHT, MAP_WIDTH, type MapPoint, type PinLayout } from '@/lib/timezone/overlap';

const PERCENT = 100;
const VIEW_BOX = `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`;
const DOT_DASH = `${DOT_PX} ${DOT_GAP_PX}`;

type MapLabel = { who: string; joiner: string; city: string; time: string };
export type LiveMap = {
  ariaLabel: string;
  layout: PinLayout;
  erik: MapLabel;
  you: MapLabel | null;
};

const percentX = (point: MapPoint) => `${(point.x / MAP_WIDTH) * PERCENT}%`;
const percentY = (point: MapPoint) => `${(point.y / MAP_HEIGHT) * PERCENT}%`;

const pinStyle = (point: MapPoint): CSSProperties => ({
  left: percentX(point),
  top: percentY(point),
});

function Label({ id, tone, label }: { id: string; tone: string; label: MapLabel }) {
  return (
    <div className="ctz-label" data-tone={tone} data-testid={id}>
      <span className="ctz-label-caption ctz-line">
        {label.who}
        <span className="ctz-label-dot">{label.joiner}</span>
        <span className="ctz-label-city">{label.city}</span>
      </span>
      <span className="ctz-label-time">{label.time}</span>
    </div>
  );
}

export function ContactTimezoneMap({
  paths,
  erikPin,
  live,
}: {
  paths: LandPaths;
  erikPin: MapPoint;
  live?: LiveMap;
}) {
  return (
    <div className="ctz-map">
      <div className="ctz-map-frame">
        <svg
          className="ctz-map-svg"
          viewBox={VIEW_BOX}
          role={live ? 'img' : undefined}
          aria-label={live?.ariaLabel}
          aria-hidden={live ? undefined : true}
          focusable="false"
        >
          <path
            className="ctz-land-dim"
            data-testid="ctz-land-dim"
            d={paths.dim}
            strokeWidth={DOT_PX}
            strokeDasharray={DOT_DASH}
          />
          <path
            className="ctz-land-lit"
            data-testid="ctz-land-lit"
            d={paths.lit}
            strokeWidth={DOT_PX}
            strokeDasharray={DOT_DASH}
          />
          {live?.layout.route ? (
            <path className="ctz-route" data-testid="ctz-route" d={live.layout.route} />
          ) : null}
        </svg>
        <div className="ctz-overlay" aria-hidden="true">
          <span
            className="ctz-pin"
            data-tone="erik"
            data-testid="ctz-pin-erik"
            style={pinStyle(erikPin)}
          />
          {live?.layout.visitor ? (
            <span
              className="ctz-pin"
              data-tone="you"
              data-testid="ctz-pin-you"
              style={pinStyle(live.layout.visitor)}
            >
              <span className="ctz-pulse" />
            </span>
          ) : null}
        </div>
      </div>
      {live ? (
        <div className="ctz-labels" aria-hidden="true">
          <Label id="ctz-label-erik" tone="erik" label={live.erik} />
          {live.layout.visitor && live.you ? (
            <Label id="ctz-label-you" tone="you" label={live.you} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
