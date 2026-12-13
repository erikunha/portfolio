const LISTED_FILE = /^\[([\w-]+)\] (.+)$/;

export function parseVitestListing(output: string): Map<string, string[]> {
  const byProject = new Map<string, string[]>();
  for (const line of output.split('\n')) {
    const match = LISTED_FILE.exec(line.trim());
    if (match === null) continue;
    const [, project = '', file = ''] = match;
    byProject.set(project, [...(byProject.get(project) ?? []), file]);
  }
  if (byProject.size === 0) throw new Error(`vitest list printed no project file:\n${output}`);
  return byProject;
}
