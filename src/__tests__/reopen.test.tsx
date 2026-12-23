import React from 'react';
import { AppState } from 'react-native';
import { useAssistantLinks } from '../assistant/useAssistantLinks';
import { navigationRef } from '../navigation/navigationRef';
import { MAX_SUSPENDED_MS, useAutoLock, withAutoLockSuspended } from '../security/autoLock';
import { keyring } from '../store/session';
import { useVault } from '../store/vault';
import type { Item } from '../types';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- comes with jest-expo, which ships no types for it
const { act, create } = require('react-test-renderer');

jest.mock('expo-sqlite', () => ({})); // the phone's database, not needed here
const mockLinks: { openedWith: string | null; send?: (event: { url: string }) => void } = { openedWith: null };
jest.mock('expo-linking', () => ({
  getLinkingURL: () => mockLinks.openedWith,
  addEventListener: (_type: string, handler: (event: { url: string }) => void) => {
    mockLinks.send = handler;
    return { remove: () => (mockLinks.send = undefined) };
  },
}));

function run(hook: () => void) {
  function Host() {
    hook();
    return null;
  }
  let view: { unmount: () => void };
  act(() => {
    view = create(<Host />);
  });
  return () => act(() => view.unmount());
}

describe('links from the Search shortcut and Siri', () => {
  let navigate: jest.SpyInstance;
  beforeEach(() => {
    jest.spyOn(navigationRef, 'isReady').mockReturnValue(true);
    navigate = jest.spyOn(navigationRef, 'navigate').mockImplementation(() => undefined);
  });
  afterEach(() => {
    mockLinks.openedWith = null;
    jest.restoreAllMocks();
  });

  it('the same link works every time, not only the first', () => {
    const close = run(() => useAssistantLinks(true));
    for (let i = 0; i < 3; i++) act(() => mockLinks.send?.({ url: 'forward://search' }));
    expect(navigate.mock.calls).toEqual(Array(3).fill(['Search', { query: '' }]));
    act(() => mockLinks.send?.({ url: 'forward://dataUrl=forwardShareKey#text' })); // the share extension's own link
    expect(navigate).toHaveBeenCalledTimes(3);
    close();
  });

  it('a link that opened the app waits for the vault', () => {
    mockLinks.openedWith = 'forward://search?q=cafes';
    let ready = false;
    const Host = () => {
      useAssistantLinks(ready);
      return null;
    };
    let view: { update: (el: React.ReactElement) => void; unmount: () => void };
    act(() => {
      view = create(<Host />);
    });
    expect(navigate).not.toHaveBeenCalled();
    ready = true;
    act(() => view.update(<Host />));
    expect(navigate.mock.calls).toEqual([['Search', { query: 'cafes' }]]);
    act(() => view.unmount());
  });
});

describe('leaving the app and coming back', () => {
  let change: (state: string) => void;
  let now = 1_000_000;
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, handler: (state: string) => void) => {
      change = handler;
      return { remove: () => undefined };
    }) as unknown as typeof AppState.addEventListener);
  });
  afterEach(() => jest.restoreAllMocks());

  it('covers the vault at once, and says on return whether it is locking', () => {
    const lock = jest.fn();
    const onHide = jest.fn();
    const onForeground = jest.fn();
    const close = run(() => useAutoLock({ enabled: true, seconds: 60, lock, onHide, onForeground }));
    change('background');
    expect(onHide).toHaveBeenCalledTimes(1);
    now += 30_000;
    change('active');
    expect(lock).not.toHaveBeenCalled();
    expect(onForeground).toHaveBeenLastCalledWith(false);
    change('background');
    now += 60_000;
    change('active');
    expect(lock).toHaveBeenCalledTimes(1);
    expect(onForeground).toHaveBeenLastCalledWith(true);
    close();
  });

  it('one of our own sheets (a photo picker) holds the lock off, for two minutes at most', async () => {
    const lock = jest.fn();
    const onHide = jest.fn();
    const close = run(() => useAutoLock({ enabled: true, seconds: 0, lock, onHide }));
    const pick = async (ms: number) => {
      let choose: () => void = () => undefined;
      const sheet = withAutoLockSuspended(() => new Promise<void>(r => (choose = r)));
      change('background');
      now += ms;
      // The picker reports what was chosen before the app is back in front.
      choose();
      await sheet;
      change('active');
    };
    await pick(MAX_SUSPENDED_MS - 1);
    expect(onHide).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    await pick(MAX_SUSPENDED_MS);
    expect(lock).toHaveBeenCalledTimes(1);
    // Without a sheet, "lock at once" means at once.
    change('background');
    expect(onHide).toHaveBeenCalledTimes(1);
    expect(lock).toHaveBeenCalledTimes(2);
    close();
  });

  it('a vault that finishes opening after the app was left is covered, or locked', () => {
    const lock = jest.fn();
    const onHide = jest.fn();
    let enabled = false;
    let seconds = 60;
    const Host = () => {
      useAutoLock({ enabled, seconds, lock, onHide });
      return null;
    };
    let view: { update: (el: React.ReactElement) => void; unmount: () => void };
    act(() => {
      view = create(<Host />);
    });
    const unlockTooLate = (delay: number) => {
      enabled = false;
      seconds = delay;
      act(() => view.update(<Host />));
      change('background');
      enabled = true;
      act(() => view.update(<Host />));
    };
    unlockTooLate(60);
    expect(onHide).toHaveBeenCalledTimes(1);
    expect(lock).not.toHaveBeenCalled();
    now += 60_000;
    change('active');
    expect(lock).toHaveBeenCalledTimes(1);

    unlockTooLate(0);
    expect(lock).toHaveBeenCalledTimes(2);
    act(() => view.unmount());
  });
});

describe('Android closed the screen but kept the app in memory', () => {
  afterEach(() => jest.restoreAllMocks());

  it('the vault is locked and emptied before anything is drawn again', async () => {
    jest.spyOn(keyring, 'status').mockResolvedValue('ready' as Awaited<ReturnType<typeof keyring.status>>);
    jest.spyOn(keyring, 'getState').mockResolvedValue(null as unknown as Awaited<ReturnType<typeof keyring.getState>>);
    useVault.setState({ status: 'unlocked', onboarding: true, items: [{ id: 'a' } as Item], revealUntil: 5 });
    await useVault.getState().boot();
    expect(useVault.getState()).toMatchObject({ status: 'locked', onboarding: false, items: [], revealUntil: 0 });
  });
});
