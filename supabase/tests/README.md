# Admin report regression checks

These scripts use an **empty, disposable local PostgreSQL database** named
`zopiqnow_admin_test`. Each script creates narrow fixture tables, includes the actual
migration, checks results and privileges, and rolls the transaction back. They refuse
other database names. Do not run them against a database holding application data.

```sh
createdb zopiqnow_admin_test
psql -X -v ON_ERROR_STOP=1 -d zopiqnow_admin_test -f supabase/tests/admin_console.sql
```

Pass your local `-h`, `-p` and `-U` options if needed. Verified on PostgreSQL 18.
No pgTAP or new package is required.

Covered migrations:

- `0172`: coupon arithmetic, delivery waivers, outcome exclusions, date boundaries,
  unique customers, all-time acquisition history, zero GMV and supported windows.
- `0173`: empty/open queues, food/gift tickets, refund thresholds, preview limits,
  one broadcast per statement and no broadcast on no-op writes.
- `0174`: recorded progress, duplicate delivery attempts, outcome reasons, town
  filters, empty hours and India-time buckets.
- `0175`: actual consent evidence, completed anonymous closures, app filtering,
  stable pagination and page bounds.
- `0176`: distinct weekly customers, historical first orders, duplicate purchases,
  current-week maturity and unobserved future cohort cells.

Every script tests an authenticated admin, a non-admin and an anonymous caller, and
checks that reading through the RPC grants no direct table access. The existing
`assert_admin` guard is stubbed only to exercise its invocation; these are report
contract tests, not a replacement for production schema, Supabase RLS or Realtime
integration checks. No migration here has been applied to production by this task.
