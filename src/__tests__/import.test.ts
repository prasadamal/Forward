import { strToU8, zipSync } from 'fflate';
import { SqlJsDatabase } from '../testing/sqljsDatabase';
import { configureConnection, migrate } from '../db/schema';
import { VaultRepository } from '../db/repository';
import { parseCsv } from '../import/csv';
import {
  parseBookmarksHtml,
  parseInstagramCollections,
  parseInstagramSaved,
  parseKeepNote,
  parseMapsPlaces,
  parsePasswordCsv,
  parseTikTok,
  parseWhatsAppChat,
  parseYouTubePlaylistCsv,
  toMs,
} from '../import/parsers';
import { scanFiles, scanPastedText } from '../import/detect';
import { readSourceFiles } from '../import/zip';
import { saveImport } from '../import/save';
import { buildTree, pathLabel } from '../folders/tree';

async function* chunks(bytes: Uint8Array, size = 1000): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < bytes.length; i += size) yield bytes.slice(i, i + size);
}

const IG_SAVED = JSON.stringify({
  saved_saved_media: [
    { title: 'blr.eats', string_map_data: { 'Saved on': { href: 'https://www.instagram.com/reel/C1abc/', timestamp: 1700000000 } } },
    { title: 'wanderer', string_map_data: { 'Saved on': { href: 'https://www.instagram.com/p/C2def/', timestamp: 1690000000 } } },
    { title: 'someone', string_map_data: { 'Saved on': { href: 'https://www.threads.net/@someone/post/XYZ', timestamp: 1690000001 } } },
  ],
});

const IG_COLLECTIONS = JSON.stringify({
  saved_saved_collections: [
    { title: 'Collection', string_map_data: { Name: { value: 'Food' }, 'Creation Time': { timestamp: 1680000000 } } },
    { string_map_data: { Name: { href: 'https://www.instagram.com/reel/C1abc/', value: 'blr.eats' }, 'Added Time': { timestamp: 1700000000 } } },
    { title: 'Collection', string_map_data: { Name: { value: 'Trips' } } },
    { string_map_data: { Name: { href: 'https://www.instagram.com/p/C9only/', value: 'goa.trips' } } },
  ],
});

describe('csv', () => {
  it('handles quotes, escaped quotes, CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n3,4')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['3', '4'],
    ]);
  });
});

describe('toMs', () => {
  it('understands seconds, ms, microseconds and date strings', () => {
    expect(toMs(1700000000)).toBe(1700000000000);
    expect(toMs(1700000000123)).toBe(1700000000123);
    expect(toMs(1700000000123456)).toBe(1700000000123);
    expect(toMs('2024-01-02 10:00:00')).toBe(new Date('2024-01-02T10:00:00').getTime());
    expect(toMs('nonsense')).toBeUndefined();
  });
});

describe('Instagram', () => {
  it('reads saved posts with their account and date', () => {
    const recs = parseInstagramSaved(IG_SAVED);
    expect(recs).toHaveLength(3);
    expect(recs[0]).toMatchObject({ url: 'https://www.instagram.com/reel/C1abc/', author: 'blr.eats', savedAt: 1700000000000 });
  });

  it('reads the newer label_values layout too', () => {
    const json = JSON.stringify([
      { timestamp: 1700000000, label_values: [{ label: 'URL', value: 'https://www.instagram.com/reel/NEW1/' }, { label: 'Username', value: 'chef' }] },
    ]);
    expect(parseInstagramSaved(json)[0]).toMatchObject({ url: 'https://www.instagram.com/reel/NEW1/', author: 'chef', savedAt: 1700000000000 });
  });

  it('maps posts to their collections', () => {
    const map = parseInstagramCollections(IG_COLLECTIONS);
    expect([...map.values()].map(v => v.collection)).toEqual(['Food', 'Trips']);
  });

  it('reads the HTML export', () => {
    const html = '<div><a href="https://www.instagram.com/p/Hx1/">https://www.instagram.com/p/Hx1/</a><a href="https://www.instagram.com/someone">x</a></div>';
    expect(parseInstagramSaved(html).map(r => r.url)).toEqual(['https://www.instagram.com/p/Hx1/']);
  });
});

