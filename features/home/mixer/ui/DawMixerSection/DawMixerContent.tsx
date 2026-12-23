import type { CSSProperties } from 'react';
import {
  type DawMixerCopy,
  dawMixer,
  dawMixerCopy,
  MASTER_CHANNEL_ID,
  METER_SEGMENTS,
} from '@/content/daw-mixer';
import type { DawMixer, DawMixerChannel } from '@/content/schemas';
import type { SiteLocale } from '@/content/site-locale';
import { pctToDb } from '@/features/home/mixer/ui/DawMixer/FaderIsland/pct-to-db';
import { cn } from '@/lib/class-names/cn';
import { MeterSegment, meterSegmentState } from '@/lib/format/meter';
import { DawMixerDesktop } from './DawMixerDesktop';
import { FaderBar, ParsedText, SessionSummary, StrengthDots } from './DawMixerShared';

const STATIC_SEGMENT_CLASS = {
  [MeterSegment.Red]: 'meter-alert mx-static-seg-alert',
  [MeterSegment.Filled]: 'meter-fill mx-static-seg-filled',
  [MeterSegment.Empty]: 'meter-dim mx-static-seg-empty',
} as const;

function StaticMeter({
  pct,
  segments,
  clipping,
}: {
  pct: number;
  segments: number;
  clipping: boolean;
}) {
  return (
    <div className="mx-static-meter" aria-hidden="true">
      {Array.from({ length: segments }, (_, i) => {
        const cls = cn(
          'flex-1 h-full',
          STATIC_SEGMENT_CLASS[meterSegmentState(i, pct, segments, clipping)],
        );
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length row of identical spans that never reorders, so the index is their only identity
          <span key={i} className={cls} />
        );
      })}
    </div>
  );
}

function StaticFader({ pct }: { pct: number }) {
  return (
    <div className="mx-fader" aria-hidden="true">
      <div className={cn('mx-static-fader-thumb', 'mx-fader-thumb')} style={{ left: `${pct}%` }} />
    </div>
  );
}

function StaticKnob({ angleDeg, label }: { angleDeg: number; label: string }) {
  return (
    <div className="flex flex-row items-center gap-2 select-none">
      <div
        className={cn(
          'w-node h-node border border-(color:--color-accent) rounded-full relative shrink-0',
          'mx-static-dial',
          'mx-dial',
        )}
        style={{ '--mx-knob-angle': `${angleDeg}deg` } as CSSProperties}
        aria-hidden="true"
      />
      <span className="text-xs tracking-xl text-signal-400 uppercase font-bold">{label}</span>
    </div>
  );
}

