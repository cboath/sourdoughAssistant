/**
 * Strings for backup, import and recipe export (DS-04 sections 9, 11, 12 and the Settings rows of
 * section 4). Keys and wording follow the spec. A few keys are added for states the spec leaves to
 * the implementation (loading, accessibility labels); they are marked "added".
 */
export const enBackup = {
  // Settings rows (section 4.4) ---------------------------------------------------------------
  'settings.section.data': 'Your data',
  'settings.backup': 'Backup and restore',
  'settings.backup.last': 'Last backup file {date}',
  'settings.backup.none': 'No backup file yet',
  'settings.importRecipe': 'Import a recipe',
  'settings.importRecipe.hint': 'Opens a file picker',
  'settings.exportRecipe': 'Export a recipe',
  'settings.exportRecipe.hint': 'Choose a recipe to share',
  'settings.exportRecipe.pickTitle': 'Export a recipe',
  'settings.exportRecipe.none': 'No recipes to export yet.',
  'settings.footer': 'Everything you enter stays on this phone.',

  // SET-BACKUP (section 9.5) ------------------------------------------------------------------
  'backup.title': 'Backup and restore',
  'backup.intro':
    'A backup is one file with everything in the app. Save it somewhere off this phone, like Files, Google Drive or email, so you can restore it on a new phone.',
  'backup.section.backUp': 'Back up',
  'backup.export': 'Export backup',
  'backup.export.hint':
    "Creates one file with all your recipes, prices, bakes and settings. The file isn't encrypted.",
  'backup.preparing': 'Preparing backup…',
  'backup.contents':
    "The file contains all your recipes, pantry items and prices, price history, bakes and settings. It isn't encrypted, so anyone with the file can read it.",
  'backup.last': 'Last backup file: {date}',
  'backup.never': "You haven't made a backup file on this phone yet.",
  'backup.section.restore': 'Restore',
  'backup.restore': 'Restore from a backup…',
  'backup.restore.hint': 'Opens a file picker',
  'backup.restore.help':
    "Replaces everything on this phone with the backup. You'll see what's in the file and confirm before anything changes.",
  'backup.section.undo': 'Undo last restore',
  'backup.undo': 'Undo last restore',
  'backup.undo.sub': "Puts back this phone's data from before {date}.",
  'backup.undo.expires': 'The saved copy is removed after {days} days.',
  'backup.undo.hint': 'Shows what will be put back before anything changes.',
  'backup.exported': 'Backup file created. Keep it somewhere safe.',
  'backup.err.title': "Couldn't create the backup",
  'backup.err.write': "The file couldn't be saved. Free up some space on your phone and try again.",
  'backup.err.tooBig':
    'Your data is larger than a backup can hold (10 MB). Please share diagnostics so this can be fixed.',
  'backup.err.invalid':
    "Something in your data didn't pass the backup check, so no file was made. Please share diagnostics so this can be fixed.",
  'backup.err.noShare': "Sharing isn't available on this phone.",
  'backup.pickFailed': "Couldn't open the file picker. Try again.",

  // IMPORT-PREVIEW titles and states (sections 11.1, 11.3, 11.10) ------------------------------
  'imp.title.checking': 'Checking file',
  'imp.title.backup': 'Restore backup',
  'imp.title.undo': 'Undo last restore',
  'imp.title.recipe': 'Import recipe',
  'imp.title.error': "Can't use this file",
  'imp.title.restoring': 'Restoring',
  'imp.checking': 'Checking file…',
  'imp.stage.size': 'Checking the size',
  'imp.stage.read': 'Reading the file',
  'imp.stage.check': 'Checking recipes, pantry and bakes',
  'imp.stage.links': 'Checking that everything fits together',
  'imp.checking.slow': 'Still checking. Large backups can take a little while.',
  'imp.err.nothingChanged': 'Nothing on this phone has changed.',
  'imp.err.another': 'Choose another file',
  'imp.err.close': 'Close',
  'imp.err.details': 'Technical details',
  'imp.err.detailsMore.one': 'and {count} more problem',
  'imp.err.detailsMore.other': 'and {count} more problems',
  'imp.err.goBackup': 'Go to Backup and restore',
  'imp.err.session.t': 'Nothing to import',
  'imp.err.session.m': 'Choose a file to import.',
  'imp.err.read.t': "Couldn't open this file",
  'imp.err.read.m':
    "Try again. If it's in a cloud folder, save it to your phone first, then pick it from there.",
  'imp.err.size.m':
    "The app couldn't check this file's size, so it didn't open it. Save it to your phone first, then pick it from there.",
  'imp.err.big.t': 'This file is too big',
  'imp.err.big.backup':
    'Backups can be up to 10 MB, and this file is {size}. Check that you picked a Sourdough Assistant backup.',
  'imp.err.big.recipe': 'Recipe files can be up to 1 MB, and this file is {size}.',
  'imp.err.big.text':
    'Text recipes can be up to 64 KB and 500 lines, with up to 500 characters on a line.',
  'imp.err.empty.t': 'This file is empty',
  'imp.err.notOurs.t': "This isn't a Sourdough Assistant file",
  'imp.err.notOurs.m':
    'Pick a backup or recipe file made by Sourdough Assistant. Text recipes need to be in the format the app exports.',
  'imp.err.newer.t': 'Made by a newer version',
  'imp.err.newer.m':
    'This file was made by a newer version of Sourdough Assistant. Update the app on this phone, then try again.',
  'imp.err.invalid.t': 'This file has problems',
  'imp.err.invalid.m':
    "Part of the file isn't what the app expects, so it can't be used. It may have been edited, or only partly copied.",
  'imp.err.damaged.t': 'This file looks damaged',
  'imp.err.damaged.m':
    "Its contents don't match the check value saved inside it, so it may have been changed or only partly copied. Try another copy of the backup.",
  'imp.err.isBackup.t': 'This is a full backup',
  'imp.err.isBackup.m':
    "It holds all of a phone's data, not one recipe. Restoring it replaces everything here, so that's done from Settings › Backup and restore.",
  'imp.err.noRecipe.t': "Couldn't find a recipe",
  'imp.err.noRecipe.m':
    'Text import only reads recipes exported from Sourdough Assistant as plain text.',
  'imp.err.undoGone.t': "Can't undo the last restore",
  'imp.err.undoGone.m': "The saved copy from before the restore can't be used.",

  // Backup preview (section 11.5) ---------------------------------------------------------------
  'imp.backup.replaceWarning': 'Restoring replaces everything on this phone.',
  'imp.backup.from': 'Backup from {date}',
  'imp.backup.source': 'Made on {platform} · version {version} ({build})',
  'imp.platform.ios': 'iPhone or iPad',
  'imp.platform.android': 'Android',
  'imp.backup.inFile': 'In this backup',
  'imp.backup.onPhone': 'On this phone now',
  'imp.count.recipes': 'Recipes',
  'imp.count.pantry': 'Pantry items',
  'imp.count.prices.one': '{count} price in history',
  'imp.count.prices.other': '{count} prices in history',
  'imp.count.bakes': 'Bakes',
  'imp.count.bakesActive': '{count} in progress or planned',
  'imp.count.settings': 'Settings',
  'imp.count.included': 'Included',
  'imp.backup.localBakes.one':
    'Your planned or in-progress bake on this phone will be replaced, and its reminders removed.',
  'imp.backup.localBakes.other':
    'Your {count} planned or in-progress bakes on this phone will be replaced, and their reminders removed.',
  'imp.backup.reminders.one':
    "Reminders will be set again for {count} bake. Steps that are already past won't remind you.",
  'imp.backup.reminders.other':
    "Reminders will be set again for {count} bakes. Steps that are already past won't remind you.",
  'imp.backup.currency':
    'Prices in this backup are in {fileCurrency} and will stay in {fileCurrency}, even though this phone uses {phoneCurrency}. Nothing is converted.',
  'imp.backup.upgraded':
    'Made by an earlier version of the app. It will be updated as it is restored.',
  'imp.backup.safety':
    "Before restoring, the app keeps a copy of this phone's data so you can undo.",
  'imp.backup.restore': 'Restore this backup',
  'imp.undo.from': 'Data from before {date}',
  'imp.undo.warning': 'Changes made since the restore will be lost.',
  'imp.undo.restore': 'Put back earlier data',
  'imp.restore.hint': 'Asks you to confirm before anything changes.',

  // Confirm, restoring, results (section 11.6) -------------------------------------------------
  'imp.confirm.t': 'Replace all data on this phone?',
  'imp.confirm.m':
    "This phone's {localRecipes}, {localPantry} and {localBakes} will be replaced with the backup's {recipes}, {pantry} and {bakes}. A copy of this phone's data is kept so you can undo.",
  'imp.confirm.replace': 'Replace',
  'imp.confirmUndo.t': 'Put back earlier data?',
  'imp.confirmUndo.put': 'Put back',
  'imp.n.recipes.one': '{count} recipe',
  'imp.n.recipes.other': '{count} recipes',
  'imp.n.pantry.one': '{count} pantry item',
  'imp.n.pantry.other': '{count} pantry items',
  'imp.n.bakes.one': '{count} bake',
  'imp.n.bakes.other': '{count} bakes',
  'imp.restoring': 'Restoring…',
  'imp.stage.safety': "Saving a copy of this phone's data",
  'imp.stage.replace': 'Replacing data',
  'imp.stage.reminders': 'Setting reminders',
  'imp.restoring.keepOpen': 'Keep the app open. This takes a few seconds.',
  'imp.restoring.wait': 'Restoring. Please wait.',
  'imp.restored': 'Backup restored: {recipes}, {bakes}.',
  'imp.undone': 'Earlier data put back.',
  'imp.fail.t': "Restore didn't happen",
  'imp.fail.safety':
    "The app couldn't save a copy of this phone's data first, so it didn't restore anything. Free up some space and try again.",
  'imp.fail.tx': 'Something went wrong while restoring, so nothing was changed.',

  // Recipe preview (section 11.7) ------------------------------------------------------------------
  'imp.recipe.source.json': 'Recipe file',
  'imp.recipe.source.text': 'Text file',
  'imp.recipe.summary': '{ingredients} · {steps} · {loaves} · {hydration} hydration',
  'imp.recipe.n.ingredients.one': '{count} ingredient',
  'imp.recipe.n.ingredients.other': '{count} ingredients',
  'imp.recipe.n.steps.one': '{count} step',
  'imp.recipe.n.steps.other': '{count} steps',
  'imp.recipe.n.loaves.one': '{count} loaf',
  'imp.recipe.n.loaves.other': '{count} loaves',
  'imp.recipe.skipped.one': "{count} line couldn't be read and will be left out.",
  'imp.recipe.skipped.other': "{count} lines couldn't be read and will be left out.",
  'imp.recipe.showLines': 'Show lines',
  'imp.recipe.hideLines': 'Hide lines',
  'imp.recipe.line': 'Line {n}: {text}',
  'imp.recipe.moreLines': '+{count} more',
  'imp.recipe.dupName':
    'You already have a recipe called {name}. This one will be added as {newName}.',
  'imp.recipe.newPantry.one': '{count} new pantry item will be added.',
  'imp.recipe.newPantry.other': '{count} new pantry items will be added.',
  'imp.recipe.unpriced.one': '{count} has no price yet.',
  'imp.recipe.unpriced.other': '{count} have no price yet.',
  'imp.recipe.currency':
    "Prices in this file are in {currency}, so they weren't added. Add your own prices in the pantry.",
  'imp.recipe.noSteps': 'This recipe has no steps. Add them before you plan a bake with it.',
  'imp.recipe.noFlour':
    "No flour found, so hydration and baker's percentages can't be worked out yet.",
  'imp.recipe.ingredients': 'Ingredients',
  'imp.recipe.steps': 'Steps ({count}, about {span})',
  'imp.recipe.showSteps': 'Show steps',
  'imp.recipe.hideSteps': 'Hide steps',
  'imp.recipe.matches': 'Matches your pantry item',
  'imp.recipe.newItem': 'New pantry item',
  'imp.recipe.import': 'Import recipe',
  'imp.recipe.done': 'Recipe imported.',
  'imp.recipe.undone': 'Import undone.',
  'imp.mixed.recipe':
    'This is a single recipe, not a backup. You can add it to your recipes; nothing else changes.',

  // EXPORT-RECIPE and RECIPE-PICK (section 12.3) -------------------------------------------------
  'exp.title': 'Export {name}',
  'exp.format': 'Format',
  'exp.json': 'Recipe file',
  'exp.json.sub': 'For Sourdough Assistant on another phone. Keeps steps, ranges and folds.',
  'exp.text': 'Plain text',
  'exp.text.sub': 'To read, print or paste into notes. It can also be imported back.',
  'exp.prices': 'Include prices',
  'exp.prices.sub': 'Adds your pantry prices for these ingredients.',
  'exp.contents': 'Includes ingredients, steps, tags and notes.',
  'exp.share': 'Share',
  'exp.err.title': "Couldn't export the recipe",
  'exp.err': "Couldn't create the recipe file. Please share diagnostics so this can be fixed.",
  'exp.err.write': "The file couldn't be saved. Free up some space and try again.",
  'exp.err.noShare': "Sharing isn't available on this phone.",
  'detail.export': 'Export recipe',
  'exp.pick.title': 'Export a recipe',
  'exp.pick.search': 'Search recipes',
  'exp.pick.loadError': "Couldn't load your recipes.",
} as const;
