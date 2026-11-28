# SEC-RN09 security review: RN-09 backup, restore and recipe import/export

2026-11-28 · security-reviewer (read-only; saved by the orchestrator) · builds on `threat-model.md`, `review-m3.md` and `review-m4-m5.md`

**Verdict: ship with fixes.** Critical 0 · High 0 · Medium 1 · Low 4 · Info 5.

The design is sound:
- The file size is checked before the file is read.
- Every schema is strict.
- A restore either completes fully or writes nothing.
- The import route takes no params.
- Logs contain no file content.
- Prices are off by default in recipe export.

Two fixes are needed before testers get the build: SEC-RN09-01 (a crafted file of about 600 KB runs the app out of memory) and SEC-RN09-02 (the app can create data that its own backup rejects).

**Decision on SEC-M45-09.** Restored bakes keep their `scheduled` or `active` status, with caps in place of the earlier advice to import every bake as `completed`. The reviewer accepts this, on the condition that the same open-bake cap is enforced when a bake is scheduled (SEC-RN09-02). Why it holds:
- **The rest of the design needs reminders to survive a restore.** ADR 0012 step 9, test case T-REB-5 and the confirm copy all rely on it.
- **The caps bound the background work.** They are 10 open bakes, 1,000 steps per bake, 12 items per bake and 100 steps per recipe. That keeps sweep and reconcile at about 10k rows.
- **The user sees the counts first.** The preview shows how many open bakes and reminders the file holds before they confirm.

## Findings

### SEC-RN09-01 · Medium · Invalid rows make Zod build millions of error objects
- **Where:**
  - `backup/import.ts:129-135`: the row caps check only array lengths, then `backupFileSchema.safeParse` runs on the whole file.
  - `schema.ts:484-494` and `:608-613`: the error mapping collects every issue.
- **Issue:** Zod 4 has no option to stop at the first error. Each `{}` row creates one issue per missing required key.
- **Measured** with zod 4.6.7:
  - 20k `{}` rows (60 KB) produce 580k issues and use about 420 MB of memory.
  - 200k rows (600 KB) produce 5.8M issues, use about 2.7 GB and take 9 s.
- **Scenario:** a file under 1 MB crashes the app with out-of-memory on every restore attempt. Nothing is written.
- **Fix:**
  - Validate each table and each row with its own schema before the full parse, and stop after 3 failing rows or 50 issues.
  - Or run a quick first pass that checks each row is a plain object with exactly the schema's keys, and stops at the first mismatch.
  - Add a test: 200k `{}` rows in `bakeSteps` is rejected in under 2 s with at most 50 issues.
- **Owner:** RN-09

### SEC-RN09-02 · Low · The app can create data its own validator rejects
- **Where:**
  - The caps: `integrity.ts:157-161` and `limits.ts:31-40`.
  - The safety copy is validated in `restore.ts:127-130`, and export calls the same check in `export.ts:68`.
  - Text import has no row-count caps: `text.ts:308-316`, `import.ts:203-211` and `recipeFile.ts:251-270`.
  - `schedule/store.ts` enforces only `MAX_RECIPES_PER_BAKE`.
- **Issue:**
  - (a) Nothing stops the user from scheduling an 11th open bake.
  - (b) A text recipe card can hold about 500 steps or ingredients, more than JSON import allows (100 steps, 200 ingredients).
  - (c) Text-import notes are capped at 10,000 code points, but the schema counts 10,000 UTF-16 units, so emoji-heavy notes can pass import and then fail export.
- **Scenario:** a user has 11 open bakes. "Export backup" fails with `invalid`. Restore also fails, because the safety copy can't be written.
- **Fix:**
  - Enforce `PARENT_CAPS.openBakes` when a bake is created, with copy that explains the limit, or raise the cap (for example to 25).
  - Apply the steps-per-recipe and ingredients-per-recipe caps in `checkParsedRecipe`.
  - Count text-import notes the same way the schema does.
  - Add a test that the largest data the app can create round-trips through export and import.
- **Owner:** RN-09 for import; the schedule owner for the open-bake cap.

### SEC-RN09-03 · Low (Android) · expo-file-system adds storage permissions and INTERNET
- **Where:**
  - expo-file-system's Android manifest declares INTERNET and READ/WRITE_EXTERNAL_STORAGE (maxSdk 32).
  - `app.config.ts:32-39` blocks only INTERNET and c2dm.
- **Scenario:** on API 31–32 devices, the app gets storage permissions it never uses, and the store listing shows them.
- **Fix:**
  - Add both storage permissions to `blockedPermissions` for every profile.
  - At AN-01, confirm INTERNET is removed in the merged manifest.
- **Owner:** RE-01 / AN-01

### SEC-RN09-04 · Low (Android) · The export file is deleted as soon as `shareAsync` resolves
- **Where:** `export.ts:83-94`
- **Scenario:** on Android, `shareAsync` can resolve before Drive or Gmail has read the file. The receiving app gets a missing file, but `lastBackupExportedAt` is still set, so the user believes the backup worked.
- **Fix:**
  - On Android, delete old `sourdough-backup-*` and `*.sourdough-recipe.*` cache files when the next export starts, or at app start.
  - Keep deleting right after sharing on iOS.
  - QA-06 shares to Drive and Gmail on a device.
- **Owner:** RN-09, QA-06

