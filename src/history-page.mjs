// The time machine's page: one HTML file, no libraries, nothing loaded from the network.

/** JSON that can sit inside a <script> without a commit message closing the tag. */
const embed = (data) => JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderHistoryPage(history) {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Budget history: ${esc(history.name)}</title>
<style>${CSS}</style>
<header>
  <p class="repo">${esc(history.name)}</p>
  <h1 id="headline"></h1>
  <div class="tools">
    <div class="seg" role="group" aria-label="Cost to show">
      <button data-metric="mem" aria-pressed="true">Mem</button><button data-metric="cpu" aria-pressed="false">CPU</button>
    </div>
    <input id="find" type="search" placeholder="Find a test" aria-label="Find a test">
  </div>
</header>
<main>
  <div class="plot"><svg id="chart" role="img" aria-label="Cost of each test at each commit"></svg><div id="tip" hidden></div></div>
  <section id="detail" aria-live="polite"></section>
</main>
<footer>Change since each test was first measured. Costs are the units <code>aiken check</code> reports for a unit test, not the price of a transaction. Made with aiken-budget-diff.</footer>
<script>const DATA=${embed(history)};(${client})(DATA)</script>
</html>
`;
}

const CSS = `
:root{color-scheme:light dark;--bg:#fbfaf7;--ink:#1b1d22;--soft:#6a6e78;--line:#dcdad3;--up:#c8371b;--down:#0b7d5c;--quiet:#a9a79f;--card:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#121418;--ink:#eceef2;--soft:#969ba7;--line:#2b2f37;--up:#ff7a5c;--down:#41cfa0;--quiet:#555b67;--card:#1a1d23}}
*{box-sizing:border-box}
body{margin:0 auto;max-width:1180px;padding:40px 28px;background:var(--bg);color:var(--ink);font:16px/1.5 ui-sans-serif,system-ui,"Segoe UI",sans-serif}
.repo{margin:0;color:var(--soft)}
h1{margin:4px 0 24px;max-width:27ch;font-size:clamp(28px,4.4vw,46px);line-height:1.1;letter-spacing:-.025em;text-wrap:balance}
h1 b{color:var(--up)}h1 i{color:var(--down);font-style:normal}
.tools{display:flex;flex-wrap:wrap;gap:12px}
.seg{display:flex;border:1px solid var(--line);border-radius:9px;overflow:hidden}
button{font:inherit;color:inherit;background:none;border:0;padding:8px 16px;cursor:pointer}
.seg [aria-pressed=true]{background:var(--ink);color:var(--bg)}
input{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:8px 14px;width:min(320px,100%)}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.plot{position:relative;margin:20px 0 8px}
svg{display:block;width:100%;height:auto;overflow:visible}
svg text{font-size:13px;fill:var(--soft)}
.grid{stroke:var(--line)}.zero{stroke:var(--soft)}
.t{fill:none;stroke:var(--quiet);stroke-width:1.5;opacity:.55;stroke-linejoin:round}
.t.up{stroke:var(--up);stroke-width:2.5;opacity:.9}.t.down{stroke:var(--down);stroke-width:2.5;opacity:.9}
.dim .t{opacity:.1}.dim .t.on{opacity:1;stroke-width:3.5}
.stop{cursor:pointer}.stop rect{fill:transparent}.stop:hover rect,.stop.sel rect{fill:var(--ink);opacity:.07}
.stop circle{fill:var(--quiet)}.stop.up circle{fill:var(--up)}.stop.down circle{fill:var(--down)}.stop.bad circle{fill:none;stroke:var(--quiet);stroke-dasharray:3 2}
.stop.sel text{fill:var(--ink);font-weight:650}
#tip{position:absolute;pointer-events:none;background:var(--ink);color:var(--bg);border-radius:8px;padding:7px 11px;font-size:14px;max-width:340px;overflow-wrap:anywhere}
#detail h2{margin:22px 0 2px;font-size:22px;letter-spacing:-.01em;overflow-wrap:anywhere}
#detail p{margin:0 0 12px;color:var(--soft)}
.rows{display:grid;gap:7px;margin:0;padding:0;list-style:none}
.rows li{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(80px,1fr) 170px;gap:16px;align-items:center;cursor:pointer}
.rows code{overflow-wrap:anywhere;font-size:14px}
.bar{height:10px;border-radius:3px;background:var(--down)}.up>.bar{background:var(--up)}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.up .num{color:var(--up)}.down .num{color:var(--down)}
footer{margin-top:36px;color:var(--soft);font-size:14px;max-width:70ch}
a{color:inherit}
@media(max-width:640px){body{padding:24px 16px}.rows li{grid-template-columns:1fr auto}.rows .bar{display:none}}
`;

// Runs in the browser: written as a function here so it is linted and readable, then stringified.
function client(D) {
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const el = (name, attrs, ...kids) => {
    const n = name === 'svg' || attrs?.ns ? document.createElementNS(NS, name) : document.createElement(name);
    for (const [k, v] of Object.entries(attrs ?? {})) if (k !== 'ns' && v != null) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  const s = (name, attrs, ...kids) => el(name, { ...attrs, ns: 1 }, ...kids);
  const int = new Intl.NumberFormat('en-US');
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + int.format(Math.abs(v));
  const pct = (v) => (v == null ? 'new cost' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${v && Math.abs(v) < 0.05 ? '<0.1' : Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0)}%`);
  const n = D.commits.length;
  let metric = 'mem', sel = 0, only = null;

  const net = (c) => (c.moved ?? []).reduce((a, m) => a + m[metric].abs, 0);
  const dir = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const worst = () => D.commits.flatMap((c, i) => (c.moved ?? []).map((m) => ({ i, ...m, d: m[metric] })))
    .sort((a, b) => Math.abs(b.d.pct ?? 1e9) - Math.abs(a.d.pct ?? 1e9))[0];

  function headline() {
    const w = worst(), h = $('headline');
    h.replaceChildren();
    if (!w) { h.textContent = `${n} commits, and no test changed its cost.`; return; }
    const tag = document.createElement(w.d.abs > 0 ? 'b' : 'i');
    tag.textContent = w.d.pct == null ? 'a new cost' : `${Math.abs(w.d.pct).toFixed(0)}% ${w.d.abs > 0 ? 'more expensive' : 'cheaper'}`;
    const since = D.commits[w.i].since;
    // Commits in between didn't build, so any of them could have done it.
    if (since) h.append('A test got ', tag, ` between ${since.slice(0, 7)} and ${D.commits[w.i].sha.slice(0, 7)}.`);
    else h.append('One commit made a test ', tag, '.');
  }

  function draw() {
    const W = 1120, H = 430, L = 62, R = 18, T = 16, B = 46;
    const x = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (W - L - R - 24)) + 12;
    // Each line starts at 0% where its test first appears. The axis is squeezed
    // (square root) so one huge swing doesn't flatten everything else.
    const lines = D.series.map((t) => {
      const v = t[metric], first = v.find((a) => a != null);
      return { test: t.test, v: v.map((a) => (a == null ? null : first ? ((a - first) / first) * 100 : 0)) };
    });
    const all = lines.flatMap((l) => l.v.filter((a) => a != null));
    const hi = Math.max(5, ...all), lo = Math.min(-5, ...all);
    const sq = (v) => Math.sign(v) * Math.sqrt(Math.abs(v));
    const y = (v) => T + ((sq(hi) - sq(v)) / (sq(hi) - sq(lo))) * (H - T - B);
    const svg = $('chart');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    svg.classList.toggle('dim', only != null);
    let lastY = -99;
    for (const v of [-100, -50, -25, -10, -5, 0, 5, 10, 25, 50, 100, 200, 400, 800, 1600].filter((a) => a <= hi && a >= lo).reverse()) {
      if (v !== 0 && (y(v) - lastY < 22 || Math.abs(y(v) - y(0)) < 22)) continue;
      lastY = y(v);
      svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v ? 'grid' : 'zero' }), s('text', { x: L - 10, y: y(v) + 4, 'text-anchor': 'end' }, v ? pct(v) : '0%'));
    }
    // Colour a line by how far it ever got from its starting cost, so a spike that was fixed still shows.
    for (const l of lines) l.peak = l.v.reduce((a, v) => (v != null && Math.abs(v) > Math.abs(a) ? v : a), 0);
    lines.sort((a, b) => Math.abs(a.peak) - Math.abs(b.peak));
    for (const l of lines) {
      let d = '', pen = false;
      l.v.forEach((v, i) => { if (v == null) return; d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; });
      const p = s('path', { d, class: `t ${Math.abs(l.peak) >= 0.05 ? dir(l.peak) : ''} ${only?.(l.test) ? 'on' : ''}` });
      svg.append(p);
    }
    const every = Math.ceil(n / 14), slot = (W - L - R) / n;
    D.commits.forEach((c, i) => {
      const g = s('g', { class: `stop ${c.error ? 'bad' : dir(net(c))} ${i === sel ? 'sel' : ''}`, tabindex: 0, role: 'button', 'aria-label': `${c.sha.slice(0, 7)} ${c.subject}` },
        s('rect', { x: x(i) - slot / 2, y: T, width: slot, height: H - T, rx: 6 }),
        s('circle', { cx: x(i), cy: H - B + 14, r: c.moved?.length ? 6 : 4 }));
      if (i % every === 0 || i === sel) if (i === sel || Math.abs(i - sel) >= every) g.append(s('text', { x: x(i), y: H - 4, 'text-anchor': 'middle' }, c.sha.slice(0, 7)));
      const pick = () => { sel = i; only = null; $('find').value = ''; draw(); detail(); };
      g.addEventListener('click', pick);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      g.addEventListener('mouseenter', () => tip(x(i) / W, `${c.date}  ${c.subject}`));
      g.addEventListener('mouseleave', () => { $('tip').hidden = true; });
      svg.append(g);
    });
  }

  function tip(at, text) {
    const t = $('tip');
    t.textContent = text; t.hidden = false;
    t.style.left = `${at * 100}%`; t.style.top = '4px'; t.style.transform = `translateX(${-at * 100}%)`;
  }

  function detail() {
    const c = D.commits[sel], box = $('detail');
    const sha = c.sha.slice(0, 7);
    const link = D.repo ? el('a', { href: `https://github.com/${D.repo}/commit/${c.sha}` }, sha) : sha;
    box.replaceChildren(el('h2', {}, c.subject));
    const note = el('p', {}, link, ` on ${c.date}. `);
    box.append(note);
    if (c.error) { note.append(`Aiken couldn't measure this commit (${c.error}), so the line passes over it.`); return; }
    const moved = [...c.moved].sort((a, b) => Math.abs(b[metric].pct ?? 1e9) - Math.abs(a[metric].pct ?? 1e9));
    const parts = [moved.length ? `${moved.length} test${moved.length === 1 ? '' : 's'} moved` : sel ? 'No test changed its cost' : 'The starting point'];
    if (c.added) parts.push(`${c.added} new`);
    if (c.removed) parts.push(`${c.removed} removed`);
    note.append(`${parts.join(', ')}.${c.since ? ` Compared with ${c.since.slice(0, 7)}, the last commit that built.` : ''}`);
    const top = Math.max(1e-9, ...moved.map((m) => Math.abs(m[metric].pct ?? 100)));
    const list = el('ul', { class: 'rows' });
    for (const m of moved.slice(0, 12)) {
      const d = m[metric];
      const bar = el('div', { class: 'bar', style: `width:${Math.max(1, (Math.abs(d.pct ?? 100) / top) * 100)}%` });
      const li = el('li', { class: dir(d.abs), title: 'Follow this test' }, el('code', {}, m.test), bar, el('span', { class: 'num' }, `${pct(d.pct)}  (${signed(d.abs)})`));
      li.addEventListener('click', () => { only = (t) => t === m.test; $('find').value = m.test; draw(); });
      list.append(li);
    }
    box.append(list);
    if (moved.length > 12) box.append(el('p', {}, `and ${moved.length - 12} smaller changes.`));
  }

  function reset() { const w = worst(); sel = w ? w.i : n - 1; headline(); draw(); detail(); }
  for (const b of document.querySelectorAll('[data-metric]')) {
    b.addEventListener('click', () => {
      metric = b.dataset.metric;
      for (const o of document.querySelectorAll('[data-metric]')) o.setAttribute('aria-pressed', o === b);
      headline(); draw(); detail();
    });
  }
  $('find').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    only = q ? (t) => t.toLowerCase().includes(q) : null;
    draw();
  });
  reset();
}
