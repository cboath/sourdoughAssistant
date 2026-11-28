# M6 run sheet: backup, restore, single-recipe import and export (RN-09)

Task QA-06, RN-09 portion. Date of the automated run: 2026-11-28. Branch `main`, uncommitted working tree.

Scope: `apps/mobile/src/features/backup/**`, `apps/mobile/app/import.tsx`, `apps/mobile/app/(tabs)/settings/backup.tsx`. Onboarding, the settings rebuild and the privacy rows of M6 belong to RN-10 and are not covered here.

**Nothing was run on a Simulator or a phone.** No tool here can drive the system share sheet, the document picker or the Files app. Every row in section 5 is NOT RUN.

## 1. Automated results

Environment: Node 24 via nvm, Jest with `--maxWorkers=3`.

| Check | Result |
| --- | --- |
| `apps/mobile` Jest (projects `app` and `db`) | **84 suites, 1,015 tests, all pass** (RN-09 reported 882) |
| Backup folder only | 13 suites, 230 tests, all pass (97 from RN-09, **133 new from QA-06**) |
| `packages/core` Vitest | 26 files, 563 tests, all pass (not touched) |
| `tsc --noEmit` in `apps/mobile` | clean |
| ESLint and Prettier on `src/features/backup/__tests__` | clean (full-repo lint not re-run) |
| Production code changed | none |

Two of the new tests are `it.failing`: they assert the correct behaviour for bug QA06-01 and stay green while the bug exists. They turn red the day the sanitizer is fixed, which is the cue to change them to plain `it`.

### New test files (all in `apps/mobile/src/features/backup/__tests__/`)

| File | Tests | What it adds |
| --- | --- | --- |
| `caps.test.ts` | 18 | Every cap one under, at, and one over |
| `hostile.test.ts` | 64 | Extra fields, duplicate ids, dangling refs, anchors, bidi and invisible characters |
| `flows.test.ts` | 45 | Round-trip equality, zero writes on every error path, rollback, fix-ups, undo, cancelled picker |
| `qaGaps.test.tsx` | 6 | Currency banner and store after restore, cancelled and failing picker from Settings |

## 2. Acceptance criteria and test cases

Criteria come from the RN-09 row and the section 9 bullet of `docs/plan.md`, ADR 0012, `docs/design/screens-settings-onboarding.md`, `docs/test-plan.md` and threat model M2 to M4. "Existing" files are RN-09's own tests.