describe('Google Takeout', () => {
  it('reads a YouTube playlist CSV (new and old layout)', () => {
    const now = 'Video ID,Playlist Video Creation Timestamp\ndQw4w9WgXcQ,2024-05-01T10:00:00+00:00\nbad,2024\n';
    expect(parseYouTubePlaylistCsv(now, 'Watch later')).toEqual([
      { kind: 'link', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', savedAt: Date.parse('2024-05-01T10:00:00+00:00'), collection: 'Watch later' },
    ]);
    const old = 'Playlist Id,Channel Id,Time Created\nPL1,UC1,2020\n\nVideo Id,Time Added\nabcdefghijk,2021-01-01 00:00:00 UTC\n';
    expect(parseYouTubePlaylistCsv(old, 'Old')[0].url).toBe('https://www.youtube.com/watch?v=abcdefghijk');
  });

  it('reads saved places (GeoJSON) and list CSVs', () => {
    const geo = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          geometry: { coordinates: [77.6, 12.97] },
          properties: {
            date: '2023-04-01T10:00:00Z',
            'Google Maps URL': 'http://maps.google.com/?cid=123',
            Location: { Address: '100 Feet Rd, Indiranagar, Bengaluru', 'Business Name': 'Third Wave Coffee' },
          },
        },
        { geometry: { coordinates: [74.1, 15.5] }, properties: { Location: { Address: 'Goa' } } },
      ],
    });
    const recs = parseMapsPlaces(geo, 'Takeout/Maps (your places)/Saved Places.json');
    expect(recs[0]).toMatchObject({ title: 'Third Wave Coffee', text: '100 Feet Rd, Indiranagar, Bengaluru', collection: 'Saved places' });
    expect(recs[1].url).toBe('https://www.google.com/maps/search/?api=1&query=15.5,74.1');
    const csv = 'Title,Note,URL\nToit,Great beer,https://www.google.com/maps/place/Toit\n';
    expect(parseMapsPlaces(csv, 'Takeout/Saved/Want to go.csv')[0]).toMatchObject({ title: 'Toit', text: 'Great beer', collection: 'Want to go' });
  });

  it('reads a Keep note with a checklist and skips trashed ones', () => {
    const note = JSON.stringify({
      title: 'Goa packing',
      listContent: [{ text: 'Sunscreen', isChecked: true }, { text: 'Charger', isChecked: false }],
      isPinned: true,
      isTrashed: false,
      labels: [{ name: 'Travel' }],
      userEditedTimestampUsec: 1700000000000000,
      textContent: '',
    });
    expect(parseKeepNote(note)[0]).toMatchObject({ title: 'Goa packing', text: '☑ Sunscreen\n☐ Charger', pinned: true, collection: 'Travel' });
    expect(parseKeepNote(JSON.stringify({ title: 'x', textContent: 'y', isTrashed: true, userEditedTimestampUsec: 1 }))).toEqual([]);
  });
});

