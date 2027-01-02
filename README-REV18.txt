ARTA BAKI — REV. 18 — PREMIUM UI/UX
Baseline: Rev. 17 Architecture & Performance (full configured).

CHANGES
- Existing burgundy/champagne visual identity, navigation, theme modes, financial engine, category customization, account and Drive protections preserved.
- Main controls 44 px minimum, 16 px form inputs, clearer focus outline, improved wrapping, narrow header and settings grid, selected dark-theme contrast improvements. Small secondary controls retain 36 px minimum; not a blanket accessibility compliance claim.
- Transaction form: distinct method vs wallet labels, paid/planned status explanation, full-width date, inline validation for date/description/amount/category/method/wallet; no new cash restrictions.
- Close, cancel, backdrop, swipe and Escape request confirmation when transaction draft differs from initial values. Cancel preserves fields; confirmation discards. No permanent draft recovery after browser reload/close.
- A failed transaction write rolls state back while retaining form fields for retry. No change to financial engine algorithms.
- First-run nickname prompt will not overwrite an already open dialog. Notification target will not overwrite a changed transaction draft.
- Keyboard focus returns after primary modal and picker dismissal; picker supports ArrowUp/Down, Home/End; Tab containment for main sheets. Alt+N replaces single-letter N shortcut to prevent accidental opening. Privacy eye aria-pressed reflects actual setting. Notification close has accessible name.
- Empty transaction history and unmatched filter now have different guidance. Removed artificial loading shimmer on local navigation; actual Drive loading retained. Longer normal toast display (4.2s); existing undo duration preserved (5s).
- Updated in-app changelog and service worker cache identifier. No change to config.js or VAPID key, Vercel env vars, Google OAuth, Web Push server, backup format, or storage schema.

DEPLOYMENT
1. Export Global JSON backup and keep it private.
2. Extract ZIP. Upload contents of Arta Baki folder at repository root, keeping subfolders. If you independently edited config.js, preserve those edits. Do not upload private backups or secrets.
3. Test via Vercel preview before merging. Ensure the browser/PWA loads the new cache. Never clear storage without a verified backup.
4. Try all forms, especially transaction creation/edit and pending transactions; test cancel/confirm/discard, keyboard, and mobile touch; verify previous logout and Drive operations. Check screen reader and native device keyboard in Android/iOS and desktop. Test offline update, real Google auth/backup/restore, push.

VERIFICATION
Run npm test (37 existing tests); optional Python Playwright/Chromium DOM fixtures tests/dom-smoke-rev17.py and tests/dom-smoke-rev18.py. Fixtures use in-memory storage, simulated Google responses, inline local CSS and scripts; no live deployment, no real authentication, no service worker/network integration. Fixture data are synthetic and never included as app default data. Layout checks inspect page and form scroll widths, not full WCAG or visual coverage. Actual physical device testing remains outstanding. Receipt scanning remains hidden as in baseline.

REMAINING ROADMAP
Financial Integrity: transaction/debt/receivable consistency and spreadsheet reconciliation still require completion. Data Safety: concurrency not fully atomic across devices, Web Push auth/retry/queue and integration testing outstanding. Architecture: IndexedDB migration, full domain/UI separation and legacy cleanup outstanding. Premium UI/UX: native device, screen reader, detailed contrast and all edge-state testing remain. Production Readiness: complete pending work before release. Beta only.
