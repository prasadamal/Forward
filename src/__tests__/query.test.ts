import {
  chipsOf,
  findDate,
  isStructured,
  isVideoLink,
  parseQuery,
  scoreItem,
  searchVault,
  stem,
  withoutChip,
} from '../memory/query';
import { buildTree } from '../folders/tree';
import { normalizeText } from '../organizer/text';
import type { Folder, Item } from '../types';

// Monday 7 December 2026, 3 pm local time.
const NOW = new Date(2026, 11, 7, 15, 0).getTime();
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const tokens = (s: string) => normalizeText(s).trim().split(' ');

describe('dates', () => {
  const range = (q: string) => {
    const r = findDate(tokens(q), NOW)?.range;
    return r ? { label: r.label, from: day(r.from), to: day(r.to - 1) } : undefined;
  };

  it('understands relative days', () => {
    expect(range('today')).toEqual({ label: 'Today', from: '2026-12-7', to: '2026-12-7' });
    expect(range('yesterday')).toEqual({ label: 'Yesterday', from: '2026-12-6', to: '2026-12-6' });
    expect(range('stuff from 3 days ago')).toEqual({ label: '3 days ago', from: '2026-12-4', to: '2026-12-4' });
    expect(range('past 3 days')).toEqual({ label: 'Last 3 days', from: '2026-12-5', to: '2026-12-7' });
    expect(range('last two weeks')).toEqual({ label: 'Last 2 weeks', from: '2026-11-24', to: '2026-12-7' });
    expect(range('recently')?.label).toBe('Last 30 days');
  });

  it('uses calendar weeks (from Monday), months and years', () => {
    expect(range('this week')).toEqual({ label: 'This week', from: '2026-12-7', to: '2026-12-7' });
    expect(range('last week')).toEqual({ label: 'Last week', from: '2026-11-30', to: '2026-12-6' });
    expect(range('a week ago')).toEqual({ label: '1 week ago', from: '2026-11-30', to: '2026-12-6' });
    expect(range('past week')).toEqual({ label: 'Past week', from: '2026-11-30', to: '2026-12-7' });
    expect(range('this month')).toEqual({ label: 'This month', from: '2026-12-1', to: '2026-12-7' });
    expect(range('last month')).toEqual({ label: 'Last month', from: '2026-11-1', to: '2026-11-30' });
    expect(range('last year')).toEqual({ label: 'Last year', from: '2025-1-1', to: '2025-12-31' });
    expect(range('this year')).toEqual({ label: 'This year', from: '2026-1-1', to: '2026-12-7' });
  });

  it('last month in January is December of the year before', () => {
    const jan = new Date(2027, 0, 10).getTime();
    const r = findDate(['last', 'month'], jan)!.range;
    expect([day(r.from), day(r.to - 1)]).toEqual(['2026-12-1', '2026-12-31']);
  });

  it('understands month names, with and without a year', () => {
    expect(range('in October')).toEqual({ label: 'October', from: '2026-10-1', to: '2026-10-31' });
    expect(range('october 2025')).toEqual({ label: 'October 2025', from: '2025-10-1', to: '2025-10-31' });
    // A month later than now means last year's.
    expect(range('trip photos from december')).toEqual({ label: 'December', from: '2026-12-1', to: '2026-12-7' });
    const feb = new Date(2026, 1, 10).getTime();
    expect(day(findDate(['in', 'november'], feb)!.range.from)).toBe('2025-11-1');
    expect(findDate(['in', 'november'], feb)!.range.label).toBe('November 2025');
  });

  it('only reads short or ambiguous month words as months when anchored', () => {
    expect(range('may i see cafes')).toBeUndefined();
    expect(range('things from mar')?.label).toBe('March');
    expect(range('in may')?.label).toBe('May');
    expect(range('may 2025')?.label).toBe('May 2025');
    expect(range('dec')).toBeUndefined();
  });

  it('understands years but not future ones', () => {
    expect(range('goa 2025')).toEqual({ label: '2025', from: '2025-1-1', to: '2025-12-31' });
    expect(range('goa 2031')).toBeUndefined();
    expect(range('top 10 cafes')).toBeUndefined();
  });
});

