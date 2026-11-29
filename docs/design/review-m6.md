# Design review: M6 screens and the accessibility pass (DR-03)

DR-03 · M6 · 2026-11-28 · ux-ui-designer
Spec: `screens-settings-onboarding.md` (DS-04), including the §16 audit checklist. Also `flows.md`, `components.md`, `tokens.md`, and `review-m3.md` / `review-m4-m5.md` for format and the open follow-ups. The RN-09 and RN-10 notes are in plan §9.
Code: `apps/mobile/src/features/{onboarding,settings,diagnostics,backup}/**`, `app/onboarding/**`, `app/(tabs)/settings/**`, `app/import.tsx`, `app/_layout.tsx`, `src/ui/components/{Sheet,SegmentedControl,TimeField,Icon,ListRow,Button,Banner,Stepper,Card,BottomActionBar}.tsx`, `src/ui/hooks/useAnnounce.ts`, `src/lib/i18n-{settings,backup}.ts`, `src/lib/i18n.ts`, `assets/*`, and the icon and splash entries in `app.config.ts`
Method: I reviewed the code against the spec and didn't run the app. Items marked **(verify)** depend on runtime behavior such as navigation state, modal presentation or VoiceOver timing, so QA should confirm them on the iPhone simulator before fixing. Android checks are still blocked (plan §9, "Android on hold"). Paths below are relative to `apps/mobile/`.

**Counts:** 0 blockers · 5 major · 17 minor · 8 nit (30 issues). All are owned by `react-native-engineer`. None needs native work. I've already made the spec corrections; they're listed at the end.

**What's already good:**
- **Onboarding.**
  - It has three steps, each skippable, with no notification ask.
  - Skip writes only `onboardingCompletedAt`, so values you've already confirmed are kept.
  - The step label and title are one heading, focus is set on arrival, and Skip has its hint.
  - The forms are the same components as Settings, in draft mode.
  - The glyph hides below 480 high and is decorative.
- **Settings.**
  - It saves on change and reverts on failure, because the store only changes after the write succeeds.
  - A failed write shows Retry and gives `haptic.warning`.
  - "Keep screen on" is one switch stop with the right label.
  - The Reminders row uses a tag plus words, never color alone, and shows no value while the permission state is unknown.
  - The heads-up and rounding lists are radiogroups with spoken labels.
- **Backup and import.**
  - The picker runs before the modal opens, and the file is handed over through `useImportSession` with no params.
  - The screen stays awake while busy, and the Android back button is consumed while restoring.
  - Counts come from validated data and the database, never from the file's own `counts`.
  - "Nothing on this phone has changed" uses an icon plus words in `success`.
  - The confirm is destructive with Cancel as the default.
  - Undo works both from the 8 s snackbar and from the persistent row.
  - Every error code in §11.4 has the spec copy.
- **Diagnostics.** The "Included" and "Never included" lists are accurate. The preview is exactly what gets shared, in monospace and selectable. Share is available from About, from export and restore errors, and from route error screens.
- **Earlier findings.** A spot check of the DR-02 majors in code found DR2-02 (no line cap on the hero), DR2-04 (`remindersOff` tag on cards), DR2-05 (`announceKey`), DR2-09 (banners in the list header) and DR2-15 (`hourCycleOption`) all fixed. DR1-29 (sheet drag) is fixed too.
- **Copy.** Strings match §2.3 to §12.3 almost word for word. The tone is plain, with contractions (E4).

---

## Issues (ranked by user impact)

### Major

**DR3-01 · major · IMPORT-PREVIEW (failed restore is titled "Can't use this file")**
- **File:** `src/features/backup/components/ImportPreviewScreen.tsx:23-24`; `src/features/backup/components/ImportStates.tsx:160`, `:279-284`
- **Spec:** §11.6 failure table: title `imp.fail.t` "Restore didn't happen". §11.1 title table (now updated with a Failed row).
- **Expected:** When a restore fails, the header says "Restore didn't happen" and the announcement starts with it.
- **Actual:**
  - Phase `failed` uses `imp.title.error` "Can't use this file" in the nav bar.
  - `ErrorLayout` puts `imp.title.error` at the start of every accessibility label, so VoiceOver hears "Can't use this file. Restore didn't happen. The app couldn't save a copy…".
  - The file passed every check. Telling someone their backup can't be used, when it's often their only copy and the real problem was a full disk, can lead them to delete a good backup.
- **Fix:**
  - Title `failed` with `imp.fail.t`.
  - Give `ErrorLayout` a `screenTitle` prop instead of hard-coding `imp.title.error`. `ErrorView` passes `imp.title.error` and `FailedView` passes `imp.fail.t`.
- **Owner:** react-native-engineer

