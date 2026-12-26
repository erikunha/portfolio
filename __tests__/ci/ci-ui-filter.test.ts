import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { computeCategories, renderProjection } from '@/scripts/ci/detect-changes.ts';
import { AI_PATHS, AI_ROOTS, APP_PATHS, UI_PATHS } from '@/scripts/ci/detect-changes-paths.ts';

describe('detect-changes-paths manifest: `ui` filter (visual / Argos gate)', () => {
  it('excludes package.json so a script-only edit does not trip the visual suite', () => {
    expect(UI_PATHS).not.toContain('package.json');
  });

  it('still includes pnpm-lock.yaml so UI-affecting dependency bumps are caught', () => {
    expect(UI_PATHS).toContain('pnpm-lock.yaml');
  });

  it('keeps package.json in the broader `app` filter (build/e2e/perf still gate on it)', () => {
    expect(APP_PATHS).toContain('package.json');
  });

  it('excludes evals and the env test file from the ui filter (harness/tests never render)', () => {
    expect(UI_PATHS).toContain(':(exclude)evals/**');
    expect(UI_PATHS).toContain(':(exclude)lib/env.test.ts');
    expect(UI_PATHS).toContain('lib/');
  });

  it('re-arms `ui` via a semantic compare of package.json render fields', () => {
    expect(
      computeCategories({
        aiChanged: false,
        appChanged: false,
        uiChanged: false,
        pkgRenderChanged: true,
      }),
    ).toMatchObject({ ui: true });
    expect(
      computeCategories({
        aiChanged: false,
        appChanged: false,
        uiChanged: false,
        pkgRenderChanged: false,
      }),
    ).toMatchObject({ ui: false });
  });
});

describe('detect-changes-paths manifest: `ai` filter (ask-eval calibration/corpus gate)', () => {
  it('watches evals/ask/ so a change to the shared judge core triggers the ai gate', () => {
    expect(AI_PATHS).toContain('evals/ask/');
  });

  it('still roots the closure at evals/ask/runner.ts (the gate entrypoint)', () => {
    expect(AI_ROOTS).toContain('evals/ask/runner.ts');
    expect(AI_PATHS).toContain('evals/ask/');
  });
});

describe('ui re-arm: browserslist and pnpm settings projection', () => {
  const pkgText = readFileSync(`${process.cwd()}/package.json`, 'utf8');
  const settingsText = readFileSync(`${process.cwd()}/pnpm-workspace.yaml`, 'utf8');
  const pkg = JSON.parse(pkgText);
  const base = renderProjection(pkgText, settingsText);
  const browserslist = pkg.browserslist as string[];
  const settings = parse(settingsText) as Record<string, Record<string, unknown>>;

  const projectionWith = (block: string, key: string) =>
    renderProjection(
      pkgText,
      stringify({ ...settings, [block]: { ...settings[block], [key]: 'a-new-value' } }),
    );

  it('detects a browserslist array-ELEMENT edit (the case a line-grep misses)', () => {
    const edited = structuredClone(pkg);
    edited.browserslist = [`${browserslist[0]} `, ...browserslist.slice(1)];
    expect(renderProjection(JSON.stringify(edited), settingsText)).not.toBe(base);
  });

  it.each(['overrides', 'patchedDependencies', 'allowBuilds'])('detects a %s edit', (block) => {
    expect(projectionWith(block, 'a-new-entry')).not.toBe(
      renderProjection(pkgText, stringify(settings)),
    );
  });

  it('reads every override and patch of the settings file', () => {
    for (const key of Object.keys({ ...settings.overrides, ...settings.patchedDependencies })) {
      expect(base).toContain(key);
    }
  });

  it('ignores a scripts-only edit (no spurious visual run)', () => {
    const edited = structuredClone(pkg);
    edited.scripts = { ...(pkg.scripts as object), 'x:probe': 'echo hi' };
    expect(renderProjection(JSON.stringify(edited), settingsText)).toBe(base);
  });
});
