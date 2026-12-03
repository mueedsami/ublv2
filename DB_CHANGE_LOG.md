# Ushop combined uploader — database change record

Date: 2026-12-03. Existing UBL Availability V2 production database.

## Applied migration
`20261203071805_qub_combined_raw_profit_atomic_upload`

- Added `profit_confirmed` (boolean, default false) and nullable `profit_batch_id` (FK to `qub_profit_imports`) to `qub_sales_import_jobs`.
- Added `qub_publish_combined_import(uuid,text,text)`, security invoker with empty search path; execution granted only to `service_role`, revoked from PUBLIC, anon and authenticated.
- Function checks a processing job, cumulative confirmation, workbook digest-linked staged Profit batch, previously observed Profit dates and historical Raw month preservation, and presence of staged order facts. It calls both existing publish functions in the same transaction, sets the linked batch and writes a combined publication log. The existing publish functions remain unchanged.
- No historical sales records were replaced by this migration. Prior Profit migration and data reconciliation are documented in `PROFIT_DB_CHANGE_LOG.md` and SQL 05.

## Verified after migration
- anon execute: false; authenticated execute: false; service_role execute: true.
- 34 published Profit months, actual sales BDT 88,848,887.27 (unchanged).
- Existing Raw snapshot initialized. No combined production upload executed; the first live end-to-end test remains pending.
- The current inspected GitHub branch lacked the four Python Raw-processing scripts required by the existing importer. This package intentionally fails preflight until the compatible originals are restored.
