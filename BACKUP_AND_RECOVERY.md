# Backup and recovery

The [Phase 9 rehearsal](CORE_ACCEPTANCE_REPORT.md) covers migration 053. The physical example below documents Phase 6. For the current digest script use an isolated loopback database with test in its name. Compare before enabling any writers and follow the [compatibility checklist](STAGING_ACCEPTANCE_CHECKLIST.md).

The infrastructure owner must assign a primary and backup operator. Proposed pilot targets are at most 24 hours of lost work and four hours to restore. These targets need owner approval and timed drills at real volume. Schedule daily encrypted snapshots, retain 14 daily and four weekly copies subject to approved deletion policy, keep an independent offsite copy and test a restore monthly and before migration. For a tighter recovery point use monitored continuous WAL archiving with base backups. Alert on missed backup, failed checksums and low disk space.

## Portable production procedure

Use a protected runner with matching PostgreSQL tools, private service definitions and a restricted password file. Confirm the named source and a separate empty, isolated recovery database. Never restore over the source. Provision required roles, extensions and privileges separately. Stop writers for exact cross-checks. Keep the app version, schema version, secret manager references, network and role settings with the recovery inventory. Back up any separately mounted assets separately.

```sh
set -eu
umask 077
: "${BACKUP_DIR:?use a new encrypted directory}"
cd "$BACKUP_DIR"
test ! -e sv.dump
PGSERVICE=sv_source pg_dump --format=custom --no-owner --no-acl --file=sv.dump
pg_restore --list sv.dump > contents.txt
sha256sum sv.dump > sv.sha256
sha256sum -c sv.sha256
PGSERVICE=sv_empty_recovery pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname='service=sv_empty_recovery' sv.dump
```

The logical procedure is proposed and was not exercised here. Keep free space for source, archive, restored database, indexes, temporary files and WAL. Measure growth with actual compressed and incompressible originals. Protect backup keys separately and enforce retention on replicas and exports. Quarantine a restored system from outgoing providers and email. Revoke restored sessions and outstanding links before reopening where compromise or stale credentials are possible.

## Executed local physical drill

PostgreSQL 18.4, dedicated cluster, no external tablespaces. Stopped both writers, ran release-digest.mjs, stopped PostgreSQL cleanly, archived the entire cluster including WAL, verified SHA-256, extracted into a new directory and started the same major version on a different loopback port. Never use this cold procedure against a running cluster. Only use these commands for a dedicated disposable local cluster. Set PGDATA, NEW_DATA and SNAPSHOT to separate absolute locations.

```sh
set -eu
umask 077
test ! -e "$SNAPSHOT"
test ! -e "$NEW_DATA"
node apps/server/scripts/release-digest.mjs > before.digest
pg_ctl -D "$PGDATA" -m fast stop
tar -C "$PGDATA" -czf "$SNAPSHOT" .
sha256sum "$SNAPSHOT" > "$SNAPSHOT.sha256"
sha256sum -c "$SNAPSHOT.sha256"
mkdir -m 700 "$NEW_DATA"
tar -C "$NEW_DATA" -xzf "$SNAPSHOT"
pg_ctl -D "$NEW_DATA" -o '-h 127.0.0.1 -p 55462 -k /tmp' -l "$NEW_DATA/restore.log" start
DATABASE_URL=postgresql://postgres@127.0.0.1:55462/final6test node apps/server/scripts/release-digest.mjs > after.digest
diff -u before.digest after.digest
```

Archive 26,168,997 bytes in 4.05 s. Checksum through authenticated next-step read took 4.59 s. Matched 52 migration entries, 34 users, 35 memberships, 68 projects, 905 activities, 54 records, 46 design documents, 94 revisions and 7 review events. Verified 22 originals totalling 62,759 bytes against saved SHA-256 values in the checked database. Digest comparison preceded login because login changes account timestamps. A subsequent Phase 5 startup refusal preserved the post-login digests. These timings exclude provisioning, remote transfer and incident decisions. The digest helper is restricted to disposable databases and sorts complete row hashes. Use streaming comparisons for large installations.

Validate sign-in, project identity, permissions, progress, context, review history and sample downloads. Record timing and discrepancies privately. Require operator and data owner approval before routing traffic. Never discard the source while recovery is under review.
