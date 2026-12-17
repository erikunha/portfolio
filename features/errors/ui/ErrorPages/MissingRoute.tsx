import { notFound } from 'next/navigation';
import { type ReactNode, Suspense } from 'react';

function ThrowNotFound(): never {
  notFound();
}

export function MissingRoute({ fallback }: { fallback: ReactNode }) {
  return (
    <Suspense fallback={fallback}>
      <ThrowNotFound />
    </Suspense>
  );
}
