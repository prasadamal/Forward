import { ImportApp } from './types';

/** Step-by-step help for getting a copy of your saves out of each app. */
export interface ImportGuide {
  app: ImportApp;
  name: string;
  /** Ionicons name. */
  icon: string;
  color: string;
  /** What comes across, in a few words. */
  gets: string;
  steps: string[];
  /** The app's own "download your data" page. Opened in the browser only when tapped. */
  link?: { label: string; url: string };
  /** Something to know (a limit, a privacy tip). */
  note?: string;
  /** Saved logins: show the "delete the file afterwards" warning. */
  passwords?: boolean;
}

export const IMPORT_GUIDES: ImportGuide[] = [
  {
    app: 'instagram',
    name: 'Instagram',
    icon: 'logo-instagram',
    color: '#E1306C',
    gets: 'Saved posts and reels, with your collections',
    steps: [
      'In Instagram: Profile → ☰ → Accounts Centre → Your information and permissions → Download your information.',
      'Choose “Some of your information”, tick only “Saved”, then pick “Download to device”.',
      'Set Format to JSON (HTML works too) and Date range to “All time”. Tap Create files.',
      'When Instagram says it’s ready (minutes to a day), download the ZIP and choose it here.',
    ],
    link: { label: 'Open Download your information', url: 'https://accountscenter.instagram.com/info_and_permissions/dyi/' },
    note: 'Threads saves come in the same file.',
  },
  {
    app: 'youtube',
    name: 'YouTube',
    icon: 'logo-youtube',
    color: '#FF0000',
    gets: 'Watch later, liked videos and your playlists',
    steps: [
      'Open Google Takeout and tap “Deselect all”.',
      'Tick “YouTube and YouTube Music”, tap “All YouTube data included” and leave only “playlists” ticked.',
      'Create the export, download the ZIP from the email and choose it here.',
    ],
    link: { label: 'Open Google Takeout', url: 'https://takeout.google.com/' },
    note: 'Titles and pictures are filled in by Forward afterwards, a few at a time.',
  },
  {
    app: 'maps',
    name: 'Google Maps',
    icon: 'location',
    color: '#34A853',
    gets: 'Starred places and lists like “Want to go”',
    steps: [
      'In Google Takeout, tap “Deselect all”.',
      'Tick “Saved” (your lists) and “Maps (your places)” (starred places).',
      'Create the export, download the ZIP and choose it here.',
    ],
    link: { label: 'Open Google Takeout', url: 'https://takeout.google.com/' },
    note: 'You can tick YouTube, Maps and Keep in the same Takeout and import them all at once.',
  },
  {
    app: 'keep',
    name: 'Google Keep',
    icon: 'bulb-outline',
    color: '#F9AB00',
    gets: 'Notes and checklists, with pins and labels',
    steps: ['In Google Takeout, tap “Deselect all” and tick only “Keep”.', 'Create the export, download the ZIP and choose it here.'],
    link: { label: 'Open Google Takeout', url: 'https://takeout.google.com/' },
  },
  {
    app: 'bookmarks',
    name: 'Browser bookmarks',
    icon: 'bookmark-outline',
    color: '#4285F4',
    gets: 'Every bookmark, in its folder',
    steps: [
      'Chrome on a computer: ⋮ → Bookmarks and lists → Bookmark manager → ⋮ → Export bookmarks.',
      'Safari on a Mac: File → Export → Bookmarks. Firefox: Bookmarks → Manage → Import and Backup → Export to HTML.',
      'Send the .html file to your phone (email, Drive, WhatsApp to yourself) and choose it here.',
    ],
  },
  {
    app: 'whatsapp',
    name: 'WhatsApp',
    icon: 'logo-whatsapp',
    color: '#25D366',
    gets: 'Links and notes you sent to yourself',
    steps: [
      'Open your chat with yourself (or any chat full of links).',
      'Tap the name at the top → Export chat → Without media.',
      'Save the file (or share it to Forward) and choose it here.',
    ],
    note: 'In a chat with other people, only the links are ticked at first; their messages stay out unless you tick them.',
  },
  {
    app: 'tiktok',
    name: 'TikTok',
    icon: 'logo-tiktok',
    color: '#111111',
    gets: 'Favourite videos (and liked ones, if you want)',
    steps: [
      'In TikTok: Profile → ☰ → Settings and privacy → Account → Download your data.',
      'Choose JSON, tick “Activity”, and request the file.',
      'When it’s ready (can take a few days), download it and choose it here.',
    ],
  },
  {
    app: 'reddit',
    name: 'Reddit',
    icon: 'logo-reddit',
    color: '#FF4500',
    gets: 'Saved posts and comments',
    steps: ['On reddit.com: Settings → Privacy → Request your data.', 'Download the ZIP from the email and choose it here.'],
    link: { label: 'Open Reddit data request', url: 'https://www.reddit.com/settings/data-request' },
    note: 'Reddit only sends links, so titles are filled in afterwards.',
  },
  {
    app: 'facebook',
    name: 'Facebook',
    icon: 'logo-facebook',
    color: '#1877F2',
    gets: 'Saved items',
    steps: [
      'In Facebook: Settings → Accounts Centre → Your information and permissions → Download your information.',
      'Choose “Some of your information”, tick “Saved items and collections”, format JSON.',
      'Download the ZIP when it’s ready and choose it here.',
    ],
    link: { label: 'Open Download your information', url: 'https://accountscenter.facebook.com/info_and_permissions/dyi/' },
  },
  {
    app: 'linkedin',
    name: 'LinkedIn',
    icon: 'logo-linkedin',
    color: '#0A66C2',
    gets: 'Saved posts (links and dates)',
    steps: ['LinkedIn: Settings → Data privacy → Get a copy of your data.', 'Pick “Saved Items”, download the file and choose it here.'],
    link: { label: 'Open LinkedIn data download', url: 'https://www.linkedin.com/mypreferences/d/download-my-data' },
  },
  {
    app: 'pinterest',
    name: 'Pinterest',
    icon: 'logo-pinterest',
    color: '#E60023',
    gets: 'Pins',
    steps: ['Pinterest: Settings → Privacy and data → Request your data.', 'Download the file from the email and choose it here.'],
  },
  {
    app: 'notes',
    name: 'Apple Notes and other notes',
    icon: 'document-text-outline',
    color: '#E0A800',
    gets: 'Notes saved as Markdown or text files',
    steps: [
      'iPhone (iOS 26): open a note → Share → Export as Markdown → Save to Files.',
      'Mac: select notes → File → Export as → Markdown, then send the files to your phone.',
      'Choose one or many .md / .txt files here.',
    ],
  },
  {
    app: 'links',
    name: 'X (Twitter) and anything else',
    icon: 'logo-x',
    color: '#111111',
    gets: 'Any list of links',
    steps: [
      'X doesn’t give you your bookmarks in its data download.',
      'On a computer, a bookmark-export browser add-on can save them to a CSV file: choose that file here.',
      'Or copy a list of links from anywhere and use “Paste links”.',
    ],
  },
  {
    app: 'passwords',
    name: 'Passwords',
    icon: 'key-outline',
    color: '#2EBD85',
    gets: 'Logins from Google, Apple, 1Password, Bitwarden, LastPass, Firefox…',
    steps: [
      'Google Password Manager: passwords.google.com → ⚙ → Export passwords.',
      'Apple Passwords (iOS 18+ / Mac): ⋯ → Export Passwords to File. 1Password, Bitwarden, LastPass, Dashlane: export as CSV.',
      'Choose the .csv file here. Two-factor keys in the file come across too.',
    ],
    note: 'That CSV has every password in plain text. Delete it (and empty Recently deleted) as soon as the import is done.',
    passwords: true,
  },
];

/** A shared file that is an app's data export rather than something to keep as a file. */
export function exportKind(name: string, subject?: string): string | null {
  const n = name.toLowerCase();
  const subj = (subject ?? '').toLowerCase();
  if (/whatsapp chat|^_chat\.txt$/.test(n) || (/whatsapp chat/.test(subj) && /\.(txt|zip)$/.test(n))) return 'WhatsApp chat';
  if (/^takeout-.*\.zip$/.test(n)) return 'Google Takeout';
  if (/^(instagram|facebook|meta)[-_].*\.zip$/.test(n)) return 'Instagram / Facebook export';
  if (/^(tiktok|user_data).*\.(zip|json)$/.test(n)) return 'TikTok export';
  if (/^bookmarks.*\.html?$/.test(n)) return 'bookmarks file';
  if (/password.*\.csv$|^bitwarden.*\.csv$|^1password.*\.csv$/.test(n)) return 'passwords file';
  return null;
}
