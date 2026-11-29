# M6 run sheet: onboarding, settings, diagnostics sharing and the a11y fixes (RN-10)

Task QA-06, RN-10 portion. Date of the automated run: 2026-11-28. Branch `main`, uncommitted working tree. No production code was changed.

Scope: `apps/mobile/src/features/{onboarding,settings,diagnostics}/**`, `apps/mobile/app/onboarding/**`, `apps/mobile/app/(tabs)/settings/**`, `app/index.tsx`, `src/lib/flags.ts`, plus `Sheet` drag-to-dismiss and `useAnnounce` from the a11y fixes. Backup and import were covered in `docs/test-runs/m6-backup.md`.

**Nothing was run on a Simulator or a phone.** No tool here can drive the system share sheet, the Android time dialog, VoiceOver, TalkBack, notification delivery or a Hermes build. The device half of every case in section 5 is NOT RUN.

## 1. Automated results

Environment: Node 24 via nvm, Jest with `--maxWorkers=3`.

| Check | Result |
| --- | --- |
| `apps/mobile` Jest, both projects | **98 suites, 1,325 tests, all pass** (before QA-06: 92 suites, 1,155) |
| Project `app` (jest-expo + RNTL) | 886 tests (716 reported by RN-10, plus 170 new) |
| Project `db` (Node) | 439 tests, unchanged |
| `packages/core` Vitest | 27 files, 616 tests, all pass, not touched |
| `tsc --noEmit` in `apps/mobile` | clean |
| ESLint and Prettier on the three `__tests__` folders | clean |
| Production code changed | none |

Nine of the new tests are `it.failing`: they assert the correct behaviour for four open bugs and stay green while the bug exists. Each turns red the day its bug is fixed, which is the cue to change it to a plain `it`. I confirmed each one fails for the stated reason by running it as a plain `it` once.

### New test files (170 tests)

| File | Tests | What it adds |
| --- | --- | --- |
| `src/features/settings/__tests__/settingsBoundaries.test.tsx` | 96 | Markup parsing table (accepted and refused values, locale separators, field-text round trip in 12 locales), pricing field behaviour (blur untouched, draft discarded on leave, emoji and RTL), rounding steps for 2, 0 and 3 decimal currencies against the database CHECK, quiet-hours window arithmetic at 0 and 1439, oven and gap limits and single-write batching, database CHECK ranges for every setting |
| `src/features/settings/__tests__/settingsEffects.test.tsx` | 18 | With the real notification service over a fake OS queue and a real bake: seven settings changes leave reminders, `reconcile` calls and the saved bake untouched; heads-up lead stays at the bake's value; the test reminder (`satest:` id, 10 s, replaced not stacked, survives both reconcile modes, disabled when off, revoked mid-screen, OS failure, double tap); every setting survives a restart; queue order; failed write |
| `src/features/settings/__tests__/settingsToNewBake.test.tsx` | 5 | Plan screen with real wiring: a new bake takes heads-up, oven capacity and gap from Settings and its reminders use that lead; heads-up Off plans no heads-up reminders; quiet-hours changes move the warning, never the reminders; an earlier bake does not change |
| `src/features/settings/__tests__/settingsToLive.test.tsx` | 3 | Live screen: the quiet-hours tag follows the saved window (on, moved, off); Keep screen on in Settings decides whether the live view holds the screen |
| `src/features/onboarding/__tests__/onboardingFlow.test.tsx` | 31 | Three steps on one database with a full-row diff after each (DS-04 1.2); Skip is exactly one write; invalid window; no loop after skip, finish and restart; killed after step 1; double taps; routes, flag and layout error boundaries |
| `src/features/diagnostics/__tests__/diagnosticsShare.test.tsx` | 17 | Cancelled, failed and double-tapped share; file lifetime on iOS and Android; hostile log entries and a rejected import with a named file; every line of a noisy log; the settings list; read once per opening; the device line |

Existing RN-10 tests that already covered the rest: `onboarding.test.tsx` (16), `settingsScreens.test.tsx` (51), `androidAndRoutes.test.tsx` (29), `diagnostics.test.tsx` (14), `Sheet.test.tsx` (3).

## 2. Acceptance criteria and results

Criteria come from the RN-10 row and section 9 of `docs/plan.md`, DS-04 sections 0 to 8, 10, 13 to 16, and `docs/open-questions.md`. Case IDs are in `docs/test-plan.md` section 6.9.

