import { useId } from 'react';
import { PageMain } from '@/components/PageMain';
import { errorsContent } from '@/content/errors';
import type { SiteLocale } from '@/content/site-locale';
import { WaterNumber } from '@/features/errors/ui/WaterNumber';
import { ErrorHeading } from './ErrorHeading.client';
import { ErrorSentence } from './ErrorSentence';
import { ERROR_MAIN_CLASS } from './error-main';
import { RequestedPathLine } from './RequestedPathCmdLine.client';

export function NotFoundPage({ locale }: { locale: SiteLocale }) {
  const { notFound } = errorsContent[locale];
  const codeId = useId();
  return (
    <PageMain className={ERROR_MAIN_CLASS}>
      <p className="sr-only" id={codeId}>
        {notFound.codeLabel}
      </p>
      <WaterNumber code={notFound.code} />
      <ErrorHeading describedBy={codeId}>{notFound.title}</ErrorHeading>
      <ErrorSentence parts={notFound.sentence} />
      <RequestedPathLine content={notFound} />
    </PageMain>
  );
}
