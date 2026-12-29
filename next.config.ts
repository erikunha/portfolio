import createMDX from '@next/mdx';
import type { NextConfig } from 'next';
import { SECTION_ID, sectionPath } from './content/section-registry';
import { localizedPath, SITE_LOCALES, type SiteLocale } from './content/site-locale';
import { commitSha } from './lib/env-build';
import { localPlugin } from './lib/mdx/local-plugins';

const withMDX = createMDX({
  options: {
    remarkPlugins: [
      localPlugin(`${process.cwd()}/lib/mdx/remark-gfm-wrapper.mjs`),
      localPlugin(`${process.cwd()}/lib/mdx/remark-preview-source.mjs`),
      localPlugin(`${process.cwd()}/lib/mdx/remark-table-caption.mjs`),
    ],
    rehypePlugins: [['rehype-pretty-code', { theme: 'github-dark-dimmed' }]],
  },
});

const ISO_DATE_LENGTH = 10;
const BUILD_DATE = new Date().toISOString().slice(0, ISO_DATE_LENGTH);

const CSP_REPORT_PATH = '/api/csp-report';
const CSP_REPORT_GROUP = 'csp-endpoint';

const SPECULATION_RULES_PATH = '/speculation-rules.json';
const SPECULATION_RULES_CONTENT_TYPE = 'application/speculationrules+json';
const SPECULATION_RULES_MAX_AGE_SECONDS = 3600;
const PAGE_ROUTES_SOURCE = '/((?!api/|_next/)[^.]*)';
const BUILD_ASSETS_SOURCE = '/_next/static/:path*';

const REPORTING_DIRECTIVES: readonly string[] = [
  `report-to ${CSP_REPORT_GROUP}`,
  `report-uri ${CSP_REPORT_PATH}`,
];

const VERCEL_CONNECT_SOURCES: readonly string[] = ['https://va.vercel-scripts.com'];

function contentSecurityPolicy(options: { connectSources: readonly string[] }): string {
  const directives: readonly string[] = [
    "default-src 'self'",
    process.env.NODE_ENV === 'development'
      ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://va.vercel-scripts.com"
      : "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    ['connect-src', "'self'", ...options.connectSources].join(' '),
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "worker-src 'self'",
    ...REPORTING_DIRECTIVES,
  ];
  return directives.join('; ');
}

const INLINE_SURFACE_PROBE_DIRECTIVES: readonly string[] = [
  "script-src-attr 'none'",
  "style-src-elem 'self'",
  "style-src-attr 'unsafe-inline'",
];

function reportOnlyProbePolicy(): string {
  return ["connect-src 'self'", ...INLINE_SURFACE_PROBE_DIRECTIVES, ...REPORTING_DIRECTIVES].join(
    '; ',
  );
}

const guessableAddresses = (locale: SiteLocale): ReadonlyArray<readonly [string, string]> => [
  ['/resume', localizedPath(locale, '/cv')],
  ['/projects', sectionPath(locale, SECTION_ID.projects)],
  ['/contact', sectionPath(locale, SECTION_ID.contact)],
];

const guessableAddressRedirects = () =>
  SITE_LOCALES.flatMap((locale) =>
    guessableAddresses(locale).map(([path, destination]) => ({
      source: localizedPath(locale, path),
      destination,
      permanent: false,
    })),
  );

const nextConfig: NextConfig = {
  env: { BUILD_DATE, RELEASE: commitSha() },
  poweredByHeader: false,
  pageExtensions: ['ts', 'tsx', 'mdx'],
  cacheComponents: true,
  partialPrefetching: false,
  experimental: {
    agentFeedback: false,
    turbopackMinifyBeforeChunking: false,
    turbopackCjsTreeShaking: true,
    turbopackChunking: { minChunkSize: 32_000 },
    turbopackCrossModuleConstants: true,
  },
  turbopack: {
    resolveAlias: {
      'next/dist/build/polyfills/process': { browser: './lib/dom/process-shim.cjs' },
    },
  },
  trailingSlash: false,
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [320, 390, 640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    remotePatterns: [{ protocol: 'https', hostname: 'i.ytimg.com', pathname: '/vi/**' }],
  },
  redirects: async () => guessableAddressRedirects(),
  headers: async () => [
    {
      source: PAGE_ROUTES_SOURCE,
      headers: [{ key: 'Speculation-Rules', value: `"${SPECULATION_RULES_PATH}"` }],
    },
    {
      source: SPECULATION_RULES_PATH,
      headers: [
        { key: 'Content-Type', value: SPECULATION_RULES_CONTENT_TYPE },
        { key: 'Cache-Control', value: `public, max-age=${SPECULATION_RULES_MAX_AGE_SECONDS}` },
      ],
    },
    {
      source: BUILD_ASSETS_SOURCE,
      headers: [{ key: 'Cross-Origin-Resource-Policy', value: 'same-origin' }],
    },
    {
      source: '/(.*)',
      headers: [
        {
          key: 'Content-Security-Policy',
          value: contentSecurityPolicy({ connectSources: VERCEL_CONNECT_SOURCES }),
        },
        {
          key: 'Content-Security-Policy-Report-Only',
          value: reportOnlyProbePolicy(),
        },
        { key: 'Reporting-Endpoints', value: `${CSP_REPORT_GROUP}="${CSP_REPORT_PATH}"` },
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        {
          key: 'Permissions-Policy',
          value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=()',
        },
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains',
        },
      ],
    },
  ],
};

export default withMDX(nextConfig);
