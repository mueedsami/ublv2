# Daraz CPP — Selling Price comparison fix

## What changed
- File: `lib/cpp-parser.ts` only.
- Daraz CPP now uses the **Selling Price** column directly as the uploaded **expected price**.
- The **MRP**, if supplied, is retained for information only.
- **October Backmargin** is not used in the price calculation.
- Every valid Daraz SKU requires a positive numeric Selling Price. Invalid/missing values are skipped with row warnings.
- If the workbook lacks a Selling Price column, upload fails clearly rather than silently using the old formula.
- Other CPP accounts are unchanged.

## Installation
1. Back up your current `lib/cpp-parser.ts`.
2. Replace it with the file from this ZIP in your Next.js project root.
3. Restart `npm run dev`.
4. Upload your **Daraz CPP reference workbook with Daraz sku and Selling Price columns in the same worksheet** through CPP > Reference Upload.
5. Confirm the preview displays `Daraz CPP — Selling Price`, inspect several expected prices, then approve the reference upload.
6. Refresh CPP results; the existing published reference values are **not** modified merely by installing this patch. If your CPP system snapshots reports, rerun the report as appropriate.

## Current reference caveat
The older Daraz source workbook bundled in the project (`Updated UBL Mega CPP file month of October 26 (Daraz) (2).xlsx`, `Working File `) contains `Daraz sku`, `MRP`, `October Backmargin`, but **no Selling Price**. You must provide values for Selling Price from your approved pricing source; do not fabricate them or simply relabel the old backmargin-derived values.

## Verification
The Daraz parser code was statically checked for direct Selling Price use and removal of the MRP-minus-backmargin calculation. A full Next.js build and live upload must be run on your current local project.
