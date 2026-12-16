## Why

The December 7, 2026 wf-green decision assigns stable and candidate tagging to wf-green on green commits of `main`. The shared workflow currently rejects candidate tags and derives candidates from branch pushes.

## What Changes

- **BREAKING** Accept only stable and candidate tag pushes. The desktop-mac, tilrd and gitpm callers must repin the workflow and trigger on both kinds of tags.
- Require the pushed commit to be reachable from `origin/main` and the tag to be the highest of its kind.
- Publish the exact existing tag and preserve the release metadata and stable notes baseline.

## Non-goals

- Change caller repositories, configure tag rulesets or implement wf-green.
- Build, sign or upload caller artifacts.
