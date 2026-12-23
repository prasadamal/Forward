import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Bill,
  BlobKind,
  DEFAULT_SETTINGS,
  Folder,
  IncomingShare,
  Item,
  ItemSecret,
  MoneyEntry,
  Occasion,
  PayMethod,
  StoredBlob,
  VaultSettings,
} from '../types';
import { BiometricUnlockResult, KeyringState, PasscodeKind, UnlockResult } from '../security/keyring';
import {
  closeSession,
  eraseEverything,
  getSession,
  hasSession,
  keepOpen,
  keyring,
  openSession,
  savePendingChanges,
  stillSaving,
} from './session';
import { Alert } from 'react-native';
import {
  BillPatch,
  FolderPatch,
  ItemPatch,
  MoneyPatch,
  NewBillInput,
  NewItemInput,
  NewMoneyInput,
  NewOccasionInput,
  OccasionPatch,
  VaultRepository,
} from '../db/repository';
import { autopayCatchUp, billNextDue } from '../bills/plan';
import { categoryForBill } from '../money/categories';
import { paidThisCycle, settles } from '../money/plan';
import { serviceByKey } from '../bills/services';
import { watchServiceOf } from '../bills/watch';
import { ensureReminderPermission } from '../reminders/notifications';
import { MergeResult, WrongBackupPasswordError } from '../db/backup';
import { deleteExportedBackup, readBackupFile, writeBackupFile } from '../db/backupFile';
import { importLegacyData } from '../db/legacyImport';
import { enrichLink, IngestDeps, IngestOutcome, ingestShare } from '../ingest/ingest';
import { fetchLinkPreview } from '../ingest/linkPreview';
import {
  clearLeftoverShares,
  clearLeftoverTempFiles,
  deleteImportedCopy,
  downloadThumbnail,
  fileSize,
  prepareImage,
  readFileBytes,
  readFileChunks,
  writeTempFileStreamed,
} from '../ingest/media';
import { autoFileItem, classifyInputFor, pruneEmptyAutoFolders } from '../organizer/fileItem';
import { buildTree, uniqueChildName } from '../folders/tree';
import { folderColor } from '../constants/palette';
import { withAutoLockSuspended } from '../security/autoLock';
import { clearPendingSecret } from '../security/clipboard';
import { shareDone } from '../share/shareDone';
import { clearThumbCache } from './thumbs';
import { normalizePhrase } from '../organizer/text';
import { scanFiles } from '../import/detect';
import { readSourceFiles } from '../import/zip';
import { ImportOptions, ImportResult, saveImport } from '../import/save';
import { ImportGroup, ImportScan } from '../import/types';

export type VaultStatus = 'booting' | 'setup' | 'locked' | 'unlocked' | 'orphaned' | 'failed';

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const REVEAL_GRACE_MS = 60 * 1000;

/** Imported links waiting for their title and picture. Cleared on lock. */
const enrichQueue: string[] = [];
let enrichRunning = false;
/** Until the first boot(): nothing can have been shared into this run of the app before it. */
let justStarted = true;

/** What the store holds of the vault, while it is closed. */
const NOTHING = { folders: [], items: [], bills: [], money: [], occasions: [], revealUntil: 0 };

interface VaultStore {
  status: VaultStatus;
  failure: string | null;
  keyringState: KeyringState | null;
  folders: Folder[];
  items: Item[];
  bills: Bill[];
  /** Spending, income, card bill payments and money between people, newest first. */
  money: MoneyEntry[];
  /** Birthdays and anniversaries. */
  occasions: Occasion[];
  settings: VaultSettings;
  pendingShares: IncomingShare[];
  /** Secrets may be shown without asking again until this time. */
  revealUntil: number;
  /** One-off message for the user (e.g. "Imported 12 notes"). */
  notice: string | null;
  /** True while first-run setup is still showing (biometrics/tips steps). */
  onboarding: boolean;

  boot: () => Promise<void>;
  setOnboarding: (on: boolean) => void;
  setupVault: (passcode: string, kind: PasscodeKind) => Promise<void>;
  unlockWithPasscode: (passcode: string) => Promise<UnlockResult>;
  unlockWithBiometrics: () => Promise<BiometricUnlockResult>;
  lock: () => Promise<void>;
  eraseVault: () => Promise<void>;
  setBiometrics: (enabled: boolean) => Promise<boolean>;
  changePasscode: (passcode: string, kind: PasscodeKind) => Promise<void>;
  verifyPasscode: (passcode: string) => Promise<boolean>;
  /** Why verifyPasscode said no, for the screen: wrong, or too many tries for now. */
  passcodeProblem: () => string;
  markRevealed: () => void;
  dismissNotice: () => void;

