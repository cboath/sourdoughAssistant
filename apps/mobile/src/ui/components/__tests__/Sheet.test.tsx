/** Sheet drag-to-dismiss (DR1-29): a long or fast downward drag on the grabber closes through `onClose`. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { renderWithTheme } from '../../testing';
import { Sheet } from '../Sheet';

const touch = (dy: number, at: number, from = 0) => ({
  touchHistory: {
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: at,
    numberActiveTouches: 1,
    touchBank: [
      {
        touchActive: true,
        startPageX: 0,
        startPageY: 0,
        startTimeStamp: 0,
        currentPageX: 0,
        currentPageY: dy,
        currentTimeStamp: at,
        previousPageX: 0,
        previousPageY: from,
        previousTimeStamp: at - 1,
      },
    ],
  },
});

async function drag(dy: number, ms: number) {
  const area = screen.getByTestId('sheet-drag-area');
  const p = area.props;
  await act(async () => {
    p.onStartShouldSetResponder?.(touch(0, 1));
    p.onResponderGrant?.(touch(0, 1));
    p.onMoveShouldSetResponder?.(touch(dy / 2, ms / 2, 0));
    p.onResponderMove?.(touch(dy / 2, ms / 2, 0));
    p.onResponderMove?.(touch(dy, ms, dy / 2));
    p.onResponderRelease?.(touch(dy, ms, dy));
  });
}

describe('Sheet drag to dismiss', () => {
  const open = async (onClose: () => void) =>
    renderWithTheme(
      <Sheet visible onClose={onClose} title="Pick one">
        <Text>Body</Text>
      </Sheet>,
    );

  it('closes after a long drag down', async () => {
    const onClose = jest.fn();
    await open(onClose);
    await drag(160, 400);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes after a short, fast flick down', async () => {
    const onClose = jest.fn();
    await open(onClose);
    await drag(60, 40);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('springs back after a short, slow drag, and ignores a drag up', async () => {
    const onClose = jest.fn();
    await open(onClose);
    await drag(40, 800);
    await drag(-120, 400);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Sheet is closable with a screen reader (DR3-03)', () => {
  it('the two-finger scrub (accessibility escape) closes it', async () => {
    const onClose = jest.fn();
    await renderWithTheme(
      <Sheet visible onClose={onClose} title="Pick one">
        <Text>Body</Text>
      </Sheet>,
    );
    screen.getByTestId('sheet-panel').props.onAccessibilityEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has a visible header button, "Close" by default', async () => {
    const onClose = jest.fn();
    await renderWithTheme(
      <Sheet visible onClose={onClose} title="Pick one">
        <Text>Body</Text>
      </Sheet>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('uses the label a sheet gives it ("Done" for pickers, "Cancel" for tasks)', async () => {
    await renderWithTheme(
      <Sheet visible onClose={() => undefined} title="Pick one" closeLabel="Done">
        <Text>Body</Text>
      </Sheet>,
    );
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('the title stays its own heading stop, apart from the button', async () => {
    await renderWithTheme(
      <Sheet visible onClose={() => undefined} title="Pick one">
        <Text>Body</Text>
      </Sheet>,
    );
    expect(screen.getByRole('header', { name: 'Pick one' })).toBeTruthy();
  });

  it('pins a footer under the content', async () => {
    await renderWithTheme(
      <Sheet visible onClose={() => undefined} title="Pick one" footer={<Text>Pinned</Text>}>
        <Text>Body</Text>
      </Sheet>,
    );
    expect(screen.getByText('Pinned')).toBeTruthy();
  });
});
