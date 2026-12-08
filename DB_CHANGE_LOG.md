# UBL Commercial Intelligence Phase 4 — Database change record

**Date:** 2026-12-04 (Dhaka). **Project:** UBL Availability V2 (`swuogverexpxefenoujq`).

## Applied migrations

| Migration | File | Change |
|---|---|---|
| 20261204151331 commercial_secondary_mtd_cutoffs | sql/06_secondary_cutoffs.sql | Add and backfill `secondary_imports.period_end` from existing source rows; constrain the date to its month; replace `secondary_publish` to accept one actual cutoff per account-month and reject future/older cutoffs; expose actual dates in `v_secondary_monthly_summary` and `v_commercial_secondary_sales`. |
| 20261204151336 commercial_product360_tertiary_mtd | sql/07_product_and_tertiary_mtd.sql | Add private `commercial_tertiary_revision_archive`; introduce `commercial_publish_tertiary_mtd` (service-role-only wrapper around the existing canonical tertiary publisher, older-date guard, atomic publication, same-cutoff revision archive), and `commercial_product_month` (private read-only single-month product lookup). |

Both migrations succeeded and were confirmed in the migration list. No existing tertiary, stock, Ushop, OLA or product master facts were edited. Existing secondary import metadata was updated by backfilling the actual source dates. Historical source rows and published month pointers remained unchanged. The existing tertiary publisher and its coverage checks were reused, not rewritten. Actual uploads through the new tertiary route will create jobs, facts, and audit records in the existing canonical structures; same-cutoff revisions through this route will be archived.

## Live verification

| Check | Observed result |
|---|---|
| Secondary current months | 36 |
| Secondary delivered quantity | 820,654 |
| Retained identical repeated rows | 195 |
| Historical secondary month-end dates | 36 / 36 |
| Reporting periods via Phase 2 view | 36; 820,654 units; 0 historical partial cutoffs |
| Secondary interim publisher rollback test | Published 2026-12-02 cutoff within transaction under service_role; rolled back |
| Tertiary interim sales + stock publisher rollback test | Othoba: one sales and one stock observation at 2026-12-02 within transaction under service_role; rolled back |
| Older secondary cutoff test | Correctly rejected 2026-11-15 against newer published November cutoff |
| Older tertiary cutoff test | Correctly rejected 2026-11-15 against newer published November cutoff |
| Rollback test records remaining | 0 secondary test imports, 0 tertiary test jobs |
| Product read lookup | Surf Excel Top Load 1020ml, October 2026, Othoba: supply 4,800, demand 1,542, closing stock 2,120 |
| RPC privileges | anon=false, authenticated=false, service_role=true for both new RPCs |

The verification event `commercial_phase4_verified` was inserted in `secondary_change_log`. Migration records also log `secondary_mtd_cutoffs` and `commercial_product_and_tertiary_mtd`. Both temporary Library SQL transfer files were moved to trash after migration application.

## Decisions and limitations
- Monthly cumulative snapshots are not additive transactions. Do not append later-day deltas. The user confirms completeness because files lack a unique transaction ID for every secondary row. Repeated source rows retained and flagged. Corrected file hash/cutoff metadata determines replay behavior.
- Only the latest cutoff is active in monthly reporting. Prior source versions remain auditable; a historical as-of comparison UI is not included. No fabricated month-end cutoff for new secondary uploads; same-month comparison requires exact aligned cutoffs, and pack/channel scope still requires independent verification. Existing full-month growth rules remain separate.
- The new tertiary uploader handles original selected-sheet header patterns, not every conceivable future layout; explicit dates, original file retention and preview validation are required. Same-cutoff archive covers the new upload route; legacy uploaders are not modified. Stock-only upload remains via existing stock workflow.
- Full production deployment, complete binary XLSX loading and multi-month browser performance have not been tested. Pure calculations, mock parser fixtures, syntax transpilation, staged installer and database rollback tests passed. No actual December business data has been added by this phase.
