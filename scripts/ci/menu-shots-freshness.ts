import { isMain } from '../lib/is-main.ts';

const HOURS_PER_MANIFEST = 36;
const CAPTURE_GRACE_HOURS = 2;
const MS_PER_HOUR = 3_600_000;

export type Manifest = { commit: string; time: string };
export type Deployment = { sha: string; created_at: string };

export function staleReasons(manifest: Manifest, deployment: Deployment, now: number): string[] {
  const hoursSince = (time: string) => (now - Date.parse(time)) / MS_PER_HOUR;
  const reasons: string[] = [];
  if (!(hoursSince(manifest.time) <= HOURS_PER_MANIFEST)) {
    reasons.push(`the menu pictures are older than ${HOURS_PER_MANIFEST} hours (${manifest.time})`);
  }
  if (
    manifest.commit !== deployment.sha &&
    hoursSince(deployment.created_at) > CAPTURE_GRACE_HOURS
  ) {
    reasons.push(`the menu pictures show ${manifest.commit}, production runs ${deployment.sha}`);
  }
  return reasons;
}

async function readJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return (await response.json()) as T;
}

async function main() {
  const repository = process.env.GH_REPO;
  const manifest = await readJson<Manifest>(
    `https://github.com/${repository}/releases/download/menu-shots/manifest.json`,
    {},
  );
  const [deployment] = await readJson<Deployment[]>(
    `https://api.github.com/repos/${repository}/deployments?environment=Production&per_page=1`,
    { authorization: `Bearer ${process.env.GH_TOKEN}` },
  );
  if (!deployment) throw new Error('no production deployment found');
  const reasons = staleReasons(manifest, deployment, Date.now());
  for (const reason of reasons) console.error(`::error::${reason}`);
  if (reasons.length > 0) process.exitCode = 1;
}

if (isMain(import.meta.url)) await main();