function PluginChainMobile({
  plugins,
  channelId,
  copy,
}: {
  plugins: DawMixerChannel['plugins'];
  channelId: string;
  copy: DawMixerCopy;
}) {
  return (
    <div className="mx-chain-wrap mb-hair" aria-hidden="true">
      <div className="text-xs tracking-5xl text-signal-400 uppercase mb-snug flex items-center gap-pip mx-chain-title">
        {copy.signalFlow}
      </div>
      <div className="mx-chain mx-chain-mobile">
        {plugins.map((p) => (
          <div
            key={p.name}
            className={cn(
              'grid items-center gap-2 border px-inset py-2 relative',
              p.active ? 'mx-plugin-mobile-on' : 'mx-plugin-mobile-off',
            )}
            style={{ gridTemplateColumns: '14px minmax(90px, auto) 1fr' }}
            data-testid={`plugin-mobile-${channelId}-${p.name}`}
          >
            <span
              className={cn(
                'w-pip h-pip justify-self-center',
                p.active ? 'meter-fill mx-plugin-dot-on' : 'meter-dim mx-plugin-dot-off',
              )}
              aria-hidden="true"
            />
            <span className="text-xs font-bold tracking-lg uppercase leading-ratio-1 whitespace-nowrap">
              {p.name}
            </span>
            <span
              className={cn('flex gap-hair items-end h-chip', !p.active && 'opacity-40')}
              aria-hidden="true"
            >
              <StrengthDots strength={p.strength} dotClassName="w-1 h-pip" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SessionHeaderMobile({ mixer, copy }: { mixer: DawMixer; copy: DawMixerCopy }) {
  return (
    <div
      className="text-xs text-signal-400 leading-ratio-1-8 border-b border-(color:--color-border) px-panel py-inset tracking-3xl mx-session-header-tint"
      data-testid="session-header-mobile"
    >
      <div>
        <SessionSummary mixer={mixer} copy={copy} />
      </div>
      <div>
        {copy.playGlyph} {mixer.transportTime} {copy.transportSeparator} {mixer.bpm} {copy.bpmUnit}{' '}
        {copy.transportSeparator} {mixer.timeSignature}
      </div>
    </div>
  );
}

function MixLegendMobile({ mixer, copy }: { mixer: DawMixer; copy: DawMixerCopy }) {
  const lead = mixer.channels.find((ch) => ch.focused && ch.id !== MASTER_CHANNEL_ID);
  if (!lead) return null;
  return (
    <div
      className="flex flex-col gap-tight px-panel py-2 border-b border-(color:--color-signal-quiet) bg-(color:--color-mixer-lead-tint) text-xs tracking-4xl text-signal-400 uppercase"
      aria-hidden="true"
    >
      <span>
        <span className="meter-fill mx-legend-dot" />
        {lead.id} {copy.leadSuffix}
      </span>
    </div>
  );
}

function ChannelHeadingMobile({ ch, copy }: { ch: DawMixerChannel; copy: DawMixerCopy }) {
  const isMaster = ch.id === MASTER_CHANNEL_ID;
  return (
    <div
      className="grid items-center gap-inset"
      style={{ gridTemplateColumns: 'auto minmax(0,1fr) auto' }}
    >
      <span
        className={cn(
          'text-xs tracking-5xl border font-bold whitespace-nowrap shrink-0 px-chip py-tight',
          ch.focused
            ? 'text-(color:--color-accent) border-(color:--color-accent) bg-(color:--color-accent-tint-strong)'
            : 'text-signal-400 border-(color:--color-signal-quiet) bg-(color:--color-surface-tint-firm)',
          isMaster &&
            'border-(color:--color-accent) text-xs tracking-2xl font-bold text-(color:--color-accent) bg-transparent',
        )}
        data-channel={isMaster ? 'master' : undefined}
      >
        {ch.id}
      </span>
      <span
        className={cn(
          'text-sm font-bold tracking-xs leading-ratio-1-15 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap',
          ch.focused || isMaster ? 'text-(color:--color-accent)' : 'text-(color:--color-text)',
        )}
      >
        {ch.name}
      </span>
      <div className="text-xs text-signal-400 tabular-nums tracking-xs text-right leading-ratio-1-1 whitespace-nowrap">
        <span className="font-bold text-(color:--color-accent) text-xs max-md:text-sm">
          {pctToDb(ch.faderPct)}
        </span>
        <span className="text-xs max-md:text-sm text-signal-400">{copy.decibelUnit}</span>
      </div>
    </div>
  );
}

function ChannelControlsMobile({ ch, copy }: { ch: DawMixerChannel; copy: DawMixerCopy }) {
  return (
    <div className="flex flex-col gap-panel pt-panel border-t border-dashed border-(color:--color-signal-quiet)">
      <div className="flex items-center justify-center gap-3">
        <div className="flex gap-panel-wide">
          <StaticKnob angleDeg={ch.knob1.angleDeg} label={ch.knob1.label} />
          <StaticKnob angleDeg={ch.knob2.angleDeg} label={ch.knob2.label} />
        </div>
      </div>
      <div className="flex items-center justify-center gap-3">
        <div className="flex gap-pip">
          {ch.buttons.map((btn) => (
            <div
              key={btn}
              className={cn(
                'min-w-8 h-7 px-inset flex items-center justify-center',
                'text-xs font-bold tracking-xs',
                ch.activeButtons.includes(btn) ? 'border mx-toggle-on' : 'border mx-toggle-off',
              )}
            >
              {btn}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <FaderBar pct={ch.faderPct} />
        {ch.footer ? (
          <span className="text-xs text-signal-400 block text-center tracking-lg opacity-80">
            {copy.loudnessLabel} {ch.footer.lufs} {copy.separator} {copy.peakLabel} {ch.footer.pk}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function ChannelMobile({ ch, copy }: { ch: DawMixerChannel; copy: DawMixerCopy }) {
  const isMaster = ch.id === MASTER_CHANNEL_ID;
  return (
    <div
      className={cn(
        'relative border-b border-(color:--color-signal-quiet) px-panel pt-4 pb-panel-wide flex flex-col gap-3',
        ch.focused
          ? 'bg-(color:--color-accent-tint-light) channel-row-focused'
          : 'bg-(color:--color-mixer-row-tint)',
        isMaster && ['mx-master-gradient-mobile', 'border-t-2 border-t-(color:--color-accent)'],
      )}
      data-focused={ch.focused || undefined}
      data-channel={isMaster ? 'master' : undefined}
      data-testid={`channel-mobile-${ch.id}`}
    >
      <ChannelHeadingMobile ch={ch} copy={copy} />
      <div className="text-signal-400 text-xs tracking-2xs leading-ratio-1-4" data-testid="mx-ref">
        <ParsedText text={ch.desc} />
      </div>
      <div className="flex flex-col gap-2">
        <StaticMeter
          pct={ch.meterPct}
          segments={METER_SEGMENTS}
          clipping={ch.meterClipping ?? false}
        />
        <StaticFader pct={ch.faderPct} />
      </div>
      <PluginChainMobile plugins={ch.plugins} channelId={ch.id} copy={copy} />
      <ChannelControlsMobile ch={ch} copy={copy} />
      {ch.terminalLines ? (
        <div className="border border-(color:--color-signal-quiet) px-inset py-2 mt-1">
          {ch.terminalLines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list that never reorders; a text key would repeat each line in the flight payload
            <div key={i} className="text-xs text-signal-400 leading-ratio-1-8">
              <ParsedText text={line} />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function DawMixerMobile({ mixer, copy }: { mixer: DawMixer; copy: DawMixerCopy }) {
  return (
    <div
      className="font-mono text-xs text-(color:--color-text) flex flex-col"
      data-testid="daw-mixer-mobile"
    >
      <SessionHeaderMobile mixer={mixer} copy={copy} />
      <MixLegendMobile mixer={mixer} copy={copy} />
      {mixer.channels.map((ch) => (
        <ChannelMobile key={ch.id} ch={ch} copy={copy} />
      ))}
    </div>
  );
}

const MIXER_VARIANT = { touch: 'touch', pointer: 'pointer' } as const;

export function DawMixerContent({ locale }: { locale: SiteLocale }) {
  const mixer = dawMixer[locale];
  const copy = dawMixerCopy[locale];
  return (
    <>
      <div data-mixer-variant={MIXER_VARIANT.touch}>
        <DawMixerMobile mixer={mixer} copy={copy} />
      </div>
      <div data-mixer-variant={MIXER_VARIANT.pointer}>
        <DawMixerDesktop mixer={mixer} copy={copy} />
      </div>
    </>
  );
}
