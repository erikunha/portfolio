import { z } from 'zod';
import { SectionTextSchema } from './schema-primitives';

const DOCK_KEYS = ['home', 'work', 'shell', 'hire', 'menu'] as const;
const MENU_DOCK_KEY = 'menu';
const MIN_NAV_ITEMS = 1;

const NavTextSchema = SectionTextSchema;

const DockControlSchema = z
  .object({
    key: z.enum(DOCK_KEYS),
    label: NavTextSchema,
    sectionId: NavTextSchema.optional(),
    href: z.url().optional(),
    accessibleName: NavTextSchema.optional(),
    lang: NavTextSchema.optional(),
  })
  .refine(
    ({ key, sectionId, href }) =>
      key === MENU_DOCK_KEY ? !sectionId && !href : Boolean(sectionId) !== Boolean(href),
    {
      message:
        'A dock control targets exactly one section or one link; the menu control targets neither',
    },
  );

const SiteLinkSchema = z.object({
  label: NavTextSchema,
  shortLabel: NavTextSchema.optional(),
  href: z.string().regex(/^(\/(?!\/)\S*|https:\/\/\S+)$/),
  external: z.boolean(),
  accessibleName: NavTextSchema.optional(),
});

const NavigationCopySchema = z.object({
  drawerLabel: NavTextSchema,
  navLabel: NavTextSchema,
  openMenu: NavTextSchema,
  closeDrawer: NavTextSchema,
  closeText: NavTextSchema,
  otherPagesLabel: NavTextSchema,
  youAreHere: NavTextSchema,
  dockLabel: NavTextSchema,
  motionLabel: NavTextSchema,
  motionOn: NavTextSchema,
  motionOff: NavTextSchema,
  langSwitchLabel: NavTextSchema,
  skipLabel: NavTextSchema,
  siteNavLabel: NavTextSchema,
  backToTopLabel: NavTextSchema,
});

type NavigationDraft = {
  dock: readonly z.infer<typeof DockControlSchema>[];
};

type SectionTarget = { id: string; dock: string };

function dockKeyIssues({ dock }: NavigationDraft, sections: readonly SectionTarget[]): string[] {
  const dockKeys: readonly string[] = dock.map(({ key }) => key);
  const issues: string[] = [];
  if (new Set(dockKeys).size !== dockKeys.length) issues.push('Dock control keys must be unique');
  if (!dockKeys.includes(MENU_DOCK_KEY)) issues.push('The dock needs a menu control');
  for (const { dock: key } of sections) {
    if (!dockKeys.includes(key)) issues.push(`Section points at missing dock control "${key}"`);
  }
  return issues;
}

function sectionIssues({ dock }: NavigationDraft, sections: readonly SectionTarget[]): string[] {
  const sectionIds = sections.map(({ id }) => id);
  return dockKeyIssues({ dock }, sections).concat(
    dock.flatMap(({ sectionId }) =>
      sectionId && !sectionIds.includes(sectionId)
        ? [`Dock targets unknown section "${sectionId}"`]
        : [],
    ),
  );
}

export function createNavigationSchema(sections: readonly SectionTarget[]) {
  return z
    .object({
      copy: NavigationCopySchema,
      dock: z.array(DockControlSchema).min(MIN_NAV_ITEMS).readonly(),
      siteLinks: z.array(SiteLinkSchema).readonly(),
    })
    .superRefine((navigation, ctx) => {
      for (const message of sectionIssues(navigation, sections)) {
        ctx.addIssue({ code: 'custom', message });
      }
    });
}
