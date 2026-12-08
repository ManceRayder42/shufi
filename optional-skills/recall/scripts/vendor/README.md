Copies of `hooks/lib/sanitize.mjs` and `hooks/lib/secrets.mjs`. Do not edit them here.

Cursor installs, and `--skills copy`, copy this skill folder on its own, so its scripts cannot import
from `hooks/lib/`. The copies are byte-identical (no header, so a diff proves it). Change the file in
`hooks/lib/`, then run `node scripts/sync-recall-vendor.mjs`. `test/skill-copy.test.mjs` fails if they differ.