describe('parseQuery', () => {
  it('cafés in Bangalore I saved last month', () => {
    const q = parseQuery('cafés in Bangalore I saved last month', NOW);
    expect(q.place?.name).toBe('Bangalore');
    expect(q.place?.area).toBeUndefined();
    expect(q.topic?.name).toBe('Food');
    expect(q.date?.label).toBe('Last month');
    expect(q.keywords).toEqual(['cafe']);
    expect(chipsOf(q).map(c => `${c.icon} ${c.label}`)).toEqual(['📍 Bangalore', '🍽️ Food', '🗓️ Last month']);
  });

  it('that trek video from instagram', () => {
    const q = parseQuery('that trek video from instagram', NOW);
    expect(q.topic?.name).toBe('Places to Visit');
    expect(q.kind).toBe('video');
    expect(q.source).toBe('instagram');
    expect(q.keywords).toEqual(['trek']);
    expect(q.place).toBeUndefined();
  });

  it('a landmark points to its place but only matches the landmark', () => {
    const q = parseQuery('hampta pass reels', NOW);
    expect(q.place?.name).toBe('Manali');
    expect(q.place?.area).toBe('Hampta Pass');
    expect(q.place?.terms).toEqual(['hampta pass']);
    expect(q.kind).toBe('video');
    expect(q.keywords).toEqual([]);
    expect(chipsOf(q)[0].label).toBe('Hampta Pass (Manali)');
  });

  it('place aliases count as the place', () => {
    const q = parseQuery('bengaluru pubs', NOW);
    expect(q.place?.name).toBe('Bangalore');
    expect(q.place?.terms).toEqual(expect.arrayContaining(['bangalore', 'bengaluru', 'koramangala']));
    expect(q.keywords).toEqual(['pub']);
  });

  it('knows the apps things come from', () => {
    expect(parseQuery('biryani from youtube', NOW).source).toBe('youtube');
    expect(parseQuery('yt recipes', NOW).source).toBe('youtube');
    expect(parseQuery('insta reels', NOW).source).toBe('instagram');
    expect(parseQuery('tweets about startups', NOW).source).toBe('x');
    expect(parseQuery('posts from x', NOW).source).toBe('x');
    expect(parseQuery('x factor', NOW).source).toBeUndefined();
    expect(parseQuery('links from whatsapp', NOW).source).toBe('whatsapp');
    expect(parseQuery('google maps pins', NOW).source).toBe('maps');
    expect(parseQuery('reddit threads', NOW).source).toBe('reddit');
  });

  it('knows kinds of things', () => {
    expect(parseQuery('pdf from whatsapp last week', NOW)).toMatchObject({ kind: 'pdf', source: 'whatsapp', keywords: [] });
    expect(parseQuery('screenshots', NOW).kind).toBe('image');
    expect(parseQuery('my notes', NOW).kind).toBe('note');
    expect(parseQuery('articles about money', NOW).kind).toBe('link');
    expect(parseQuery('documents', NOW).kind).toBe('file');
  });

  it('drops filler words and stems the rest', () => {
    expect(parseQuery('show me that thing i saved about pottery classes', NOW).keywords).toEqual(['pottery', 'class']);
    expect(parseQuery('may i see the koramangala pubs', NOW).keywords).toEqual(['pub']);
  });

  it('a topic named by its own name leaves no keyword', () => {
    const q = parseQuery('food', NOW);
    expect(q.topic?.name).toBe('Food');
    expect(q.keywords).toEqual([]);
  });

  it('plain words stay plain', () => {
    const q = parseQuery('pottery wheel', NOW);
    expect(isStructured(q)).toBe(false);
    expect(q.keywords).toEqual(['pottery', 'wheel']);
    expect(chipsOf(q)).toEqual([]);
    expect(parseQuery('', NOW)).toEqual({ raw: '', keywords: [] });
  });

  it('removing a chip removes only that part', () => {
    const q = parseQuery('cafés in Bangalore I saved last month', NOW);
    const noDate = withoutChip(q, 'date');
    expect(noDate.date).toBeUndefined();
    expect(noDate.place?.name).toBe('Bangalore');
    expect(q.date?.label).toBe('Last month'); // the original is untouched
    const bare = (['place', 'topic', 'date', 'source', 'type'] as const).reduce(withoutChip, q);
    expect(isStructured(bare)).toBe(false);
    expect(bare.keywords).toEqual(['cafe']);
  });
});

