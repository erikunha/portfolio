import type { ContactContent } from '@/content/contact';

export function ContactPrivacyNotice({ notice }: { notice: ContactContent['form']['privacy'] }) {
  return (
    <>
      {notice.text}
      <a className="underline" href={notice.href}>
        {notice.linkLabel}
      </a>
      {notice.end}
    </>
  );
}
