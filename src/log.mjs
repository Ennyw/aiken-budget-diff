// Log helpers that use GitHub Actions workflow commands when running there.
import { randomUUID } from 'node:crypto';

const inActions = () => Boolean(process.env.GITHUB_ACTIONS);

/** Escape a workflow command's message, so a line break in it can't start another command. */
export const escapeData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

const command = (name, m) => console.log(inActions() ? `::${name}::${escapeData(m)}` : `${name}: ${m}`);

export const log = {
  group: (t) => console.log(inActions() ? `::group::${escapeData(t)}` : `\n== ${t}`),
  endGroup: () => inActions() && console.log('::endgroup::'),
  warn: (m) => command('warning', m),
  error: (m) => command('error', m),
  /** Print another program's output. It can contain text from the pull request
   *  (such as traces), so the runner is told not to read commands from it. */
  output: (text) => {
    if (!text) return;
    if (!inActions()) { process.stderr.write(text); return; }
    const token = randomUUID();
    console.log(`::stop-commands::${token}\n${text}\n::${token}::`);
  },
};
