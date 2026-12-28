'use client';

import { useRef } from 'react';
import { FaderIsland } from './FaderIsland.client';
import { pctToDb } from './pct-to-db';

interface FaderDbProps {
  decibelUnit: string;
  numberLang?: string;
  loudnessLabel: string;
  peakLabel: string;
  initialPct: number;
  channelName: string;
  faderLabel: string;
  footer?: { lufs: string; pk: string } | undefined;
}

export function FaderDbIsland({
  decibelUnit,
  numberLang,
  loudnessLabel,
  peakLabel,
  initialPct,
  channelName,
  faderLabel,
  footer,
}: FaderDbProps) {
  const dbRef = useRef<HTMLSpanElement>(null);

  const handlePctChange = (newPct: number) => {
    if (dbRef.current) {
      dbRef.current.textContent = pctToDb(newPct, numberLang);
    }
  };

  const handleAriaValueText = (pct: number) => `${pctToDb(pct, numberLang)} ${decibelUnit}`;

  return (
    <>
      <div className="p-0">
        <FaderIsland
          initialPct={initialPct}
          channelName={channelName}
          label={faderLabel}
          onPctChange={handlePctChange}
          onAriaValueText={handleAriaValueText}
        />
      </div>
      <div className="daw-channel-level tabular-nums tracking-xs leading-ratio-1-1 text-xs max-md:text-sm text-signal-400 text-right">
        <span ref={dbRef} className="dbValue">
          {pctToDb(initialPct, numberLang)}
        </span>
        <span className="dbUnit">{decibelUnit}</span>
        {footer ? (
          <span className="lufs">
            {loudnessLabel} {footer.lufs}
            {'\n'}
            {peakLabel} {footer.pk}
          </span>
        ) : null}
      </div>
    </>
  );
}
