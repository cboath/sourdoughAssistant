/**
 * QA-06 gap tests: every cap checked one under, exactly at, and one over (off-by-one in either
 * direction). Covers the byte caps (10 MB, 1 MB, 64 KB), the text line caps, the row caps and the
 * per-parent caps (ADR 0012, SEC-01 M3, SEC-M45-09).
 */
import { createBackupFile } from '../export';
import { ImportError, checkImportFile, validateBackupText, validateRecipeText } from '../import';
import { MAX_BYTES, PARENT_CAPS, ROW_CAPS, TEXT_LIMITS, utf8ByteLength } from '../limits';
import { textWithinCaps } from '../text';
import type { BackupFile } from '../schema';
import { createFakeEnv, makeBake, seededDb, COUNTRY, type FakeEnv } from './support';
import { createRecipeFile } from '../export';

jest.setTimeout(60_000);

let env: FakeEnv;
let goodText: string;
let recipeText: string;

beforeAll(async () => {
  const db = await seededDb();
  await makeBake(db);
  env = createFakeEnv();
  goodText = (await createBackupFile(db.db, env)).text;
  const aggregate = (await db.repos.recipes.get(COUNTRY))!;
  recipeText = createRecipeFile(aggregate, await db.repos.pantry.list({ includeArchived: true }), {
    format: 'json',
    includePrices: false,
    currency: 'USD',
  }).text;
});

/** The file plus a `pad` field so its UTF-8 length is exactly `bytes`. */
function padTo(base: string, bytes: number): string {
  const head = `${base.slice(0, -1)},"pad":"`;
  const fill = bytes - utf8ByteLength(head) - 2;
  expect(fill).toBeGreaterThan(0);
  const text = `${head}${'x'.repeat(fill)}"}`;
  expect(utf8ByteLength(text)).toBe(bytes);
  return text;
}

const codeOf = async (run: () => unknown): Promise<string> => {
  try {
    await run();
    return 'ok';
  } catch (error) {
    if (error instanceof ImportError) return error.code;
    throw error;
  }
};

const signed = async (mutate: (f: BackupFile) => void): Promise<string> => {
  const copy = JSON.parse(goodText) as BackupFile;
  mutate(copy);
  copy.checksum.value = await env.sha256(JSON.stringify(copy.data));
  return JSON.stringify(copy);
};
const detailCodes = async (text: string): Promise<string[]> => {
  try {
    await validateBackupText(text, env.sha256);
    return [];
  } catch (error) {
    return (error as ImportError).details.map((d) => d.code);
  }
};

describe('byte caps', () => {
  it('backup: exactly 10 MB passes the size gate (then fails on content), one byte more is tooLarge', async () => {
    const at = padTo(goodText, MAX_BYTES.backup);
    expect(await codeOf(() => validateBackupText(at, env.sha256))).toBe('invalid'); // extra "pad" field
    const over = padTo(goodText, MAX_BYTES.backup + 1);
    expect(await codeOf(() => validateBackupText(over, env.sha256))).toBe('tooLargeBackup');
    const under = padTo(goodText, MAX_BYTES.backup - 1);
    expect(await codeOf(() => validateBackupText(under, env.sha256))).toBe('invalid');
  });

  it('backup: the cap counts UTF-8 bytes, not characters', async () => {
    // A 2-byte char at the boundary: MAX bytes of "é" is MAX/2 characters.
    const head = `${goodText.slice(0, -1)},"pad":"`;
    const room = MAX_BYTES.backup - utf8ByteLength(head) - 2;
    const pad = `${'é'.repeat(Math.floor(room / 2))}${room % 2 ? 'x' : ''}`;
    const exact = `${head}${pad}"}`;
    expect(utf8ByteLength(exact)).toBe(MAX_BYTES.backup);
    expect(await codeOf(() => validateBackupText(exact, env.sha256))).toBe('invalid');
    const over = `${head}${pad}é"}`;
    expect(await codeOf(() => validateBackupText(over, env.sha256))).toBe('tooLargeBackup');
  });

  it('recipe JSON: exactly 1 MB passes the size gate, one byte more is tooLargeRecipe', async () => {
    expect(await codeOf(() => validateRecipeText(padTo(recipeText, MAX_BYTES.recipe)))).toBe(
      'invalid',
    );
    expect(await codeOf(() => validateRecipeText(padTo(recipeText, MAX_BYTES.recipe + 1)))).toBe(
      'tooLargeRecipe',
    );
  });

  describe('picked file size (checkImportFile)', () => {
    const uri = 'file:///cache/picked.json';
    const deps = () => ({ files: env.files, sha256: env.sha256 });
    const code = (intent: 'restore' | 'recipe' | 'undoRestore', size: number | null) => {
      env.files.sizes.set(uri, size);
      return codeOf(() => checkImportFile(deps(), uri, intent));
    };
    beforeEach(() => {
      env.files.store.clear();
      env.files.sizes.clear();
    });

    it('backup picked at exactly 10 MB is read; 10 MB + 1 is refused unread', async () => {
      env.files.store.set(uri, goodText);
      const read = jest.spyOn(env.files, 'readText');
      expect(await code('restore', MAX_BYTES.backup)).toBe('ok');
      expect(read).toHaveBeenCalledTimes(1);
      expect(await code('restore', MAX_BYTES.backup + 1)).toBe('tooLargeBackup');
      expect(read).toHaveBeenCalledTimes(1);
      expect(await code('undoRestore', MAX_BYTES.backup + 1)).toBe('tooLargeBackup');
      read.mockRestore();
    });

    it('size 0 is empty, size 1 is read', async () => {
      env.files.store.set(uri, '{');
      expect(await code('restore', 0)).toBe('empty');
      expect(await code('restore', 1)).toBe('notOurs');
    });

    it('recipe intent: 1 MB is read, 1 MB + 1 is tooLargeRecipe', async () => {
      env.files.store.set(uri, recipeText);
      expect(await code('recipe', MAX_BYTES.recipe)).toBe('ok');
      expect(await code('recipe', MAX_BYTES.recipe + 1)).toBe('tooLargeRecipe');
    });

    it('a recipe file picked through "Restore" is held to the 1 MB recipe cap, not 10 MB', async () => {
      env.files.store.set(uri, recipeText);
      expect(await code('restore', MAX_BYTES.recipe + 1)).toBe('tooLargeRecipe');
    });

    it('plain text: 64 KB is read, 64 KB + 1 is tooLargeText', async () => {
      env.files.store.set(uri, 'Sourdough\nIngredients\n500 g Flour (flour)\n');
      expect(await code('recipe', MAX_BYTES.text)).toBe('ok');
      expect(await code('recipe', MAX_BYTES.text + 1)).toBe('tooLargeText');
    });
  });
});