| # | Criterion | Cases | Result |
| --- | --- | --- | --- |
| 1 | Onboarding is three steps, no notifications step, skippable | T-ONB-1 | PASS |
| 2 | Each step writes what DS-04 1.2 says, no more | T-ONB-2, T-ONB-3, T-ONB-6 | PASS |
| 3 | Root redirect: onboarding until completed, no loop after restore, skip, finish, restart | T-ONB-4 | PASS |
| 4 | Restore from onboarding | T-ONB-5 | PARTIAL (picker on device) |
| 5 | Double tap on a step acts once | T-ONB-7 | **FAIL** QA06-RN10-02 |
| 6 | Android back behaviour around onboarding | T-ONB-8 | NOT RUN (risk R1) |
| 7 | Settings rows, values and spoken labels | T-SET-1, T-SET-2 | PASS |
| 8 | Quiet hours: validation, boundaries, scope | T-SET-3, T-SET-9 | PASS (native pickers NOT RUN) |
| 9 | Oven: bounds, debounce, scope | T-SET-4, T-SET-10 | PASS |
| 10 | Markup and rounding: validation and boundaries | T-SET-5, T-SET-6 | PASS |
| 11 | Markup text readable in every locale | T-SET-5b | **FAIL** QA06-RN10-01 |
| 12 | Settings save as you change them, revert on failure, persist | T-SET-7, T-SET-8 | PASS |
| 13 | Changes reschedule nothing and apply to new bakes only (DS-04 5.2, 15.1 decision 15) | T-SET-9, T-SET-10 | PASS |
| 14 | Reminders screen and the test reminder in the `satest:` namespace | T-SET-11, T-SET-12 | PARTIAL (delivery on device) |
| 15 | Android delivery section, battery row | T-SET-13 | BLOCKED-ANDROID (native module absent) |
| 16 | About: version, privacy text, no invented link | T-SET-14 | PASS (policy URL TBD, see section 4) |
| 17 | `flags.costSettings` is on and its route exists | T-SET-15 | PASS |
| 18 | DIAG-SHARE contents: no prices, names, notes or paths | T-DIAG-1 to 3 | PASS |
| 19 | Cancelled, failed and repeated share | T-DIAG-4 | PASS |
| 20 | Diagnostics file readable by the chosen app on Android | T-DIAG-5 | **FAIL** QA06-RN10-03 (unverified on a phone) |
| 21 | Offered from About, export errors and route error screens | T-DIAG-6 | PASS |
| 22 | A11y fixes: labels and state, sheet drag, announce | T-A11Y-1, T-A11Y-2 | PARTIAL |
| 23 | Sheet can be closed with a screen reader | T-A11Y-3 | NOT RUN (risk R2) |
| 24 | 200% text, icon and splash, Hermes text | T-A11Y-4, T-A11Y-5, T-HER-1 | NOT RUN |

Totals of the 24 criteria: 14 PASS, 3 PARTIAL (the device half is open), 1 BLOCKED-ANDROID, 3 FAIL, 3 NOT RUN.

## 3. Bugs, ranked

No blockers. IDs continue the `QA06-` series from `docs/test-runs/m6-backup.md`.

### QA06-RN10-03 · major · Android diagnostics file may be deleted before the chosen app reads it

- **Platform:** Android 12 and later. iOS is unaffected. Not reproduced on a phone: found by reading `expo-sharing` and the app.
- **Steps:** About, Share diagnostics, Share, pick Gmail or Drive.
- **Expected:** the attachment arrives. The backup exporter keeps its file on Android for this reason.
- **Actual (predicted):** `shareDiagnosticsFile` removes the file in `finally` as soon as `env.files.share` resolves. On Android `Sharing.shareAsync` resolves when the chooser closes (`OnActivityResult` in `expo-sharing/android/.../SharingModule.kt`), which is when the user picks an app, not when that app has read the content URI. A slow reader finds no file.
- **Evidence:** `src/features/diagnostics/share.ts` (`finally` removes unconditionally) against `src/features/backup/export.ts` `shareFile` (`if (env.app.platform === 'ios' || !shared) remove`). Test: `diagnosticsShare.test.tsx` "Android keeps the file after the chooser closes" (`it.failing`; plain `it` fails with expected 1 file, received 0).
- **Fix idea:** write to the same `exports/` folder as backups and clear it before the next share, or skip the delete on Android.
- **Owner:** react-native-engineer. android-engineer to confirm on a phone with Gmail and Drive.

