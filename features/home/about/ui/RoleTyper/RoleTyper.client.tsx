'use client';

import { useEffect, useRef } from 'react';
import { cn } from '@/lib/class-names/cn';
import { afterActivation } from '@/lib/dom/prerender.client';
import { readMotion } from '@/lib/motion/motion';
import { subscribeMotion } from '@/lib/motion/motion-change';
import { typeOut } from '@/lib/motion/typewriter';

const TYPE_MS = 80;

export function RoleTyper({ role, className }: { role: string; className?: string | undefined }) {
  const pillRef = useRef<HTMLSpanElement>(null);
  const liveRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const pill = pillRef.current;
    if (!pill) return;
    const node: HTMLSpanElement = pill;

    let cancelled = !readMotion();
    let activated = false;
    let stopTyping: (() => void) | undefined;

    function start() {
      cancelled = false;
      if (!activated) return;
      node.textContent = '[]';
      stopTyping = typeOut(role, {
        stepMs: TYPE_MS,
        onText: (text) => {
          node.textContent = `[${text}]`;
        },
        onDone: () => {
          if (liveRef.current) liveRef.current.textContent = role;
        },
      });
    }

    const cancelActivation = afterActivation(() => {
      activated = true;
      if (!cancelled) start();
    });

    const unsubscribe = subscribeMotion((on) => {
      if (!on) {
        cancelled = true;
        stopTyping?.();
        node.textContent = `[${role}]`;
      } else if (cancelled) {
        start();
      }
    });

    return () => {
      cancelled = true;
      cancelActivation();
      stopTyping?.();
      unsubscribe();
    };
  }, [role]);

  return (
    <>
      <span className="role-typer" aria-hidden="true">
        <span className={cn(className, 'role-typer-sizer')} data-role-text={`[${role}]`} />
        <span
          className={className}
          data-role-pill="true"
          ref={pillRef}
          aria-hidden="true"
        >{`[${role}]`}</span>
      </span>
      <span className="sr-only" ref={liveRef} role="status" aria-live="polite">
        {role}
      </span>
    </>
  );
}
