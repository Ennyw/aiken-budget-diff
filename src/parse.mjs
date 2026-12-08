// Turn the JSON that `aiken check` prints (when stdout is not a TTY) into a
// flat map of test results keyed by "module.{test}".

/**
 * @typedef {{ module: string, title: string, kind: 'unit' | 'property',
 *             status: string, expectsFailure: boolean,
 *             mem?: number, cpu?: number }} TestResult
 */

/**
 * @param {string | object} input raw stdout of `aiken check`, or parsed JSON
 * @returns {Map<string, TestResult>}
 */
export function parseCheckOutput(input) {
  const report = typeof input === 'string' ? JSON.parse(input) : input;
  if (!report || !Array.isArray(report.modules)) {
    throw new Error('Unrecognised `aiken check` output: missing "modules" array');
  }

  const results = new Map();
  for (const mod of report.modules) {
    // The published JSON schema says "test", the CLI (v1.1.x) prints "tests".
    const tests = mod.tests ?? mod.test ?? [];
    for (const t of tests) {
      const units = t.execution_units;
      const kind = t.kind ?? (units ? 'unit' : 'property');
      const key = `${mod.name}.{${t.title}}`;
      results.set(key, {
        module: mod.name,
        title: t.title,
        kind,
        status: t.status,
        // `test foo() fail { ... }` reports on_failure "succeed_eventually" (or
        // "succeed_immediately"); ordinary tests report "fail_immediately".
        expectsFailure: Boolean(t.on_failure) && t.on_failure !== 'fail_immediately',
        ...(units ? { mem: units.mem, cpu: units.cpu } : {}),
      });
    }
  }
  return results;
}