describe('plain-text caps', () => {
  it('64 KB total: exactly at passes textWithinCaps, one byte over fails', () => {
    const line = `${'a'.repeat(399)}\n`; // 400 bytes, well under the line caps
    const text = line.repeat(163); // 65,200 bytes
    expect(utf8ByteLength(text)).toBe(65_200);
    expect(textWithinCaps(text)).toBe(true);
    const exact = `${text}${'b'.repeat(MAX_BYTES.text - 65_200)}`; // exactly 65,536
    expect(utf8ByteLength(exact)).toBe(MAX_BYTES.text);
    expect(textWithinCaps(exact)).toBe(true);
    expect(textWithinCaps(`${exact}b`)).toBe(false);
  });

  it('500 lines pass, 501 fail; with and without a trailing newline', () => {
    const lines = (n: number) => Array.from({ length: n }, () => 'a').join('\n');
    expect(textWithinCaps(lines(TEXT_LIMITS.lines))).toBe(true);
    expect(textWithinCaps(lines(TEXT_LIMITS.lines + 1))).toBe(false);
    // 500 lines ending with a newline is still 500 lines.
    expect(textWithinCaps(`${lines(TEXT_LIMITS.lines)}\n`)).toBe(true);
    // CRLF and bare CR line breaks count the same.
    expect(textWithinCaps(Array.from({ length: 501 }, () => 'a').join('\r\n'))).toBe(false);
    expect(textWithinCaps(Array.from({ length: 501 }, () => 'a').join('\r'))).toBe(false);
  });

  it('500 characters per line pass, 501 fail (characters, not bytes or UTF-16 units)', () => {
    expect(textWithinCaps('a'.repeat(TEXT_LIMITS.lineChars))).toBe(true);
    expect(textWithinCaps('a'.repeat(TEXT_LIMITS.lineChars + 1))).toBe(false);
    expect(textWithinCaps('é'.repeat(TEXT_LIMITS.lineChars))).toBe(true);
    // 250 emoji = 500 UTF-16 units = 1000 UTF-8 bytes = 250 characters.
    expect(textWithinCaps('\u{1F35E}'.repeat(250))).toBe(true);
  });
});

describe('row caps', () => {
  it('a table exactly at its cap is not reported as too_many_rows; one more is', async () => {
    const at = JSON.parse(goodText) as { data: { priceHistory: unknown[] } };
    at.data.priceHistory = new Array(ROW_CAPS.priceHistory).fill(0);
    expect(await detailCodes(JSON.stringify(at))).not.toContain('too_many_rows');
    const over = JSON.parse(goodText) as { data: { priceHistory: unknown[] } };
    over.data.priceHistory = new Array(ROW_CAPS.priceHistory + 1).fill(0);
    expect(await detailCodes(JSON.stringify(over))).toEqual(['too_many_rows']);
  });
});