### QA06-RN10-01 · minor · Markup field unreadable on phones whose region uses non-Latin digits

- **Platform:** iOS and Android with an Arabic, Persian, Bengali or Nepali region (for example ar-SA, ar-EG, fa-IR, bn-BD, ne-NP). Latin-digit locales (en, de, fr, es, hi-IN, ar-AE) are fine.
- **Steps:** set the region, open Settings, Pricing.
- **Expected:** the saved markup is shown and can be left or edited without an error.
- **Actual (predicted from the helpers, not seen on a phone):** the field shows the value in local digits ("٢٠٠"). On blur, `commit()` parses that text with an ASCII-only pattern and shows "Enter a number like 200." with a warning buzz. The saved value is never touched, but the screen looks broken and typing Latin digits is the only way to get a valid value.
- **Evidence:** `src/lib/number.ts`: `formatNumberInput` formats with the locale's digits, `parseNumberInput` accepts only `^-?\d*\.?\d*$`. Node ICU prints `٢٠٠` (ar-EG, ar-SA), `۲۰۰` (fa-IR), `২০০` (bn-BD), `२००` (ne-NP). Tests: five `it.failing` cases in `settingsBoundaries.test.tsx`.
- **Fix idea:** normalise non-ASCII digits to ASCII in `parseNumberInput`. The helper is shared, so check the other numeric fields (recipe editor, pantry) for the same fault; I did not.
- **Owner:** react-native-engineer.

### QA06-RN10-02 · minor · Double tap on Continue or Finish setup runs the step twice

- **Platform:** both, reproduced in Jest with a 150 ms write.
- **Steps:** on step 1 tap Continue twice quickly. Same on step 3 with Finish setup.
- **Expected:** one write, one navigation.
- **Actual:** two writes and two `router.push('/onboarding/quiet-hours')` calls (two `router.replace` on Finish). On a device the first likely leaves step 2 on the stack twice, so Back goes to a second copy of step 2. Not seen on a phone.
- **Evidence:** `src/features/onboarding/useOnboardingActions.ts` has no in-flight guard. `OnboardingFrame` already has `continueBusy`, but `WelcomeScreen`, `QuietScreen` and `OnboardOvenScreen` never pass it. Tests: two `it.failing` in `onboardingFlow.test.tsx` ("double tap").
- **Owner:** react-native-engineer.

### QA06-RN10-04 · cosmetic · "Suggested from your phone's region." appears for values the user confirmed

- **Platform:** both.
- **Steps:** on step 1 pick a unit that differs from the phone's region, tap Continue, force-quit, reopen (onboarding is incomplete, so it resumes at step 1).
- **Expected:** the note is hidden, because the values are not the suggestion any more (DS-04 2.1 item 8: only "while both values are still the locale suggestion").
- **Actual:** the note shows again. It hides only when the user taps a control in the same session (`touched`).
- **Evidence:** `WelcomeScreen.tsx` (`touched` state only). Test: `onboardingFlow.test.tsx` "does not call a unit the user already confirmed a suggestion" (`it.failing`).
- **Owner:** react-native-engineer.

### QA06-RN10-05 · cosmetic · Test reminder text differs from the spec

- **Expected (DS-04 8.3 `rem.test.notifBody`):** "This is how step reminders look."
- **Actual:** "Your reminders are working." (`src/lib/i18n-notifications.ts` `notif.test.body`). The title "Test reminder" matches.
- **Evidence:** asserted as-is in `settingsEffects.test.tsx`, with a comment. No `it.failing`: it is a copy choice. The designer should say which wins.
- **Owner:** ux-ui-designer to decide, then react-native-engineer.

## 4. Risks and release items that are not bugs (yet)

