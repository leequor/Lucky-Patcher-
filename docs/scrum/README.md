# Scrum PR and issue review map

**Updated:** December 10, 2026. **Document owner:** `leequor`.

The six open bundled Scrum PRs are replaced by 33 focused PRs: 15 final task reports and 18 supporting diagram, register, historical-chart and navigation changes. Each changed file belongs to one PR. Metrics files already merged into `main` are reused.

![Owner-confirmed activity completion and teammate review workflow](visuals/scrum-completion.svg)

The original [completion confirmation](COMPLETION_CONFIRMATION.md) remains the source for reported team activity completion. The current request changes PR packaging and review routing; it does not create ceremonies, original minutes, private evaluation scores or new technical acceptance.

## Merge sequence

1. Review and merge the shared completion register and the independent supporting artifacts below.
2. Review each task report against its issue and merge its supporting PRs first. All task reports target `main`; each has exactly one `Closes #issue` reference.
3. Merge the final task report after independent teammate approval. GitHub then closes that issue. Keep its board card in Review until the approved PR is merged.
4. Merge this navigation PR after the supporting artifacts and task reports. Original branches and closed PR discussions remain as history.

The [working agreement](../working-agreement.md) requires teammate approval and merge before Done. This restructure does not self-approve, merge or mark unmerged work Done.

## Shared supporting PRs

