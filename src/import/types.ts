/** Apps Forward knows how to read an export from. */
export type ImportApp =
  | 'instagram'
  | 'threads'
  | 'youtube'
  | 'maps'
  | 'keep'
  | 'bookmarks'
  | 'whatsapp'
  | 'telegram'
  | 'tiktok'
  | 'reddit'
  | 'facebook'
  | 'linkedin'
  | 'pinterest'
  | 'notes'
  | 'passwords'
  | 'links';

export interface ImportedLogin {
  username: string;
  password: string;
  website: string;
  /** Setup key or otpauth:// link for two-factor codes. */
  totp?: string;
  notes?: string;
}

/** One thing found in an export, before it becomes a Forward item. */
export interface ImportRecord {
  kind: 'link' | 'note' | 'login' | 'secret';
  url?: string;
  title?: string;
  text?: string;
  /** Account that posted it (Instagram @name, channel…). */
  author?: string;
  /** When it was saved in the other app (ms). */
  savedAt?: number;
  /** Collection, playlist, bookmark folder or list name in the other app. */
  collection?: string;
  pinned?: boolean;
  login?: ImportedLogin;
}

export interface ImportGroup {
  id: string;
  app: ImportApp;
  /** "Instagram saved posts", "YouTube · Watch later" */
  label: string;
  records: ImportRecord[];
  /** Ticked when the preview opens. */
  defaultOn: boolean;
}

export interface ImportScan {
  groups: ImportGroup[];
  /** Files we looked at but found nothing to bring in. */
  ignored: number;
}

/** A text file from a picked file or from inside a ZIP. */
export interface SourceFile {
  path: string;
  text: string;
}

export const APP_LABEL: Record<ImportApp, string> = {
  instagram: 'Instagram',
  threads: 'Threads',
  youtube: 'YouTube',
  maps: 'Google Maps',
  keep: 'Google Keep',
  bookmarks: 'Bookmarks',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  tiktok: 'TikTok',
  reddit: 'Reddit',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  pinterest: 'Pinterest',
  notes: 'Notes',
  passwords: 'Passwords',
  links: 'Links',
};