**DR3-02 · major · ONBOARD-* (back and completion run over the anchored tabs) (verify)**
- **File:** `app/_layout.tsx:15` (`unstable_settings = { anchor: '(tabs)' }`), `:28`; `src/features/onboarding/useOnboardingActions.ts:35, 42`; `src/features/backup/useImportFlow.ts:130-131`
- **Spec:** §1.4: Android system back on step 1 exits the app, and onboarding shows again next launch. §1.1: Finish, Skip and restore replace onboarding with `/bakes`.
- **Expected:** The root stack holds only the onboarding stack. Back on step 1 leaves the app. After finishing, the stack holds only the tabs.
- **Actual:**
  - The root anchor puts `(tabs)` under every non-anchor root route, and `app/index.tsx` redirects to `/onboarding`, so the state is most likely `[(tabs), onboarding]`.
  - On Android, back on step 1 pops onboarding and lands on Bakes with `onboardingCompletedAt` still null. The user is in the app with no setup, and next launch shows onboarding again.
  - `router.replace('/(tabs)/bakes')` from step 3, from Skip or after a restore may leave a second `(tabs)` instance on the stack. Back from Bakes would then land on another Bakes instead of exiting.
  - iOS is less affected, because step 1 has no back button and `gestureEnabled: false`.
- **Fix:**
  - In `app/onboarding/_layout.tsx` (or `OnboardingFrame` for step 1), add a `BackHandler` that calls `BackHandler.exitApp()` on step 1.
  - Leave onboarding with `router.dismissTo('/(tabs)/bakes')` (or a `reset` to `[(tabs)]`) instead of `replace`, in `useOnboardingActions.finish` and `skip` and in `useImportFlow.finishRestore`.
  - QA: on Android, first launch → back on step 1 exits the app. Finish → back from Bakes exits. Do the same after "Restore a backup" from step 1.
- **Owner:** react-native-engineer