describe('stem', () => {
  it.each([
    ['cafes', 'cafe'],
    ['treks', 'trek'],
    ['beaches', 'beach'],
    ['cities', 'city'],
    ['glass', 'glass'],
    ['bus', 'bus'],
    ['goa', 'goa'],
    ['2025s', '2025s'],
  ])('%s → %s', (word, out) => expect(stem(word)).toBe(out));
});

describe('isVideoLink', () => {
  it.each([
    ['https://youtu.be/dQw4w9WgXcQ', true],
    ['https://www.youtube.com/shorts/abc', true],
    ['https://instagram.com/reel/Cx1', true],
    ['https://www.instagram.com/reels/Cx1/', true],
    ['https://instagram.com/p/Cx1', false],
    ['https://vm.tiktok.com/xyz', true],
    ['https://fb.watch/abc', true],
    ['https://example.com/video', false],
    [undefined, false],
  ])('%s → %s', (url, out) => expect(isVideoLink(url)).toBe(out));
});

// ── Search over a small vault ─────────────────────────────────────────────

const folder = (id: string, name: string, parentId: string | null, smartKey?: string): Folder => ({
  id,
  parentId,
  name,
  emoji: '📁',
  color: '#7C6FE0',
  keywords: [],
  auto: true,
  smartKey,
  createdAt: 1,
  updatedAt: 1,
});

const tree = buildTree([
  folder('blr', 'Bangalore', null, 'place:bangalore'),
  folder('blr-food', 'Food', 'blr', 'topic:food'),
  folder('blr-visit', 'Places to Visit', 'blr', 'topic:places to visit'),
  folder('manali', 'Manali', null, 'place:manali'),
  folder('manali-visit', 'Places to Visit', 'manali', 'topic:places to visit'),
  folder('food', 'Food', null, 'topic:food'),
  folder('mine', 'Weekend plans', null),
]);

let n = 0;
const item = (over: Partial<Item>): Item => ({
  id: `i${++n}`,
  type: 'link',
  title: 'Untitled',
  text: '',
  source: 'web',
  tags: [],
  folderIds: [],
  pinned: false,
  sensitive: false,
  filing: 'auto',
  meta: {},
  hasThumb: false,
  hasBlob: false,
  createdAt: at(2026, 11, 15),
  updatedAt: 1,
  ...over,
});

const vault = {
  truffles: item({ title: 'Truffles café burgers', folderIds: ['blr-food'], source: 'instagram', url: 'https://instagram.com/reel/a1' }),
  thirdWave: item({ title: 'Third Wave Coffee', text: 'Nice café in Indiranagar', folderIds: ['blr-food'], createdAt: at(2026, 10, 20) }),
  blrBiryani: item({ title: 'Meghana biryani', folderIds: ['blr-food'], source: 'youtube', url: 'https://youtu.be/dQw4w9WgXcQ' }),
  nandi: item({ title: 'Nandi Hills sunrise', folderIds: ['blr-visit'], source: 'instagram', url: 'https://instagram.com/reel/a2' }),
  hampta: item({ title: 'Hampta Pass trek in 5 days', folderIds: ['manali-visit'], source: 'instagram', url: 'https://instagram.com/reel/a3', createdAt: at(2026, 12, 1) }),
  solang: item({ title: 'Solang valley paragliding', folderIds: ['manali-visit'], source: 'instagram', url: 'https://instagram.com/p/a4' }),
  trekNote: item({ type: 'note', title: 'Trek packing list', folderIds: ['mine'], source: 'manual' }),
  puneCafe: item({ title: 'Pune café hopping', folderIds: ['food'] }),
  unfiledBlr: item({ title: 'Cafe in Koramangala', text: '', folderIds: [] }),
  hiddenBlr: item({ title: 'Hidden', text: 'secret café in Bangalore', sensitive: true, folderIds: [] }),
  trashed: item({ title: 'Old café in Bangalore', folderIds: ['blr-food'], trashedAt: 9 }),
  pdf: item({ type: 'file', title: 'Train ticket', source: 'whatsapp', meta: { media: { mime: 'application/pdf', size: 1 } }, createdAt: at(2026, 12, 2) }),
};
const items = Object.values(vault);
const ctx = { tree, now: NOW };
const search = (q: string) => searchVault(items, parseQuery(q, NOW), ctx).map(i => i.title);

