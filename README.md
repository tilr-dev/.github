# tilr-dev/.github

Default community health files for every repository in the
[tilr-dev](https://github.com/tilr-dev) organization: [CONTRIBUTING.md](CONTRIBUTING.md),
[SECURITY.md](SECURITY.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), the pull request template and
the issue forms. GitHub shows them in any repository that has no file of its own with the same
name. Licenses are not inherited: each repository has its own `LICENSE-*` files.

It is also the home of the reusable GitHub Actions workflows the other tilr-dev repositories
call (`tilr-dev/.github/.github/workflows/<file>@<ref>`).

## Specification and checks

What this repository provides is specified in [openspec/specs/](openspec/specs/). A pull request
into `main` passes `.github/workflows/ci.yml` (`openspec`, `actionlint`, `gitleaks`) and
`.github/workflows/spec-change.yml` (`spec-change`). On pushes, pull requests and merge
queue groups, gitleaks scans HEAD and all its ancestors, excluding unrelated fetched
branches. Locally:

```sh
openspec validate --all --strict
actionlint
gitleaks git --redact --no-banner --exit-code 1 --log-opts=HEAD .
python3 scripts/test_gitleaks_workflow.py
```

## Shared release workflow

wf-green pushes stable tags (`vX.Y.Z`) and release candidate tags (`vX.Y.Z-rc.N`)
on `main`. Call `tilr-dev/.github/.github/workflows/release-branch.yml` for both
kinds of tag. The workflow publishes a GitHub Release for the exact tag pushed.
It never creates a tag or assigns a candidate number. The caller needs `contents: read`.

```yaml
on:
  push:
    tags: ['v*']

jobs:
  release:
    uses: tilr-dev/.github/.github/workflows/release-branch.yml@<40-character-commit>
    permissions:
      contents: read
    with:
      workflow-sha: <same-40-character-commit>
      app-client-id: ${{ vars.TILR_BOT_CLIENT_ID }}
    secrets:
      app-private-key: ${{ secrets.TILR_BOT_PRIVATE_KEY }}
```

| Input | Meaning |
| --- | --- |
| `workflow-sha` | Required full 40-character commit of this repository, identical to the `uses` pin |
| `app-client-id` | Required tilr-bot GitHub App client ID from the caller |

Pass `secrets.app-private-key` explicitly. Install tilr-bot in the calling repository with
**Contents: read and write** permission; no pull request or issues permission is required.
The workflow mints a repository-scoped token and disables persisted checkout credentials.
App credentials stay in the release job. The caller's normal build/publication permissions
are configured separately.

| Output | Meaning |
| --- | --- |
| `tag` | Stable `vX.Y.Z` or candidate `vX.Y.Z-rc.N` |
| `version` | `tag` without its leading `v` |
| `is_rc` | String `true` for a candidate, otherwise `false` |

The workflow rejects branch pushes and malformed tags. Each numeric component
must be decimal with no leading zeroes. Lightweight and annotated tags are valid.
Before contacting GitHub to publish, the workflow checks that the tag resolves to
the pushed commit and that the commit is the tip or an ancestor of `origin/main`.

Only the highest tag of each kind in the repository can be published. Stable tags
are compared by major, minor and patch. Candidates are compared separately by the
same fields, then by candidate number. All comparisons are numeric, so
`v1.2.3-rc.10` supersedes `v1.2.3-rc.9` and neither affects stable tag selection.
Reruns repeat these checks and reuse an existing release if the tag still qualifies.

A candidate tag produces a prerelease. A stable tag produces a regular release
with GitHub-generated notes starting at the highest previous stable tag on the
same major and minor line, or the highest previous stable tag overall if the line
has none. The first stable release omits the notes start tag.

The reusable job serializes release selection and creation for the caller repository
with `cancel-in-progress: false` and `queue: max` (up to 100 pending jobs). Keep any
caller release concurrency serialized with `queue: max` too,
using a different group from the reusable job. Callers build nonempty `outputs.tag`,
attach archives and checksums, and retain signing and publication. Gate stable-only
publication on a nonempty tag and `is_rc == 'false'`. A failed build can leave a release
without assets. Publication steps should support reruns while the tag is still eligible.

Update `uses` and `workflow-sha` together. Reusable workflows run in the caller's GitHub
context, so the explicit implementation pin selects the separate shared checkout; full
caller history, branches and tags supply release metadata. This contract replaces the
old package-path/config/manifest and release_created contract. The desktop-mac, tilrd
and gitpm callers adopt the new pin and contract separately.

Run the dependency-free integration suite (Node.js and Git required):

```sh
node --test .github/release/*.test.cjs
```