**DR3-03 · major · all sheets on iOS, including the M6 sheets RECIPE-PICK, EXPORT-RECIPE, DIAG-SHARE and the time picker (VoiceOver can't close them) (verify)**
- **File:** `src/ui/components/Sheet.tsx:116-131` (scrim `Pressable` is a sibling of the `accessibilityViewIsModal` view), `:157-168` (header has no close control)
- **Spec:** `components.md` §1.1 rule 4 and §3.26 (iOS: native sheet; system back or scrim closes). §16 A-05 and A-07: no gesture-only actions, and focus returns to the opener on close.
- **Expected:** A VoiceOver user can dismiss any sheet with a visible control or the two-finger scrub (escape).
- **Actual:**
  - `accessibilityViewIsModal` hides the scrim's "Close" button from VoiceOver, and the sheet itself has no close control.
  - `Modal` `onRequestClose` doesn't fire on the iOS escape gesture for a transparent modal, and there's no `onAccessibilityEscape`.
  - So on iOS with VoiceOver, RECIPE-PICK, DIAG-SHARE, the quiet-hours time sheet and every earlier sheet can only be left by completing the action. DIAG-SHARE opened from a crash screen traps the user.
  - TalkBack is fine, because system back calls `onRequestClose`.
- **Fix:**
  - Add `onAccessibilityEscape={onClose}` on the `Animated.View`.
  - Add a header text button on the trailing side: "Done" for pickers and info sheets, "Cancel" for task sheets. Use a `closeLabel` prop with `common.close` as the default. That matches the native iOS form sheet. Keep the scrim tap for sighted users.
  - QA: VoiceOver on, open each sheet, scrub (two-finger Z), and check that it closes and focus returns to the opener.
- **Owner:** react-native-engineer

**DR3-04 · major · RECIPE-PICK → EXPORT-RECIPE (two modals swap in one commit on iOS) (verify)**
- **File:** `src/features/backup/components/RecipePickSheet.tsx:93-102`
- **Spec:** §4.2 notes: "Tap one to **replace the sheet content** with `EXPORT-RECIPE`".
- **Expected:** One sheet whose content changes from the list to the export form.
- **Actual:**
  - Choosing a recipe sets `visible={false}` on the pick `Modal` and `visible={true}` on the export `Modal` in the same render.
  - On iOS, presenting a `Modal` while another is still animating out often fails silently. The user taps a recipe, the sheet slides away, and nothing else appears.
  - The same file already works around this for the diagnostics sheet (`ExportRecipeSheet.tsx:69-72`, `ACTION_DELAY_MS`).
  - Even when it works, the two slide animations and the focus jump read as two separate screens.
- **Fix:** Render one `Sheet`. Its title and body switch between the picker list and an `ExportRecipeBody`, which is extracted from `ExportRecipeSheet` so `RECIPE-DETAIL` can keep using the sheet wrapper. After the swap, move focus to the new title. Close returns focus to the Settings row.
- **Owner:** react-native-engineer

**DR3-05 · major · SET-COST (example card chatters while typing)**
- **File:** `src/features/settings/components/PricingScreen.tsx:61-62`; `src/ui/hooks/useAnnounce.ts:30-35`
- **Spec:** §7.5: the example card is "a polite live region **throttled to 1 s after typing stops**". §16 S-08 and A-15: no per-keystroke chatter.
- **Expected:** One announcement, about 1 s after the last keystroke.
- **Actual:**
  - `useAnnounce` is a leading-edge throttle. The first change announces at once, then at most once a second while typing continues.
  - Typing "250" over the existing "200" (select all, type 2, 5, 0) announces "…would sell for $0.06" on the first key and a second sentence a second later. Both interrupt VoiceOver's key echo.
  - The comment at `:61` ("the hook waits out its throttle") describes a debounce, which the hook doesn't do.
- **Fix:**
  - Add a `mode: 'debounce'` option to `useAnnounce` (trailing only: reset the timer on each change and send `throttleMs` after the last one), and use it here.
  - Keep the throttle for discrete controls (steppers, time pickers).
- **Owner:** react-native-engineer

### Minor

**DR3-06 · minor · IMPORT-PREVIEW (error announcement is incomplete) (verify)**
- **File:** `src/features/backup/components/ImportPreviewScreen.tsx:31`; `ImportStates.tsx:156-161`
- **Spec:** §11.11 last bullet and §16 S-12: "Can't use this file. This isn't a Sourdough Assistant file. Nothing on this phone has changed." is heard in full.
- **Actual:** `useAnnounce(title, 0)` announces only the header title. The full sentence is on the container's label with `role="alert"`, which iOS doesn't announce on mount, and focus isn't moved there. A VoiceOver user hears only "Can't use this file" and has to swipe to find out why, and that nothing changed.
- **Fix:** For the `error` and `failed` phases, announce the container's full label (title, message, nothing-changed) instead of the title, and move accessibility focus to the container. Do this after DR3-01, so the failed variant starts with "Restore didn't happen".

**DR3-07 · minor · IMPORT-PREVIEW (slow note and restoring back are silent)**
- **File:** `ImportStates.tsx:64-74`; `src/features/backup/useImportFlow.ts:231-235`
- **Spec:** §11.3: `imp.checking.slow` is announced once. §11.6 and §16 S-15: Android back while restoring "is consumed and announces `imp.restoring.wait`".
- **Actual:** The slow note appears without an announcement. The back handler returns `true` but says nothing, so a TalkBack user pressing back gets no feedback.
- **Fix:** `useAnnounce(slow ? t('imp.checking.slow') : null)` in `CheckingView`. In the back handler, call `AccessibilityInfo.announceForAccessibility(t('imp.restoring.wait'))`, at most once every 2 s.

**DR3-08 · minor · IMPORT-PREVIEW backup preview (announcements collide; the replace warning is said once per session) (verify)**
- **File:** `src/features/backup/components/BackupPreview.tsx:69-74, 98-104`; `ImportPreviewScreen.tsx:31`; `src/ui/components/Banner.tsx:60-66`
- **Spec:** §11.11 (now updated): one announcement per state change. The destructive warning is heard on every preview.
- **Actual:**
  - Entering the preview fires three announcements in the same tick: the title "Restore backup", the replace warning (keyed `import-replace-warning`) and, unkeyed, the local-bakes warning. iOS cuts each one off with the next, so the user most likely hears only the last.
  - Because the replace warning's key is session-wide, a second restore in the same session (for example after "Choose another file") never announces "Restoring replaces everything".
- **Fix:** Turn off the banners' own announcement here (`announceKey` with a per-mount key, or an `announce={false}` prop). In `ImportPreviewScreen`, announce one string on entering `backup`: title + the warning text + the local-bakes text when present.

**DR3-09 · minor · SET-REMINDERS, DIAG-SHARE, IMPORT-PREVIEW (disclosures don't expose `expanded`)**
- **File:** `src/features/settings/components/RemindersScreen.tsx:120-127` (brand tips); `src/features/diagnostics/components/DiagnosticsSheet.tsx:129-136` (preview); `src/features/backup/components/RecipePreview.tsx:85-95` (skipped lines "Show lines"); `src/ui/components/ListRow.tsx:128`
- **Spec:** §10.2 item 4 ("`expanded` state"). §16 A-02. §11.7 item 3.
- **Actual:** These are `ListRow`s or Banner actions with a chevron icon. `ListRow` has no `expanded` prop, so VoiceOver reads "Tips for samsung phones, button" with no state, and the new content below isn't announced.
- **Fix:**
  - Add `expanded?: boolean` to `ListRow`, passed into `accessibilityState`, and use it for both rows.
  - For the Banner action, add `expanded` to `BannerAction`.
  - `Button` already supports it (the steps toggle and Technical details use it correctly).

**DR3-10 · minor · ONBOARD-QUIET (Continue with an invalid window does nothing)**
- **File:** `src/features/onboarding/components/QuietScreen.tsx:36-38`
- **Spec:** §3.3: "Continue with an invalid window shows the error and doesn't advance." `flows.md` §8 and `components.md` §3.7: a failed submit buzzes and moves focus to the error.
- **Actual:** The error is already shown inline under "To". Continue silently returns, with no haptic, no focus move and no announcement. A VoiceOver user hears nothing.
- **Fix:** On an invalid Continue: `haptic('warning')`, `setAccessibilityFocus` on the To field (`TimeField` needs a `ref`), and announce `val.quiet.same`.

**DR3-11 · minor · SET-COST (markup error not announced; buzz on leaving)**
- **File:** `PricingScreen.tsx:66-72, 95`
- **Spec:** §7.5 ("Error appended per `components.md` §3.7"). §16 S-08 ("Markup error announced"). §0.3 rule 3: leaving with an invalid value "discards it silently".
- **Actual:**
  - The error is set on blur. Focus has already moved, so VoiceOver never reads it.
  - `onBlur` also fires when the user taps Back with an invalid value, so the screen buzzes `warning` while it closes. That's the opposite of "silently".
- **Fix:**
  - On `onSubmitEditing` failure: announce `common.error` + message and keep focus in the field.
  - On blur: set the error and skip the haptic.
  - On unmount: drop the draft with no feedback.

**DR3-12 · minor · SETTINGS, SET-OVEN, IMPORT-PREVIEW (display text used as spoken text)**
- **File:**
  - `src/features/settings/components/SettingsScreen.tsx:105-112` (Oven row has no spoken label)
  - `src/features/settings/components/OvenScreen.tsx:31, 53` (gap stepper `accessibilityValue.text` and the announced example use "10 min")
  - `RecipePreview.tsx:75-82` (summary line with "·" and "–"), `:167-175` (step rows "6 h")
- **Spec:** §0.2 "Accessibility label" column. §6.4 ("Time between loads, 10 minutes"). §16 A-13.
- **Actual:**
  - The Oven row reads "Oven, 2 loaves at a time · 10 min between loads".
  - The stepper reads "10 min".
  - The example is announced in its display form. Only its label has a `.replace()` hack.
  - Recipe preview steps read "Bulk ferment, 6 h".
- **Fix:**
  - Add a `spokenValue` prop to `Stepper`.
  - Add `ovenSpoken()` and `ovenExampleSpoken()` built from `spokenDuration` (pass the spoken form to `useAnnounce`, and remove the `.replace`).
  - Give the step rows and the summary line spoken labels from `spokenDuration`, and "hydration not available" for "–".

**DR3-13 · minor · all SET-* screens and ONBOARD-QUIET (mixed column alignment)**
- **File:** `src/features/settings/components/SettingsPage.tsx:26, 33-36`; `src/features/settings/components/QuietHoursForm.tsx:33-39`; `PricingScreen.tsx:103-137`; `src/features/backup/components/BackupScreen.tsx:80-141`; `SettingsScreen.tsx:81-165`
- **Spec:** §4.3 and §11.9 ("Landscape / tablet: centered at `layout.maxContentWidth`"). `tokens.md` §4.
- **Actual:**
  - `Block` (a `ContentColumn`, 640 wide, centered) sits next to full-width `SectionHeader`s and `ListRow`s. In landscape on a 393 × 852 phone, headers and rows start about 83 pt from the left edge, and the text and buttons under them about 189 pt from the edge. The Settings root isn't centered at all.
  - In portrait, the quiet-hours toggle `ListRow` sits inside a `Block`, so its text is indented 32 pt instead of 16, on a `surface` band narrower than the screen. This shows on SET-QUIET and on onboarding step 2.
- **Fix:**
  - Give `SectionHeader` and `ListRow` (or a `ListSection` wrapper) the same `maxWidth: layout.maxContentWidth, alignSelf: 'center', width: '100%'`.
  - Render `QuietHoursForm`'s toggle with `ListRow`'s `inset={false}` (or put the toggle outside the `Block`).

**DR3-14 · minor · SETTINGS and list sub-screens (no row dividers; condition of deviation D1)**
- **File:** `src/ui/components/ListRow.tsx:142-155`; `SettingsScreen.tsx:86-156`
- **Spec:** §4.2 (updated): a full-bleed list with hairline `border` dividers inset by the leading width. `components.md` §3.5 (Android lists use `border` dividers).
- **Actual:** Rows are adjacent `surface` blocks with no separators, so row edges are only visible from the press highlight. That gets worse at 200%, when two-line rows run together.
- **Fix:** Add a `divider` prop (`'inset' | 'full' | 'none'`) to `ListRow`, drawing a `StyleSheet.hairlineWidth` `border` line at the bottom, inset by the leading width plus `space.md`. Use it for every row except the last in each section.

**DR3-15 · minor · SET-COST, SET-ABOUT (read-only cards look tappable)**
- **File:** `PricingScreen.tsx:122-124`; `src/features/settings/components/AboutScreen.tsx:48-64`; `src/ui/components/Card.tsx:35-40`
- **Spec:** §7.1 item 4 and §10.1 item 2: `Card`, `surfaceSunken`, no elevation, not tappable.
- **Actual:** Both use the default `Card`: `surface` with `elevation.level1`, the same style as the tappable bake cards.
- **Fix:** Add a `variant="sunken"` to `Card` (`surfaceSunken`, `elevation.level0`, no border in dark mode), and use it for both.

**DR3-16 · minor · DIAG-SHARE (Share isn't pinned)**
- **File:** `src/features/diagnostics/components/DiagnosticsSheet.tsx:151-160`
- **Spec:** §10.2 item 5: "Pinned: `Button primary lg fullWidth`".
- **Actual:** Share is the last item inside the sheet's `ScrollView`. With the preview open (up to half the window) or at 200% text, it's below the fold, and the preview's own scroll makes it harder to reach.
- **Fix:** Add a `footer` slot to `Sheet`, rendered after the `ScrollView` with `space.lg` padding plus the safe-area bottom inset, and put Share there. EXPORT-RECIPE's Share can use it too.

**DR3-17 · minor · SET-QUIET, ONBOARD-QUIET (iOS time sheet doesn't return focus)**
- **File:** `src/ui/components/TimeField.tsx:109`
- **Spec:** §16 A-05: focus returns to the opener.
- **Actual:** `TimeField` doesn't pass `openerRef` to `Sheet`, so after Done, VoiceOver focus lands at the top of the screen. The user then has to swipe back down to hear the new value and the summary.
- **Fix:** Keep a ref on the field `Pressable` and pass it as `openerRef`.

**DR3-18 · minor · SETTINGS, SET-BACKUP (file dates ignore the 12/24 h setting)**
- **File:** `src/features/backup/format.ts:7`
- **Spec:** `screens-bake.md` §0.2 and DR2-15: every clock formatter follows `uses24hourClock`.
- **Actual:** `formatFileDate` uses `dateStyle` / `timeStyle` with no `hourCycle`. A US phone set to 24-hour shows "6:04 PM" on these screens and "18:04" in the quiet-hours fields.
- **Fix:** Spread `hourCycleOption()` into the options. `hourCycle` is allowed together with `timeStyle`.

**DR3-19 · minor · SET-REMINDERS Android Delivery rows (Android blocked)**
- **File:** `RemindersScreen.tsx:92-95, 102`
- **Spec:** §8.1 item 2 (updated: a blank value while unknown). §8.3 `rem.battery.tips` "Tips for {brand} phones".
- **Actual:**
  - `exactAlarm === 'unknown'` shows "Not allowed" until the first read, which is a guess.
  - The brand is the raw `Build.MANUFACTURER`, so users see "Tips for samsung phones" or "Tips for HUAWEI phones".
- **Fix:** Show no value while the status is `unknown`. Map the group to a display name (Samsung, Xiaomi, OnePlus, Huawei, Google Pixel), and use `tipsOther` when the group is `other`, as the code already does.

**DR3-20 · minor · IMPORT-PREVIEW recipe (ingredient subtitle is missing the role)**
- **File:** `RecipePreview.tsx:39`
- **Spec:** §11.7 item 4: subtitle = role label + pantry match ("Levain · Matches your pantry item").
- **Actual:** Only the match text is shown. Matched lines show "Matches your pantry item", and new lines show only the tag. On a levain-heavy recipe you can't tell the flour in the levain from the flour in the main dough.
- **Fix:** Prefix the role label (from the line's role, using the existing `ingr.role.*` keys in `i18n-recipes.ts`) to the subtitle and the label.

**DR3-21 · minor · SET-COST (currency row spoken label; condition of deviation D2)**
- **File:** `PricingScreen.tsx:127-136`
- **Spec:** §7.1 item 5 (updated).
- **Actual:** The display is "USD ($)" with no label override. VoiceOver reads "Currency, U S D, dollar sign, From your phone's region".
- **Fix:** Set `accessibilityLabel` to `Currency, ${currencyName(currency, locale)}` using the existing `pantry/format.ts` `currencyName`, which falls back to the code. When `Intl.DisplayNames` exists, show "US dollar (USD)".

**DR3-22 · minor · DIAG-SHARE, SET-ABOUT (iOS "model" is an idiom; condition of deviation D3)**
- **File:** `src/features/diagnostics/device.ts:15`; `i18n-settings.ts:212`
- **Spec:** §10.3 `diag.inc.device` (updated).
- **Actual:** The file says `model: phone`. The bullet promises "Phone model".
- **Fix:** Write `iPhone` or `iPad` (not the raw idiom) in the file. Leave the bullet as is: it's still accurate about what kind of information is included.

### Nit

**DR3-23 · nit · SETTINGS (oven icon is a microwave)**
- **File:** `src/ui/components/Icon.tsx:31`
- **Spec:** §4.6 (updated).
- **Fix:** Map `oven` to `local-fire-department` (MaterialIcons has no `oven_gen`).

**DR3-24 · nit · IMPORT-PREVIEW, SET-ABOUT (raw sizes)**
- **File:** `ImportStates.tsx:163` (`size={48}`); `AboutScreen.tsx:33` (the glyph defaults to 96)
- **Spec:** `tokens.md` (no raw values). §10.1 item 1 (glyph `size.iconHero`).
- **Fix:** Use `size.iconHero` for the error icon. In About, use `<AppGlyph size={size.iconHero * 1.5} />` or keep 96 and update §10.1. The splash PNG has about 25% padding, so the boule draws at about half the box. I'd take 72 for About.

**DR3-25 · nit · ONBOARD-QUIET, ONBOARD-OVEN, ONBOARD-WELCOME**
- **File:** `app/onboarding/_layout.tsx:15`; `src/features/onboarding/components/WelcomeScreen.tsx:26, 54`
- **Spec:** §1.3 (iOS: transparent nav bar on steps 2 and 3). §2.1 item 8 (the note shows "while both values are still the locale suggestion").
- **Actual:**
  - The nav bar is opaque.
  - After a mid-onboarding kill, step 1 shows the values the user confirmed, under "Suggested from your phone's region".
- **Fix:** Use `headerTransparent: true` with `headerShadowVisible: false` on iOS. Show the note only when the draft equals `settingsDefaultsForLocale`.

**DR3-26 · nit · SETTINGS (Reminders "late" row)**
- **File:** `SettingsScreen.tsx:40-44`
- **Spec:** §4.2 row 4: "`On, may be late`" plus the tag.
- **Actual:** Only the tag "May be late" shows, so it isn't clear that reminders are on.
- **Fix:** Use `value: t('settings.reminders.onNoHeadsUp')` together with the tag.

**DR3-27 · nit · SET-ABOUT (policy row while the URL is TBD)**
- **File:** `AboutScreen.tsx:67-74`
- **Spec:** §10.1 item 3 (updated).
- **Actual:** The row shows `open_in_new` and the hint "Opens in your browser", but it opens an alert.
- **Fix:** When `PRIVACY_POLICY_URL` is null, drop the trailing icon and the hint.

**DR3-28 · nit · copy**
- **File:** `src/lib/i18n-backup.ts:135`; `DiagnosticsSheet.tsx:172`
- **Fix:**
  - Change `imp.backup.upgraded` from "as it is restored" to "as it's restored" (E4, spec §11.10).
  - The preview text has the same accessibility label as its toggle ("Show what's in the file"). Label it `diag.previewLabel` "Diagnostics file contents".

**DR3-29 · nit · SET-REMINDERS (double announcement after "Turn on reminders")**
- **File:** `RemindersScreen.tsx:142, 146`
- **Actual:** The title change ("Reminders are on") and the `rem.nowOn` snackbar ("Reminders on.") are both announced back to back.
- **Fix:** Skip the title announcement when the change came with the `nowOn` snackbar, or show the snackbar with `announce: false`.

**DR3-30 · nit · composed spoken strings (DR1-32 follow-up; condition of deviation D4)**
- **File:** `SettingsScreen.tsx:43` (`` `${on.toLocaleLowerCase()}, ${late.toLocaleLowerCase()}` ``); `OvenScreen.tsx:69-72` (`.replace(gapText, gapSpoken)`)
- **Spec:** §0 brief ("final strings ready for localization"). DR1-32.
- **Actual:** New M6 code builds spoken sentences by lowercasing and string surgery. That breaks in languages that capitalize nouns, or where the order differs.
- **Fix:** Add `settings.reminders.late.spoken` "On, may be late". The oven example's spoken form comes from DR3-12.

---

## §16 audit checklist: code results

Each result is "pass (code)", the issue it was filed as, or **verify** (needs a device). This is the code half of the M6 accessibility pass. The device half is listed in the next section.

| Check | Result |
|---|---|
| A-01 roles and labels | Pass in M6 code. Every pressable has a role and a label, and no label contains "button". |
| A-02 state in `accessibilityState` | Fail: DR3-09. Switches, radios, segments and the Button `expanded` state pass. |
| A-03 headings | Pass. SET-* titles are native headers. `SectionHeader`, the onboarding heading and the import headings have `role="header"`. |
| A-04 focus order | Pass (code). Pinned bars are rendered last. **Verify** in landscape. |
| A-05 focus into and out of sheets | Partly: DR3-03, DR3-04, DR3-17. **Verify** the IMPORT-PREVIEW title focus on open. |
| A-06 rows are one stop | Pass. Count rows, settings rows and status card (title + body) are each one stop, and the card's button is a separate stop. |
| A-07 no gesture-only actions | Fail on iOS: DR3-03 (sheet dismissal). |
| A-08 touch targets | Pass (code). Stepper buttons are 56, `TimeField`, segments and rows are at least `touchMin`, and Banner actions are at least `touchMin`. |
| A-09 contrast | Pass by tokens. No raw colors in M6 feature code; `app.config.ts` hex values are platform config. |
| A-10 not color alone | Pass. The reminders tag, status card title and "nothing changed" all use an icon plus words. |
| A-11 / A-12 200% and largest text | **Verify** (see below). The code is shaped correctly: no fixed heights, rows stack at 1.5×, segments wrap, and the onboarding bar stacks. |
| A-13 times and money spoken | Fail: DR3-12, DR3-21. Quiet-hours times and windows pass. |
| A-14 countdown | n/a in M6. DR-02 is fixed. |
| A-15 announcements only where specified | Fail: DR3-05, DR3-08, DR3-29. |
| A-16 snackbar undo | Pass (shared component, unchanged). **Verify** the restore Undo with VoiceOver. |
| A-17 reduce motion | Pass. There's no custom motion in onboarding, and Sheet drag is static with reduce motion. The quiet-hours fields appear instantly in every case, which is acceptable. |
| A-18 form errors | Fail: DR3-10, DR3-11. |
| A-19 focus ring | Pass (code). `useFocusRing` is on `TimeField`, `SegmentedControl`, `ListRow`, `Button` and `Stepper`. **Verify** with a hardware keyboard. |
| A-20 decorative images hidden | Pass. The glyph, icons, bullets and status-card icon are hidden. |
| A-21 safe areas | Pass (code). `BottomActionBar` and the sheet's bottom inset handle it. **Verify** in landscape with the notch. |
| A-22 tab bar | Unchanged since DR-02. **Verify**. |
| A-23 bold text / high contrast | **Verify**. |
| S-01 step heading, Skip hint | Pass. |
| S-02 spelled-out segments | Pass ("Metric, grams and milliliters", "Celsius"). |
| S-03 bar at 200% | **Verify** (the buttons always stack, so the code is fine). |
| S-04 settings row values spoken | Pass, except the Oven row (DR3-12). |
| S-05 Keep screen on | Pass ("Keep screen on during bakes", switch, checked). |
| S-06 time fields and window summary | Pass ("From, 10 PM"; summary announced after a change). |
| S-07 steppers adjustable | Pass (role and actions). The value text: DR3-12. |
| S-08 markup error and example | Fail: DR3-05, DR3-11. |
| S-09 status card title change | Pass (announced once). Nit DR3-29. |
| S-10 export busy, snackbar, hint | Pass. |
| S-11 checking announced, busy, no chatter | Partly: DR3-07. Also, `busy` sits on a non-accessible `View`, so it isn't exposed. Put it on the `ActivityIndicator`'s wrapper with `accessible`. |
| S-12 error announcement in full | Fail: DR3-06 (and DR3-01 for the failed state). |
| S-13 two headed count groups | Pass. |
| S-14 confirm counts, Cancel default | Pass. |
| S-15 back while restoring | Fail: DR3-07. |
| S-16 focus on export and diagnostics sheets | Partly: DR3-03, DR3-04. The diagnostics preview is readable. |

---

## Rulings on the RN-10 deviations

| # | Deviation | Verdict |
|---|---|---|
| D1 | Settings list is full-bleed rather than inset grouped, with Material icons on both platforms | **Accepted, on condition of DR3-14 (dividers) and DR3-13 (landscape centering).** Material on both platforms is in fact the DS-01 rule (`components.md` §4: one icon family, SF Symbols only for share, overflow and back), so the spec's "SF equivalents on iOS" was my error, and it's now corrected in §4.6. A plain full-bleed list with a large title is valid HIG. Inset grouped is a brand-pass nicety, and one list component is cheaper to keep accessible. iOS keeps chevrons on navigation rows. The wrong oven glyph is DR3-23. |
| D2 | Currency row shows the ISO code plus symbol, because Hermes has no `Intl.DisplayNames` | **Accepted, on condition of DR3-21 (spoken label).** "USD ($)" is unambiguous and read-only. Use the name wherever the engine has `DisplayNames`. The helper already exists in `pantry/format.ts`. Spec §7.1 updated. |
| D3 | Diagnostics show only "phone" or "pad" on iOS | **Accepted.** Adding `expo-device` just for diagnostics isn't worth a native dependency in v1. The OS version, app build and events are what triage needs. Nit DR3-22: write "iPhone" or "iPad" instead of the raw idiom. Spec §10.3 updated. |
| D4 | DR1-32 is only partly done | **Accepted for v1**, under the same one-locale deferral as DR-01 and DR-02. Done: duration units through `duration.fmt.*` and `duration.spoken.*`. Still open: `stepText.ts:56` "range … to", the English fallback in `i18n.ts:145-146`, English-only `tp` plurals, `speakable()`, and the pantry fragments. **Conditions:** no new composed English in M6 code (DR3-30 lists the two new instances), and the open list must be finished before a second locale is added. Track it in plan §9. |
| D5 | No Android battery-optimization status | **Accepted as an interim for internal testing, not for the Play production release.** The row shows no value instead of a guess, keeps the advice subtitle, and opens the system page. That's honest and useful. The status needs `isIgnoringBatteryOptimizations` from AN-01, which is blocked while Android is on hold. Spec §8.1 updated to describe the unknown state. The brand tips were written without AN-01 findings, so check them on a real phone of each brand before release. |
| — | App glyph uses React Native's `Image` instead of `expo-image` (listed in plan §9, not asked) | **Accepted.** It's a static bundled PNG, so `Image` is enough. |

---

## Needs a running simulator or device

**iPhone simulator (QA-06), VoiceOver on:**
1. DR3-03: Scrub (two-finger Z) on each sheet (RECIPE-PICK, EXPORT-RECIPE, DIAG-SHARE from About and from a route error, the quiet-hours time sheet, and the earlier INGR-PICK, PRICE-UPDATE and unit picker). Check that it closes and that focus returns to the opener.
2. DR3-04: Settings › Export a recipe › tap a recipe. Check that the export sheet appears, 10 times in a row.
3. DR3-06, DR3-08: pick a malformed file and a valid backup on a phone with a planned bake. Note exactly what's heard on entering each state.
4. IMPORT-PREVIEW: check where focus lands on open (expected: the title, not Cancel), and that swipe-down is blocked while checking and restoring.
5. Restore and recipe-import Undo snackbars: reachable and pausing with VoiceOver focus (A-16).
6. Onboarding step change: focus lands on "Step 2 of 3. Set your quiet hours." (the 100 ms timer may be too early after the push animation). After Finish, focus lands on the BAKES-HOME title.
7. Settings sub-screens: confirm the large-title-to-inline transition, and that the "Settings" back title doesn't truncate at AX sizes.

**Text size and layout (iOS now, Android when unblocked):**
8. 200% (AX3) and AX5 on ONBOARD-* (bar height in landscape on a small phone, with Continue and Skip stacked: the form must still be reachable), SETTINGS (rows stack, tags on their own line), SET-COST (rounding rows, example card), IMPORT-PREVIEW (count rows, banners beyond 3 lines, bar pinned), and DIAG-SHARE (Share reachable, DR3-16).
9. Two-option segments at 200%: "Metric (g, ml)" / "US (oz, cups)" wrap to two lines without clipping.
10. Landscape on a notched iPhone: DR3-13 alignment, safe-area insets on rows and on the sheet.
11. Dark mode: the glyph switches to `splash-icon-dark` on onboarding and About. The splash screen's dark variant appears after `expo prebuild --clean`.
12. Bold Text and Increase Contrast (A-23). Full Keyboard Access focus ring on onboarding and Settings (A-19).

**Hermes `Intl` (on device or simulator, not Jest):**
13. `formatTimeOfDay` and `spokenTimeOfDay` with `timeZone: 'UTC'` and `hourCycle`: "10:00 PM" / "22:00", and "10 PM" in the spoken form.
14. `formatFileDate` with `dateStyle` / `timeStyle`. `formatBytes` with `style: 'unit'` (the fallback must not show "12.4 MB" with an English unit on other locales). `formatMarkup` with `style: 'percent'`.
15. `currencyDisplayText` for USD, EUR, JPY and GBP, and whether `Intl.DisplayNames` exists in the current Hermes on iOS and on Android (decides DR3-21's display form).

**Android (blocked until there's an emulator or a phone):**
16. DR3-02: back on onboarding step 1 exits the app. After Finish, Skip or restore, back from Bakes exits the app, with no second Bakes.
17. The `TimePickerDialog` honors `minuteInterval` 5 and the 12/24 h setting, and cancel leaves the value unchanged (`onValueChange` / dismiss semantics in datetimepicker 9.2.1).
18. SET-REMINDERS Delivery: "Allow on-time reminders" opens the Alarms & reminders page with the app listed (`SCHEDULE_EXACT_ALARM` is now declared). The battery row opens the right page. Brand tips are accurate on Samsung and Pixel.
19. Sheet drag-to-dismiss (PanResponder) on a real device: no conflict with the inner `ScrollView`, and system back closes the sheet.
20. IMPORT-PREVIEW system back: closes in preview, is consumed (and announced, DR3-07) while restoring, and closes after an error.
21. Adaptive icon in a circle mask and a squircle mask, the themed (monochrome) icon on Android 13+ (check the score is cut out to alpha, not white), the notification icon tint in the status bar, and the Android 12 splash mask.

**Assets:** `icon.png` is opaque with the glyph centered. `splash-icon-dark.png` uses `crust300` on a transparent background, and its board line (`night700`-ish) is barely visible on `night950`. That's decorative and fine. The monochrome PNG shows the score as white in a preview. Confirm it's transparent (item 21).

---

## Spec changes made in this pass (`screens-settings-onboarding.md`)
1. **Header:** added a DR-03 revision line.
2. **§4.2:** the Settings list is full-bleed on both platforms, with hairline dividers and landscape centering (D1).
3. **§4.6:** Material leading icons on both platforms, following `components.md` §4. Oven glyph guidance ("never `microwave`"). This corrects the earlier "SF equivalents on iOS".
4. **§7.1 item 5:** the currency row is "USD ($)", with the name where `Intl.DisplayNames` exists, and a spoken label with the name (D2).
5. **§8.1 item 2:** the battery and alarms rows show no value while unknown. The battery row keeps the advice subtitle and stays tappable. The interim is accepted for internal testing only (D5).
6. **§9.1 and §9.5:** added the `backup.undo.expires` footnote (the 30-day safety copy, SEC-RN09-05).
7. **§9.2 table:** the Preparing state shows "Preparing backup…" as the label. The table and the flowchart contradicted each other, and the build follows the flowchart.
8. **§10.1 item 3 and §10.3:** the privacy-policy row's behavior while the URL is TBD (alert, no external-link icon, no browser hint). Added the `about.policy.tbd*` keys.
9. **§10.3 `diag.inc.device`:** records the Android model vs. the iOS "iPhone"/"iPad" (D3).
10. **§11.1:** added the Failed title row (`imp.fail.t`, never "Can't use this file") (DR3-01).
11. **§11.10 `imp.backup.currency`:** replaced with the shipped ADR 0012 wording (the backup's currency is kept). Q-A3 is resolved.
12. **§11.11:** one combined announcement per state change, and the replace warning is heard on every preview (DR3-06, DR3-08).
13. **§13:** iOS Settings list row updated to match D1.
14. **§15.2:** a status note that Q-A1 to Q-A8 are resolved.
