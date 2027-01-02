ARTA BAKI REV. 17 — ARCHITECTURE & PERFORMANCE (BETA)
Baseline: Rev16 Data Safety & Security. No data/user backups included.

USER REQUESTS
- Logout and switch account now require explicit confirmation. Cancel is the default
  focused action. Warning is based on a SHA-256 fingerprint of the current data and
  the last successfully synchronized data recorded locally; if unverified, warn.
  “Cadangkan JSON dulu” cancels logout and triggers existing JSON export. Verify
  downloaded file before trying logout again. Logout never deletes account data.
- Login uses identity scopes only. Drive consent is separate. Old global Drive
  flags are ignored; each account has its own permission marker. The badge is a
  real button: tap to authorize or verify the currently active Drive session.
  States: disconnected, verifying/connecting, saving, restoring, formatting,
  connected, reconnect, offline, error. Busy actions are disabled. No automatic
  creation of a spreadsheet on login/grant/restore; only save may create one.
  Existing Drive file discovery prefers the stored file ID among matching files.
  Last sync timestamp changes only when actual save/restore is confirmed.
  Connected means verified Drive access, NOT necessarily a completed backup.
  Error status and details replace false connected indication. No popup on reload.

ARCHITECTURE
- Extracted 10 existing CSS blocks in their original cascade order into app.css.
- Extracted all 3 index inline scripts: bootstrap-theme.js, bootstrap-lock.js,
  app.js. Extracted data-model.js (default data and normalization), transaction-
  engine.js (filter/sort/pagination/totals), and account-state.js (pure policies).
- Transaction screen renders at most 60 records per page per layout. Full filtered
  totals and sorting preserved; no truncation of stored data or export. Filter
  changes reset pagination; shrinking results clamp the page.
- Money input MutationObserver scans added subtrees instead of the whole page.
- Old Drive auto-offer and global permission state retired from active flow.
  Legacy drive.js and other dormant integrations retained to avoid untested deletion.
- PWA cache key advanced and new assets included. Old caches deleted only for
  this app's prefix; changed auth/money URLs versioned. CSP updated for external JS.
- LocalStorage remains authoritative. IndexedDB migration is NOT implemented;
  it needs a staged async repository, migration verification, multi-tab concurrency
  and rollback testing. Do not remove current localStorage keys or migrate manually.
- app.js remains a sizeable coordinator; further feature-by-feature decomposition
  and legacy removal are still pending. No framework added.

TESTS
npm test: 37 passed (30 previous regressions + 7 Rev17). Syntax/JSON/asset checks.
Optional isolated DOM smoke test: Python + Playwright + /usr/bin/chromium;
python tests/dom-smoke-rev17.py. Uses a synthetic localStorage and mocked Google
responses, injects source into a browser DOM. It is not a live deployment test.
Browser URL navigation blocked by environment policy, so live CSP enforcement,
OAuth, Google Sheets/Drive, actual file download, PWA installation/offline cache,
Web Push, phone/desktop visual QA remain unverified. The smoke test confirms
logout cancellation, backup action dispatch, Drive status transitions including
mock failure, 60/145 transaction pagination and absence of JS errors in fixture.

MANUAL ACCEPTANCE / DEPLOYMENT
1. Export and verify Global JSON backup of Rev16; keep it private. Use preview
   branch / deployment if possible. Upload all extracted source files at repo root.
   config.js unchanged byte-for-byte, including VAPID public key. Preserve Vercel
   environment variables and any custom configuration not present in this ZIP.
2. New Google account: no transactions or balances, Drive says Belum terhubung;
   tap badge, grant permission, verify status. Cancel OAuth and test denied access.
3. Tap Keluar: dialog; Batal remains logged in; Cadangkan JSON dulu downloads
   backup without logging out; confirm exit; sign in again and check same data.
   Test Ganti Akun cancellation and account separation. Test with unsaved changes.
4. With test data, save to Drive, confirm, watch loading and final status/timestamp.
   Restore from Drive, cancel then confirm; test offline, expired token, error.
   Existing Rev16 conflict checks and snapshots remain; do not test on sole backup.
5. Test transaction filters, edit/delete, next/previous pages; compare totals and
   CSV/JSON export to all stored records; test light/dark and small screens.
6. Check service worker updated, online/offline reload, Google Login and Push.
   Do not clear site storage unless a verified backup exists.

REMAINING ROADMAP
Stage 1 debt/receivable and financial consistency issues remain open.
Stage 2 cross-device atomic conflict protection, full push authentication and
live integration verification remain open. Stage 3 IndexedDB and full module
split/legacy cleanup remain open. Rev17 is Beta, not production-ready.
