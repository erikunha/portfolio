import { EMAIL_LABEL } from '@/content/server-error-core';
import { EMAIL_ADDRESS } from '@/content/social-urls';

export function ErrorEmail() {
  return (
    <p className="err-ref">
      {EMAIL_LABEL} <a href={`mailto:${EMAIL_ADDRESS}`}>{EMAIL_ADDRESS}</a>
    </p>
  );
}
