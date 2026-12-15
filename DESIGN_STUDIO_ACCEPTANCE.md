# Phase 7 acceptance evidence

Technical candidate `9c9baed642ced6fc542fc460f5fb77d4b534302e`. See [handover](PHASE7_HANDOVER.md) for hosted results and [inventory](DESIGN_STUDIO_CAPABILITIES.md) for operating limits. Results below cover the development branch on isolated infrastructure. A passing row is scoped to the operations stated.

| Area | Classification | Evidence and limits |
|---|---|---|
| Product selection and starters | IMPLEMENTED AND VERIFIED | Created 10 categories, checked their kit and model and frame creation controls at both widths and every level. Six discipline-specific records saved and reopened. |
| 31 · Preferences | IMPLEMENTED AND VERIFIED | 30 combinations each at 390 and 1280 CSS pixels. First prompt, skip, level changes, persisted reads, reload, invalid value refusal, outsider denial, distinct team preferences. Compared complete saved model responses before and after changes. Opened placement in Beginner. |
| 31 · Guidance | PARTIALLY IMPLEMENTED | Level changes default property visibility, explanations and Orbit guidance. Diagram toolbar remains shared. Detailed editing covered on representative documents, not every operation in all 60 viewport cases. No real-device or learner study. |
| A · Units | IMPLEMENTED AND VERIFIED | 25.4 mm became 1 inch, 0.5 inch persisted as 12.7 mm. Negative, infinite, oversized and invalid units rejected. cm and m use the same conversion code, with no separate end-to-end round trip recorded. |
| B · Parts | IMPLEMENTED AND VERIFIED | Duplicated, named, resized, translated, rotated, saved, reloaded, removed and undid removal. Duplicate identifiers rejected. CAD core checked 24 triangles, both boxes' bounds to 0.00001 mm, invalid placement and excess parts. |
| C and E · Documentation | PARTIALLY IMPLEMENTED | Updated selected-part dimensions, checked saved SVG download on mobile width including label, version, rotation and disclaimer. Removal, undo and server restoration tested separately. No persistent free annotations or general drawing sheets. |
| D · Sketch | EXPERIMENTAL | Both sketch editor and tools browser suites passed under the isolated feature flag. Existing solver scope only. Exact kernel qualification remains BLOCKED. |
| F · Interface | IMPLEMENTED AND VERIFIED | Custom 480 px width, style, cross-screen copy, alignment and save checked at desktop and mobile widths. Existing linked playback, import, SVG, recovery and history passed. No reusable synchronized component library. |
| G–I · Discipline depth | PARTIALLY IMPLEMENTED | Physical, mechanical, electronics, service, research and hybrid structured diagram records persisted. Hybrid project also accepted model, wireframe and diagram revisions. Trace and review tested separately. Full subsystem reconciliation, research visualization and circuit analysis absent. |
| J · External | IMPLEMENTED AND VERIFIED | Existing approved attachment transport, rejection, original download, revisions, drift, review, restoration, screen progression and category-sensitive evidence passed. Vendor synchronization NOT IMPLEMENTED. |
| K · Orbit | PARTIALLY IMPLEMENTED | Saved primary width and Intermediate explanation asserted in conversation. Workspace and controlled Assistant tests passed. Live quality BLOCKED pending provider evaluation. No file analysis or new generated design draft actions. |
| L · Recovery | PARTIALLY IMPLEMENTED | Autosave integration, interrupted requests, stale decisions, conflicting revisions, reloading and version restore passed. Session expiry during every new editor action remains unverified. |
| M · Security | IMPLEMENTED AND VERIFIED | Scoped preference API, workspace isolation, upload and original authorization, URL and format checks, separate concurrent 1 MiB quota runs for account, workspace and project, release configuration and pending mail tests. Existing policy gates retained. No production security audit. |
| N · Performance | PARTIALLY IMPLEMENTED | Local measurements below. No sustained load or device fleet. |
| O · Upgrade | IMPLEMENTED AND VERIFIED | On populated Phase 6 copy, 052 to 053 preserved pre-existing data digests apart from migration bookkeeping. Fresh migrations tested separately. |
| P · Regression | PARTIALLY IMPLEMENTED | Local suites listed below and automated CI. Outstanding external, user and release checks remain. |

## Local verification

Baseline 325 unit tests. Final code passed typecheck, build and 328 tests across four suites (45, 114, 109, 60). Existing chunk size and source map warnings remain. Two local browser runs initially failed because new controls matched old broad selectors. The tests now select the part combobox and outer guide summary explicitly. Both passed on rerun. A superseded hosted integration job on 5e05892 was cancelled.

- Phase 1 passed personal workspace, project failure, Journey UI including mobile assignee controls and pre-launch.
- Phase 2 passed deterministic Journey evaluation, adaptation, scoped Assistant and controlled Assistant.
- Phase 3 passed unified project browser checks including mobile drift, replay, concurrency, stale approvals and isolation.
- Phase 4 passed product type evaluation and browser smoke.
- Phase 5 passed design artifact API, formats, artifact editor, disciplines, design editor, autosave integration, library browser and integration, Studio review, Design Studio and both experimental sketch suites.
- Phase 6 passed configuration, local mail, quota races and pre-launch tests. Controlled mail and AI tests establish no third-party delivery or semantic quality.
- Phase 7 passed studio-levels and updated design-artifacts smoke. Additional local checks covered SVG file content, mobile part and screen edits, performance and upgrade integrity.

Upgrade fixture included 34 users, 35 memberships, 68 projects, 905 activities, 54 records, 46 designs, 94 revisions (7 screen, 27 diagram, 45 external, 15 solid), 7 events and 22 originals totaling 62,759 bytes. Original checksums matched. A second upgrade compared counts and ordered row digests across all 86 pre-existing application tables. All matched, including 4 Journey requirement revisions, 8 Journey file versions and 883 dependencies. The separate requirements table contained no rows. This tests preservation of a representative fixture. Historical associations absent from the fixture cannot be inferred.

## Measurements

Linux, Node 24.22.3, shared two-CPU quota, local compiled Express and PostgreSQL, Chromium with SwiftShader. Single API samples in ms include loopback overhead.

| Document | JSON bytes | Check import | Save | Read |
|---|---:|---:|---:|---:|
| 32 cylinders | 4,805 | 19 | 13 | 5 |
| 20 screens with 60 controls each | 145,463 | 83 | 59 | 49 |
| 100 diagram nodes | 8,308 | 13 | 21 | 48 |

32 rotated cylinders produced 8,192 triangles. Fifty serial mesh generations during browser activity gave median 17.1 ms and p95 178 ms. Saved STL took 102 ms to retrieve and matched generated bytes. A subsequent edit and restore took 95 and 119 ms. Two-part height edits to updated annotation plus two animation frames took 149, 216 and 226 ms at width 390 and 567, 450 and 318 ms at width 1280. Captured a preview canvas after each sample. This includes automation and scheduling, with no GPU completion guarantee. Do not extrapolate FPS or production capacity. The DesignStudio chunk grew from 11.74 to 14.41 kB gzip and the library from 7.29 to 7.56 kB.
