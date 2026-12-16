## Implementation

- [x] Validate both kinds of pushed tags and publish existing tags only. Verify release arguments and rejection paths with `node --test .github/release/release.test.cjs`.
- [x] Update caller guidance and workflow entry validation. Verify both with `node --test .github/release/workflow.test.cjs` and `actionlint`.
- [x] Update release scenarios and output semantics. Verify with `openspec validate --all --strict`.