| # | Criterion | Existing tests | New tests | Result |
| --- | --- | --- | --- | --- |
| 1 | Versioned JSON backup, valid file accepted, BOM tolerated | `malformed` (accepts valid, BOM) | `flows` (round trip) | PASS |
| 2 | Wrong version: newer rejected with its own message, 0 or non-number invalid, older upgraded in order | `malformed`, `upgrade` | `flows` (zero-writes table) | PASS |
| 3 | Truncated, not JSON, array, null, other format, UTF-16 bytes, binary | `malformed`, `importPreview` | `flows` (19 fixtures x 3 intents) | PASS |
| 4 | Strict schema: wrong types give path and code, never content | `malformed`, `importPreview` | `hostile` (missing field, null table, array for object) | PASS |
| 5 | Unknown or extra fields rejected at every level | `malformed` (4 levels) | `hostile`: 21 backup paths and 7 recipe-file paths, `__proto__` and `constructor` keys | PASS |
| 6 | Duplicate ids rejected in every table | `malformed` (pantry only) | `hostile`: all 8 tables, ids per table not global, stepKey duplicates | PASS |
| 7 | Dangling references and wrong-bake references | `malformed` | `hostile`: 7 reference kinds, wrong bake | PASS |
| 8 | Step anchors stay in one recipe, no cycles, in recipes and bake snapshots | `malformed` | `hostile`: self, 2-cycle, missing, cross-recipe, snapshot cycle, recipe-file refs, `__proto__` as a ref | PASS |
| 9 | Size limit 10 MB backup, 1 MB recipe JSON, 64 KB text, by UTF-8 bytes, checked on the copied file before reading | `malformed` (over only) | `caps`: at the cap passes the gate, +1 fails, for all three; multi-byte boundary; unknown size; size 0 and 1 | PASS |
| 10 | Text caps: 500 lines, 500 characters per line, 64 KB, ReDoS | `recipe` (over only) | `caps`: exactly 500 and 501, CRLF and CR, emoji, trailing newline | PASS |
| 11 | Row caps and per-parent caps (SEC-M45-09) | `malformed` (over only) | `caps`: priceHistory at and over cap, open bakes 10 and 11 (completed ones do not count), steps per recipe 100 and 101, ingredients 200 and 201, items per bake 12 and 13 | PASS |
| 12 | String caps (names 200, notes 10,000) | none | `caps`: 200 kept and 201 rejected, 10,000 kept and 10,001 rejected | PASS |
| 13 | Control, bidi and invisible characters cleaned from imported names | `malformed` (recipe name and notes) | `hostile`: every name field in backup (snapshots, cost lines, bake steps), recipe JSON, plain text; an all-invisible name is rejected; RTL text untouched | PASS, see QA06-01 |
| 14 | Checksum detects damage; schema errors reported first; counts cross-checked and never shown | `malformed`, `importPreview` | none needed | PASS |
| 15 | Confirm step before any write, counts from validated data | `importPreview` | `flows` (a valid file is checked with zero writes) | PASS |
| 16 | Restore is all or nothing | `malformed` (one FK case) | `flows`: 4 failure points (first table, middle, last table, anchor), whole DB byte-identical, onboarding and currency fix-ups rolled back too, no refresh callbacks | PASS |
| 17 | Every error path makes zero DB writes | `importPreview` (5 cases) | `flows`: 19 fixtures x 3 intents, DB, files and callbacks unchanged | PASS |
| 18 | Round-trip export then import equality | `roundtrip` (tables) | `flows`: data block and checksum identical after restore and re-export (iOS to Android), idempotent restore, empty phone, recipe JSON byte-identical after import and re-export, text card with emoji and RTL | PASS |
| 19 | Tombstones excluded; archived pantry item used by a live line is kept | `roundtrip` | `flows` (richSource) | PASS |
| 20 | Currency: kept, override plus banner, no block | `restore`, `importPreview` | `qaGaps`: banner for EUR file, none for USD, own override differs or equals, store reads EUR after Replace; `flows`: EUR then USD leaves no stale override, a phone-side override is replaced | PASS |
| 21 | `onboardingCompletedAt` kept, or set to now when null | `restore`, `importPreview` | `flows`: fresh phone ends non-null, file value wins over the phone's, failed restore leaves it null | PASS |
| 22 | Safety copy, only the last kept, `lastRestoreSafetyAt` | `restore` | `flows`: no copy before a restore, OS-cleared copy hides Undo, corrupted copy refused with nothing changed, undo returns the live rows exactly | PASS |
| 23 | `app_meta` untouched except `lastRestoreSafetyAt`; `lastBackupExportedAt` set only by a share | `restore`, `export` | `flows` (meta keys) | PASS |
| 24 | Reminders rebuilt after restore, future steps only (T-REB-5) | `restoreReconcile` | none needed | PASS (mocked OS queue); device half NOT RUN |
| 25 | Cancelled picker does nothing | `backupScreen`, `importPreview` | `flows` (cancel, cancel with leftover assets, no assets, a throwing picker); `qaGaps` (Import recipe cancel, throwing picker shows an alert) | PASS |
| 26 | Export self-check, including the size cap | `export` | none needed | PASS |
| 27 | Single-recipe JSON and plain-text import and export, pantry matching, "(2)" names, Undo | `recipe`, `importPreview` | `flows` (round trips) | PASS |
| 28 | Prices off by default in recipe export | `recipe`, `backupScreen` | none needed | PASS |
| 29 | Import route takes no params, empty session shows "Nothing to import" (M2) | `importPreview` | none needed | PASS |
| 30 | Share sheet, document picker, Files app, large file on a device | none possible | section 5 | NOT RUN |

Test-plan cases: `docs/test-plan.md` T-REB-5 moved from PARTIAL to AUTOMATED (mocked). The "Backup and import parsing" row and the M6 coverage row now carry the 2026-11-28 status.

### Not covered because the feature is not built (RN-09 "Deferred")

- Onboarding "Restore a backup" button (RN-10). The "restore from onboarding never loops" rule is tested at the data and store level only (`flows`, `importPreview`), not through the onboarding screen.
- "Import recipe" in the recipe list overflow (DS-02 5.2). Import is reachable from Settings only.
- "Share diagnostics" on export errors (RN-10).
- Maestro `backup-restore.yaml` (`docs/test-plan.md` section 2.1). Not written: Maestro cannot drive the system document picker or share sheet reliably, so this flow needs a debug hook or a manual run.

## 3. Bugs

No blockers and no majors. Two open, both small.

### QA06-01: zero-width joiner and non-joiner are stripped from names, which splits emoji and breaks Persian words

- Severity: **minor**
- Platform: iOS and Android, all versions (pure JS, `apps/mobile/src/lib/sanitize.ts`)
- Owner: react-native-engineer. Security-reviewer should agree the fix, because the range comes from SEC-M45-05.
- Repro:
  1. Build a recipe file whose `recipe.name` is `Baker 👩‍🍳 loaf` (woman, ZWJ, cooking), or `نان می‌خواهم` (contains U+200C).
  2. Import it with Settings, Your data, Import recipe (or run the `it.failing` tests in `hostile.test.ts`).
