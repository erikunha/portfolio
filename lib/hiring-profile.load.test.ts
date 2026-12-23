import { expect, it } from 'vitest';
import { credentials } from '@/content/credentials';
import { education } from '@/content/education';
import { gitLog } from '@/content/git-log';
import { OPEN_ROLE_TOKENS } from '@/content/open-roles';
import { PROFILE_FACT, profile, profileLocation, YEARS_OF_EXPERIENCE } from '@/content/profile';
import { SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';
import { formatCredentialSummary, formatEducationLocation } from '@/lib/format/education-format';

function claims(value: unknown, path: string): [string, unknown][] {
  if (value === null || typeof value !== 'object') return [[path, value]];
  return Object.entries(value).flatMap(([key, child]) => claims(child, `${path}.${key}`));
}

it('publishes a complete profile from a copy of the module that this test loads', async () => {
  const { HIRING_PROFILE, HiringProfileSchema } = await import('@/lib/hiring-profile');

  expect(claims(HIRING_PROFILE, 'profile').filter(([, claim]) => claim === '')).toEqual([]);
  const lists = Object.entries(HIRING_PROFILE).filter(([, value]) => Array.isArray(value));
  for (const [name, list] of lists) {
    const entries = (list as unknown[]).map((entry) => JSON.stringify(entry));
    expect(entries.length, name).toBeGreaterThan(0);
    expect(new Set(entries).size, name).toBe(entries.length);
  }

  expect(HIRING_PROFILE).toMatchObject({
    '@context': [
      'https://schema.org',
      { HiringProfile: `${social.site}/api/erik.json#HiringProfile` },
    ],
    '@type': 'HiringProfile',
    name: profile.fullName,
    alias: profile.displayName,
    title: profile.title,
    timezone: profile.timezone,
    url: social.site,
    email: social.email,
    github: social.github,
    linkedin: social.linkedin,
    seniority: ['senior'],
    yoe: YEARS_OF_EXPERIENCE,
    availability: profile.availability,
    location: profileLocation,
    languages: profile.languages,
    certifications: credentials.map(formatCredentialSummary),
    last_updated_timezone: 'UTC',
  });
  expect(HIRING_PROFILE.open_to).toEqual(['full_time', 'contract', 'ic', ...OPEN_ROLE_TOKENS]);
  expect(HIRING_PROFILE.employers).toEqual(
    gitLog[SITE_LOCALE.en].map((entry) => ({
      name: entry.company,
      url: entry.companyUrl,
      role: entry.role,
      domain: entry.domain,
      current: entry.endMonth === null,
      dates: entry.date,
    })),
  );
  expect(HIRING_PROFILE.education).toEqual(
    education[SITE_LOCALE.en].map((entry) => ({
      institution: entry.institution,
      degree: entry.degree,
      location: formatEducationLocation(entry),
      years: entry.period,
      in_progress: entry.expectedCompletion !== null,
    })),
  );
  expect(HIRING_PROFILE.receipts).toMatchObject({
    tx_volume_per_year: PROFILE_FACT.txPerYear,
    revenue_platform: expect.stringContaining(PROFILE_FACT.groupRevenue),
    mau_peak: expect.stringContaining(PROFILE_FACT.peakMau),
    labs_delivered: expect.stringContaining(PROFILE_FACT.labsDelivered),
    banking_customers: expect.stringContaining(PROFILE_FACT.bankingClients),
  });

  const refused = [
    { yoe: 0 },
    { yoe: 1.5 },
    { url: 'not a url' },
    { email: 'not an address' },
    { last_updated_timezone: 'CET' },
  ];
  for (const change of refused) {
    expect(HiringProfileSchema.safeParse({ ...HIRING_PROFILE, ...change }).success).toBe(false);
  }
});
