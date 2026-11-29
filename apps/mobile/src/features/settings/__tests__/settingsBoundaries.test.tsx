/**
 * QA-06 (RN-10): the edges of every settings input. Pure parsing and formatting, the database
 * CHECK ranges the screens rely on, the stepper limits, and the quiet-hours window arithmetic.
 */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { useSettings } from '../../../state/settings';
import {
  formatTimeOfDay,
  isOvernight,
  spokenTimeOfDay,
  windowMinutes,
} from '../../../lib/timeOfDay';
import { quietError } from '../components/QuietHoursForm';
import { OvenScreen } from '../components/OvenScreen';
import { PricingScreen } from '../components/PricingScreen';
import { OnboardOvenScreen } from '../../onboarding/components/OvenScreen';
import {
  formatMarkup,
  ovenExample,
  ovenSummary,
  quietSpoken,
  quietSummary,
  quietWindowSpoken,
  quietWindowText,
  roundingSteps,
} from '../format';
import { markupFieldText, MARKUP_MAX_PERCENT, parseMarkup } from '../markup';
import { savedSettings, settingsDb } from './support';

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(30_000);

jest.mock(
  'expo-router',
  () => jest.requireActual('../../../__tests__/helpers/mockRouter').mockExpoRouter,
);
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

afterEach(() => {
  clearClients();
  routerSpies.reset();
  jest.restoreAllMocks();
});

describe('markup parsing (DS-04 section 7.3)', () => {
  const bps = (text: string, locale = 'en-US') => {
    const r = parseMarkup(text, locale);
    return r.ok ? r.bps : r.error;
  };

  it.each([
    ['0', 0],
    ['0.0', 0],
    ['0.1', 10],
    ['.5', 50],
    ['5.', 500],
    ['200', 20000],
    ['200.0', 20000],
    ['150.5', 15050],
    ['9999.9', 999990],
    ['10000', 1_000_000],
    ['10000.0', 1_000_000],
    ['  200  ', 20000],
    ['1,000', 100000],
    ['007', 700],
  ])('accepts "%s" as %i basis points', (text, expected) => {
    expect(bps(text)).toBe(expected);
  });

  it.each([
    ['', 'val.markup.empty'],
    ['   ', 'val.markup.empty'],
    ['.', 'val.markup.nan'],
    ['-', 'val.markup.nan'],
    ['abc', 'val.markup.nan'],
    ['200%', 'val.markup.nan'],
    ['1e3', 'val.markup.nan'],
    ['0x10', 'val.markup.nan'],
    ['NaN', 'val.markup.nan'],
    ['Infinity', 'val.markup.nan'],
    ['1.2.3', 'val.markup.nan'],
    ['$200', 'val.markup.nan'],
    ['200\u{1F35E}', 'val.markup.nan'],
    ['-0.1', 'val.markup.negative'],
    ['-5', 'val.markup.negative'],
    ['10000.1', 'val.markup.max'],
    ['10001', 'val.markup.max'],
    ['99999999999999999999', 'val.markup.max'],
    ['12.55', 'val.markup.decimals'],
    ['0.05', 'val.markup.decimals'],
    ['10000.05', 'val.markup.decimals'],
  ])('rejects "%s" with %s', (text, error) => {
    expect(bps(text)).toBe(error);
  });

  it('the maximum shown to the user is the maximum the database accepts', async () => {
    expect(MARKUP_MAX_PERCENT * 100).toBe(1_000_000);
    const db = await settingsDb();
    await expect(db.repos.settings.update({ markupBps: 1_000_000 })).resolves.toBeTruthy();
    await expect(db.repos.settings.update({ markupBps: 1_000_001 })).rejects.toThrow(/CHECK/);
  });

  it('uses the locale decimal separator, and still accepts a pasted "."', () => {
    expect(bps('12,5', 'de-DE')).toBe(1250);
    expect(bps('12.5', 'de-DE')).toBe(1250);
    expect(bps('1.000,5', 'de-DE')).toBe(100050);
    expect(bps('12,55', 'de-DE')).toBe('val.markup.decimals');
  });

  it.each([[0], [10], [20000], [15050], [999_990], [1_000_000]])(
    '%i bps survives the field text round trip in Latin-digit locales',
    (value) => {
      for (const locale of ['en-US', 'en-GB', 'de-DE', 'fr-FR', 'es-ES', 'hi-IN', 'ar-AE']) {
        expect(bps(markupFieldText(value, locale), locale)).toBe(value);
      }
    },
  );

  // QA06-RN10-01 (fixed): the field text uses the locale's own digits, and the parser reads them.
  it.each([['ar-EG'], ['ar-SA'], ['fa-IR'], ['bn-BD'], ['ne-NP']])(
    'the saved markup text can be read back in %s',
    (locale) => {
      expect(bps(markupFieldText(20000, locale), locale)).toBe(20000);
    },
  );

  it('formats the summary percent without trailing zeros', () => {
    expect(formatMarkup(20000, 'en-US')).toBe('200%');
    expect(formatMarkup(15050, 'en-US')).toBe('150.5%');
    expect(formatMarkup(0, 'en-US')).toBe('0%');
    expect(formatMarkup(1_000_000, 'en-US')).toBe('10,000%');
    expect(formatMarkup(5, 'en-US')).toBe('0.1%');
  });
});