| PR | Artifact | Issues |
|---|---|---|
| [#260](https://github.com/leequor/Lucky-Patcher-/pull/260) | record owner-confirmed activity completion | [#92](https://github.com/leequor/Lucky-Patcher-/issues/92), [#93](https://github.com/leequor/Lucky-Patcher-/issues/93), [#94](https://github.com/leequor/Lucky-Patcher-/issues/94), [#95](https://github.com/leequor/Lucky-Patcher-/issues/95), [#96](https://github.com/leequor/Lucky-Patcher-/issues/96), [#152](https://github.com/leequor/Lucky-Patcher-/issues/152), [#153](https://github.com/leequor/Lucky-Patcher-/issues/153), [#154](https://github.com/leequor/Lucky-Patcher-/issues/154), [#155](https://github.com/leequor/Lucky-Patcher-/issues/155), [#156](https://github.com/leequor/Lucky-Patcher-/issues/156), [#182](https://github.com/leequor/Lucky-Patcher-/issues/182), [#183](https://github.com/leequor/Lucky-Patcher-/issues/183), [#184](https://github.com/leequor/Lucky-Patcher-/issues/184), [#185](https://github.com/leequor/Lucky-Patcher-/issues/185), [#186](https://github.com/leequor/Lucky-Patcher-/issues/186) |
| [#261](https://github.com/leequor/Lucky-Patcher-/pull/261) | retain the December 5 Sprint 2 burndown baseline | [#95](https://github.com/leequor/Lucky-Patcher-/issues/95) |
| [#262](https://github.com/leequor/Lucky-Patcher-/pull/262) | record planning and governance decisions | [#92](https://github.com/leequor/Lucky-Patcher-/issues/92) |
| [#263](https://github.com/leequor/Lucky-Patcher-/pull/263) | record Sprint 2 impediment dispositions | [#94](https://github.com/leequor/Lucky-Patcher-/issues/94) |

## Every Scrum issue and its closing PR

| Issue / task | Final report and acceptance PR | Supporting PRs to merge first | Original source PR |
|---|---|---|---|
| [#92](https://github.com/leequor/Lucky-Patcher-/issues/92) / S2-SM-01 | [SPRINT_2_PLAN.md](SPRINT_2_PLAN.md) · [#277](https://github.com/leequor/Lucky-Patcher-/pull/277) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#264](https://github.com/leequor/Lucky-Patcher-/pull/264), [#262](https://github.com/leequor/Lucky-Patcher-/pull/262) | [#120](https://github.com/leequor/Lucky-Patcher-/pull/120) |
| [#93](https://github.com/leequor/Lucky-Patcher-/issues/93) / S2-SM-02 | [SPRINT_2_RETRO_FOLLOWUP.md](SPRINT_2_RETRO_FOLLOWUP.md) · [#278](https://github.com/leequor/Lucky-Patcher-/pull/278) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#265](https://github.com/leequor/Lucky-Patcher-/pull/265) | [#121](https://github.com/leequor/Lucky-Patcher-/pull/121) |
| [#94](https://github.com/leequor/Lucky-Patcher-/issues/94) / S2-SM-03 | [SPRINT_2_MID_SPRINT.md](SPRINT_2_MID_SPRINT.md) · [#279](https://github.com/leequor/Lucky-Patcher-/pull/279) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#266](https://github.com/leequor/Lucky-Patcher-/pull/266), [#263](https://github.com/leequor/Lucky-Patcher-/pull/263) | [#122](https://github.com/leequor/Lucky-Patcher-/pull/122) |
| [#95](https://github.com/leequor/Lucky-Patcher-/issues/95) / S2-SM-04 | [SPRINT_2_BURNDOWN.md](SPRINT_2_BURNDOWN.md) · [#280](https://github.com/leequor/Lucky-Patcher-/pull/280) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#261](https://github.com/leequor/Lucky-Patcher-/pull/261) | [#123](https://github.com/leequor/Lucky-Patcher-/pull/123) |
| [#96](https://github.com/leequor/Lucky-Patcher-/issues/96) / S2-SM-05 | [SPRINT_2_REVIEW_RETRO.md](SPRINT_2_REVIEW_RETRO.md) · [#281](https://github.com/leequor/Lucky-Patcher-/pull/281) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#267](https://github.com/leequor/Lucky-Patcher-/pull/267) | [#124](https://github.com/leequor/Lucky-Patcher-/pull/124) |
| [#152](https://github.com/leequor/Lucky-Patcher-/issues/152) / S3-SM-01 | [SPRINT_3_PLAN.md](SPRINT_3_PLAN.md) · [#282](https://github.com/leequor/Lucky-Patcher-/pull/282) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#268](https://github.com/leequor/Lucky-Patcher-/pull/268) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#153](https://github.com/leequor/Lucky-Patcher-/issues/153) / S3-SM-02 | [SPRINT_3_CARRYOVER.md](SPRINT_3_CARRYOVER.md) · [#283](https://github.com/leequor/Lucky-Patcher-/pull/283) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#269](https://github.com/leequor/Lucky-Patcher-/pull/269) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#154](https://github.com/leequor/Lucky-Patcher-/issues/154) / S3-SM-03 | [SPRINT_3_MID_SPRINT.md](SPRINT_3_MID_SPRINT.md) · [#284](https://github.com/leequor/Lucky-Patcher-/pull/284) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#270](https://github.com/leequor/Lucky-Patcher-/pull/270) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#155](https://github.com/leequor/Lucky-Patcher-/issues/155) / S3-SM-04 | [SPRINT_3_VELOCITY_RISKS.md](SPRINT_3_VELOCITY_RISKS.md) · [#285](https://github.com/leequor/Lucky-Patcher-/pull/285) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#156](https://github.com/leequor/Lucky-Patcher-/issues/156) / S3-SM-05 | [SPRINT_3_REVIEW_RETRO.md](SPRINT_3_REVIEW_RETRO.md) · [#286](https://github.com/leequor/Lucky-Patcher-/pull/286) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#271](https://github.com/leequor/Lucky-Patcher-/pull/271) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#182](https://github.com/leequor/Lucky-Patcher-/issues/182) / S4-SM-01 | [SPRINT_4_PLAN.md](SPRINT_4_PLAN.md) · [#287](https://github.com/leequor/Lucky-Patcher-/pull/287) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#272](https://github.com/leequor/Lucky-Patcher-/pull/272) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#183](https://github.com/leequor/Lucky-Patcher-/issues/183) / S4-SM-02 | [SPRINT_4_MID_SPRINT.md](SPRINT_4_MID_SPRINT.md) · [#288](https://github.com/leequor/Lucky-Patcher-/pull/288) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#273](https://github.com/leequor/Lucky-Patcher-/pull/273) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#184](https://github.com/leequor/Lucky-Patcher-/issues/184) / S4-SM-03 | [SPRINT_4_RELEASE_DEMO.md](SPRINT_4_RELEASE_DEMO.md) · [#289](https://github.com/leequor/Lucky-Patcher-/pull/289) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#274](https://github.com/leequor/Lucky-Patcher-/pull/274) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#185](https://github.com/leequor/Lucky-Patcher-/issues/185) / S4-SM-04 | [FINAL_PEER_EVALUATIONS.md](FINAL_PEER_EVALUATIONS.md) · [#290](https://github.com/leequor/Lucky-Patcher-/pull/290) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#275](https://github.com/leequor/Lucky-Patcher-/pull/275) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |
| [#186](https://github.com/leequor/Lucky-Patcher-/issues/186) / S4-SM-05 | [FINAL_PROJECT_REVIEW.md](FINAL_PROJECT_REVIEW.md) · [#291](https://github.com/leequor/Lucky-Patcher-/pull/291) | [#260](https://github.com/leequor/Lucky-Patcher-/pull/260), [#276](https://github.com/leequor/Lucky-Patcher-/pull/276) | [#258](https://github.com/leequor/Lucky-Patcher-/pull/258) |

## Task diagrams

| PR | Diagram | Task |
|---|---|---|
| [#264](https://github.com/leequor/Lucky-Patcher-/pull/264) | [sprint-2-dependencies.svg](visuals/sprint-2-dependencies.svg) | [#92](https://github.com/leequor/Lucky-Patcher-/issues/92) |
| [#265](https://github.com/leequor/Lucky-Patcher-/pull/265) | [s2-retro-followup.svg](visuals/s2-retro-followup.svg) | [#93](https://github.com/leequor/Lucky-Patcher-/issues/93) |
| [#266](https://github.com/leequor/Lucky-Patcher-/pull/266) | [s2-impediments.svg](visuals/s2-impediments.svg) | [#94](https://github.com/leequor/Lucky-Patcher-/issues/94) |
| [#267](https://github.com/leequor/Lucky-Patcher-/pull/267) | [s2-review-retro.svg](visuals/s2-review-retro.svg) | [#96](https://github.com/leequor/Lucky-Patcher-/issues/96) |
| [#268](https://github.com/leequor/Lucky-Patcher-/pull/268) | [s3-sm-01-planning.svg](visuals/s3-sm-01-planning.svg) | [#152](https://github.com/leequor/Lucky-Patcher-/issues/152) |
| [#269](https://github.com/leequor/Lucky-Patcher-/pull/269) | [s3-sm-02-carryover.svg](visuals/s3-sm-02-carryover.svg) | [#153](https://github.com/leequor/Lucky-Patcher-/issues/153) |
| [#270](https://github.com/leequor/Lucky-Patcher-/pull/270) | [s3-sm-03-impediments.svg](visuals/s3-sm-03-impediments.svg) | [#154](https://github.com/leequor/Lucky-Patcher-/issues/154) |
| [#271](https://github.com/leequor/Lucky-Patcher-/pull/271) | [s3-sm-05-review-retro.svg](visuals/s3-sm-05-review-retro.svg) | [#156](https://github.com/leequor/Lucky-Patcher-/issues/156) |
| [#272](https://github.com/leequor/Lucky-Patcher-/pull/272) | [s4-sm-01-planning.svg](visuals/s4-sm-01-planning.svg) | [#182](https://github.com/leequor/Lucky-Patcher-/issues/182) |
| [#273](https://github.com/leequor/Lucky-Patcher-/pull/273) | [s4-sm-02-impediments.svg](visuals/s4-sm-02-impediments.svg) | [#183](https://github.com/leequor/Lucky-Patcher-/issues/183) |
| [#274](https://github.com/leequor/Lucky-Patcher-/pull/274) | [s4-sm-03-release-demo.svg](visuals/s4-sm-03-release-demo.svg) | [#184](https://github.com/leequor/Lucky-Patcher-/issues/184) |
| [#275](https://github.com/leequor/Lucky-Patcher-/pull/275) | [s4-sm-04-peer-evaluations.svg](visuals/s4-sm-04-peer-evaluations.svg) | [#185](https://github.com/leequor/Lucky-Patcher-/issues/185) |
| [#276](https://github.com/leequor/Lucky-Patcher-/pull/276) | [s4-sm-05-project-review.svg](visuals/s4-sm-05-project-review.svg) | [#186](https://github.com/leequor/Lucky-Patcher-/issues/186) |

## Verification and historical integrity

```sh
node docs/scrum/refresh-metrics.mjs --check
```

The offline check validates 110 frozen issue histories and generated JSON/CSV/SVG outputs. The eight metrics files already on `main` match their originals byte for byte. The captured S2 25/30, S3 22/30 and S4 15/30 totals remain historical values; no synthetic GitHub closure or story point is inserted.

Combined document links, accessible SVG titles/descriptions, whitespace, complete path allocation and 15 unique issue-closing references were checked. These are documentation/reporting checks; no fresh application, database, deployment or ceremony result is claimed.

This map is delivered by [#292](https://github.com/leequor/Lucky-Patcher-/pull/292). All 33 replacement PRs target main and list their review dependencies.
