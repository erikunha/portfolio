const stryker = import.meta.resolve('@stryker-mutator/core/package.json');
const htmlReporter = new URL('dist/src/reporters/html-reporter.js', stryker).href;
const jsonReporter = new URL('dist/src/reporters/json-reporter.js', stryker).href;

export const nativeMutationReportWriter = `
async function writeNativeMutationReports(directory, report, htmlReport = report) {
  const { join } = require('node:path');
  const [{ HtmlReporter }, { JsonReporter }] = await Promise.all([
    import(${JSON.stringify(htmlReporter)}),
    import(${JSON.stringify(jsonReporter)}),
  ]);
  const log = { debug() {}, info() {} };
  const html = new HtmlReporter({ htmlReporter: { fileName: join(directory, 'mutation-report.html') } }, log);
  const json = new JsonReporter({ jsonReporter: { fileName: join(directory, 'mutation-report.json') } }, log);
  html.onMutationTestReportReady(htmlReport);
  json.onMutationTestReportReady(report);
  await Promise.all([html.wrapUp(), json.wrapUp()]);
}
`;
