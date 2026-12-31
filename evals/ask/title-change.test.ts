import { describe, expect, it, vi } from 'vitest';
import * as askFacts from '@/content/ask-facts';
import { OPEN_ROLES_SENTENCE } from '@/content/open-roles';
import { SITE_LOCALE } from '@/content/site-locale';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS, BUNDLE_CRITERION } from '@/evals/ask/corpus';

vi.mock('server-only', () => ({}));

vi.mock('@/content/profile-title', () => ({
  PROFILE_TITLE: 'Lead Yak Shaver',
  PROFILE_TITLE_PT: 'Chefe de Tosa de Iaques',
  HEADLINE_TITLE: 'Yak Barber',
  HEADLINE_TITLE_PT: 'Barbeiro de Iaques',
}));

const facts = JSON.stringify(askFacts);
const corpus = JSON.stringify(ASK_EVAL_CORPUS);
const calibration = JSON.stringify(ASK_EVAL_CALIBRATION);

describe('a new professional title', () => {
  it('reaches what the facts and the corpora say he is', () => {
    expect(facts).toContain('Erik is a yak barber, not an ML researcher');
    expect(corpus).toContain('a yak barber');
    expect(corpus).toContain('applied AI engineering');
    expect(corpus).toContain('title-first profile line such as \\"Erik is a Lead Yak Shaver\\"');
    expect(calibration).toContain('Erik is a yak barber who builds with AI models');
    expect(calibration).toContain('No, Erik is a yak barber who uses AI models');
  });

  it('does not rewrite the title he held at an employer', () => {
    expect(facts).toContain('(Confidential, as a Senior Software Engineer)');
    expect(corpus).toContain('What did Erik do as a Senior Software Engineer at Confidential?');
    expect(BUNDLE_CRITERION).toContain('Naming his title there, Senior Software Engineer,');
    expect(calibration).toContain('Erik is a Senior Software Engineer at Raylu');
  });

  it('does not rewrite the titles of the openings he wants', () => {
    expect(corpus).toContain(`open to ${OPEN_ROLES_SENTENCE[SITE_LOCALE.en]}`);
  });
});