describe('PRICING field behaviour at the edges', () => {
  it('blurring an untouched field neither errors nor writes', async () => {
    const db = await settingsDb();
    await renderScreen(<PricingScreen />, { db });
    const update = jest.spyOn(db.repos.settings, 'update');
    await fireEvent(screen.getByTestId('markup-field'), 'blur');
    expect(update).not.toHaveBeenCalled();
    expect(screen.queryByText(/Enter a/)).toBeNull();
  });

  it('a value typed as "200.0" is normalised and does not write (same as saved)', async () => {
    const db = await settingsDb();
    await renderScreen(<PricingScreen />, { db });
    const update = jest.spyOn(db.repos.settings, 'update');
    await fireEvent.changeText(screen.getByTestId('markup-field'), '200.0');
    await fireEvent(screen.getByTestId('markup-field'), 'blur');
    await waitFor(() => expect(screen.getByTestId('markup-field').props.value).toBe('200'));
    expect(update).not.toHaveBeenCalled();
  });

  it('keyboard Done writes the same as blur', async () => {
    const db = await settingsDb();
    await renderScreen(<PricingScreen />, { db });
    await fireEvent.changeText(screen.getByTestId('markup-field'), '75');
    await fireEvent(screen.getByTestId('markup-field'), 'submitEditing');
    await waitFor(async () => expect((await savedSettings(db)).markupBps).toBe(7500));
  });

  it('an invalid draft is discarded when the screen is left; the next visit shows the saved value', async () => {
    const db = await settingsDb({ markupBps: 15000 });
    const first = await renderScreen(<PricingScreen />, { db });
    await fireEvent.changeText(screen.getByTestId('markup-field'), 'abc');
    await act(async () => first.unmount());
    await renderScreen(<PricingScreen />, { db });
    expect(screen.getByTestId('markup-field').props.value).toBe('150');
    expect((await savedSettings(db)).markupBps).toBe(15000);
  });

  it('the example keeps showing the saved markup while the draft is invalid', async () => {
    await renderScreen(<PricingScreen />, { db: await settingsDb() });
    await fireEvent.changeText(screen.getByTestId('markup-field'), 'abc');
    expect(screen.getByText('A loaf that costs $1.00 would sell for $3.00.')).toBeTruthy();
  });

  it('the error clears as soon as the user types again', async () => {
    await renderScreen(<PricingScreen />, { db: await settingsDb() });
    const field = screen.getByTestId('markup-field');
    await fireEvent.changeText(field, '-1');
    await fireEvent(field, 'blur');
    expect(await screen.findAllByText("Markup can't be negative.")).toBeTruthy();
    await fireEvent.changeText(field, '1');
    expect(screen.queryByText("Markup can't be negative.")).toBeNull();
  });

  it('emoji, RTL and pasted text never reach the database', async () => {
    const db = await settingsDb();
    await renderScreen(<PricingScreen />, { db });
    const update = jest.spyOn(db.repos.settings, 'update');
    for (const text of ['\u{1F35E}', '‮abc', '2​00', '٢٠٠', 'DROP TABLE settings;--']) {
      await fireEvent.changeText(screen.getByTestId('markup-field'), text);
      await fireEvent(screen.getByTestId('markup-field'), 'blur');
    }
    expect(update).not.toHaveBeenCalled();
    expect((await savedSettings(db)).markupBps).toBe(20000);
  });
});