- Expected: the name is kept as written. Only characters that can spoof or hide text are removed.
- Actual: U+200C and U+200D are inside the stripped range `​-‏`, and are replaced by a space. `👩‍🍳` becomes `👩 🍳`. The Persian name loses its joiner and becomes two words.
- Evidence: `hostile.test.ts`, the two `it.failing` cases. `UNSAFE_INLINE` in `apps/mobile/src/lib/sanitize.ts` line 6. The same function cleans typed input in the recipe, pantry and step forms, so the loss is not limited to import. Round trip is still consistent, because typed names are cleaned the same way.
- Suggested fix: keep U+200C and U+200D (or keep them only next to emoji or Arabic-script letters), and keep stripping U+200B, U+200E, U+200F, the bidi overrides and the isolates. Update `lib/sanitize.test.ts`.

### QA06-02: ids that differ only by letter case are accepted as two different rows

- Severity: **cosmetic** (no known way to cause data loss or a crash)
- Platform: all
- Owner: react-native-engineer (`apps/mobile/src/features/backup/schema.ts`, `id` primitive)
- Repro: take a valid backup, copy a pantry item, upper-case its `id`, fix `counts.pantryItems` and the checksum, import it.
- Expected: rejected as a duplicate id, or the id is lower-cased on the way in. A UUID is case-insensitive by definition.
- Actual: the file is accepted and restore inserts both rows, because the schema's UUID regex has the `i` flag and the duplicate check compares the strings as written. References to the lower-case id resolve to one row only.
- Evidence: `flows.test.ts`, "an uppercase-UUID twin ... (probe)", which pins today's behaviour. `integrity.ts` `checkUnique`.
- Suggested fix: `z.string().regex(UUID).transform((v) => v.toLowerCase())` for every id and reference.

## 4. Observations (not bugs, worth a decision)

1. **Invisible characters become spaces, not nothing.** `Co‮un​try` imports as `Co un try`. This is pinned by RN-09's own test, so it is by design, but a ZWSP inside a word splits it. Dropping them instead of spacing would be kinder.
2. **Size headroom is large.** The test bake is about 7 KB of JSON (one item, three steps), so a real bake is roughly 10 to 15 KB. The 10 MB cap holds around 700 or more bakes. Row caps (20,000 bakes) can never be reached before the byte cap. Cap off by one was checked at the byte level (section 2, row 9).
3. **The safety copy fails closed.** `writeSafetyCopy` runs the same validator, so a phone whose current data is over 10 MB cannot restore anything (a `safety` error, nothing written). Not reachable with realistic data, but the error text could say why.
4. **A failed restore can leave a safety copy and `lastRestoreSafetyAt` behind**, because the copy is written before the transaction. Undo would then restore the same data. Harmless, noted so nobody reads it as a leak.
5. **The step cap of 100 per recipe and the open-bake cap of 10** are enforced as file rejection (`invalid`). RN-09 flagged its own deviation (bakes are not forced to completed). QA agrees with RN-09, because forcing completion would contradict T-REB-5.
6. **Tombstones never travel**, so Undo returns live rows only. A recipe the user deleted before the restore stays deleted after Undo. This follows ADR 0012 and the privacy note (SEC-M3-03), and is worth one line in the Undo copy if Chris wants it.

## 5. Manual simulator and device checklist (NOT RUN)

Run on the matrix in `docs/qa/device-matrix.md` if it exists, otherwise: current iPhone with the minimum supported iOS, an iPad, a current Android phone and one low-end Android. Android is on hold, so every Android row is BLOCKED-ANDROID until a device exists. Needs a native rebuild first (`expo-document-picker` and `expo-sharing` are new).

Setup: a debug build, seed data (the three seeded recipes, a few pantry items with prices), one scheduled bake with future reminders, one completed bake. Record build, date, tester and device in the table at the end.

### 5.1 Share sheet (export)

1. **Export backup, iOS.** Settings, Backup and restore, Export backup. The share sheet opens with `sourdough-backup-YYYY-MM-DD-HHmm.json`. Save to Files, On My iPhone. Expected: the file exists, the "Last backup file" line shows the time, a snackbar confirms, the cache copy is gone afterwards.
2. **Export backup, Android.** Same, saving to Downloads and sending to Drive. Expected: same.
3. **Dismiss the share sheet** without saving. Expected: no error, and the screen is usable. Known and accepted: the "Last backup file" time still updates, because the share sheet cannot confirm a save (ADR 0012, labelled "file made").
4. **Export recipe** (recipe detail menu, and Settings): JSON with prices off, JSON with prices on, plain text. Expected: file names `<slug>.sourdough-recipe.json` and a text card, no price in the default export.
5. **Sharing unavailable or failing** (Android with no share targets, if reachable). Expected: a clear alert, nothing recorded.

