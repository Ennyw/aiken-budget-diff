# aiken-budget-diff

A GitHub Action that comments on a pull request with how the **mem** and **CPU** cost of each [Aiken](https://aiken-lang.org) unit test changed compared with the base branch.

It runs `aiken check` on the pull request and on its base commit, matches tests by name, and posts the differences as one comment, which it updates on every push. It can also fail the job when a test gets more expensive than a limit you choose.

## Example

This is the report for [aiken-lang/stdlib#128](https://github.com/aiken-lang/stdlib/pull/128) ("use null list builtin"), reproduced locally from the repository's history:

> Comparing `41f3c82` → `c562ce8`. **3 tests changed** (3 cheaper), 966 unchanged.
>
> | Test | Mem | Δ Mem | CPU | Δ CPU |
> | :-- | --: | --: | --: | --: |
> | `aiken/collection/dict.test.{is_empty_1}` | 200 | ↓ −932 (−82.33%) | 16,100 | ↓ −276,994 (−94.51%) |
> | `aiken/collection/list.test.{is_empty_1}` | 1,301 | ↓ −1,232 (−48.64%) | 268,149 | ↓ −324,994 (−54.79%) |
> | `aiken/collection/list.test.{is_empty_2}` | 1,802 | ↓ −1,232 (−40.61%) | 424,198 | ↓ −324,994 (−43.38%) |

Tests declared with `fail` are labelled, because their cost is the cost of reaching the failure. Tests that fail on the pull request are labelled too, since they may stop early. When a test grows past `fail-threshold`, it is marked ❗ and the job fails. New and removed tests are listed in collapsed sections. If nothing changed, no comment is posted, and an earlier comment is updated to say so.

## Usage

```yaml
name: Aiken budget diff
on: pull_request

concurrency: # a new push replaces the run before it
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read
  pull-requests: write # to post the comment

jobs:
  budget:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: Ennyw/aiken-budget-diff@v0.3.0
        with:
          fail-threshold: 5 # optional
```

The action installs Aiken itself with [setup-aiken](https://github.com/aiken-lang/setup-aiken), using the `compiler` version in `aiken.toml`. The default shallow checkout is enough; the base commit is fetched on its own.

## Inputs

| Input | Default | Description |
| :-- | :-- | :-- |
| `working-directory` | `.` | Folder that contains `aiken.toml`. |
| `fail-threshold` | *(empty)* | Fail if any test's mem or CPU grows by more than this many percent. `0` fails on any increase. Empty never fails. |
| `aiken-version` | *(empty)* | Use this Aiken version for both sides instead of the ones in `aiken.toml`. |
| `comment` | `true` | Post a PR comment. With `false`, the report only goes to the job summary. |
| `base-ref` | base of the PR or merge group | Commit to compare against. For a normal pull request checkout this is the base branch commit the PR was merged into for the run, so commits others merged meanwhile aren't blamed on the PR. |
| `trace-level` | `silent` | Trace level for `aiken check`. `silent` matches what `aiken build` deploys, so adding a `trace` doesn't show up as a cost. |
| `check-args` | *(empty)* | Extra arguments for `aiken check`, for example `-m escrow`. |
| `title` | `Aiken budget diff` | Heading of the report. Each title gets its own comment, so use one per project if a repository has several. |
| `token` | `github.token` | Token used to post the comment. |

## Outputs

| Output | Description |
| :-- | :-- |
| `markdown` | The report. It is also written to the job summary. |
| `changed` | Number of tests whose cost changed. |
| `regressions` | Number of tests that grew past `fail-threshold`. |

## What it measures, and what it doesn't

- **Unit tests only.** The numbers are the execution units `aiken check` reports for each unit test. Property tests report no costs and are left out, so a project needs unit tests for this to be useful.
- **A test's cost is not a validator's cost.** It includes whatever the test builds, such as a mock transaction. The diff tells you that the code a test runs got cheaper or more expensive, not what a real transaction will cost.
- **The compiler can fold whole tests away.** A test with only constant inputs may be evaluated at compile time. A cost of 200 mem and 16,100 CPU usually means that happened, and the test no longer measures the function it calls.
- **Each side uses its own compiler.** The base is built with the Aiken version its `aiken.toml` asks for, and the pull request with its own, so a PR that upgrades Aiken shows what the upgrade changed. The comment says so when the versions differ. Set `aiken-version` to use one version for both.
- **Traces are left out.** By default tests are measured with `--trace-level silent`, which is what `aiken build` uses, so numbers can be slightly lower than what `aiken check` shows locally. Set `trace-level: verbose` to match `aiken check`.
- **Numbers are exact.** The same code and compiler give the same costs every run, so there is no noise to filter.

## Good to know

- **Run time.** The action runs `aiken check` twice. Property tests run once each instead of 100 times, since their results aren't used. Here, one run took about 25 seconds on aiken-lang/stdlib (about 1,000 tests) and about two minutes on cip113-programmable-tokens (about 600 heavier tests).
- **If the base doesn't compile**, the comment says so instead of comparing. If the pull request doesn't compile, the step fails, as your normal `aiken check` would.
- **Pull requests from forks** get a read-only token, so the comment can't be posted. The action logs a warning and the report is still in the job summary. Don't switch to `pull_request_target` to work around this, because that would run untrusted code with a write token.
- **Merge queues.** Add `merge_group:` under `on:` to run the check there too. The report goes to the job summary, since there is no pull request to comment on.
- **Large reports** show the 50 biggest changes and count the rest, to stay under GitHub's comment size limit.
- **Requirements:** `git` and Node.js 20 or newer on the runner. GitHub-hosted runners have both.

## Security

- **Permissions.** The action needs `contents: read`, and `pull-requests: write` only for the comment. Leave the second one out and set `comment: false` to use just the job summary. The token isn't passed on to `aiken`.
- **Untrusted pull requests.** A pull request controls its own `aiken.toml`, so the `compiler` field is only accepted if it is a plain version number, and Aiken is only downloaded from its official releases. Output from `aiken` can't issue workflow commands.
- **Comments.** The action only updates a comment posted by a bot or by the token's own user, never one that a person has marked to look like it.
- **Pinning.** setup-aiken is pinned to a commit. To pin this action the same way, use a full commit SHA instead of the tag.

## Tested on

Before release, the action was run on GitHub against a test pull request in this repository (comment, updates, threshold failure, compiler change, and stdlib#128 below), and locally, without posting, on recent history of seven public Aiken projects, built with the Aiken version each commit asks for (v1.1.9 to v1.1.24):

| Project | Commits | What it showed |
| :-- | --: | :-- |
| aiken-lang/stdlib | 10 | No change on 7 docs, refactor and test-only commits. #128: 3 tests 41–95% cheaper. #134: 1 test +0.27%. #136, a compiler upgrade: 457 tests changed, mostly cheaper. |
| aiken-lang/merkle-patricia-forestry | 6 | One merge made 26 tests cheaper: about 3% for the main insert and membership tests, and up to 32% for fail tests. Another made 2 more expensive. One commit in the history doesn't compile: the action fails on it, and the next commit's report says it has nothing to compare against. |
| cardano-foundation/cip113-programmable-tokens | 6 | #143 (upgrade-authority check at genesis) made the main success test 8.6% more mem and 10.6% more CPU. Older commits couldn't be built here; see below. |
| sidan-lab/vodka | 6 | One feature commit made 3 tests more expensive, the rest unchanged. |
| logical-mechanism/Seedelf-Wallet | 8 | 18 tests, no cost changes, so no comment would have been posted. |
| SundaeSwap-finance/treasury-contracts | 8 | Almost no Aiken unit tests (they test off-chain), so nothing to report. |
| pragma-org/amaru-treasury | 8 | Couldn't be built here. |

The builds that failed depend on `aiken-lang/fuzz` at `main`, which isn't pinned, and today's `main` no longer compiles with those old commits. A real pull request compares against a recent base, so this mostly affects old history.

## Running it locally

```sh
node src/main.mjs --base origin/main --dir path/to/project
```

It prints the report instead of posting it. Use `--threshold 5` to try the failure check.

## Time machine

Something got expensive, and you don't know when. This measures every unit test at each of the last 20 commits and draws it as one web page:

```sh
node src/history.mjs --dir path/to/project --last 20 --out budget-history.html
```

![The time machine on aiken-lang/merkle-patricia-forestry: one test's cost jumps 48% between two commits, then a later merge fixes it](docs/time-machine.png)

That is a real run on [aiken-lang/merkle-patricia-forestry](https://github.com/aiken-lang/merkle-patricia-forestry). Click a commit to see which tests it moved, or a test to follow it through time.

- Only commits that touch the project are measured, following the main line of a branch. Use `--rev` for another branch or tag.
- Your working copy isn't touched: the work happens in a temporary worktree.
- Every commit is built with the one `aiken` you have (`--aiken` picks another), so old commits it can't compile are shown as gaps. If a cost moved across a gap, the page names both ends instead of blaming one commit.
- The page is a single file that loads nothing from the internet, so you can send it to someone.

## Development

```sh
npm test
```

There are no dependencies. The unit tests use real `aiken check` output saved in `test/fixtures/`. The end-to-end tests build a git repository from `test/fixtures/project`, apply `test/fixtures/head-changes` as a second commit, and run the action against a shallow clone of it with the real `aiken` binary. They are skipped when `aiken` isn't on your `PATH`.

If you change the report layout, run `UPDATE_SNAPSHOTS=1 npm test` and review the snapshot diff.

## License

MIT