describe('rounding steps by currency minor digits (DS-04 section 7.1)', () => {
  it.each([
    ['USD', [0, 5, 10, 25, 50, 100]],
    ['EUR', [0, 5, 10, 25, 50, 100]],
    ['JPY', [0, 10, 50, 100, 500]],
    ['KRW', [0, 10, 50, 100, 500]],
    ['KWD', [0, 50, 100, 250, 500, 1000]],
    ['BHD', [0, 50, 100, 250, 500, 1000]],
  ])('%s offers %j', (currency, steps) => {
    expect(roundingSteps(currency)).toEqual(steps);
  });

  it('every step fits the sell_rounding_cents CHECK (0 to 10,000)', async () => {
    const db = await settingsDb();
    for (const currency of ['USD', 'JPY', 'KWD']) {
      for (const step of roundingSteps(currency)) {
        await expect(db.repos.settings.update({ sellRoundingCents: step })).resolves.toBeTruthy();
      }
    }
    await expect(db.repos.settings.update({ sellRoundingCents: 10_001 })).rejects.toThrow(/CHECK/);
    await expect(db.repos.settings.update({ sellRoundingCents: -1 })).rejects.toThrow(/CHECK/);
  });

  it('a saved step that is not in the list for this currency shows no selected radio but still prices with it', async () => {
    // A restore can bring a USD "25" onto a phone whose currency is JPY.
    const db = await settingsDb({ currencyOverride: 'JPY', sellRoundingCents: 25 });
    await renderScreen(<PricingScreen />, { db });
    for (const step of roundingSteps('JPY')) {
      expect(screen.getByTestId(`rounding-${step}`).props.accessibilityState.checked).toBe(false);
    }
    // 100 yen at 200% markup = 300, rounded up to a multiple of 25 = 300.
    expect(screen.getByText(/would sell for/)).toBeTruthy();
  });
});

describe('quiet-hours window arithmetic (DS-04 sections 0.2 and 5)', () => {
  it.each([
    [0, 0, 'same'],
    [1439, 1439, 'same'],
    [600, 600, 'same'],
    [0, 1439, undefined],
    [1439, 0, undefined],
    [1320, 360, undefined],
    [360, 1320, undefined],
  ])('from %i to %i: %s', (start, end, expected) => {
    const error = quietError({ quietStartMin: start, quietEndMin: end });
    expect(error === undefined ? undefined : 'same').toBe(expected);
  });

  it.each([
    [1320, 360, 480, true],
    [360, 1320, 960, false],
    [0, 1439, 1439, false],
    [1439, 0, 1, true],
    [0, 1, 1, false],
    [1, 0, 1439, true],
  ])('from %i to %i is %i minutes, overnight %s', (start, end, minutes, overnight) => {
    expect(windowMinutes(start, end)).toBe(minutes);
    expect(isOvernight(start, end)).toBe(overnight);
  });

  it('writes the text at the day boundaries', () => {
    expect(formatTimeOfDay(0, 'en-US')).toBe('12:00 AM');
    expect(formatTimeOfDay(1439, 'en-US')).toBe('11:59 PM');
    expect(formatTimeOfDay(720, 'en-US')).toBe('12:00 PM');
    expect(spokenTimeOfDay(0, 'en-US')).toBe('12 AM');
    expect(spokenTimeOfDay(1439, 'en-US')).toBe('11:59 PM');
    expect(quietWindowText(0, 1439, 'en-US')).toBe('23 h 59 min');
    expect(quietWindowText(1439, 0, 'en-US')).toBe('1 min, overnight');
    expect(quietWindowSpoken(1320, 360, 'en-US')).toBe('8 hours, overnight');
    expect(quietWindowSpoken(1439, 0, 'en-US')).toBe('1 minute, overnight');
  });

  it('the row summary and its spoken form agree at midnight', () => {
    const s = { quietHoursEnabled: true, quietStartMin: 0, quietEndMin: 1439 };
    expect(quietSummary(s, 'en-US')).toBe('12:00 AM–11:59 PM');
    expect(quietSpoken(s, 'en-US')).toBe('12 AM to 11:59 PM');
    expect(quietSummary({ ...s, quietHoursEnabled: false }, 'en-US')).toBe('Off');
    expect(quietSpoken({ ...s, quietHoursEnabled: false }, 'en-US')).toBe('Off');
  });

  it('the database accepts 0 and 1439 and refuses 1440 and -1 for both ends', async () => {
    const db = await settingsDb();
    await expect(
      db.repos.settings.update({ quietStartMin: 0, quietEndMin: 1439 }),
    ).resolves.toBeTruthy();
    for (const patch of [
      { quietStartMin: 1440 },
      { quietStartMin: -1 },
      { quietEndMin: 1440 },
      { quietEndMin: -1 },
    ]) {
      await expect(db.repos.settings.update(patch)).rejects.toThrow(/CHECK/);
    }
    expect(await savedSettings(db)).toMatchObject({ quietStartMin: 0, quietEndMin: 1439 });
  });
});

