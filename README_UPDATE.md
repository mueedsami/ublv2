# UBL tertiary sales & stock — Othoba and Shajgoj

## Install
1. Extract **code ZIP** into the UBL Next.js project root. It adds a shared tertiary report/API and links from the existing `/othoba` and `/shajgoj` pages. These two existing page files are replaced only to add links; their original panels remain unchanged. If those files have local changes, merge the link rather than overwriting your changes.
2. In the existing UBL Availability V2 Supabase project, run `sql/01_tertiary_schema.sql` in SQL Editor. It creates a separate RLS-protected table, with access granted only to service_role, and references the existing accounts table. No existing data is deleted or changed. The separate table avoids treating reported stock as daily scraped OLA.
3. Extract the **private historical import ZIP outside your Git repository**. Run `02_shajgoj.sql` and `03_othoba.sql` using a trusted PostgreSQL connection and `psql -v ON_ERROR_STOP=1 -f <file>` (or use the smaller `by_month` scripts in Supabase SQL Editor; do not need to run both sets). Each script replaces only its staged account-months, inside a transaction, and refuses to overwrite a newer cutoff. Back up/review before reimport. A complete replacement report is required, not a delta. Private SQL includes business data; never commit it or put it in a public directory.
4. Ensure the deployment has actual organization access protection (e.g. SSO or Vercel Authentication), then set `QUB_PRIVATE_DEPLOYMENT_CONFIRMED=true` on the server, as required by existing Qub access guard. The flag alone does not provide authentication. The new API uses the existing server-only Supabase admin client.
5. Run `npm run build`, then deploy. Open Sales & Stock > Othoba or Shajgoj > Open tertiary sales & stock deep dive. Direct paths: `/tertiary/othoba`, `/tertiary/shajgoj`.

## Report
- Year selector; cascading business unit, category, brand and account SKU filters.
- Monthly 2026/2025 (or selected year/prior year) sales, units, stock units, stock value, and reported product cost.
- Month-on-month and year-on-year sales growth only when both periods are complete and sales coverage sufficient. Comparable-period KPI includes only matched full months with usable values. Empty dates/values are not invented.
- SKU-level detail with exact account SKU mapping via `product_account_ids`, current `products` master, then available source labels (not inferred BU). Unresolved items remain visible. Source labels may differ by account and are not approved master mappings.
- CSV export of monthly comparison and pivot-ready SKU rows for both years. Includes value basis, source, stock cutoff and quality notes.
- Othoba consumer sales (`Total Amount`) and cost (`Total Product Cost`) are separately preserved; stock comes from dedicated sales & stock report where available. Stock-only SKUs are retained and not assumed to have zero sales. Historical sales report `Current Stock` has an unverified snapshot date. Dated stock totals exclude undated rows when a dated snapshot exists. Shajgoj uses reported TP-basis sales (`Total Sold` / `Total Sale`) and reported stock. Do not combine unlike sales bases into one BDT total.

## Initial import coverage / decisions
- Shajgoj: Jan 2024–Nov 2026 (35 reporting months, 13,516 staged workbook SKU-month rows before legacy merge). Older 2023 / undated operational template tabs not imported. Jan, Feb and Apr 2024 do not contain usable reported sales values; keep blank. March 2024 uses the full-period March 24 tab instead of the alternate partial tab.
- Othoba: Jan–Nov 2026 (11 reporting months, 3,395 staged SKU-month rows including stock-only rows). No Othoba 2025 rows in the supplied workbook. Sheet years interpreted as 2026, consistent with live database history.
- Shajgoj May–Aug 2026 contain repeated conflicting SKU blocks. Preserve the existing database's latest monthly sales baseline for these four months, without claiming those earlier sales are independently reconciled. Conflicting stock values are null rather than arbitrary totals. Duplicate SKU measures that agree are counted once. Other conflicting measures are individually left blank; malformed alternate rows with no value/quantity can be excluded in favor of complete rows. The audit CSV identifies decisions. Existing legacy reports/tables remain unchanged. Clean-period sales in the new report may differ slightly from the previous legacy report due to duplicate removal.
- Shajgoj Jan 2026 title conflicts with quantity header year; use title and database history. Othoba Aug 2026 quantity header says July; use August sheet title and existing August database period. June Othoba says 4th June; retain partial cutoff unless source is corrected. November 2026: Shajgoj through 28 Nov, Othoba through 21 Nov. No December 2026 data.
- Excel cells without cached source values remain blank. No customer/order identifiers are exported. Sales amount is not recalculated from TP or MRP when missing. Review summary/audit files before running private import.

## Recurring imports (local, no additional Python dependency)
The standard-library parser produces SQL and audit files locally; it does not write to Supabase. Input must be a complete monthly export in the supplied account format, including month name and accurate cutoff. Othoba undated sheet names use the explicit `--year`; Shajgoj prefers explicit dates. Use one complete period per monthly sheet, not multiple competing versions of a month. Use the exact supported tab formats. Inspect generated SQL and summary before executing.

```
python scripts/prepare_tertiary.py --account othoba --file "othoba sales.xlsx" --year 2026 --out "othoba_update.sql"
python scripts/prepare_tertiary.py --account shajgoj --file "shajgoj sales.xlsx" --year 2026 --out "shajgoj_update.sql" --preserve-legacy-2026
```
For future Shajgoj monthly files omit the special legacy flag unless reprocessing the historical May–Aug 2026 repeated blocks. Use the private connection/SQL Editor to apply generated SQL. Do not commit outputs. No browser Excel uploader is included yet; the existing account upload modules are unaffected. The normalized table can accommodate additional registered accounts, but parser/API allowlist and reporting basis must be extended for each. Secondary sales will be a separate fact table, not mixed with these tertiary facts.

## Verification
- The live database was queried read-only to confirm existing account schemas, constraints, date coverage and baseline totals; no live writes were performed.
- Both uploaded workbooks were parsed successfully and staged account/month/SKU keys checked for uniqueness. Source summaries and row-level import decisions are included in the private package.
- TypeScript syntax/transpilation checks passed locally. Full Next.js project typecheck/build, SQL execution, runtime authentication and live reconciliation remain to be verified in your environment.
