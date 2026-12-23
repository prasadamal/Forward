import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { useVault } from '../store/vault';
import { ingestShare } from '../ingest/ingest';
import { nativeShareId } from '../ingest/shareParser';
import type { IncomingShare } from '../types';

const { addReopened } = require('../../plugins/withReopened');
const { addBackButton } = require('../../plugins/withBackButton');

jest.mock('expo-sqlite', () => ({})); // the phone's database, not needed here
const mockDone = jest.fn();
jest.mock('../share/shareDone', () => ({ shareDone: (id: string) => mockDone(id) }));
jest.mock('../store/session', () => ({ ...jest.requireActual('../store/session'), getSession: () => ({ repo: {} }) }));
jest.mock('../ingest/ingest', () => ({ ...jest.requireActual('../ingest/ingest'), ingestShare: jest.fn() }));

/** The start class exactly as Expo generates it, so an Expo update that changes it is noticed here first. */
const fromExpo = execFileSync('tar', [
  '-xzOf',
  require.resolve('expo/template.tgz'),
  'package/android/app/src/main/java/com/helloworld/MainActivity.kt',
]).toString();

describe('opened again after Android had closed the app', () => {
  it('the old share is taken away before anything looks at it, and the unsaved ones come back', () => {
    for (const out of [addReopened(fromExpo), addBackButton(addReopened(fromExpo)), addReopened(addBackButton(fromExpo))] as string[]) {
      expect(out).toMatch(
        /if \(savedInstanceState != null\) \{\s+intent = Intent\(Intent\.ACTION_MAIN\)\s+ExpoShareIntentSingleton\.restore\(savedInstanceState\)\s+\}\s+super\.onCreate\(null\)/,
      );
      expect(out).toMatch(/super\.onSaveInstanceState\(outState\)\s+ExpoShareIntentSingleton\.keep\(outState\)/);
      expect(out.match(/^import android\.content\.Intent$/gm)).toHaveLength(1);
      expect(out.match(/^import expo\.modules\.shareintent\.ExpoShareIntentSingleton$/gm)).toHaveLength(1);
    }
  });

  it('runs only once, and fails loudly if the start class changes', () => {
    const once: string = addReopened(fromExpo);
    expect(addReopened(once)).toBe(once);
    expect(() => addReopened('class MainActivity {}')).toThrow(/withReopened/);
  });

  it('the share library has what the start class calls', () => {
    const singleton = readFileSync(
      require.resolve('expo-share-intent/android/src/main/java/expo/modules/shareintent/ExpoShareIntentSingleton.kt'),
      'utf8',
    );
    expect(singleton).toContain('fun keep(state: Bundle)');
    expect(singleton).toContain('fun restore(state: Bundle)');
  });
});

describe('Android is told that a share is done only once it is saved', () => {
  const share: IncomingShare = { id: 'native-1', files: [], text: 'hello', receivedAt: 1 } as unknown as IncomingShare;
  const saving = ingestShare as jest.MockedFunction<typeof ingestShare>;
  beforeEach(() => {
    mockDone.mockClear();
    useVault.setState({ reload: async () => undefined });
  });

  it('after saving', async () => {
    saving.mockImplementation(async () => {
      expect(mockDone).not.toHaveBeenCalled();
      return [];
    });
    await useVault.getState().processShare(share);
    expect(mockDone.mock.calls).toEqual([['native-1']]);
  });

  it('not when saving failed: it is offered again', async () => {
    saving.mockRejectedValue(new Error('vault closed'));
    await expect(useVault.getState().processShare(share)).rejects.toThrow('vault closed');
    expect(mockDone).not.toHaveBeenCalled();
  });

  it('by the name Android gave it', () => {
    expect(nativeShareId({ id: 'native-1', text: 'hello', type: 'text' })).toBe('native-1');
    expect(nativeShareId('{"id":"native-2"}')).toBe('native-2');
    expect(nativeShareId({ text: 'hello' })).toBeUndefined();
  });
});
