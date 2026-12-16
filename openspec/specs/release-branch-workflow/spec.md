# release-branch-workflow Specification

## Purpose
Define how the shared workflow validates stable and candidate tags on the calling repository’s main branch, publishes GitHub releases and returns build metadata to callers.

## Requirements

### Requirement: Shared release branch orchestration
**ID**: release-branch-workflow-shared-release-branch-orchestration
`tilr-dev/.github/.github/workflows/release-branch.yml` SHALL publish GitHub releases only for pushes of existing stable or candidate tags in the calling repository. It MUST verify the tag before publication and never create tags or assign candidate numbers.

#### Scenario: A release branch is pushed
- **WHEN** a caller invokes the workflow on a branch push intended to produce a candidate
- **THEN** the workflow rejects the push before checkout and produces no candidate

#### Scenario: Invalid branch
- **WHEN** a branch has a name that looks like a valid stable or candidate tag
- **THEN** a push to that branch still fails before checkout

#### Scenario: Event and tag validation
- **WHEN** the event is not a tag push, including any branch push, or the tag does not match `vX.Y.Z` or `vX.Y.Z-rc.N` with decimal components without leading zeroes
- **THEN** the workflow fails before checkout

#### Scenario: Invalid stable tag
- **WHEN** the pushed stable tag is missing from the caller checkout
- **THEN** the workflow fails before looking up or creating a release

#### Scenario: The tag must identify a commit on main
- **WHEN** a lightweight or annotated tag of either kind does not resolve to the pushed commit, or that commit is neither the tip nor an ancestor of `origin/main`
- **THEN** the workflow fails before looking up or creating a release

#### Scenario: The highest tag of each kind wins
- **WHEN** a higher valid tag of the same kind exists anywhere in the repository
- **THEN** the workflow fails before looking up or creating a release
- **AND** it compares major, minor and patch numerically in order, followed by candidate number for candidates only
- **AND** stable and candidate tags are ranked independently

#### Scenario: A candidate is published
- **WHEN** an eligible `vX.Y.Z-rc.N` tag has no release
- **THEN** the workflow creates a GitHub prerelease for that exact tag

#### Scenario: A stable release is created
- **WHEN** an eligible `vX.Y.Z` tag has no release
- **THEN** the workflow creates a regular GitHub release with automatically generated notes
- **AND** the notes start at the highest previous stable tag with the same major and minor, falling back to the highest previous stable tag overall
- **AND** the first stable release omits the notes start tag

#### Scenario: A stable commit is rerun
- **WHEN** the stable tag remains eligible and its release already exists
- **THEN** the workflow returns the same stable metadata without creating a candidate or another release

#### Scenario: Another push and a rerun
- **WHEN** the workflow runs again for an existing release or prerelease
- **THEN** it repeats all eligibility checks and reuses the release only if the tag still qualifies

### Requirement: Release workflow contract
**ID**: release-branch-workflow-release-workflow-contract
The reusable workflow SHALL accept an immutable implementation SHA and a bot app client ID, require the app private key as a secret, and expose `tag`, `version` and `is_rc` as string outputs. The shared implementation SHALL carry an integration suite using local Git repositories and a controlled GitHub CLI substitute.

#### Scenario: Caller consumes metadata
- **WHEN** the workflow publishes or reuses a release
- **THEN** `tag` is the exact pushed tag and `version` removes only its leading `v`
- **AND** `is_rc` is `true` for a candidate and `false` for a stable release
- **AND** the caller retains artifact builds and publication in its own jobs

#### Scenario: Shared implementation is fetched
- **WHEN** a caller invokes the workflow at a fixed commit
- **THEN** the implementation is fetched from that same workflow commit, separately from the calling repository checkout
