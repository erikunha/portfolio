'use client';

import { Component, type ReactNode } from 'react';

import { DEFAULT_SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { reportClientError } from '@/lib/errors/report-client-error.client';
import { requestChunkRecovery } from '@/lib/errors/request-chunk-recovery.client';
import { UnavailableBox } from './UnavailableBox.client';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  locale?: SiteLocale;
  minHeight?: string;
  stale?: ReactNode;
  asked?: boolean | undefined;
}

interface State {
  hasError: boolean;
  stays?: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  private readonly stay = () => {
    this.setState({ stays: true });
  };

  override componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    reportClientError('[ErrorBoundary]', error, info.componentStack);
    requestChunkRecovery(error, this.stay, this.props.asked);
  }

  override render() {
    if (!this.state.hasError) return this.props.children;
    const { fallback, stale = fallback, locale = DEFAULT_SITE_LOCALE, minHeight } = this.props;
    const own = this.state.stays ? stale : fallback;
    if (own !== undefined) return own;
    return <UnavailableBox locale={locale} minHeight={minHeight} />;
  }
}
