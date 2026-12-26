'use client';

import { usePathname } from 'next/navigation';
import { Suspense } from 'react';
import { NOT_FOUND_PATH_TOKEN } from '@/content/errors.constants';
import type { ErrorsContent } from '@/content/errors.schema';
import { CmdLine } from '@/design-system';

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
  'prompt' | 'command' | 'output' | 'pathFallback'
>;

function PathCmdLine({ content, path }: { content: RequestedPathContent; path: string }) {
  return (
    <CmdLine
      className="err-cmd"
      user=""
      prompt={content.prompt}
      command={content.command.replace(NOT_FOUND_PATH_TOKEN, () => path)}
      output={content.output.replace(NOT_FOUND_PATH_TOKEN, () => path)}
    />
  );
}

function CurrentPathCmdLine({ content }: { content: RequestedPathContent }) {
  return <PathCmdLine content={content} path={readablePath(usePathname(), content.pathFallback)} />;
}

export function RequestedPathCmdLine({ content }: { content: RequestedPathContent }) {
  return (
    <Suspense fallback={<PathCmdLine content={content} path={content.pathFallback} />}>
      <CurrentPathCmdLine content={content} />
    </Suspense>
  );
}