### 5.2 Document picker and Files app (import)

6. **Pick from Files on iOS:** On My iPhone, iCloud Drive (file not yet downloaded, so the picker must download it), a Downloads folder. Expected: "Checking file..." then the preview. Check that the app never reads the original, only the cache copy.
7. **Pick on Android:** Downloads, Drive, and a provider that reports `application/octet-stream`. Expected: the file is accepted, because the content decides.
8. **Cancel the picker** on both platforms, from Restore, from Import recipe, and from "Choose another file" in an error. Expected: no modal flash, no error, the user stays where they were.
9. **Cross-platform restore.** Export on iOS, restore on Android, then the reverse. Compare recipe, pantry, bake and settings counts, hydration and cost per loaf of two recipes, and the Bakes tab. Confirm that the confirm step appears before any data is replaced. With a scheduled bake in the file, check that reminders for future steps arrive and past steps stay silent (T-REB-5, script D5). Check pending notifications once before and after.
10. **Currency.** Restore a backup made on a phone set to another region currency. Expected: the banner, prices unchanged, "Currency: XXX (from backup)" in Settings, Cost.
11. **Undo last restore.** From the snackbar and later from Settings. Expected: the earlier data is back, including the earlier bake and its reminders.
12. **Hostile files in Files:** rename a backup to `.txt`, rename another app's JSON to `.json`, a JSON saved as UTF-16 from a desktop editor, a JSON with a BOM, a zero-byte file, a file that is a folder or a zip. Expected: a clear message each time, nothing changed.
13. **Recipe text card from another app.** Paste a card into Notes or Mail, save it as `.txt`, import. Expected: only our own grammar is read (autocorrect may turn `-` into an en dash or `"` into smart quotes), unreadable lines are listed, nothing is guessed.

### 5.3 Large files

14. **Just under 10 MB** (build one with a script from a heavy-user fixture). Expected: checked with a progress state, the screen stays awake, restore finishes. Record the time on the low-end Android and on the iPhone.
15. **Just over 10 MB, and a 50 MB file.** Expected: refused before reading ("This file is too big"), no memory warning, no ANR or watchdog kill, nothing changed.
16. **A file whose size the provider cannot report** (some cloud providers). Expected: "couldn't check this file's size", nothing changed.
17. **Heavy export.** Create a few hundred bakes by script, export. Expected: either success, or the clear "too big" message, never a crash.

### 5.4 Lifecycle, permissions, display, accessibility

18. **Kill the app mid-restore** (during "Replacing your data"). Relaunch. Expected: either all old data or all new data, never a mix, and Undo works if a safety copy exists.
19. **Background the app** during Checking, and during Restoring. Expected: it carries on or resumes, the screen did not lock during the work (keep-awake).
20. **Airplane mode** on and off during export and restore. Expected: no change in behaviour, and no network request from this feature (confirm in a proxy).
21. **Low storage.** Export and restore with the disk nearly full. Expected: a clear write error, restore writes nothing.
22. **Deep link while logged out or on a fresh install:** open `sourdoughassistant://import` (or the app's scheme). Expected: "Nothing to import" with Close only, never a file read.
23. **Largest font size** (iOS Accessibility XL, Android 200 percent), dark mode, landscape, iPad, small phone: backup screen, import preview, confirm, error screens. Expected: nothing clipped, counts become one per line at 1.5 or more.
24. **VoiceOver and TalkBack** on the backup screen, preview, confirm and error screens. Expected: the reading order matches the design spec, count rows read as "Recipes, 3", the Replace button is announced as destructive, the busy state is announced.
25. **Backup exclusion.** The safety copy at `<documents>/backups/` must not go to iCloud or Android Auto Backup (IO-02, AN-02).

### 5.5 Run header (fill in)

| Field | Value |
| --- | --- |
| Build (git commit) | |
| Date and tester | |
| iPhone model and iOS version | |
| iPad | |
| Android model and API level | BLOCKED-ANDROID |
| Low-end Android | BLOCKED-ANDROID |

## 6. Recommendation for the RN-09 portion

**GO for the automated half, NO-GO for release until section 5 has run.** All 29 automatable criteria pass, no blocker or major bug is open, and the two open bugs are minor and cosmetic. The device half (share sheet, picker, Files, large file, cross-platform restore, T-REB-5 on a phone) is unrun, and the release bar needs "a backup restored across phones". Send QA06-01 to react-native-engineer and re-run `hostile.test.ts` afterwards.

## 7. Commands

```
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 24 >/dev/null
cd /Users/christeater/Development/sourdoughAssistant/apps/mobile
npx jest --maxWorkers=3                         # full app suite
npx jest --maxWorkers=3 src/features/backup     # backup only
npx tsc --noEmit
cd ../../packages/core && npm test              # Vitest
```
