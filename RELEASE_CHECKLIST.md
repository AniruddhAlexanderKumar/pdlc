# Release decision checklist

See the [Phase 9 gate register](FINAL_RELEASE_BLOCKERS.md) for current decisions. The checks below preserve historical evidence.

14 December 2026 · **NO-GO**. Checked items refer to isolated evidence. Unchecked items require named owners, evidence links and dated approval. No weighted score can substitute for a gate.

- [x] A · Core flows passed API and browser regression on disposable projects.
- [ ] A · Product lead must accept the supported scope and independent pilot results.
- [x] B · Confirmed configuration and verification defects have regression coverage.
- [ ] B · Security lead must approve origin and proxy settings, account lifecycle, file handling, abuse controls and independent privacy review.
- [x] C · Fresh 052, upgrades, physical recovery and hash checks passed locally.
- [ ] C · Database owner must rehearse a compatible rollback and prove recovery objectives at representative scale.
- [ ] D · Approve provider, credentials, privacy terms and cost ceiling. Verify actual outputs or formally restrict the offer and remove unavailable AI promises.
- [x] E · Native supported editor and manual external workflows passed. Experimental CAD is excluded from production.
- [ ] E · Technical owner must sign off real sample compatibility for any advertised specialist use and restrict unsupported claims.
- [x] F · Candidate CI built and checked Docker health. Procedures and configuration contract recorded.
- [ ] F · Operations must supply staging parity, encrypted backups, alerts, on-call assignment, secret rotation, authorized SMTP delivery and tested incident response.
- [x] G · Local 10, 25 and 50-user workflows measured.
- [ ] G · Confirm capacity under sustained representative use, proxy rate limits, large files, storage growth and provider cost. Agree a concurrency cap.
- [ ] H · Business and legal owners must approve identity, support, pricing, privacy, age rules, retention, export, deletion, licensing and applicable specialist disclaimers.
- [x] I · Holding page, expiry and fail-closed production settings passed in isolation.
- [ ] I · Owner must verify every public hostname, cache, DNS, TLS and direct origin. Keep access closed through the deadline if unresolved.
- [ ] Record final SHA, image digest, snapshot, gate signatories and explicit authorization separate from CI. Follow [runbook](RELEASE_RUNBOOK.md).