  reload: () => Promise<void>;
  createFolder: (input: { parentId: string | null; name: string; emoji?: string; keywords?: string[] }) => Promise<Folder>;
  updateFolder: (id: string, patch: FolderPatch) => Promise<void>;
  moveFolder: (id: string, parentId: string | null) => Promise<void>;
  deleteFolder: (id: string, items: 'keep' | 'trash') => Promise<void>;

  createItem: (input: NewItemInput, options?: { autoFile?: boolean }) => Promise<Item>;
  updateItem: (id: string, patch: ItemPatch) => Promise<void>;
  setItemFolders: (id: string, folderIds: string[]) => Promise<void>;
  refileItem: (id: string) => Promise<void>;
  togglePin: (id: string) => Promise<void>;
  trashItems: (ids: string[]) => Promise<void>;
  restoreItems: (ids: string[]) => Promise<void>;
  deleteItemsForever: (ids: string[]) => Promise<void>;
  emptyTrash: () => Promise<void>;
  getSecret: (id: string) => Promise<ItemSecret | null>;
  setSecret: (id: string, secret: ItemSecret | null) => Promise<void>;
  getBlob: (id: string, kind: BlobKind) => Promise<StoredBlob | null>;
  /** Decrypts a stored file to a temporary file (piece by piece), for sharing or playing. Delete it after use. */
  openBlobAsFile: (id: string, name: (mime: string) => string) => Promise<{ uri: string; mime: string } | null>;
  enrich: (id: string) => void;

  updateSettings: (patch: Partial<VaultSettings>) => Promise<void>;

  createBill: (input: NewBillInput) => Promise<Bill>;
  updateBill: (id: string, patch: BillPatch) => Promise<void>;
  deleteBill: (id: string) => Promise<void>;
  /** Marks the current due date paid and moves to the next one. Returns the bill as it is now. */
  markBillPaid: (id: string) => Promise<Bill | undefined>;
  undoBillPayment: (id: string) => Promise<boolean>;
  /**
   * Pays towards a bill's current due date (all of it or a part). The money lands in spending (or, for
   * a credit card, as a card bill payment), and once the due date is fully paid the bill moves on.
   */
  payBill: (id: string, payment: { amount?: number; method?: PayMethod; cardItemId?: string; at?: number }) => Promise<Bill | undefined>;
  addMoney: (inputs: NewMoneyInput[]) => Promise<string[]>;
  updateMoney: (id: string, patch: MoneyPatch) => Promise<void>;
  deleteMoney: (ids: string[]) => Promise<void>;
  /** A folder Adukku keeps for itself ("Tickets", "Documents"), created on first use. */
  ensureSmartFolder: (key: string, name: string, emoji: string) => Promise<string>;
  addOccasions: (inputs: NewOccasionInput[]) => Promise<number>;
  updateOccasion: (id: string, patch: OccasionPatch) => Promise<void>;
  deleteOccasion: (id: string) => Promise<void>;
  /** "Want to watch" on a streaming service: a note filed under Watchlist › <service>. */
  addToWatchlist: (service: string, title: string) => Promise<Item>;
  setWatch: (itemId: string, service: string | null) => Promise<void>;
  setWatched: (itemId: string, watched: boolean) => Promise<void>;

  enqueueShare: (share: IncomingShare) => void;
  takeShare: (id: string) => IncomingShare | undefined;
  processShare: (share: IncomingShare) => Promise<IngestOutcome[]>;

  /** Reads a file picked for "Import from other apps". The picked copy is deleted afterwards. */
  scanImportFile: (uri: string, name: string) => Promise<ImportScan>;
  runImport: (groups: ImportGroup[], options: ImportOptions, onProgress?: (done: number, total: number) => void) => Promise<ImportResult>;
  /** Fetches titles and pictures for many links, one at a time, in the background. */
  enrichMany: (ids: string[]) => void;

