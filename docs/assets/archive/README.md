# Screenshot archive

Old UI screenshots are kept here so the current `docs/assets/*.png` can be regenerated
without losing earlier visual states.

- `alpha.25/` — only the world workspace screenshot generated for `26.2.0-alpha.25`, kept
  before the native structure-paste and MP4-export panels were added. Other alpha.25
  screenshots (entity armor, timeline) are still current and were not re-archived.
- `alpha.24/` — the screenshots generated for `26.2.0-alpha.24` (entity armor + native world).
  Kept before the `alpha.25` world-mesher refresh.
- `alpha.23/` — the screenshots generated for `26.2.0-alpha.23` (face channels and the
  graph channel list). Kept before the `alpha.24` entity-gear / native-world refresh.
- `alpha.22/` — the screenshots generated for `26.2.0-alpha.22` (graph channel list,
  refreshed shell and item states). Kept before the `alpha.23` face-channel refresh.
- `pre-alpha22/` — snapshots present before the `26.2.0-alpha.22` UI refresh
  (`39c89c8^`, 2026-12-11). Some individual shots inside were already older than
  alpha.21; the folder name records the snapshot point, not each image version.

These are reference material only; README and docs point at the current files, not this folder.
When refreshing a screenshot, copy the current file into the matching version folder first,
then regenerate the file in place. Keep the archive folder out of product pages.
