# SEC-RN10 security review: RN-10 onboarding, settings, DIAG-SHARE and assets

2026-11-28 · security-reviewer (read-only; saved by the orchestrator) · builds on `threat-model.md`, `review-m3.md`, `review-m4-m5.md` and `review-rn09.md`

**Verdict: ship.** Critical 0 · High 0 · Medium 0 · Low 2 · Info 4.

- **DIAG-SHARE uses an allowlist.** Every token is checked against a regex. Money settings never reach the file. The iOS model is reported only as `phone` or `pad`.
- **Nothing is shared unless the user taps Share.**
- **The only `Linking.openURL` call takes a constant, and that constant is `null`.** About shows a "not published yet" alert (A8, Q9).
- **Settings values are bounded three times:** in the UI, the parser and SQLite `CHECK`.
- **`+native-intent` rejects `/onboarding` and `/settings/*`.**

## Findings

### SEC-RN10-01 · Low (Android) · The diagnostics file is deleted as soon as `shareAsync` resolves
- **Where:** `src/features/diagnostics/share.ts:16-31`
- **Issue:** the fix for SEC-RN09-04 was applied to exports but not here.
- **Scenario:** Gmail or Drive receives a file that no longer exists.
- **Fix:**
  - Reuse the export pattern: write to `cache/diagnostics/` and clear it at the start of the next share.
  - Delete immediately only on iOS, or when the share fails.
  - Add a Jest test for each platform.
  - Add a QA-06 device check.
- **Owner:** RN-10, QA-06

### SEC-RN10-02 · Low · Timestamps have millisecond precision
- **Where:** `src/features/diagnostics/build.ts:37` (entries) and `:72` (`Made:`)
- **Scenario:** 500 precise timestamps reveal a usage timeline (L6). The copy does disclose the times.
- **Fix:** truncate to whole seconds. Optionally show entries as offsets from `Made`.
- **Owner:** RN-10

### SEC-RN10-03 · Info · The error boundary logs on every render
- **Where:** `src/ui/components/RouteErrorBoundary.tsx:10-13`
- **Scenario:** opening or closing the diagnostics sheet adds more `route.error_boundary` entries for the same crash.
- **Fix:** log once, in a `useEffect([error])`.
- **Owner:** RN-10

### SEC-RN10-04 · Info · A `/bake/<uuid>` link can skip onboarding for one session
- **Where:** `app/index.tsx:7-10`, `app/_layout.tsx:15` and `src/lib/deepLinks.ts:35-48`
- **Scenario:** on a fresh install, a crafted link opens the not-found view with the tabs behind it. Nothing is written, and onboarding shows on the next launch.
- **Fix:** accept the behavior. Add `deepLinks.test.ts` cases asserting that `/onboarding`, `/onboarding/oven`, `/settings/about`, `/(tabs)/settings/cost` and `/settings/reminders?test=1` all go to `/`.
- **Owner:** RN-10

### SEC-RN10-05 · Info · Two quick taps can schedule two test reminders
- **Where:** `RemindersScreen.tsx:150-157` (the guard uses state) and `notifications/service.ts:244-266`
- **Scenario:** two `satest:` reminders get scheduled, making 62 of the 64 allowed. Bake reminders aren't affected.
- **Fix:** use a `useRef` guard, or keep a module-level promise for the call in flight.
- **Owner:** RN-10

### SEC-RN10-06 · Info · `diagnostics.log` (ADR 0015 §2) isn't implemented
- **Scenario:** after a crash and relaunch, DIAG-SHARE has no events. The L2a exclusion currently has no file to exclude.
- **Fix:** either implement the flush (200 entries, added to AN-02's exclusions) or amend ADR 0015 §2.
- **Owner:** AR-01 / RN-10

## Status of earlier items

- **Still open:**
  - **SEC-M3-05:** there is no `babel.config.js` and no remove-console plugin. RN-10 adds no `console.*` calls.
  - **SEC-M3-06:** 20 moderate, 0 high. RN-10 adds no dependencies. Never run `npm audit fix --force`.
  - **SEC-M45-07:** ADR 0011 §4 still has no note.
- **Closed:**
  - **SEC-M45-08:** an index into `LIVE_ERROR_CODES`, plus `live.undoExpired`.
  - **SEC-RN09-03:** storage permissions are blocked.
  - **SEC-RN09-04:** fixed for exports (diagnostics is -01).
  - **SEC-RN09-07:** the unit-test part is done.
  - **SEC-RN09-09:** the comment is in place.
- **Partly closed:**
  - **SEC-RN09-05:**
    - The 30-day expiry runs only from the Backup screen and the undo lookup. Fix: also run it at cold start.
    - The AN-02, IO-02 and RE-03 parts are still open.
  - **SEC-RN09-07:** the device run is still pending.

## Verified OK

- **DIAG-SHARE content:**
  - App: version and build.
  - Device: OS, OS version and model. iOS reports the interface idiom, never `UIDevice.name`. Android reports `Build.MODEL`.
  - Each event carries only a time, a level, a token, the error name or code, and numeric or boolean fields.
  - Forbidden keys are checked twice.
  - It contains no markup, rounding, currency, install ID, locale or time zone.
  - The preview is exactly what gets shared, and the file name holds only the date and time.
- **Share only on tap:** the only path out is the Share button. The app has no upload path.
- **Logging:** every new event name is a static literal.
- **Links and intents:**
  - The privacy URL is a `null` constant.
  - `IGNORE_BATTERY_OPTIMIZATION_SETTINGS` is a fixed intent that needs no permission. It is not the restricted `REQUEST_IGNORE_…`.
- **Settings bounds:**
  - Markup is 0–10,000% with at most one decimal, and is stored in basis points.
  - Rounding is chosen from a fixed list.
  - The oven setting is 1–12, and the reheat gap is 0–120 in steps of 5.
  - Heads-up is chosen from a fixed list.
  - Quiet hours are 0–1439, and From and To are never equal.
  - NaN and Infinity cannot reach the core math.
- **Onboarding redirect:**
  - It can't loop.
  - Restore sets `onboardingCompletedAt`.
  - No new route reads search params.
- **Test reminder:**
  - It uses the id `satest:<epochMs>` and cancels any earlier test reminder first.
  - Reconcile never touches it.
  - It opens `/`, and only the button can trigger it, only with permission granted.
- **Privacy and network:**
  - No new dependencies, and no fetch, XHR or WebSocket.
  - The PNGs carry no metadata, and `icon.png` has no alpha channel.
  - The SVGs have no external references.
  - INTERNET is blocked in release builds.
  - "Data Not Collected" holds.