  exportBackup: (password: string) => Promise<string>;
  /** Deletes the picked copy afterwards, except when only the password was wrong. */
  importBackup: (uri: string, password: string) => Promise<MergeResult>;
}

/** Actions that change the vault (or copy it): a lock that comes meanwhile lets them finish. See keepOpen. */
const CHANGES = [
  'createFolder', 'updateFolder', 'moveFolder', 'deleteFolder', 'ensureSmartFolder',
  'createItem', 'updateItem', 'setItemFolders', 'refileItem', 'setSecret',
  'trashItems', 'restoreItems', 'deleteItemsForever', 'emptyTrash', 'updateSettings',
  'createBill', 'updateBill', 'deleteBill', 'payBill', 'undoBillPayment',
  'addMoney', 'updateMoney', 'deleteMoney', 'addOccasions', 'updateOccasion', 'deleteOccasion',
  'addToWatchlist', 'setWatch', 'setWatched', 'processShare', 'runImport', 'exportBackup', 'importBackup',
] as const satisfies readonly (keyof VaultStore)[];

function finishBehindLock(store: VaultStore): VaultStore {
  const actions = store as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  for (const name of CHANGES) {
    const change = actions[name];
    actions[name] = (...args) => keepOpen(() => change(...args));
  }
  return store;
}

function ingestDeps(get: () => VaultStore): IngestDeps {
  const { repo } = getSession();
  return {
    repo,
    settings: () => get().settings,
    fetchPreview: url => fetchLinkPreview(url),
    downloadThumbnail,
    prepareImage,
    readFileBytes,
    readFileChunks: uri => readFileChunks(uri),
    fileSize,
    deleteImportedCopy,
    now: () => Date.now(),
    onChange: () => scheduleReload(get),
  };
}

let reloadTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleReload(get: () => VaultStore) {
  if (reloadTimer) return;
  reloadTimer = setTimeout(() => {
    reloadTimer = null;
    if (hasSession()) void get().reload();
  }, 60);
}

/** How a bill's payment shows in spending. */
function billMethod(bill: Bill): PayMethod {
  return bill.payMethod ?? (bill.autopay && bill.cardItemId && bill.kind !== 'card' ? 'card' : 'upi');
}

/** Auto-pay bills whose due date has come are marked paid (on their due date), and land in spending. */
async function catchUpAutopay(repo: VaultRepository, now: number): Promise<Bill[]> {
  let bills = await repo.listBills();
  let changed = false;
  for (const bill of bills) {
    const r = autopayCatchUp(bill, now);
    if (!r) continue;
    await repo.recordPayments(
      bill.id,
      r.paidDueDates.map(dueAt => ({ dueAt, paidAt: Math.min(dueAt, now), amount: bill.amount, auto: true })),
      r.nextDueAt,
    );
    if (bill.amount) {
      await repo.addMoney(
        r.paidDueDates.map(dueAt => ({
          kind: bill.kind === 'card' ? 'cardpay' : 'expense',
          amount: bill.amount!,
          currency: bill.currency,
          category: categoryForBill(bill),
          method: billMethod(bill),
          cardItemId: bill.cardItemId,
          billId: bill.id,
          billDueAt: dueAt,
          note: bill.name,
          at: Math.min(dueAt, now),
          source: 'auto' as const,
        })),
      );
    }
    changed = true;
  }
  if (changed) bills = await repo.listBills();
  return bills;
}

/** Watchlist › Netflix, created on first use. */
async function watchFolderId(repo: VaultRepository, service: string): Promise<string> {
  const def = serviceByKey(service);
  const folders = await repo.listFolders();
  let root = folders.find(f => f.smartKey === 'watchlist');
  if (!root) {
    root = await repo.createFolder({ parentId: null, name: 'Watchlist', emoji: '🍿', auto: true, smartKey: 'watchlist' });
  }
  const key = `watchlist:${service}`;
  const child = folders.find(f => f.smartKey === key);
  if (child) return child.id;
  const created = await repo.createFolder({
    parentId: root.id,
    name: def?.name ?? service,
    emoji: def?.emoji ?? '🎬',
    auto: true,
    smartKey: key,
  });
  return created.id;
}

