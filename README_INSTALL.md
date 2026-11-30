# UBL Monthly OLA Deep Dive — installation and methodology

Target: `mueedsami/ublv2` · Next.js 16 · Supabase · 29 November 2026

## Included project files (6)

1. `lib/ola-deep-dive.ts` — live read-only Supabase loader, dynamic account discovery, every active mapped SKU, OOS/missing/status logic and month/day summaries.
2. `lib/ola-pivot-export.ts` — new **all-account SKU × Day Excel** and one-record-per-SKU-per-day pivot CSV report format.
3. `app/api/ola/deep-dive/route.ts` — new JSON, per-day Excel and streaming full-month CSV endpoints.
4. `app/ola/deep-dive/page.tsx` — new interactive day-by-day SKU audit page.
5. `app/ola/deep-dive/deep-dive.css` — new responsive styling.
6. `components/AppShell.tsx` — existing sidebar with **one new item: OLA → Monthly SKU Deep Dive**.

## Install

1. Make a Git backup/branch. Extract the ZIP into the **root** of your existing UBL project, preserving paths.
2. **Sidebar caution:** `components/AppShell.tsx` in the ZIP was based on your existing OLA Matrix sidebar layout. If you've independently customized your sidebar since then, do **not** overwrite it wholesale; instead insert exactly this one entry into `olaNav` after `/ola/matrix`:
   ```tsx
   { href: '/ola/deep-dive', label: 'Monthly SKU Deep Dive', icon: BarChart3 },
   ```
3. Keep existing `SUPABASE_URL` and `SUPABASE_SECRET_KEY` as **server-only** Vercel environment variables. This code requires no new tables, env variables, npm packages, RPC functions or schema changes.
4. Run `npm run typecheck` and `npm run build` using your actual Next.js installation.
5. Commit/push and open `/ola/deep-dive` after redeployment.

## How to use

- Select the month. Month-level coverage lists every calendar date through today for the current month, and all calendar dates for past months.
- Click a date; the details include **all selected-run observations** and all currently **active account SKU mappings** expected for that account (and PandaMart store).
- Filter by account, BU, category, brand, format/product type, SKU/product/basepack/store search and status. A 50-row table helps navigation.
- Choose **SKU × Day Excel** to download a live full-portfolio workbook in the same format as the uploaded reference tab 3: one row per account × retailer SKU × store (PandaMart branches are separate), one column per date immediately after Format, 1/0/blank, Average, followed by optional audit metadata and status counts. Includes Daily Coverage and Read Me sheets. **This export ignores the sample workbook entirely.**
- Choose **Pivot Raw Data CSV** for every date × account × branch × SKU with BU/category/brand/format, UBL code, basepack, price, URL, evidence and 1/0. Build your own Excel PivotTables from this normalized source.
- Choose **Daily Excel** for the selected date, using active filters.
- Choose **Full month CSV** to export every date and mapped SKU, including missing/no-run rows, to a single Excel-compatible `.csv`. It uses your active filters. A full-month export can be large (~100k+ lines), may take longer and is subject to the Vercel execution limit.
- Choose **Monthly OOS only** to export genuine OOS evidence across the month without mixing it with missing/unknown records.
- Choose **Coverage CSV** for a compact day × account overview.

## API routes (GET)

- `/api/ola/deep-dive?mode=summary&month=2026-11`
- `/api/ola/deep-dive?mode=day&month=2026-11&date=2026-11-29`
- `/api/ola/deep-dive?mode=export&scope=day&file=xlsx&month=2026-11&date=2026-11-29`
- `/api/ola/deep-dive?mode=export&scope=month&file=csv&month=2026-11`
- `/api/ola/deep-dive?mode=export&scope=month&file=csv&month=2026-11&status=OOS`
- `/api/ola/deep-dive?mode=pivot-wide&month=2026-11` — full all-account matrix `.xlsx`, independent of screen filters.
- `/api/ola/deep-dive?mode=pivot-long&month=2026-11` — full all-account normalized `.csv`, independent of screen filters.
- Optional filters for other exports: `account`, `businessUnit`, `category`, `brand`, `format` (sub-category proxy), `search`, `onlyMapped=true`.

## Calculation rules and important distinctions

1. Every account/day selects the **latest successful run**, or the latest partial if there is no successful run. Failed runs do not create artificial OOS data.
2. SKU-level status is read directly from that day's scraper observation. `OOS` is only assigned to a **confirmed unavailable** SKU. Unknown is not OOS.
3. `Not observed` means a currently mapped SKU was **missing from a selected run**. `No run` means the account had no eligible successful/partial scrape on that date. These are excluded from confirmed OLA and should not be interpreted as OOS.
4. The account roster is the **union of every active mapped account, every account with scrape runs in the selected month, and known OLA platform accounts** (not the provided reference file). PandaMart rows are **store × SKU × date**, with the reference branch list taken from the month's widest completed PandaMart run. If the month has no usable branch list, its branch label is unspecified. A stockout in one store does not mean an OOS in every store.
5. Daily **SKU OLA** is Available / (Available + OOS); unknown, not-observed and no-run are excluded. The daily overview is observation-based. The optional **basepack status** groups SKUs by account + store + basepack: any available SKU makes that basepack available. It does **not** override the individual SKU's OOS status.
6. Brand, category, subcategory, business unit, UBL code, format, product type, retail type, variant and basepack are matched from the **current active** `v_account_mappings` view, using exact normalized Account + Retailer SKU ID. Master classifications are **not historically versioned**; a mapping changed later could affect older dates' labels.
7. Conflicting master mappings and unmatched scraped SKUs are explicitly identified rather than silently guessed. Accounts without master mappings (e.g., catalog-only sources) may show observed items as `Not mapped in master`.
8. The master has **no separate official Format field**: the export uses `sub_category` as the closest available description, falling back to `product_type`; it does not claim to recreate every manually curated Format label in the sample file.
9. The price and stock quantity columns are scraped observations, not CPP reference prices. The report is **read-only** and does not modify Supabase.
10. For the full-month streaming CSV, the browser only saves the file after it completes successfully. If the Vercel execution window is too short for a full month, use daily Excel downloads or narrow export filters.

## Validation performed

- Checked the actual `ola_scrape_observations`, `v_ola_scraped_run_metrics`, and `v_account_mappings` columns with SELECT-only Supabase queries.
- Live check as of 29 Nov 2026: 108,530 November observations across 24 observed Dhaka dates and 1,752 distinct master-mapped account/SKU pairs before PandaMart branch expansion (this changes as scrapers/mappings are updated).
- TypeScript transpilation syntax checks passed for all new/modified TypeScript and TSX files.
- Local TypeScript type-check passed with lightweight stubs (full project dependencies were not accessible in this environment).
- Pure logic tests passed for duplicated runs, success/partial priority, mapped vs ambiguous SKU, PandaMart branch isolation, missing/no-run, same-basepack SKU conflicts, CSV escaping, leap-year dates.
- Mocked Supabase integration checks passed for month summary, selected date, daily CSV/XLSX, full-month streamed CSV, all-account pivot `.xlsx`/pivot CSV routes, and filters.
- **Not yet verified:** a complete Next.js/Vercel production build or real deployed API responses. Run project build and smoke-test endpoints after installation.