| # | Item | Why it matters | Where it is checked |
| --- | --- | --- | --- |
| R1 | `app/_layout.tsx` sets `unstable_settings = { anchor: '(tabs)' }` while the root route `/` redirects to `/onboarding`. If expo-router puts `(tabs)` under onboarding, Android Back on step 1 lands on Bakes with onboarding unfinished (DS-04 1.4 says it exits the app), and onboarding then shows again on the next launch. Also check that Back after Finish does not return to onboarding | Cannot be seen in Jest | Manual list item 2 |
| R2 | `Sheet` sets `accessibilityViewIsModal` and has no `onAccessibilityEscape`; its Close scrim is a sibling, so VoiceOver may not reach it. A VoiceOver user could be left with no way to close DIAG-SHARE, the export sheet or the iOS time sheet except by acting on them (A-05, A-07) | Possible S2 | Manual list item 4 |
| R3 | Privacy policy URL is `null` (`src/lib/links.ts`). About tells the user the policy is not published. App Store and Play both require it | Blocks store submission (RE-03, A8). Not a defect in RN-10 | Chris, before RE-03 |
| R4 | `setBatteryOptimizationModule` has no native implementation, so the Android battery row shows no value and the brand tips were written without AN-01 findings | Reminders on Samsung, Xiaomi and similar phones | AN-01, manual list item 6 |
| R5 | `useReminderStatus` is mounted by the Settings root and again by the Reminders screen (the root stays mounted underneath). After a grant both run `reconcile({ mode: 'rebuild' })`. A diff or rebuild reconcile is idempotent (`service.test.ts`), so this should be wasted work, not a fault | Check logs once on a device | Manual list item 5 |
| R6 | Android M3 time dialog may ignore `minuteInterval: 5` and the callback is `onValueChange` (datetimepicker 9.x). Any minute 0 to 1439 is valid, so the stored value is safe | Confirm the dialog confirms and cancels correctly | Manual list item 9 |

### Hermes API flags (RN-10 code and its shared helpers)

Lint already blocks `Intl.PluralRules`, `ListFormat` and `DisplayNames`. I searched `src/`, `app/` and `packages/core/src` for others and found no use of `formatToParts` outside the guarded helper in core, `Intl.RelativeTimeFormat`, `Segmenter`, `structuredClone`, `replaceAll`, `toSorted`, `findLast`, `Object.groupBy`, `matchAll`, `TextEncoder` or `URL`. These need a device check:

- `Intl.DateTimeFormat(locale, { hour, minute, hourCycle, timeZone: 'UTC' })` in `src/lib/timeOfDay.ts`: the quiet-hours text everywhere. Check the `hourCycle` and `timeZone` options, 12 and 24 hour, and "12:00 AM" at midnight.
- `Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })` in `src/features/settings/format.ts`: the markup summary ("200%", "150.5%", "10,000%").
- `Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits })` in `src/lib/number.ts`: the markup field text. See QA06-RN10-01 for non-Latin digits.
- `String.prototype.toLocaleLowerCase(locale)` in `format.ts` and `SettingsScreen.tsx` (spoken labels).
- `/\p{L}/u` in `src/features/recipes/format.ts:124` (spoken ingredient text, outside RN-10). If Hermes does not parse it, the module fails at load, which would stop the app starting. RN-09 listed this for QA-06 already.
- `localeCompare(b, locale, { sensitivity })` in the pantry and schedule lists.

## 5. Manual simulator and device checklist

Run on the matrix in `docs/test-plan.md` section 5.2: an iPhone on iOS 18, an Android 12 phone, the latest of each, one low-end Android, one tablet. Record the result next to each line. Use a development build (not Expo Go), because the share sheet, the notification channel and the icon are native.

1. **Cold start and the redirect.** Fresh install: onboarding shows. Finish setup: Bakes shows. Force-quit and reopen: Bakes, not onboarding. Fresh install again, Continue on step 1, force-quit: step 1 returns with your units selected. Skip on step 1 and on step 2: Bakes, and units confirmed on step 1 are kept.
2. **Back behaviour (R1).** Android: hardware or gesture Back on step 1 exits the app, not Bakes. On step 2 it goes to step 1. After Finish setup, Back on Bakes exits the app. iOS: swipe-back is off on step 1 and works on steps 2 and 3, and after Finish there is no way back to onboarding.
3. **200% and largest text.** iOS Larger Text at AX3 and AX5, Android Font size 200% with Display size at maximum. On each of the three onboarding steps, Settings, Units, Quiet hours, Oven, Pricing, Reminders, About and the diagnostics sheet: nothing clipped or overlapping, Continue and Skip stack and stay pinned (S-03), rows stack their values under the title, the sheet scrolls with Share pinned, no crash.
4. **VoiceOver and TalkBack** (DS-04 section 16, S-01 to S-08 and S-16, A-01 to A-08). Specifically:
   - Step label and title read as one heading: "Step 2 of 3. Set your quiet hours."
   - Segments read "Metric, grams and milliliters" and "Celsius".
   - Each Settings row is one stop and reads its value, for example "Reminders, off".
   - Keep screen on reads "Keep screen on during bakes, switch, on".
   - Time fields read "From, 10 PM".
   - Steppers adjust with swipe up and down (VoiceOver) or volume keys (TalkBack) and read the new value.
   - The markup error is announced and the example card is read once after typing stops.
   - The preview block in diagnostics can be read by swiping into it.
   - **R2:** open the diagnostics sheet and the iOS time sheet, then close them with the two-finger scrub (VoiceOver) and with Back (TalkBack). Note whether a Close control is reachable. Focus must land on the sheet title and return to the opener.
