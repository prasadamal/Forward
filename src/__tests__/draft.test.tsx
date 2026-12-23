import React from 'react';
import { AppState } from 'react-native';
import { configureConnection, migrate } from '../db/schema';
import { navigationRef } from '../navigation/navigationRef';
import { closeSession, keyring, openSession } from '../store/session';
import { Draft, DraftFields, forgetDraft, readDraft, useDraftAgain, useKeepDraft } from '../store/draft';
import { useVault } from '../store/vault';
import { SqlJsDatabase } from '../testing/sqljsDatabase';

/** What was being written when the app was left is there again after unlocking. */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- comes with jest-expo, which ships no types for it
const { act, create } = require('react-test-renderer');

jest.mock('expo-sqlite', () => ({})); // the phone's database: sql.js stands in for it below
const mockOpen: () => Promise<SqlJsDatabase> = jest.fn();
jest.mock('../db/vaultDatabase', () => ({ openVaultDatabase: () => mockOpen(), deleteVaultDatabase: async () => undefined }));

const note = (text: string): Draft => ({ type: 'note', folderId: 'goa', fields: { title: '', text } as DraftFields });
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise<void>(r => setImmediate(r)); });

let db: SqlJsDatabase;
let writing: Draft | null;
const leave: ((state: string) => void)[] = [];
let page: { unmount: () => void } | null;

const unlock = async () => {
  await openSession(new Uint8Array(32).fill(7));
  useVault.setState({ status: 'unlocked' });
};
const openPage = () => {
  const Page = () => {
    useKeepDraft(() => writing);
    return null;
  };
  act(() => {
    page = create(<Page />);
  });
};
const closePage = () => act(() => page?.unmount());
const leaveApp = async () => {
  leave.forEach(tell => tell('background'));
  await settle();
};

beforeEach(async () => {
  db = await SqlJsDatabase.create();
  await configureConnection(db);
  await migrate(db);
  db.close = async () => undefined; // the same vault is opened again below
  (mockOpen as jest.Mock).mockResolvedValue(db);
  writing = null;
  jest.spyOn(keyring, 'getState').mockResolvedValue(null);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, tell: (state: string) => void) => {
    leave.push(tell);
    return { remove: () => leave.splice(leave.indexOf(tell), 1) };
  }) as unknown as typeof AppState.addEventListener);
  await unlock();
});

afterEach(async () => {
  await closeSession();
  jest.restoreAllMocks();
});

it('is kept when the app is left and locks, and gone once it is saved', async () => {
  openPage();
  await leaveApp();
  expect(await readDraft()).toBeNull(); // nothing written, nothing kept

  writing = note('Leaves at 9');
  await leaveApp();
  await useVault.getState().lock();
  closePage(); // the lock takes the page away
  await settle();
  expect(await readDraft()).toBeNull(); // locked: nothing can be read

  await unlock();
  expect(await readDraft()).toEqual(note('Leaves at 9'));
  openPage();
  writing = note('Leaves at 9, platform 2');
  await leaveApp(); // away again, back in time, and then saved
  await forgetDraft();
  expect(await readDraft()).toBeNull();
  closePage();
});

it('is dropped when its page is left with "Discard", also after a short while away', async () => {
  openPage();
  writing = note('Never mind');
  await leaveApp();
  expect(await readDraft()).not.toBeNull();
  closePage();
  await settle();
  expect(await readDraft()).toBeNull();
});

it('is kept by a vault that locks at the same moment', async () => {
  // "Lock at once": the lock is asked for first, and must wait for the draft.
  leave.push(() => void useVault.getState().lock());
  openPage();
  writing = note('One last thing');
  await leaveApp();
  leave.shift();
  closePage();
  await settle();
  expect(useVault.getState().status).toBe('locked');
  await unlock();
  expect(await readDraft()).toEqual(note('One last thing'));
});

it('opens again after unlocking, once, and lets a share go first', async () => {
  openPage();
  writing = note('Leaves at 9');
  await leaveApp();
  await useVault.getState().lock();
  closePage();
  await settle();
  await unlock();

  let pages = 1;
  jest.spyOn(navigationRef, 'isReady').mockReturnValue(true);
  jest.spyOn(navigationRef, 'getRootState').mockImplementation(() => ({ index: pages }) as ReturnType<typeof navigationRef.getRootState>);
  const navigate = jest.spyOn(navigationRef, 'navigate').mockImplementation(() => undefined);
  let moves = 0;
  const App = () => {
    useDraftAgain(true, moves);
    return null;
  };
  let app: { update: (el: React.ReactElement) => void; unmount: () => void };
  act(() => {
    app = create(<App />);
  });
  await settle();
  expect(navigate).not.toHaveBeenCalled(); // the shared thing is on top

  const move = async (open: number) => {
    pages = open;
    moves++;
    act(() => app.update(<App />));
    await settle();
  };
  await move(0);
  expect(navigate.mock.calls).toEqual([
    ['EditItem', { type: 'note', itemId: undefined, folderId: 'goa', draft: note('Leaves at 9').fields }],
  ]);
  await move(0);
  expect(navigate).toHaveBeenCalledTimes(1);
  act(() => app.unmount());
});
