import { NavigatorScreenParams } from '@react-navigation/native';
import type { DraftFields } from '../store/draft';
import { ItemType, MoneyKind, PayMethod } from '../types';

/** Virtual folders shown alongside real ones. */
export const INBOX = '@inbox';
export const PINNED = '@pinned';
export const TRASH = '@trash';
export type VirtualFolderId = typeof INBOX | typeof PINNED | typeof TRASH;

export type TabParamList = {
  Home: undefined;
  Folders: undefined;
  Bills: undefined;
  Wallet: undefined;
  Settings: undefined;
};

export type RootStackParamList = {
  Tabs: NavigatorScreenParams<TabParamList> | undefined;
  Folder: { folderId: string };
  Item: { itemId: string };
  EditItem: { itemId?: string; type?: ItemType; folderId?: string; draft?: DraftFields };
  Forwarded: { shareId: string };
  Search: { query?: string } | undefined;
  FolderEdit: { folderId?: string; parentId?: string | null };
  ImageViewer: { itemId: string };
  VideoPlayer: { itemId: string };
  Backup: undefined;
  ChangePasscode: undefined;
  Privacy: undefined;
  /** Add (service = a tile key) or edit (billId) a bill or subscription. */
  BillEdit: { billId?: string; service?: string };
  /** "Want to watch" for one streaming service. */
  Watchlist: { service: string };
  /** Preview of a Context Pack before it is shared with an AI app. */
  AskAI: { folderId?: string; itemIds?: string[]; scope?: string; question?: string };
  /** Import from other apps (Instagram, Takeout, bookmarks, password managers…). */
  Import: { focus?: 'passwords'; shared?: { uri: string; name: string } } | undefined;
  /** Weak, reused and old passwords. */
  PasswordHealth: undefined;
  /** Spending and income for a month. */
  Money: undefined;
  /** Add or edit one money entry. The extra fields prefill a new one (from a bank message). */
  MoneyEdit:
    | {
        entryId?: string;
        kind?: MoneyKind;
        amount?: number;
        currency?: string;
        category?: string;
        method?: PayMethod;
        cardItemId?: string;
        note?: string;
        at?: number;
        fromMessage?: boolean;
      }
    | undefined;
  /** Paste (or receive) bank and UPI messages, check them, add them in one go. */
  MoneyPaste: { text?: string } | undefined;
  /** Pay all or part of a bill's current due date. */
  BillPay: { billId: string };
  /** Add or edit a ticket or an important document in the Wallet. */
  PassEdit: { mode: 'ticket' | 'doc'; itemId?: string };
  /** Birthdays and anniversaries. */
  Occasions: undefined;
};
