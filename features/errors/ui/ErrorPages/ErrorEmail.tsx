import { EMAIL_ADDRESS } from '@/content/social-urls';

export function ErrorEmail({ label }: { label: string }) {
  return (
    <p className="err-mail" data-dry="">
      {label} <a href={`mailto:${EMAIL_ADDRESS}`}>{EMAIL_ADDRESS}</a>
    </p>
  );
}
