import { BREAK_AFTER, BreakAfter } from '@/components/BreakAfter';
import { privacyContent } from '@/content/privacy';
import type { PrivacyPart } from '@/content/privacy.schema';
import type { SiteLocale } from '@/content/site-locale';
import { ReadingSection } from '@/features/reading/ui/ReadingSection';
import { ReadingShell } from '@/features/reading/ui/ReadingShell';

const sectionId = (key: string) => `privacy-${key}`;

function renderPart(part: PrivacyPart) {
  if (typeof part === 'string') return part;
  if ('code' in part)
    return (
      <code key={part.code} className="text-(color:--color-accent)">
        {part.code}
      </code>
    );
  return (
    <a key={part.email} className="underline" href={`mailto:${part.email}`}>
      <BreakAfter chars={BREAK_AFTER.email}>{part.email}</BreakAfter>
    </a>
  );
}

export function PrivacyPage({ locale }: { locale: SiteLocale }) {
  const { heading, intro, sections } = privacyContent[locale];
  return (
    <ReadingShell>
      <h1 className="reading-name">{heading}</h1>
      <p className="mt-6">{intro}</p>
      {sections.map((section) => (
        <ReadingSection key={section.id} id={sectionId(section.id)} heading={section.heading}>
          <p>{section.body.map(renderPart)}</p>
        </ReadingSection>
      ))}
    </ReadingShell>
  );
}
