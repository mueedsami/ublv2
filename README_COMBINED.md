# UBL OLA Intelligence — Combined Phases 1–5

This archive merges the five previously prepared incremental source ZIPs.

## Installation
Copy the `app/` and `components/` files into the existing Next.js project, retaining their relative paths. Back up the current project first. This is **not** a complete Next.js repository: keep all original project files, packages, configurations, and pre-existing APIs.

## Included phases
- Phase 1: Overview and weekly account comparisons (`/ola`)
- Phase 2: Brand and business-unit analysis (`/ola/segments`)
- Phase 3: SKU intelligence and history (`/ola/skus`)
- Phase 4: Branch intelligence (`/ola/branches`)
- Phase 5: Cross-module commercial intelligence (`/ola/commercial`)

## Merge rule
For files appearing in multiple phase ZIPs, the latest phase version was selected. In particular, `components/OlaIntelligenceDashboard.tsx` is the Phase 5 version and should include links to all phases.

## Validation
ZIP archives were checked for integrity; merged file names and contents were verified. Full Next.js build and live Supabase API integration have not been run. After copying files, run `npm run build` in the existing project.
