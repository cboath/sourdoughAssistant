/** RECIPE-LIST overflow: "Import recipe" (DS-02 section 5.2, RN-09 follow-up) through `useStartImport`. */
import { configure, fireEvent, waitFor } from '@testing-library/react-native';
import { pressHeaderRightByTestId } from '../../../__tests__/helpers/header';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { useImportSession } from '../../backup/store';
import { RecipeListScreen } from '../components/RecipeListScreen';

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(30_000);

jest.mock(
  'expo-router',
  () => jest.requireActual('../../../__tests__/helpers/mockRouter').mockExpoRouter,
);
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

const picker = jest.requireMock('expo-document-picker') as { getDocumentAsync: jest.Mock };

afterEach(() => {
  clearClients();
  routerSpies.reset();
  useImportSession.getState().clear();
  picker.getDocumentAsync.mockReset();
});

const pressOverflow = () => pressHeaderRightByTestId('recipes-overflow');

describe('recipe list overflow', () => {
  it('has a "More options" button that opens a menu with "Import recipe"', async () => {
    const list = await renderScreen(<RecipeListScreen />, { seed: true });
    await list.findByText('Whole wheat loaf');
    await pressOverflow();
    expect(await list.findByText('Import recipe')).toBeTruthy();
  });

  it('runs the picker with the recipe intent and opens the import modal for a picked file', async () => {
    const list = await renderScreen(<RecipeListScreen />, { seed: true });
    await list.findByText('Whole wheat loaf');
    await pressOverflow();
    picker.getDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/r.json' }],
    });
    await fireEvent.press(await list.findByTestId('action-Import recipe'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith('/import'), {
      timeout: 3000,
    });
    expect(useImportSession.getState().session?.intent).toBe('recipe');
  });

  it('a cancelled picker opens nothing', async () => {
    const list = await renderScreen(<RecipeListScreen />, { seed: true });
    await list.findByText('Whole wheat loaf');
    await pressOverflow();
    picker.getDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: null });
    await fireEvent.press(await list.findByTestId('action-Import recipe'));
    await waitFor(() => expect(picker.getDocumentAsync).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    expect(routerSpies.push).not.toHaveBeenCalled();
  });
});
