# DMIS Import Status Implementation Plan

**Goal:** Show the state of each REP file while importing, and list only REPs still in the system in the history.

**Architecture:** `dmis.imports.list` joins IMPORTS to active REPS and marks a stale REP `live` while its guard holds. A new module `web/js/dmis/import-status.js` owns the status card; `dmis-import.js` drives it.

**Tech Stack:** Apps Script, plain ES modules, node --test. No new dependency.

**Spec:** docs/superpowers/specs/2026-12-28-irc-dmis-import-status-design.md

## Review Focus

- Old backend with the new page: unfinished rows hidden, stale rows still shown.
- An import that failed on this page: listed as stale, not as running, though its guard is live.
- File names are escaped.
- A failed file can be retried without choosing it again.
- Deleted then re-imported REP: one history row.

## Tasks

- [x] **1. Backend** (`gas/src/DmisImport.js`, `tests/gas/dmis-import.test.js`): `imports` = IMPORTS rows whose `import_id` is an active REP's, newest first, max 200 after the filter, `result: 'ok'`; `stale[]` gains `live: boolean`.
- [x] **2. Card** (`web/js/dmis/import-status.js`, `web/css/app.css`): `statusRowsHtml(files) -> string`, `createStatusCard(el) -> { start(files), update(name, patch), finish() -> failedCount }`; file = `{ name, repNo, rows, state: 'queued'|'sending'|'saving'|'done'|'failed', sent, error }`.
- [x] **3. Page** (`web/js/views/dmis-import.js`, `tests/web/dmis-import-mount.test.js`): use the card in place of the single progress bar; history and stale tables per spec.
- [x] **4. Manual** (`web/js/help/topics/dmis.js`, `web/js/views/dmis-guide.js`, `npm run kb:manual`), then the full test run.
