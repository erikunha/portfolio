'use client';

import { usePathname } from 'next/navigation';
import { Suspense } from 'react';
import type { ErrorsContent } from '@/content/errors.schema';

const MAX_PATH_CHARS = 64;
const PATH_ELLIPSIS = '...';
const SPOOFING_CONTROLS = /(?!‍)[\p{Cc}\p{Cf}]/gu;

export function readablePath(pathname: string | null, fallback: string): string {
  if (!pathname) return fallback;
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    decoded = pathname;
  }
  decoded = decoded.replace(SPOOFING_CONTROLS, '');
  if (decoded === '') return fallback;
  const characters = Array.from(decoded);
  return characters.length > MAX_PATH_CHARS
    ? `${characters.slice(0, MAX_PATH_CHARS - PATH_ELLIPSIS.length).join('')}${PATH_ELLIPSIS}`
    : decoded;
}

type RequestedPathContent = Pick<
  ErrorsContent['notFound'],
  'askedLabel' | 'askedFallback' | 'pathFallback'
>;

function PathLine({ content, path }: { content: RequestedPathContent; path: string }) {
  return (
    <p className="err-asked" data-dry="">
      {content.askedLabel} <code>{path}</code>
    </p>
  );
}

function CurrentPathLine({ content }: { content: RequestedPathContent }) {
  return <PathLine content={content} path={readablePath(usePathname(), content.pathFallback)} />;
}

export function RequestedPathLine({ content }: { content: RequestedPathContent }) {
  return (
    <Suspense
      fallback={
        <p className="err-asked" data-dry="">
          {content.askedFallback}
        </p>
      }
    >
      <CurrentPathLine content={content} />
    </Suspense>
  );
}
