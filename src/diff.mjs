// Compare two sets of test results and classify every test.

/**
 * @typedef {import('./parse.mjs').TestResult} TestResult
 * @typedef {{ key: string, base: TestResult, head: TestResult,
 *             mem: Delta, cpu: Delta, overThreshold: boolean }} Change
 * @typedef {{ abs: number, pct: number | null }} Delta
 */

/**
 * @param {Map<string, TestResult>} base
 * @param {Map<string, TestResult>} head
 * @param {{ threshold?: number | null }} [opts] percentage; a test whose mem or
 *        cpu grows by more than this is flagged.
 */
export function diffResults(base, head, opts = {}) {
  const threshold = opts.threshold ?? null;
  const changed = [];
  const unchanged = [];
  const added = [];
  const removed = [];
  let skipped = 0; // property tests: aiken reports no execution units for them

  for (const [key, h] of head) {
    if (h.mem === undefined) { skipped++; continue; }
    const b = base.get(key);
    if (!b || b.mem === undefined) { added.push({ key, head: h }); continue; }

    const mem = delta(b.mem, h.mem);
    const cpu = delta(b.cpu, h.cpu);
    if (mem.abs === 0 && cpu.abs === 0) { unchanged.push(key); continue; }

    const overThreshold = threshold !== null &&
      [mem, cpu].some((d) => d.abs > 0 && (d.pct === null || d.pct > threshold));
    changed.push({ key, base: b, head: h, mem, cpu, overThreshold });
  }

  for (const [key, b] of base) {
    if (b.mem !== undefined && head.get(key)?.mem === undefined) removed.push({ key, base: b });
  }

  // Biggest relative movement first, so the interesting rows are on top.
  changed.sort((a, b) => score(b) - score(a) || a.key.localeCompare(b.key));
  added.sort((a, b) => a.key.localeCompare(b.key));
  removed.sort((a, b) => a.key.localeCompare(b.key));

  return {
    changed,
    unchanged,
    added,
    removed,
    skipped,
    threshold,
    // A test counts as "more expensive" if either mem or cpu went up.
    increased: changed.filter((c) => c.mem.abs > 0 || c.cpu.abs > 0).length,
    decreased: changed.filter((c) => c.mem.abs <= 0 && c.cpu.abs <= 0).length,
    // Unit tests that fail on the PR. They stop early, so their cost is partial.
    failing: [...head.values()].filter((t) => t.mem !== undefined && t.status === 'fail').length,
    regressions: changed.filter((c) => c.overThreshold),
  };
}

function delta(before, after) {
  const abs = after - before;
  const pct = before === 0 ? (abs === 0 ? 0 : null) : (abs / before) * 100;
  return { abs, pct };
}

function score(c) {
  const m = c.mem.pct === null ? Infinity : Math.abs(c.mem.pct);
  const p = c.cpu.pct === null ? Infinity : Math.abs(c.cpu.pct);
  return Math.max(m, p);
}
