import React from 'react';
import { Platform, TextInput } from 'react-native';
import { SearchField, TextField } from '../ui/primitives';
import { SETTLED_MS } from '../ui/useOpenFocused';

/** A box that opens with the keyboard up must not get it before it has settled: Android would drop what is typed. */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- comes with jest-expo, which ships no types for it
const { act, create } = require('react-test-renderer');

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null })); // loads a font file, which tests have no use for

const os = Platform.OS;
let page: { root: { findByType: (type: unknown) => { props: { autoFocus?: boolean }; instance: { focus: jest.Mock } } }; unmount: () => void };
let focus: jest.Mock;

const open = (box: React.ReactElement) => {
  act(() => {
    page = create(box);
  });
  focus = page.root.findByType(TextInput).instance.focus;
  focus.mockClear();
};
const wait = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(null as never);
});
afterEach(() => {
  act(() => page.unmount());
  Platform.OS = os;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const boxes: [string, (on?: boolean) => React.ReactElement][] = [
  ['the password box', on => <TextField label="Password" secure autoFocus={on} value="" />],
  ['the folder name box', on => <SearchField placeholder="Folder name" autoFocus={on} value="" onChangeText={() => undefined} />],
];

describe.each(boxes)('%s', (_name, box) => {
  it('gets the keyboard on Android once it has settled, and only once', () => {
    Platform.OS = 'android';
    open(box(true));
    expect(page.root.findByType(TextInput).props.autoFocus).toBe(false);
    wait(SETTLED_MS - 1);
    expect(focus).not.toHaveBeenCalled();
    wait(5000);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('is left alone when it did not ask for the keyboard', () => {
    Platform.OS = 'android';
    open(box());
    wait(5000);
    expect(focus).not.toHaveBeenCalled();
  });

  it('does not take the keyboard from a box tapped in the meantime', () => {
    Platform.OS = 'android';
    open(box(true));
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({} as never);
    wait(5000);
    expect(focus).not.toHaveBeenCalled();
  });

  it('opens focused as before on an iPhone', () => {
    Platform.OS = 'ios';
    open(box(true));
    expect(page.root.findByType(TextInput).props.autoFocus).toBe(true);
    wait(5000);
    expect(focus).not.toHaveBeenCalled();
  });
});