describe('per-parent caps (SEC-M45-09)', () => {
  it('open bakes: 10 are accepted, 11 are rejected; completed bakes do not count', async () => {
    const withOpen = (total: number, extraStatus?: 'completed') =>
      signed((f) => {
        const base = f.data.bakes[0]!;
        expect(base.status === 'scheduled' || base.status === 'active').toBe(true);
        for (let i = 1; i < total; i += 1) {
          f.data.bakes.push({
            ...base,
            id: `00000000-0000-4000-8000-0000000b${String(i).padStart(4, '0')}`,
            ...(extraStatus ? { status: extraStatus } : {}),
          });
        }
        f.counts.bakes = f.data.bakes.length;
      });
    expect(await detailCodes(await withOpen(PARENT_CAPS.openBakes))).toEqual([]);
    expect(await detailCodes(await withOpen(PARENT_CAPS.openBakes + 1))).toContain(
      'too_many_open_bakes',
    );
    expect(await detailCodes(await withOpen(PARENT_CAPS.openBakes + 5, 'completed'))).toEqual([]);
  });

  it('steps per recipe: 100 are accepted, 101 are rejected', async () => {
    const withSteps = (total: number) =>
      signed((f) => {
        const recipeId = f.data.steps[0]!.recipeId;
        const own = f.data.steps.filter((s) => s.recipeId === recipeId);
        const last = own[own.length - 1]!;
        for (let i = own.length; i < total; i += 1) {
          f.data.steps.push({
            ...last,
            id: `00000000-0000-4000-8000-0000000c${String(i).padStart(4, '0')}`,
            name: `Extra ${i}`,
            kind: 'other',
            anchor: { type: 'sequential' },
            folds: null,
            position: 100 + i,
          });
        }
        f.counts.steps = f.data.steps.length;
      });
    const codes100 = await detailCodes(await withSteps(PARENT_CAPS.stepsPerRecipe));
    expect(codes100).not.toContain('too_many_steps');
    expect(await detailCodes(await withSteps(PARENT_CAPS.stepsPerRecipe + 1))).toContain(
      'too_many_steps',
    );
  });

  it('ingredients per recipe: 200 are not flagged, 201 are', async () => {
    const withLines = (total: number) =>
      signed((f) => {
        const first = f.data.recipeIngredients[0]!;
        const own = f.data.recipeIngredients.filter((i) => i.recipeId === first.recipeId).length;
        for (let i = own; i < total; i += 1) {
          f.data.recipeIngredients.push({
            ...first,
            id: `00000000-0000-4000-8000-0000000d${String(i).padStart(4, '0')}`,
            name: `Line ${i}`,
            position: 100 + i,
          });
        }
        f.counts.recipeIngredients = f.data.recipeIngredients.length;
      });
    expect(await detailCodes(await withLines(PARENT_CAPS.ingredientsPerRecipe))).not.toContain(
      'too_many_ingredients',
    );
    expect(await detailCodes(await withLines(PARENT_CAPS.ingredientsPerRecipe + 1))).toContain(
      'too_many_ingredients',
    );
  });

  it('items per bake: 12 are not flagged, 13 are', async () => {
    const withItems = (total: number) =>
      signed((f) => {
        const first = f.data.bakeItems[0]!;
        for (let i = 1; i < total; i += 1) {
          f.data.bakeItems.push({
            ...first,
            id: `00000000-0000-4000-8000-0000000e${String(i).padStart(4, '0')}`,
          });
        }
        f.counts.bakeItems = f.data.bakeItems.length;
      });
    expect(await detailCodes(await withItems(PARENT_CAPS.itemsPerBake))).not.toContain(
      'too_many_items',
    );
    expect(await detailCodes(await withItems(PARENT_CAPS.itemsPerBake + 1))).toContain(
      'too_many_items',
    );
  });
});

describe('string caps', () => {
  it('names: 200 characters are kept, 201 are rejected (rejected, not silently cut)', async () => {
    const recipeName = (n: number) =>
      signed((f) => {
        f.data.recipes[0]!.name = 'a'.repeat(n);
      });
    const ok = await validateBackupText(await recipeName(200), env.sha256);
    expect(ok.backup.data.recipes[0]!.name).toHaveLength(200);
    expect(await codeOf(async () => validateBackupText(await recipeName(201), env.sha256))).toBe(
      'invalid',
    );
  });

  it('notes: 10,000 are kept, 10,001 rejected', async () => {
    const notes = (n: number) =>
      signed((f) => {
        f.data.recipes[0]!.notes = 'n'.repeat(n);
      });
    const ok = await validateBackupText(await notes(10_000), env.sha256);
    expect(ok.backup.data.recipes[0]!.notes).toHaveLength(10_000);
    expect(await codeOf(async () => validateBackupText(await notes(10_001), env.sha256))).toBe(
      'invalid',
    );
  });
});
