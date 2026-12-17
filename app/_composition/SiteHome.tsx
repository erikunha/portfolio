import '@/app/css/home.css';
import { AiMetricsSection } from '@/app/_composition/AiMetricsSection';
import { ShellSection } from '@/app/_composition/ShellSection';
import { SiteShell } from '@/app/_composition/SiteShell';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PageMain } from '@/components/PageMain';
import { About } from '@/components/sections/About';
import { Footer } from '@/components/sections/Footer';
import { GitLogSection } from '@/components/sections/GitLogSection';
import { GuitarSection } from '@/components/sections/GuitarSection';
import { Hero } from '@/components/sections/Hero';
import { HottestTakesSection } from '@/components/sections/HottestTakesSection';
import { ProjectsSection } from '@/components/sections/ProjectsSection';
import { homeJsonLdByLocale } from '@/content/reading-views';
import { localizedPath, type SiteLocale } from '@/content/site-locale';
import { ContactSection } from '@/features/contact/ui/ContactSection';
import { ProfilePageJsonLd } from '@/features/reading/ui/ProfilePageJsonLd';

const HOME_PATH = '/';

export function SiteHome({ locale }: { locale: SiteLocale }) {
  const route = localizedPath(locale, HOME_PATH);
  return (
    <SiteShell locale={locale} route={route}>
      <ProfilePageJsonLd node={homeJsonLdByLocale[locale]} route={route} />
      <PageMain>
        <ErrorBoundary locale={locale}>
          <Hero locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <About locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <ShellSection locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <AiMetricsSection locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <ProjectsSection locale={locale} />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <GitLogSection locale={locale} defer />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <HottestTakesSection locale={locale} defer />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <GuitarSection locale={locale} defer />
        </ErrorBoundary>
        <ErrorBoundary locale={locale}>
          <ContactSection locale={locale} defer />
        </ErrorBoundary>
      </PageMain>
      <ErrorBoundary locale={locale}>
        <Footer locale={locale} />
      </ErrorBoundary>
    </SiteShell>
  );
}