describe('searchVault', () => {
  it('cafés in Bangalore I saved last month', () => {
    // "café" in the title ranks above an item that is only filed under Bangalore › Food.
    expect(search('cafés in Bangalore I saved last month')).toEqual([
      'Truffles café burgers',
      'Cafe in Koramangala',
      'Meghana biryani',
    ]);
  });

  it('a place without a date finds filed and mentioned items, keyword matches first', () => {
    const titles = search('cafés in Bangalore');
    expect(titles.slice(0, 3)).toEqual(['Truffles café burgers', 'Cafe in Koramangala', 'Third Wave Coffee']);
    expect(titles).not.toContain('Pune café hopping');
    expect(titles).not.toContain('Old café in Bangalore');
  });

  it('never matches the hidden text of a sensitive item', () => {
    expect(search('secret café bangalore')).not.toContain('Hidden');
  });

  it('that trek video from instagram', () => {
    // Only Instagram videos; the trek is first, other Places-to-Visit reels follow.
    expect(search('that trek video from instagram')).toEqual(['Hampta Pass trek in 5 days', 'Nandi Hills sunrise']);
  });

  it('a landmark matches only that landmark', () => {
    expect(search('hampta pass')).toEqual(['Hampta Pass trek in 5 days']);
  });

  it('kinds, sources and dates are strict filters', () => {
    expect(search('pdf from whatsapp last week')).toEqual(['Train ticket']);
    expect(search('pdf from whatsapp last month')).toEqual([]);
    expect(search('youtube')).toEqual(['Meghana biryani']);
    expect(search('notes')).toEqual(['Trek packing list']);
  });

  it('a topic finds items filed under it anywhere', () => {
    const titles = search('food');
    expect(titles).toEqual(expect.arrayContaining(['Truffles café burgers', 'Meghana biryani', 'Pune café hopping']));
    expect(titles).not.toContain('Nandi Hills sunrise');
  });

  it('plain words need every word, as before', () => {
    expect(search('packing list')).toEqual(['Trek packing list']);
    expect(search('packing tiramisu')).toEqual([]);
    expect(search('')).toEqual([]);
  });

  it('newer and pinned items rank higher when otherwise equal', () => {
    const a = item({ title: 'Goa beach shack', createdAt: at(2026, 1, 1) });
    const b = item({ title: 'Goa beach shack', createdAt: at(2026, 12, 1) });
    const c = item({ title: 'Goa beach shack', createdAt: at(2025, 1, 1), pinned: true });
    const q = parseQuery('goa beach shack', NOW);
    expect(searchVault([a, b, c], q, ctx).map(i => i.id)).toEqual([b.id, c.id, a.id]);
  });

  it('scoreItem returns null for no match and a number for a match', () => {
    const q = parseQuery('biryani bangalore', NOW);
    expect(scoreItem(vault.blrBiryani, q, ctx)).toBeGreaterThan(0);
    expect(scoreItem(vault.puneCafe, q, ctx)).toBeNull();
    expect(scoreItem(vault.trashed, q, ctx)).toBeNull();
  });

  it('respects the limit', () => {
    expect(searchVault(items, parseQuery('instagram', NOW), ctx, 2)).toHaveLength(2);
  });
});
