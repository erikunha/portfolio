'use client';

import { type RefObject, useEffect, useRef } from 'react';
import { type CityCanvasCopy, githubCityCanvas } from '@/content/github-city-canvas';
import type { SiteLocale } from '@/content/site-locale';
import { GITHUB_URL } from '@/content/social-urls';
import {
  type CityParts,
  type CityState,
  mountCity,
  NO_CITY,
} from '@/features/home/github/engine/city';
import { type CitySnapshot, checksRun, readCity } from '@/features/home/github/model/city-record';
import { HOW_ID, overlay } from '@/features/home/github/ui/CityCanvas/overlay/overlay';
import { motionInEffect } from '@/lib/motion/motion';
import { subscribeMotion } from '@/lib/motion/motion-change';

const CITY_DATA_URL = '/api/city';

const NARROW_STAGE_PX = 600;
const DATA_WAIT_MS = 15_000;

async function readSnapshot(version: string): Promise<CitySnapshot> {
  const signal = AbortSignal.timeout(DATA_WAIT_MS);
  const response = await fetch(`${CITY_DATA_URL}/${version}`, { signal });
  if (!response.ok) throw new Error(`city data answered ${response.status}`);
  return readCity(await response.json());
}

const followMotion = (apply: (on: boolean) => void) => {
  apply(motionInEffect());
  return subscribeMotion(apply);
};

function partsOf(root: HTMLDivElement): CityParts {
  const find = <E extends HTMLElement>(selector: string) => root.querySelector(selector) as E;
  const box = find('.city-canvas-box');
  const [head, title, foot] = box.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
  return {
    root,
    layer: find('.city-canvas-layer'),
    line: find('i'),
    box,
    head,
    title,
    foot,
    said: find('output'),
    range: find('input'),
  };
}

type Refs = {
  root: RefObject<HTMLDivElement | null>;
  surface: RefObject<HTMLDivElement | null>;
  controls: RefObject<HTMLDivElement | null>;
};

function useCity(
  { root, surface, controls }: Refs,
  copy: CityCanvasCopy,
  locale: SiteLocale,
  version: string,
): void {
  const snapshot = useRef<{ version: string; list: CitySnapshot } | null>(null);
  const state = useRef<CityState>({});

  useEffect(() => {
    const host = surface.current;
    const buttons = controls.current;
    if (!(root.current && host && buttons)) return undefined;
    const parts = partsOf(root.current);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    host.replaceChildren(canvas);
    let gone = false;
    let stop: (() => void) | undefined;
    const layer = overlay({
      host: buttons,
      surface: host,
      locale,
      still: () => !motionInEffect(),
    });
    const start = async () => {
      if (snapshot.current?.version !== version) {
        const list = await readSnapshot(version);
        if (gone) return;
        snapshot.current = { version, list };
      }
      const { pulls, until } = snapshot.current.list;
      const checks = checksRun(snapshot.current.list);
      stop = mountCity(parts, {
        pulls,
        checks,
        until,
        locale: copy.dates,
        words: copy,
        narrow: () => parts.root.clientWidth < NARROW_STAGE_PX,
        motion: followMotion,
        state: state.current,
        drive: layer.drive,
        lens: layer.lens,
        room: layer.room,
        clash: layer.clash,
      });
    };
    start().catch((error: unknown) => {
      if (gone) return;
      console.warn('[city] The picture is not available:', error);
      parts.root.dataset['city'] = NO_CITY;
    });
    return () => {
      gone = true;
      stop?.();
      layer.destroy();
      host.replaceChildren();
      delete parts.root.dataset['city'];
    };
  }, [controls, copy, locale, root, surface, version]);
}

export type CityCanvasProps = { locale: SiteLocale; version: string; how: string };

export function CityCanvas({ locale, version, how }: CityCanvasProps) {
  const copy = githubCityCanvas[locale];
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  useCity({ root, surface, controls }, copy, locale, version);
  return (
    <div ref={root} className="city-canvas">
      <div ref={surface} className="city-canvas-surface" />
      <div className="city-canvas-layer" hidden>
        <i className="city-canvas-line" />
        <a
          className="city-canvas-box"
          href={GITHUB_URL}
          tabIndex={-1}
          target="_blank"
          rel="noopener noreferrer"
        >
          <div />
          <div lang="en" translate="no" data-from-feed="" />
          <div />
        </a>
      </div>
      <div ref={controls} className="city-overlay" />
      <p id={HOW_ID} hidden>
        {how}
      </p>
      <output className="sr-only" />
      <input
        type="range"
        className="city-canvas-step"
        min={0}
        max={0}
        defaultValue={0}
        aria-label={copy.step}
        disabled
      />
    </div>
  );
}