5. **Reminders screen and the test reminder.** Cycle the permission through undetermined, granted, denied in system Settings while the app is running: the card title changes and is announced, "Reminders on." appears, and the OS queue is rebuilt. Tap Send a test reminder with the phone locked: it arrives about 10 s later on the lock screen, with the Time Sensitive level on iOS and on the `bake-steps-v1` channel on Android. Repeat with the app in the foreground (the handler shows a banner). Tap twice: one notification. Check the log for the doubled rebuild (R5).
6. **Android delivery (R4).** Alarms and reminders row opens the system screen and shows Allowed or Not allowed after returning. Battery optimization row and the brand tips on a Samsung and a Xiaomi or OnePlus phone: the text matches the menus on the phone.
7. **Hermes text formatting.** In a release or a Hermes dev build on iOS and on Android, with the phone in 12 hour and 24 hour modes and in en-US, en-GB, de-DE and (for QA06-RN10-01) ar-SA: the quiet-hours row ("10:00 PM–6:00 AM"), the window summary ("8 h, overnight"), midnight ("12:00 AM"), the markup summary ("200%", "150.5%"), the oven and gap lines, the heads-up labels, and the markup field text. Open a recipe with spoken ingredient text to confirm the app starts (the `\p{L}` regex).
8. **Icon and splash, light and dark.** iOS: home-screen icon in light, dark and tinted. Android: adaptive icon with round, squircle and square masks, and the themed (monochrome) icon on Android 13 and later. Splash on a cold start in light and dark, including the Android 12 circular mask. Notification small icon in the status bar and tinted. Confirm the home-screen name reads "Sourdough". After `expo prebuild --clean` the build must succeed with the new asset files.
9. **Android time picker.** Quiet hours From and To, and in onboarding step 2: the M3 dialog opens on the saved time, OK writes it, Cancel and tapping outside write nothing, the 12 or 24 hour style follows the phone, and the summary updates and is announced. Try picking a minute that is not a multiple of 5 and note what the dialog allows. On iOS: the sheet with wheels opens at the saved time, Done writes it, dragging the sheet down or tapping the scrim discards the draft.
10. **Sheet drag.** On both phones, drag the grabber and the title of the diagnostics sheet, the export sheet and the iOS time sheet: a long or fast drag down closes, a short slow drag springs back, the content still scrolls, dragging the content does not close it, and with Reduce Motion on the sheet does not follow the finger. Check that the sheet with unsaved input still asks before closing.
11. **Diagnostics share on a phone.** iOS: Share to Files and Mail, cancel the sheet, share again. Android: attach to Gmail and to Drive and confirm the attachment is present and readable (QA06-RN10-03), cancel the chooser, share twice quickly. Open the shared file and read it once: it holds app, phone, the ten settings lines and events, and no recipe or ingredient name, note, price, markup, currency, file name or path.
12. **Privacy and network.** With a proxy over a session through onboarding, every Settings screen and Share diagnostics: no network request is made by the app (the About page says so).

## 6. Run it yourself

```
cd apps/mobile
npx jest --maxWorkers=3                                   # both projects: 98 suites, 1,325 tests
npx jest --maxWorkers=3 settingsBoundaries settingsEffects settingsToNewBake settingsToLive onboardingFlow diagnosticsShare
npx tsc --noEmit
cd ../.. && npx eslint apps/mobile/src/features/settings/__tests__ apps/mobile/src/features/onboarding/__tests__ apps/mobile/src/features/diagnostics/__tests__
cd packages/core && npx vitest run                        # 27 files, 616 tests
```

## 7. Recommendation

- **Automated half of RN-10: pass, with 4 open bugs.** Fix QA06-RN10-03 and QA06-RN10-02 in the next fix loop, then re-run `diagnosticsShare` and `onboardingFlow`; the `it.failing` tests turn red when they are fixed, and must then become plain `it`.
- **Go for DR-03 and SEC-02** on the current build. Nothing found blocks them.
- **No-go for release** until the manual checklist in section 5 has been run on both phones, the privacy policy URL exists (R3), and R1 and R2 are settled on a device.