/** Asks before locking when the latest changes couldn't be stored (web only). */
function confirmLockWithoutSaving(): Promise<boolean> {
  return new Promise(resolve => {
    Alert.alert(
      'Your latest changes aren’t saved yet',
      'This browser didn’t let Adukku store them. If you lock now, they’ll be lost. Stay unlocked, and make a backup in Settings if it keeps happening.',
      [
        { text: 'Stay unlocked', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Lock anyway', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

function describeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const useVault = create<VaultStore>((set, get) => {
  /** Puts what was just read on the screen, unless the vault was locked while it was being read. */
  function show(patch: Partial<VaultStore>) {
    if (hasSession()) set(patch);
  }

  /** Opens the vault, or closes it again and forgets the key: never half open behind an error. */
  async function openOrClose(key: Uint8Array) {
    try {
      await afterUnlock(key);
    } catch (e) {
      key.fill(0);
      void closeSession(); // the next unlock waits for it
      throw e;
    }
  }

  /** What the lock screen needs to know. An iPhone that is locked doesn't let us read it: then what we have stays. */
  async function refreshKeyring() {
    const keyringState = await keyring.getState().catch(() => null);
    if (keyringState) set({ keyringState });
  }

  async function unlockWith(key: Uint8Array) {
    try {
      await openOrClose(key);
    } catch (e) {
      set({ ...NOTHING, status: 'failed', failure: describeError(e) });
    }
  }

  /** Loads everything after a successful unlock. */
  async function afterUnlock(key: Uint8Array) {
    const session = await openSession(key);
    const { repo } = session;
    let notice: string | null = null;
    // Tried on every unlock until all of it is in the vault; nothing to do after that.
    try {
      const n = await importLegacyData(repo, AsyncStorage, Date.now());
      if (n > 0) notice = `Moved ${n} ${n === 1 ? 'note' : 'notes'} from the previous version into your encrypted vault.`;
    } catch {
      notice = 'Some notes from the previous version couldn’t be moved yet. Adukku tries again the next time you unlock.';
    }
    await repo.purgeTrash(TRASH_RETENTION_MS).catch(() => undefined);
    const bills = await catchUpAutopay(repo, Date.now()).catch(() => repo.listBills());
    const [folders, items, settings, keyringState, money, occasions] = await Promise.all([
      repo.listFolders(),
      repo.listItems(),
      repo.getSettings(),
      keyring.getState(),
      repo.listMoney(),
      repo.listOccasions(),
    ]);
    set({
      status: 'unlocked',
      failure: null,
      folders,
      items,
      bills,
      money,
      occasions,
      settings,
      keyringState,
      notice,
      revealUntil: Date.now() + REVEAL_GRACE_MS,
    });
    // Links saved while offline (or before a preview finished) get their details now.
    if (settings.linkPreviews) {
      const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      items
        .filter(
          i =>
            i.type === 'link' &&
            i.url &&
            !i.trashedAt &&
            !i.meta.link?.previewAt &&
            i.createdAt > weekAgo &&
            // A site that refused recently (Instagram) isn't asked again on every unlock.
            Date.now() - (i.meta.link?.previewTriedAt ?? 0) > 6 * 60 * 60 * 1000,
        )
        .slice(0, 10)
        .forEach(i => get().enrich(i.id));
    }
  }

  async function refreshItem(id: string) {
    const item = await getSession().repo.getItem(id);
    if (!hasSession()) return;
    set(state => ({
      items: item
        ? state.items.some(i => i.id === id)
          ? state.items.map(i => (i.id === id ? item : i))
          : [item, ...state.items]
        : state.items.filter(i => i.id !== id),
    }));
  }

  return finishBehindLock({
    status: 'booting',
    failure: null,
    keyringState: null,
    folders: [],
    items: [],
    bills: [],
    money: [],
    occasions: [],
    settings: DEFAULT_SETTINGS,
    pendingShares: [],
    revealUntil: 0,
    notice: null,
    onboarding: false,

    setOnboarding: on => set({ onboarding: on }),

    boot: async () => {
      try {
        // Android can close the screen and keep the app in memory (tapping Done after sharing something in does
        // that), so the vault can still be open when the screen comes back. Lock it properly first.
        if (get().status === 'unlocked') await get().lock();
        // Nothing is open now, so anything in these folders was left by a session that never locked
        // (or belongs to a save that is still being finished).
        if (!stillSaving()) clearLeftoverTempFiles();
        if (justStarted) clearLeftoverShares();
        justStarted = false;
        const status = await keyring.status();
        const keyringState = await keyring.getState();
        set({
          status: status === 'none' ? 'setup' : status === 'orphaned' ? 'orphaned' : 'locked',
          onboarding: false,
          keyringState,
        });
      } catch (e) {
        set({ status: 'failed', failure: describeError(e) });
      }
    },

    setupVault: async (passcode, kind) => {
      // A vault file without a keyring is unreadable leftovers; start clean.
      await eraseEverything().catch(() => undefined);
      await openOrClose(await keyring.setup(passcode, kind));
    },

    unlockWithPasscode: async passcode => {
      const result = await keyring.unlockWithPasscode(passcode);
      if (result.ok) await unlockWith(result.key);
      else await refreshKeyring();
      return result;
    },

    unlockWithBiometrics: async () => {
      let result: BiometricUnlockResult;
      try {
        // The question can lie over the app: that isn't leaving it.
        result = await withAutoLockSuspended(() => keyring.unlockWithBiometrics('Unlock Adukku'));
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
      if (result.ok) await unlockWith(result.key);
      else await refreshKeyring();
      return result;
    },

    lock: async () => {
      if (get().status !== 'unlocked') return;
      // Web: don't let locking throw away changes that couldn't be stored yet.
      if (!(await savePendingChanges()) && !(await confirmLockWithoutSaving())) return;
      if (get().status !== 'unlocked') return;
      // Off the screen first: nothing after this can leave the vault showing.
      set({ ...NOTHING, status: 'locked' });
      clearThumbCache();
      enrichQueue.length = 0;
      const closed = closeSession();
      await clearPendingSecret();
      // A save that is still running is finished behind the lock screen.
      if (!stillSaving()) await closed;
      await refreshKeyring();
    },

    eraseVault: async () => {
      clearThumbCache();
      enrichQueue.length = 0;
      try {
        await eraseEverything();
      } catch {
        // The vault is closed now, whatever is left of it. Start again from what is really there.
        set({ ...NOTHING, status: 'locked' });
        await get().boot();
        Alert.alert('Couldn’t erase everything', 'Close Adukku completely, open it again and try once more.');
        return;
      }
      get().pendingShares.forEach(share => shareDone(share.id));
      set({ ...NOTHING, status: 'setup', settings: DEFAULT_SETTINGS, keyringState: null, pendingShares: [], notice: null });
    },

    setBiometrics: async enabled => {
      let ok = true;
      if (enabled) ok = await withAutoLockSuspended(() => keyring.enableBiometrics(getSession().key, 'Turn on quick unlock'));
      else await keyring.disableBiometrics();
      await refreshKeyring();
      return ok;
    },

    changePasscode: async (passcode, kind) => {
      await keyring.changePasscode(getSession().key, passcode, kind);
      await refreshKeyring();
    },

    verifyPasscode: async passcode => {
      const result = await keyring.unlockWithPasscode(passcode);
      await refreshKeyring();
      if (result.ok) result.key.fill(0);
      return result.ok;
    },

    passcodeProblem: () => {
      const wait = Math.ceil(((get().keyringState?.lockedUntil ?? 0) - Date.now()) / 1000);
      return wait > 0 ? `Too many attempts. Try again in ${wait}s.` : 'That’s not your passcode.';
    },

    markRevealed: () => set({ revealUntil: Date.now() + REVEAL_GRACE_MS }),
    dismissNotice: () => set({ notice: null }),

    reload: async () => {
      if (!hasSession()) return;
      const { repo } = getSession();
      const [folders, items, bills, money, occasions] = await Promise.all([
        repo.listFolders(),
        repo.listItems(),
        repo.listBills(),
        repo.listMoney(),
        repo.listOccasions(),
      ]);
      show({ folders, items, bills, money, occasions });
    },

    // ── Folders ──
    createFolder: async ({ parentId, name, emoji, keywords }) => {
      const tree = buildTree(get().folders);
      const finalName = uniqueChildName(tree, parentId, name.trim() || 'New folder');
      // Top-level folders auto-collect items that mention their name ("Coorg", "Wedding").
      // Subfolders don't, so "Bangalore › Cafes" doesn't swallow cafés from other cities.
      const words = keywords ?? (parentId === null && finalName.length >= 3 ? [normalizePhrase(finalName)] : []);
      const folder = await getSession().repo.createFolder({
        parentId,
        name: finalName,
        emoji: emoji ?? '📁',
        color: folderColor(finalName),
        keywords: words.filter(Boolean),
      });
      show({ folders: [...get().folders, folder] });
      return folder;
    },

    updateFolder: async (id, patch) => {
      const { repo } = getSession();
      // A folder the user edits is theirs now; it keeps its smart key so auto-filing still finds it.
      await repo.updateFolder(id, { ...patch, auto: false });
      show({ folders: await repo.listFolders() });
    },

    moveFolder: async (id, parentId) => {
      const { repo } = getSession();
      await repo.moveFolder(id, parentId);
      await repo.updateFolder(id, { auto: false });
      show({ folders: await repo.listFolders() });
    },

    deleteFolder: async (id, mode) => {
      await getSession().repo.deleteFolder(id, mode);
      await get().reload();
    },

    // ── Items ──
    createItem: async (input, options) => {
      const { repo } = getSession();
      const item = await repo.createItem(input);
      const shouldFile = options?.autoFile ?? (get().settings.autoFile && !input.folderIds?.length);
      // It is saved either way. Without a folder it waits in the Inbox.
      if (shouldFile) await autoFileItem(repo, item.id, classifyInputFor(item)).catch(() => undefined);
      await get().reload();
      if (item.type === 'link' && item.url) get().enrich(item.id);
      return (await repo.getItem(item.id)) ?? item;
    },

    updateItem: async (id, patch) => {
      await getSession().repo.updateItem(id, patch);
      await refreshItem(id);
    },

    setItemFolders: async (id, folderIds) => {
      const { repo } = getSession();
      const before = (await repo.getItem(id))?.folderIds ?? [];
      await repo.setItemFolders(id, folderIds, { filing: 'manual' });
      // A folder Adukku made by itself ("Goa", "Recipes") goes away once its last item is moved out.
      const dropped = before.filter(f => !folderIds.includes(f));
      const removed = dropped.length ? await pruneEmptyAutoFolders(repo, dropped) : [];
      if (removed.length) await get().reload();
      else await refreshItem(id);
    },

    refileItem: async id => {
      const { repo } = getSession();
      const item = await repo.getItem(id);
      if (!item) return;
      await repo.updateItem(id, { filing: 'auto' });
      const result = await autoFileItem(repo, id, classifyInputFor(item));
      const dropped = item.folderIds.filter(f => !result.folderIds.includes(f));
      if (dropped.length) await pruneEmptyAutoFolders(repo, dropped);
      await get().reload();
    },

    togglePin: async id => {
      const item = get().items.find(i => i.id === id);
      if (!item) return;
      await get().updateItem(id, { pinned: !item.pinned });
    },

    trashItems: async ids => {
      await getSession().repo.trashItems(ids);
      await get().reload();
    },

    restoreItems: async ids => {
      await getSession().repo.restoreItems(ids);
      await get().reload();
    },

    deleteItemsForever: async ids => {
      await getSession().repo.deleteItems(ids);
      await get().reload();
    },

    emptyTrash: async () => {
      await getSession().repo.purgeTrash();
      await get().reload();
    },

    getSecret: id => getSession().repo.getSecret(id),

    setSecret: async (id, secret) => {
      await getSession().repo.setSecret(id, secret);
      await refreshItem(id);
    },

    getBlob: (id, kind) => getSession().repo.getBlob(id, kind),

    openBlobAsFile: async (id, name) => {
      const { repo } = getSession();
      const info = await repo.getBlobInfo(id, 'original');
      if (!info) return null;
      const uri = await writeTempFileStreamed(name(info.mime), sink => repo.readBlobParts(id, 'original', sink));
      return { uri, mime: info.mime };
    },

    enrich: id => {
      if (!hasSession() || !get().settings.linkPreviews) return;
      enrichLink(id, ingestDeps(get)).catch(() => undefined);
    },

    // ── Settings ──
    updateSettings: async patch => {
      const settings = { ...get().settings, ...patch };
      set({ settings });
      await getSession().repo.saveSettings(patch);
    },

    // ── Bills & subscriptions ──
    createBill: async input => {
      const { repo } = getSession();
      const bill = await repo.createBill(input);
      show({ bills: await repo.listBills() });
      // Asked once, the first time something needs a reminder. Bills still show in the app without it.
      void ensureReminderPermission();
      return bill;
    },

    updateBill: async (id, patch) => {
      const { repo } = getSession();
      await repo.updateBill(id, patch);
      show({ bills: await catchUpAutopay(repo, Date.now()), money: await repo.listMoney() });
    },

    deleteBill: async id => {
      const { repo } = getSession();
      await repo.deleteBill(id);
      show({ bills: await repo.listBills(), money: await repo.listMoney() });
    },

    markBillPaid: async id => {
      const bill = get().bills.find(b => b.id === id);
      if (!bill || bill.ended) return bill;
      // Whatever is left on this due date, paid now.
      const left = bill.amount ? Math.max(0, bill.amount - paidThisCycle(bill, get().money)) : undefined;
      return get().payBill(id, { amount: left });
    },

    payBill: async (id, payment) => {
      const { repo } = getSession();
      const bill = get().bills.find(b => b.id === id);
      if (!bill || bill.ended) return bill;
      const at = payment.at ?? Date.now();
      const before = paidThisCycle(bill, get().money);
      const amount = payment.amount && payment.amount > 0 ? Math.round(payment.amount * 100) / 100 : undefined;
      const total = before + (amount ?? 0);
      // No amount on the bill (or none given for a bill without one): the due date is simply done.
      const done = !amount ? true : settles(bill.amount, total);
      const settle = done ? { dueAt: bill.dueAt, amount: bill.amount ? total : amount, nextDueAt: billNextDue(bill) } : null;
      if (amount) {
        await repo.payBill(
          {
            kind: bill.kind === 'card' ? 'cardpay' : 'expense',
            amount,
            currency: bill.currency,
            category: categoryForBill(bill),
            method: payment.method ?? billMethod(bill),
            cardItemId: payment.cardItemId ?? bill.cardItemId,
            billId: bill.id,
            billDueAt: bill.dueAt,
            note: bill.name,
            at,
            source: done ? 'bill' : 'part',
          },
          settle,
        );
      } else if (settle) {
        await repo.recordPayments(id, [{ dueAt: bill.dueAt, paidAt: at, amount: undefined, auto: false }], settle.nextDueAt);
      }
      const [bills, money] = await Promise.all([repo.listBills(), repo.listMoney()]);
      show({ bills, money });
      return bills.find(b => b.id === id);
    },

    undoBillPayment: async id => {
      const { repo } = getSession();
      const ok = await repo.undoLastPayment(id);
      const [bills, money] = await Promise.all([repo.listBills(), repo.listMoney()]);
      show({ bills, money });
      return ok;
    },

    // ── Money ──
    addMoney: async inputs => {
      const { repo } = getSession();
      const ids = await repo.addMoney(inputs.map(i => ({ ...i, at: i.at || Date.now() })));
      show({ money: await repo.listMoney() });
      return ids;
    },

    updateMoney: async (id, patch) => {
      const { repo } = getSession();
      await repo.updateMoney(id, patch);
      show({ money: await repo.listMoney() });
    },

    deleteMoney: async ids => {
      const { repo } = getSession();
      await repo.deleteMoney(ids);
      show({ money: await repo.listMoney() });
    },

    ensureSmartFolder: async (key, name, emoji) => {
      const { repo } = getSession();
      const found = (await repo.listFolders()).find(f => f.smartKey === key);
      if (found) return found.id;
      const folder = await repo.createFolder({ parentId: null, name, emoji, auto: true, smartKey: key });
      show({ folders: await repo.listFolders() });
      return folder.id;
    },

    // ── Birthdays & anniversaries ──
    addOccasions: async inputs => {
      const { repo } = getSession();
      const n = await repo.addOccasions(inputs);
      show({ occasions: await repo.listOccasions() });
      void ensureReminderPermission();
      return n;
    },

    updateOccasion: async (id, patch) => {
      const { repo } = getSession();
      await repo.updateOccasion(id, patch);
      show({ occasions: await repo.listOccasions() });
    },

    deleteOccasion: async id => {
      const { repo } = getSession();
      await repo.deleteOccasion(id);
      show({ occasions: await repo.listOccasions() });
    },

    addToWatchlist: async (service, title) => {
      const { repo } = getSession();
      const folderId = await watchFolderId(repo, service);
      const item = await repo.createItem({
        type: 'note',
        title: title.trim(),
        source: 'manual',
        folderIds: [folderId],
        filing: 'manual',
        tags: ['watchlist', (serviceByKey(service)?.name ?? service).toLowerCase()],
        meta: { watch: { service } },
      });
      await get().reload();
      return item;
    },

    setWatch: async (itemId, service) => {
      const item = get().items.find(i => i.id === itemId);
      if (!item) return;
      const { repo } = getSession();
      const { watch: _old, ...rest } = item.meta;
      await repo.updateItem(itemId, { meta: service ? { ...rest, watch: { service } } : rest });
      if (service) {
        const folderId = await watchFolderId(repo, service);
        if (!item.folderIds.includes(folderId)) await repo.setItemFolders(itemId, [...item.folderIds, folderId]);
      } else {
        // Out of Watchlist › <service> too; its other folders stay.
        const watchFolders = new Set((await repo.listFolders()).filter(f => f.smartKey?.startsWith('watchlist:')).map(f => f.id));
        const keep = item.folderIds.filter(id => !watchFolders.has(id));
        if (keep.length !== item.folderIds.length) await repo.setItemFolders(itemId, keep);
      }
      await get().reload();
    },

    setWatched: async (itemId, watched) => {
      const item = get().items.find(i => i.id === itemId);
      if (!item) return;
      const service = item.meta.watch?.service ?? watchServiceOf(item);
      if (!service) return;
      await get().updateItem(itemId, {
        meta: { ...item.meta, watch: watched ? { service, watchedAt: Date.now() } : { service } },
      });
    },

    // ── Shares ──
    enqueueShare: share => set(state => ({ pendingShares: [...state.pendingShares, share] })),

    takeShare: id => {
      const share = get().pendingShares.find(s => s.id === id);
      if (share) set(state => ({ pendingShares: state.pendingShares.filter(s => s.id !== id) }));
      return share;
    },

    processShare: async share => {
      const deps = ingestDeps(get);
      const outcomes = await ingestShare(share, deps);
      shareDone(share.id);
      await get().reload();
      for (const o of outcomes) {
        if (o.status === 'saved' && o.type === 'link') get().enrich(o.itemId);
      }
      return outcomes;
    },

    // ── Import from other apps ──
    scanImportFile: async (uri, name) => {
      try {
        return scanFiles(await readSourceFiles(name, readFileChunks(uri)));
      } finally {
        deleteImportedCopy(uri);
      }
    },

    runImport: async (groups, options, onProgress) => {
      const { repo } = getSession();
      const result = await saveImport(groups, options, { repo, now: Date.now, onProgress });
      await get().reload();
      // Newest first: those are the ones people look at right after importing.
      const byDate = new Map(get().items.map(i => [i.id, i.createdAt]));
      get().enrichMany([...result.linkIds].sort((a, b) => (byDate.get(b) ?? 0) - (byDate.get(a) ?? 0)));
      return result;
    },

    enrichMany: ids => {
      if (!get().settings.linkPreviews) return;
      enrichQueue.push(...ids.filter(id => !enrichQueue.includes(id)));
      if (enrichRunning) return;
      enrichRunning = true;
      void (async () => {
        try {
          while (enrichQueue.length && hasSession() && get().settings.linkPreviews) {
            const id = enrichQueue.shift()!;
            await enrichLink(id, ingestDeps(get)).catch(() => undefined);
            // Gentle on the sites (and the battery): about one link a second.
            await new Promise(res => setTimeout(res, 900));
          }
        } finally {
          enrichRunning = false;
          if (!hasSession()) enrichQueue.length = 0;
        }
      })();
    },

    // ── Backups ──
    exportBackup: async password => {
      const { repo } = getSession();
      return writeBackupFile(repo.exclusive.bind(repo), password);
    },

    importBackup: async (uri, password) => {
      const { repo } = getSession();
      try {
        const result = await readBackupFile(repo.exclusive.bind(repo), password, uri, Date.now());
        await get().reload();
        deleteImportedCopy(uri);
        return result;
      } catch (e) {
        // A mistyped password can be corrected, so the copy stays until the screen is done with it.
        if (!(e instanceof WrongBackupPasswordError)) deleteImportedCopy(uri);
        throw e;
      }
    },
  });
});

export { deleteExportedBackup };
