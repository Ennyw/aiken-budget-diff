// Render a diff as GitHub-flavoured Markdown for a PR comment / job summary.

export const MARKER = '<!-- aiken-budget-diff -->';
const DEFAULT_TITLE = 'Aiken budget diff';

/** Hidden marker that identifies our comment. Each title gets its own, so
 *  several projects in one repo each keep a separate comment. */
export function markerFor(title = DEFAULT_TITLE) {
  return title === DEFAULT_TITLE ? MARKER : `<!-- aiken-budget-diff: ${title.replace(/--/g, '')} -->`;
}

const fmtInt = new Intl.NumberFormat('en-US');

// GitHub rejects comments over 65,536 characters. Large projects (aiken-lang/stdlib
// has ~1,000 unit tests) can change every test at once, e.g. after a dependency
// bump, so long lists are cut and the rest is counted.
export const LIMITS = { changed: 50, added: 50, removed: 50 };
const MAX_COMMENT = 60_000;

/**
 * @param {ReturnType<import('./diff.mjs').diffResults>} diff
 * @param {{ title?: string, baseLabel?: string, headLabel?: string,
 *           baseMissing?: boolean, baseError?: string,
 *           compilers?: { base: string, head: string } }} [opts]
 */
export function renderMarkdown(diff, opts = {}) {
  const title = opts.title ?? DEFAULT_TITLE;
  const lines = [markerFor(title), `### ${title}`, ''];

  const compared = opts.baseLabel && opts.headLabel
    ? `Comparing \`${opts.baseLabel}\` → \`${opts.headLabel}\`. `
    : '';

  if (opts.compilers && opts.compilers.base !== opts.compilers.head) {
    lines.push(`ℹ️ The base was built with Aiken ${opts.compilers.base} and this PR with ${opts.compilers.head}, ` +
      'as each side\'s aiken.toml asks. Part of any difference may come from the compiler change.', '');
  }

  if (opts.baseError) {
    lines.push(`${compared}⚠️ \`aiken check\` failed on the base commit (${opts.baseError}), so there is nothing to compare against. ` +
      'The job log has the details.');
    return finish(lines, diff);
  }

  if (opts.baseMissing) {
    lines.push(`${compared}The base commit has no test results (it may not contain this Aiken project yet), so every test is listed as new.`, '');
  }

  const n = diff.changed.length;
  const unitTests = n + diff.unchanged.length + diff.added.length;
  if (unitTests === 0 && diff.removed.length === 0) {
    lines.push(`${compared}No unit tests found, so there are no costs to compare.`);
    return finish(lines, diff);
  }
  if (n === 0 && diff.added.length === 0 && diff.removed.length === 0) {
    lines.push(`${compared}✅ No change in execution costs across ${plural(diff.unchanged.length, 'test')}.`);
  } else if (!opts.baseMissing) {
    const parts = [];
    if (diff.increased) parts.push(`${diff.increased} more expensive`);
    if (diff.decreased) parts.push(`${diff.decreased} cheaper`);
    const detail = parts.length ? ` (${parts.join(', ')})` : '';
    const churn = [];
    if (diff.added.length) churn.push(`${diff.added.length} added`);
    if (diff.removed.length) churn.push(`${diff.removed.length} removed`);
    const extra = churn.length ? ` Tests ${churn.join(', ')}.` : '';
    if (n === 0) {
      lines.push(`${compared}No existing test changed cost (${plural(diff.unchanged.length, 'test')} compared).${extra}`);
    } else {
      lines.push(`${compared}**${plural(n, 'test')} changed**${detail}, ${diff.unchanged.length} unchanged.${extra}`);
    }
  }

  if (diff.regressions.length) {
    lines.push('', '> [!CAUTION]',
      `> ${plural(diff.regressions.length, 'test')} grew by more than the ${diff.threshold}% limit (marked ❗).`);
  }

  if (diff.failing) {
    lines.push('', `⚠️ ${plural(diff.failing, 'unit test')} ${diff.failing === 1 ? 'fails' : 'fail'} on this PR. ` +
      'A failing test may stop early, so its cost can look lower than it is.');
  }

  if (n > 0) {
    lines.push('', '| Test | Mem | Δ Mem | CPU | Δ CPU |', '| :-- | --: | --: | --: | --: |');
    for (const c of diff.changed.slice(0, LIMITS.changed)) {
      const flag = (c.head.expectsFailure ? ' <sub>(fail test)</sub>' : '') + failingLabel(c.head, c.base) + (c.overThreshold ? ' ❗' : '');
      lines.push(`| \`${c.key}\`${flag} | ${fmtInt.format(c.head.mem)} | ${fmtDelta(c.mem)} | ${fmtInt.format(c.head.cpu)} | ${fmtDelta(c.cpu)} |`);
    }
    const hidden = diff.changed.slice(LIMITS.changed);
    if (hidden.length) {
      const flagged = hidden.filter((c) => c.overThreshold).length;
      lines.push('', `…and ${hidden.length} more changed test${hidden.length === 1 ? '' : 's'} with smaller changes` +
        (flagged ? `, ${flagged} of them over the limit` : '') + '.');
    }
  }

  if (diff.added.length) {
    lines.push('', details(`New tests (${diff.added.length})`, [
      '| Test | Mem | CPU |', '| :-- | --: | --: |',
      ...diff.added.slice(0, LIMITS.added).map((a) => `| \`${a.key}\`${failingLabel(a.head)} | ${fmtInt.format(a.head.mem)} | ${fmtInt.format(a.head.cpu)} |`),
      ...more(diff.added.length - LIMITS.added),
    ]));
  }
  if (diff.removed.length) {
    lines.push('', details(`Removed tests (${diff.removed.length})`,
      [...diff.removed.slice(0, LIMITS.removed).map((r) => `- \`${r.key}\``), ...more(diff.removed.length - LIMITS.removed)]));
  }
  return finish(lines, diff);
}

function finish(lines, diff) {
  const notes = ['Costs are the mem and CPU units `aiken check` reports for each unit test.'];
  if (diff.changed.some((c) => c.head.expectsFailure)) {
    notes.push('A fail test measures the cost up to the point where the code fails.');
  }
  if (diff.skipped) notes.push(`Property tests (${diff.skipped}) are left out because \`aiken check\` reports no costs for them.`);
  notes.push('Generated by aiken-budget-diff.');
  lines.push('', `<sub>${notes.join(' ')}</sub>`);

  let md = lines.join('\n') + '\n';
  if (md.length > MAX_COMMENT) {
    // Very long test names could still push us over; keep the start, which has
    // the summary and the biggest changes.
    md = md.slice(0, MAX_COMMENT).replace(/\n[^\n]*$/, '') +
      '\n\n_Report cut short to fit in a GitHub comment._\n';
  }
  return md;
}

function failingLabel(head, base) {
  if (head.status === 'fail') return ' <sub>(failing)</sub>';
  return base?.status === 'fail' ? ' <sub>(was failing)</sub>' : '';
}

function more(n) {
  return n > 0 ? [`- …and ${n} more`] : [];
}

function fmtDelta({ abs, pct }) {
  if (abs === 0) return '0';
  const sign = abs > 0 ? '+' : '−';
  const arrow = abs > 0 ? '↑' : '↓';
  const p = pct === null ? 'new' : `${sign}${Math.abs(pct).toFixed(2)}%`;
  return `${arrow} ${sign}${fmtInt.format(Math.abs(abs))} (${p})`;
}

function details(summary, body) {
  return ['<details>', `<summary>${summary}</summary>`, '', ...body, '', '</details>'].join('\n');
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