describe('bookmarks', () => {
  it('keeps the folder each bookmark was in', () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>Bookmarks bar</H3>
  <DL><p>
    <DT><A HREF="https://example.com/a" ADD_DATE="1700000000">A &amp; B</A>
    <DT><H3>Recipes</H3>
    <DL><p>
      <DT><A HREF="https://food.com/dal">Dal</A>
    </DL><p>
    <DT><A HREF="javascript:void(0)">Bookmarklet</A>
  </DL><p>
</DL>`;
    expect(parseBookmarksHtml(html)).toEqual([
      { kind: 'link', url: 'https://example.com/a', title: 'A & B', savedAt: 1700000000000, collection: undefined },
      { kind: 'link', url: 'https://food.com/dal', title: 'Dal', savedAt: undefined, collection: 'Recipes' },
    ]);
  });
});

describe('WhatsApp', () => {
  it('reads Android and iPhone exports, multi-line messages and skips media lines', () => {
    const android = [
      '12/05/2024, 10:31 - Amal: https://youtu.be/dQw4w9WgXcQ watch this',
      '12/05/2024, 10:32 - Amal: Shopping list',
      'milk, eggs',
      '13/05/2024, 09:00 - Amal: <Media omitted>',
    ].join('\n');
    const msgs = parseWhatsAppChat(android);
    expect(msgs).toHaveLength(2);
    expect(msgs[1].text).toBe('Shopping list\nmilk, eggs');
    expect(new Date(msgs[0].at!).getMonth()).toBe(4); // day-first: May

    const ios = '[05/13/24, 9:05:12 PM] Amal: note to self\n[05/14/24, 9:05:12 AM] Amal: ‎image omitted';
    const m2 = parseWhatsAppChat(ios);
    expect(m2).toHaveLength(1);
    expect(new Date(m2[0].at!).getHours()).toBe(21);
    expect(new Date(m2[0].at!).getDate()).toBe(13); // month-first detected
  });
});

describe('TikTok', () => {
  it('keeps favourites and likes apart', () => {
    const json = JSON.stringify({
      Activity: {
        'Favorite Videos': { FavoriteVideoList: [{ Date: '2024-01-01 10:00:00', Link: 'https://www.tiktokv.com/share/video/111/' }] },
        'Like List': { ItemFavoriteList: [{ date: '2024-01-02 10:00:00', link: 'https://www.tiktokv.com/share/video/222/' }] },
        'Favorite Sounds': { FavoriteSoundList: [{ Link: 'https://www.tiktok.com/music/x' }] },
      },
    });
    const r = parseTikTok(json);
    expect(r.favorites.map(x => x.url)).toEqual(['https://www.tiktokv.com/share/video/111/']);
    expect(r.liked.map(x => x.url)).toEqual(['https://www.tiktokv.com/share/video/222/']);
  });
});

describe('passwords', () => {
  it('reads Chrome, Bitwarden and 1Password CSVs', () => {
    expect(parsePasswordCsv('name,url,username,password,note\nGmail,https://accounts.google.com,me@x.com,pw1,hi\n')).toEqual([
      { kind: 'login', title: 'Gmail', login: { username: 'me@x.com', password: 'pw1', website: 'https://accounts.google.com', totp: undefined, notes: 'hi' } },
    ]);
    const bw = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,Bank,,,,https://bank.in,amal,s3cret,JBSWY3DPEHPK3PXP\n,,note,Wifi,pass is 123,,,,,,\n,,card,Visa,,,,,,,\n';
    const recs = parsePasswordCsv(bw);
    expect(recs).toHaveLength(2);
    expect(recs[0].login).toMatchObject({ username: 'amal', password: 's3cret', totp: 'JBSWY3DPEHPK3PXP' });
    expect(recs[1]).toMatchObject({ kind: 'secret', title: 'Wifi', text: 'pass is 123' });
    const op = 'Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n,netflix.com,a@b.c,pw,,,,,\n';
    expect(parsePasswordCsv(op)[0].title).toBe('Netflix');
  });
});

describe('scanFiles', () => {
  it('groups an Instagram export, filing posts into their collections', () => {
    const scan = scanFiles([
      { path: 'your_instagram_activity/saved/saved_posts.json', text: IG_SAVED },
      { path: 'your_instagram_activity/saved/saved_collections.json', text: IG_COLLECTIONS },
    ]);
    const ig = scan.groups.find(g => g.app === 'instagram')!;
    expect(ig.records.map(r => [r.url, r.collection])).toEqual([
      ['https://www.instagram.com/reel/C1abc/', 'Food'],
      ['https://www.instagram.com/p/C2def/', undefined],
      ['https://www.instagram.com/p/C9only/', 'Trips'],
    ]);
    expect(scan.groups.find(g => g.app === 'threads')!.records).toHaveLength(1);
  });

  it('turns a self-chat into notes (ticked) and a group chat into links only', () => {
    const self = scanFiles([{ path: 'WhatsApp Chat with Me.txt', text: '12/05/2024, 10:31 - Me: https://a.com\n12/05/2024, 10:32 - Me: buy milk' }]);
    expect(self.groups.map(g => [g.label, g.records.length, g.defaultOn])).toEqual([
      ['WhatsApp · Links', 1, true],
      ['WhatsApp · Messages as notes', 1, true],
    ]);
    const group = scanFiles([{ path: '_chat.txt', text: '12/05/2024, 10:31 - A: https://a.com\n12/05/2024, 10:32 - B: hello there' }]);
    expect(group.groups.find(g => g.label.includes('notes'))!.defaultOn).toBe(false);
  });

  it('recognises password CSVs, bookmarks and plain link lists', () => {
    const scan = scanFiles([
      { path: 'Chrome Passwords.csv', text: 'name,url,username,password\nX,https://x.com,me,pw\n' },
      { path: 'bookmarks_1_1_24.html', text: '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://a.com">A</A></DL>' },
      { path: 'links.txt', text: 'see https://b.com and https://c.com/x.jpg' },
    ]);
    expect(scan.groups.map(g => [g.app, g.records.length])).toEqual([
      ['passwords', 1],
      ['bookmarks', 1],
      ['links', 1],
    ]);
  });

  it('pasted text becomes a list of links', () => {
    expect(scanPastedText('https://x.com/a/status/1\nhttps://x.com/a/status/1 https://x.com/b/status/2').groups[0].records).toHaveLength(2);
  });
});

describe('readSourceFiles', () => {
  it('streams a ZIP and keeps only the files that hold saves', async () => {
    const zip = zipSync({
      'your_instagram_activity/saved/saved_posts.json': strToU8(IG_SAVED),
      'media/posts/photo.jpg': new Uint8Array(5000).fill(7),
      'messages/inbox/chat.json': strToU8('{"secret":"dont read me"}'),
      'Takeout/YouTube and YouTube Music/playlists/Watch later-videos.csv': strToU8('Video ID,Playlist Video Creation Timestamp\ndQw4w9WgXcQ,2024\n'),
    });
    const files = await readSourceFiles('export.zip', chunks(zip, 777));
    expect(files.map(f => f.path).sort()).toEqual([
      'Takeout/YouTube and YouTube Music/playlists/Watch later-videos.csv',
      'your_instagram_activity/saved/saved_posts.json',
    ]);
  });

  it('reads a plain text file as is', async () => {
    const files = await readSourceFiles('notes.md', chunks(strToU8('# Hello\nworld'), 4));
    expect(files).toEqual([{ path: 'notes.md', text: '# Hello\nworld' }]);
  });
});

describe('saveImport', () => {
  let db: SqlJsDatabase;
  let repo: VaultRepository;
  let seq = 0;
  beforeEach(async () => {
    db = await SqlJsDatabase.create();
    await configureConnection(db);
    await migrate(db);
    repo = new VaultRepository(db, { newId: () => `id${++seq}`, now: () => 1_800_000_000_000 + ++seq });
  });
  afterEach(() => db.close());

  it('saves links into collection folders, skips duplicates and keeps the saved date', async () => {
    await repo.createItem({ type: 'link', title: 'old', url: 'https://www.instagram.com/p/C2def/', source: 'instagram' });
    const scan = scanFiles([
      { path: 'saved/saved_posts.json', text: IG_SAVED },
      { path: 'saved/saved_collections.json', text: IG_COLLECTIONS },
    ]);
    const res = await saveImport(scan.groups, { keepCollections: true, autoFile: false }, { repo, now: () => 1_800_000_000_000 });
    expect(res).toMatchObject({ saved: 3, duplicates: 1, failed: 0 });
    expect(res.linkIds).toHaveLength(3);
    const items = await repo.listItems();
    const reel = items.find(i => i.url === 'https://www.instagram.com/reel/C1abc/')!;
    expect(reel.createdAt).toBe(1700000000000);
    expect(reel.meta.link).toMatchObject({ author: 'blr.eats', autoTitle: true });
    expect(reel.title).toBe('Instagram reel');
    const tree = buildTree(await repo.listFolders());
    expect(reel.folderIds.map(id => pathLabel(tree, id))).toEqual(['Food']);

    // Importing the same export again adds nothing.
    const again = await saveImport(scan.groups, { keepCollections: true, autoFile: false }, { repo, now: () => 1_800_000_000_000 });
    expect(again.saved).toBe(0);
    expect((await repo.listFolders()).filter(f => f.name === 'Food')).toHaveLength(1);
  });

  it('saves passwords as wallet logins with their secrets encrypted in the secret column', async () => {
    const scan = scanFiles([{ path: 'pw.csv', text: 'name,url,username,password,totp\nBank,https://bank.in,amal,s3cret,JBSWY3DPEHPK3PXP\n' }]);
    await saveImport(scan.groups, { keepCollections: true, autoFile: true }, { repo, now: () => 5 });
    const [login] = (await repo.listItems()).filter(i => i.type === 'login');
    expect(login).toMatchObject({ title: 'Bank', sensitive: true, meta: { login: { username: 'amal', website: 'https://bank.in', hasTotp: true } } });
    expect(JSON.stringify(login)).not.toContain('s3cret');
    expect(await repo.getSecret(login.id)).toMatchObject({ login: { password: 's3cret', totp: 'JBSWY3DPEHPK3PXP' } });
    const again = await saveImport(scan.groups, { keepCollections: true, autoFile: true }, { repo, now: () => 5 });
    expect(again.duplicates).toBe(1);
  });
});
