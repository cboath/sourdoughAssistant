/** SEC-RN09-02a: the app stops at the number of open bakes a backup can hold. */
import { PARENT_CAPS } from '../../backup/limits';
import { makeBake } from '../../live/__tests__/helpers';
import { createBakeService, TooManyOpenBakesError } from '../services/bakeService';
import { seededDb } from './helpers';

jest.setTimeout(30_000);

describe('open bake cap', () => {
  it('refuses to schedule one more than the backup limit, and counts only planned and active bakes', async () => {
    const db = await seededDb();
    const service = createBakeService(db.repos, () => undefined);
    for (let i = 0; i < PARENT_CAPS.openBakes - 1; i += 1) {
      await makeBake(db, { service, itemTag: String(i) });
    }
    // The last allowed one is fine.
    await makeBake(db, { service, itemTag: 'last' });
    await expect(makeBake(db, { service, itemTag: 'extra' })).rejects.toBeInstanceOf(
      TooManyOpenBakesError,
    );
    expect(await db.repos.bakes.list()).toHaveLength(PARENT_CAPS.openBakes);

    // Finishing one frees a slot.
    const [first] = await db.repos.bakes.list();
    await db.repos.bakes.update(first!.id, { status: 'completed' });
    await makeBake(db, { service, itemTag: 'again' });
  });
});