### SEC-RN09-05 · Low · The pre-restore safety copy is kept forever and is included in OS backups
- **Where:**
  - `restore.ts:110` and `:127-143` write `<documents>/backups/pre-restore-<digits>.json`.
  - `limits.ts:67` defines `SAFETY_FILE`, which nothing uses.
- **Scenario:** recipes the user deleted are still in the safety copy, both on the device and in iCloud or Auto Backup.
- **Fix:**
  - Expire the copy, for example after 30 days, or add a "Remove the saved copy" row under Undo.
  - AN-02 excludes `backups/`, and IO-02 decides on `isExcludedFromBackup`.
  - RE-03's privacy policy mentions the copy.
  - Delete `SAFETY_FILE`.
- **Owner:** RN-09, AN-02, IO-02, RE-03

### SEC-RN09-06 · Info · `stepKey` and `sourceStepId` accept any text, and `stepKey` ends up in notification ids
- **Where:** `schema.ts:444-445` and `notifications/planner.ts:37`
- **Scenario:** crafted keys can collide within one bake, so one reminder replaces another. Different bakes are still kept apart by the UUID prefix.
- **Fix:** restrict both fields to `^[A-Za-z0-9:_-]{1,200}$`.
- **Owner:** RN-09

### SEC-RN09-07 · Info · Gaps in the fuzz tests
- **Issue:**
  - No test feeds deeply nested JSON (ADR 0012 step 2, threat model M3).
  - No test feeds a file with many invalid rows (see -01).
  - How Hermes's `JSON.parse` handles deep nesting hasn't been checked on a device.
- **Fix:** add both tests. QA-06 runs a file nested 1e6 levels deep on a device.
- **Owner:** RN-09, QA-06

### SEC-RN09-08 · Info · The sanitizer is a blocklist, but the ADR calls for an allowlist
- **Where:** `src/lib/sanitize.ts:6-13`
- **Issue:** it still misses:
  - Unicode tag characters (U+E0000–E007F)
  - U+00AD
  - U+FFF9–FFFB
  - private-use characters
  - lone surrogates
- **Fix:** switch to the allowlist `[^\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]` with the `u` flag, or add these ranges to the blocklist.
- **Owner:** react-native-engineer

### SEC-RN09-09 · Info · expo-sharing's listener for files shared into the app is linked but does nothing
- **Where:** `SharingReactActivityLifecycleListener.kt` (Android)
- **Issue:** the listener is in the build, but it is inert:
  - no `share_into_scheme` is set
  - no intent-filter is declared
  - the app never calls `getSharedPayloads`
- **Fix:** add a comment in `app.config.ts` that enabling the plugin or `useIncomingShare` requires a security review against M2.
- **Owner:** RE-01

### SEC-RN09-10 · Info · Import allows larger ingredient amounts than the editor
- **Where:** `schema.ts:292` and `:274`, compared with `ingredientForm.ts:93` and `scaling.ts:11`
- **Issue:** the import limits are safe, and the core finiteness guard still applies. But an imported recipe can fail validation when the user edits it.
- **Fix:** optional: use the editor's bounds in the import schema.
- **Owner:** RN-09

## Status of earlier items

- **Closed:**
  - **SEC-01 M2:** the import route takes no params; the file arrives through the in-memory `useImportSession`.
  - **SEC-01 M3:** the size is checked before the file is read. SEC-RN09-01 is still open.
  - **SEC-01 M4:** the schemas are strict, ids are unique, references are checked, anchors don't chain, and the exporter runs its own output through the importer's validator.
  - **SEC-M45-05:** fixed.
  - **SEC-M45-09:** closed by the caps, subject to SEC-RN09-02.
  - **SEC-M3-03, JSON part:** backups leave out deleted rows, and a restore hard-deletes them. No raw-database share exists. If one is added, it must use `VACUUM INTO` and drop deleted rows.
- **Partly closed:** L4. See SEC-RN09-04 for Android. SEC-02 checks the merged manifest for the FileProviders.
- **Still open:**
  - **SEC-01 L2a/L2b:** owned by AN-02 and IO-02. These now also cover the safety copy.
  - **SEC-M3-05.**
  - **SEC-M3-06:** 20 moderate, 0 high. The new packages add none. Never run `npm audit fix --force`.

## Verified OK

- **Parsing:**
  - `JSON.parse` runs in a try block, and the result must be an object.
  - `__proto__` keys are rejected.
  - Error paths show only static codes, never file content.
- **Text grammar:**
  - Every regex is anchored or bounded, so parse time is linear, and a ReDoS test exists.
  - The size caps are checked before parsing.
- **Restore:**
  - The safety copy is written and validated before the transaction starts.
  - The restore runs in a single `BEGIN IMMEDIATE` transaction with deferred foreign keys, and rolls back on any error.
  - Recipe import gives every record a new UUID.
  - The data that was previewed is the data that gets restored.
- **Undo:**
  - The safety copy's path is built from digits only, so no path traversal.
  - The copy is fully re-validated, including its checksum.
- **Logging:**
  - Backup logs use static event names, with counts and sizes only.
  - `FORBIDDEN_KEY` blocks money values, names and paths.
- **Recipe export:**
  - Prices are off by default and reset each time the sheet opens.
  - The text card never includes prices.
  - An imported price is used only when its currency matches the device's.
- **Network and privacy:**
  - The new packages make no network calls.
  - No share targets or file associations are registered.
  - "Data Not Collected" still holds.
