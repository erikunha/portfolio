import '@/app/css/home.css';
import { AiMetricsSection } from '@/app/_composition/AiMetricsSection';
import { ShellSection } from '@/app/_composition/ShellSection';
import { SiteShell } from '@/app/_composition/SiteShell';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PageMain } from '@/components/PageMain';
import { homeJsonLdByLocale } from '@/content/reading-views';
import { localizedPath, type SiteLocale } from '@/content/site-locale';
import { ContactSection } from '@/features/contact/ui/ContactSection';
import { About } from '@/features/home/about/ui/About';
import { GitLogSection } from '@/features/home/career/ui/GitLogSection';
import { Footer } from '@/features/home/footer/ui';
import type { CityEdition } from '@/features/home/github/server/city-source';
import { GithubSection } from '@/features/home/github/ui/GithubSection';
import { GuitarSection } from '@/features/home/guitar/ui/GuitarSection';
import { Hero } from '@/features/home/hero/ui/Hero';
import { ProjectsSection } from '@/features/home/projects/ui/ProjectsSection';
import { HottestTakesSection } from '@/features/home/takes/ui/HottestTakesSection';
import { ProfilePageJsonLd } from '@/features/reading/ui/ProfilePageJsonLd';

const HOME_PATH = '/';

export function SiteHome({ locale, city }: { locale: SiteLocale; city?: CityEdition }) {
  const route = localizedPath(locale, HOME_PATH);
  return (
    <SiteShell locale={locale} route={route}>
      <ProfilePageJsonLd node={homeJsonLdByLocale[locale]} route={route} />
      <PageMain>
        <ErrorBoundary locale={locale}>
          <Hero locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <ShellSection locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <About locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <ContactSection locale={locale} defer />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <AiMetricsSection locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <ProjectsSection locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <GithubSection locale={locale} {...(city && { edition: city })} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <GitLogSection locale={locale} defer />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <GuitarSection locale={locale} defer />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <HottestTakesSection locale={locale} defer />
        </ErrorBoundary>
      </PageMain>
      <ErrorBoundary locale={locale}>
        <Footer locale={locale} />
      </ErrorBoundary>
    </SiteShell>
  );
}
