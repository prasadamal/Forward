import { NavigatorScreenParams } from '@react-navigation/native';
import { ItemType } from '../types';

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
  EditItem: { itemId?: string; type?: ItemType; folderId?: string };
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
};