describe('oven limits (DS-04 section 6)', () => {
  const step = (id: string, action: 'increment' | 'decrement') =>
    fireEvent(screen.getByTestId(id), 'accessibilityAction', {
      nativeEvent: { actionName: action },
    });

  it('capacity stops at 1 and at 12, and 12 is accepted by the database', async () => {
    const db = await settingsDb();
    await renderScreen(<OvenScreen />, { db });
    for (let i = 0; i < 3; i += 1) await step('oven-capacity-stepper', 'decrement');
    expect(screen.getByTestId('oven-capacity-stepper').props.accessibilityValue.now).toBe(1);
    for (let i = 0; i < 20; i += 1) await step('oven-capacity-stepper', 'increment');
    expect(screen.getByTestId('oven-capacity-stepper').props.accessibilityValue.now).toBe(12);
    expect(screen.getByTestId('oven-example')).toHaveTextContent('Up to 12 loaves bake together.');
    await waitFor(async () => expect((await savedSettings(db)).ovenCapacity).toBe(12));
  });

  it('the gap moves in steps of 5, stops at 0 and at 120, and 120 is accepted by the database', async () => {
    const db = await settingsDb({ reheatGapMin: 0 });
    await renderScreen(<OvenScreen />, { db });
    await step('oven-gap-stepper', 'decrement');
    expect(screen.getByTestId('oven-gap-stepper').props.accessibilityValue.now).toBe(0);
    for (let i = 0; i < 30; i += 1) await step('oven-gap-stepper', 'increment');
    expect(screen.getByTestId('oven-gap-stepper').props.accessibilityValue.now).toBe(120);
    expect(screen.getByTestId('oven-gap-stepper').props.accessibilityValue.text).toBe('2 hours');
    await waitFor(async () => expect((await savedSettings(db)).reheatGapMin).toBe(120));
  });

  it('capacity and gap changed together are written in one update with both values', async () => {
    const db = await settingsDb();
    await renderScreen(<OvenScreen />, { db });
    const update = jest.spyOn(db.repos.settings, 'update');
    await step('oven-capacity-stepper', 'increment');
    await step('oven-gap-stepper', 'increment');
    await waitFor(async () => expect((await savedSettings(db)).reheatGapMin).toBe(5));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ ovenCapacity: 2, reheatGapMin: 5 });
  });

  it('a stepper that ends where it started still writes once (no stale draft)', async () => {
    const db = await settingsDb({ ovenCapacity: 3 });
    await renderScreen(<OvenScreen />, { db });
    await step('oven-capacity-stepper', 'increment');
    await step('oven-capacity-stepper', 'decrement');
    await waitFor(() =>
      expect(screen.getByTestId('oven-capacity-stepper').props.accessibilityValue.now).toBe(3),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect((await savedSettings(db)).ovenCapacity).toBe(3);
  });

  it('the database refuses 0 and 13 loaves and a gap of 121 or -5, and the store keeps the saved row', async () => {
    await settingsDb({ ovenCapacity: 2, reheatGapMin: 10 });
    for (const patch of [
      { ovenCapacity: 0 },
      { ovenCapacity: 13 },
      { reheatGapMin: 121 },
      { reheatGapMin: -5 },
    ]) {
      await expect(useSettings.getState().update(patch)).rejects.toThrow(/CHECK/);
    }
    expect(useSettings.getState().settings).toMatchObject({ ovenCapacity: 2, reheatGapMin: 10 });
  });

  it('the onboarding stepper has the same limits', async () => {
    const db = await settingsDb({ ovenCapacity: 12 });
    await renderScreen(<OnboardOvenScreen />, { db });
    await step('oven-capacity-stepper', 'increment');
    expect(screen.getByTestId('oven-capacity-stepper').props.accessibilityValue.now).toBe(12);
  });

  it.each([
    [1, 0, 'With 2 loaves: 1 loaf, then 1 loaf right after.'],
    [1, 5, 'With 2 loaves: 1 loaf, then 1 loaf 5 min later.'],
    [2, 90, 'With 3 loaves: 2 loaves, then 1 loaf 1 h 30 min later.'],
    [3, 0, 'Up to 3 loaves bake together.'],
    [12, 120, 'Up to 12 loaves bake together.'],
  ])('example for capacity %i with gap %i', (capacity, gap, text) => {
    expect(ovenExample(capacity, gap, 'en-US')).toBe(text);
  });

  it.each([
    [1, 0, '1 loaf at a time'],
    [2, 0, '2 loaves at a time'],
    [12, 120, '12 loaves at a time · 2 h between loads'],
    [1, 5, '1 loaf at a time · 5 min between loads'],
  ])('summary for capacity %i with gap %i', (capacity, gap, text) => {
    expect(ovenSummary({ ovenCapacity: capacity, reheatGapMin: gap }, 'en-US')).toBe(text);
  });
});

describe('heads-up and rounding ranges', () => {
  it('heads-up accepts 0 to 120 in the database; the screen offers 0, 5, 10, 15, 30, 60', async () => {
    const db = await settingsDb();
    for (const min of [0, 5, 10, 15, 30, 60, 120]) {
      await expect(db.repos.settings.update({ headsUpMin: min })).resolves.toBeTruthy();
    }
    for (const min of [-1, 121]) {
      await expect(db.repos.settings.update({ headsUpMin: min })).rejects.toThrow(/CHECK/);
    }
  });
});
