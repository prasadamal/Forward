import {
  buildContextPack,
  CONTEXT_PACK_MAX_CHARS,
  escapeMarkdown,
  isShareableWithAI,
  memoryFileName,
  QUESTION_MAX_CHARS,
  selectForAI,
} from '../memory/contextPack';
import { buildTree } from '../folders/tree';
import type { Folder, Item } from '../types';

const folder = (id: string, name: string, parentId: string | null = null): Folder => ({
  id,
  parentId,
  name,
  emoji: '📁',
  color: '#7C6FE0',
  keywords: [],
  auto: true,
  createdAt: 1,
  updatedAt: 1,
});

const tree = buildTree([folder('blr', 'Bangalore'), folder('blr-food', 'Food', 'blr'), folder('goa', 'Goa')]);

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
  createdAt: new Date(2026, 10, 3, 12).getTime(),
  updatedAt: 1,
  ...over,
});

describe('selection and privacy', () => {
  it('never shares wallet, hidden or trashed items', () => {
    const items = [
      item({ title: 'Truffles' }),
      item({ type: 'card', title: 'HDFC Visa' }),
      item({ type: 'login', title: 'Gmail' }),
      item({ type: 'secret', title: 'Locker code' }),
      item({ title: 'Hidden diary', sensitive: true }),
      item({ title: 'Old', trashedAt: 5 }),
    ];
    expect(items.map(isShareableWithAI)).toEqual([true, false, false, false, false, false]);
    const { shareable, privateLeftOut } = selectForAI(items);
    expect(shareable.map(i => i.title)).toEqual(['Truffles']);
    expect(privateLeftOut).toBe(5);
  });

  it('drops private items even when the caller passes them in', () => {
    const pack = buildContextPack(
      [
        item({ title: 'Truffles' }),
        item({ type: 'card', title: 'HDFC Visa', meta: { card: { brand: 'visa', last4: '4242', holder: 'A', expiry: '01/30', issuer: 'HDFC', kind: 'credit', theme: 0 } } }),
        item({ type: 'login', title: 'Gmail', meta: { login: { username: 'amal', website: 'gmail.com' } } }),
        item({ title: 'Hidden diary', text: 'very private words', sensitive: true }),
      ],
      { tree },
    );
    expect(pack.included.map(i => i.title)).toEqual(['Truffles']);
    expect(pack.privateLeftOut).toBe(3);
    for (const leak of ['HDFC', '4242', 'Gmail', 'amal', 'Hidden diary', 'very private']) {
      expect(pack.text).not.toContain(leak);
    }
  });

  it('never writes secret fields, even if an object carrying them slips in', () => {
    const withSecret = { ...item({ title: 'Wifi', text: 'home router' }), secret: { note: 'hunter2' } } as unknown as Item;
    const pack = buildContextPack([withSecret], { tree });
    expect(pack.text).toContain('Wifi');
    expect(pack.text).not.toContain('hunter2');
  });

  it('counts each item once', () => {
    const a = item({ title: 'Same' });
    expect(buildContextPack([a, a], { tree }).included).toHaveLength(1);
  });
});

describe('rendering', () => {
  it('starts with the header and the question, then the items', () => {
    const pack = buildContextPack(
      [
        item({
          title: 'Truffles burgers',
          url: 'https://instagram.com/reel/abc',
          source: 'instagram',
          text: 'Best burgers in Koramangala',
          tags: ['food', 'burger'],
          folderIds: ['blr-food'],
          meta: { link: { author: 'blrfoodie' } },
        }),
      ],
      { tree, question: 'Where should I eat tonight?', scope: 'Bangalore' },
    );
    const text = pack.text;
    expect(text.startsWith('# My saved things from Forward\nCollection: Bangalore\n')).toBe(true);
    expect(text).toContain('cite its title');
    expect(text.indexOf('## My question')).toBeLessThan(text.indexOf('## Saved items (1)'));
    expect(text).toContain('Where should I eat tonight?');
    expect(text).toContain('### 1. Truffles burgers');
    expect(text).toContain('- Link: <https://instagram.com/reel/abc>');
    expect(text).toContain('- From: Instagram (blrfoodie)');
    expect(text).toContain('- Folder: Bangalore › Food');
    expect(text).toContain('- Tags: food, burger');
    expect(text).toContain('- Saved: 2026-11-03');
    expect(text).toContain('> Best burgers in Koramangala');
    expect(pack.chars).toBe(text.length);
  });

  it('lists every folder an item is in, and Inbox when it has none', () => {
    const many = buildContextPack([item({ title: 'Trip', folderIds: ['blr-food', 'goa', 'deleted-folder'] })], { tree }).text;
    expect(many).toContain('- Folder: Bangalore › Food; Goa');
    const none = buildContextPack([item({ title: 'Loose' })], { tree }).text;
    expect(none).toContain('- Folder: Inbox (not sorted yet)');
  });

  it('describes media by name and never includes its contents', () => {
    const text = buildContextPack(
      [
        item({ type: 'image', title: 'Menu photo', hasBlob: true, meta: { media: { mime: 'image/jpeg', size: 10, fileName: 'menu.jpg' } } }),
        item({ type: 'file', title: 'Ticket', meta: { media: { mime: 'application/pdf', size: 10, fileName: 'ticket.pdf' } } }),
        item({ type: 'video', title: 'Clip', meta: { media: { mime: 'video/mp4', size: 10 } } }),
      ],
      { tree },
    ).text;
    expect(text).toContain('- Image: menu.jpg (picture not included)');
    expect(text).toContain('- PDF: ticket.pdf (contents not included)');
    expect(text).toContain('- Video file: Clip (video not included)');
  });

  it('only writes http(s) links', () => {
    const text = buildContextPack([item({ title: 'Odd', url: 'javascript:alert(1)' })], { tree }).text;
    expect(text).not.toContain('javascript');
  });

  it('escapes Markdown so saved text cannot change the structure', () => {
    expect(escapeMarkdown('# Big *bold* [link](x) `code` <b> a|b')).toBe(
      '\\# Big \\*bold\\* \\[link\\](x) \\`code\\` \\<b\\> a\\|b',
    );
    const text = buildContextPack(
      [item({ title: '## Fake heading\n### 2. Injected', text: 'line one\n# not a heading\n\n\n\nline two' })],
      { tree, question: '# hi' },
    ).text;
    expect(text).toContain('### 1. \\#\\# Fake heading \\#\\#\\# 2. Injected');
    expect(text).toContain('> line one\n> \\# not a heading\n>\n> line two');
    expect(text).toContain('\\# hi');
    expect(text.match(/^### /gm)).toHaveLength(1);
  });

  it('caps the question length', () => {
    const text = buildContextPack([], { tree, question: 'x'.repeat(5000) }).text;
    expect(text).not.toContain('x'.repeat(QUESTION_MAX_CHARS + 1));
    expect(text).toContain('No items to share.');
  });

  it('shortens one huge caption instead of dropping everything else', () => {
    const pack = buildContextPack([item({ title: 'Essay', text: 'word '.repeat(5000) }), item({ title: 'Small' })], { tree });
    expect(pack.included).toHaveLength(2);
    expect(pack.text).toContain('…');
  });
});

describe('size limit', () => {
  const many = Array.from({ length: 200 }, (_, i) =>
    item({ title: `Place number ${i}`, text: 'A long caption about food. '.repeat(20), url: `https://example.com/${i}` }),
  );

  it('stays under the limit and says how many items were left out', () => {
    const pack = buildContextPack(many, { tree });
    expect(pack.chars).toBeLessThanOrEqual(CONTEXT_PACK_MAX_CHARS);
    expect(pack.truncated).toBeGreaterThan(0);
    expect(pack.included.length + pack.truncated).toBe(200);
    expect(pack.text).toContain(`(${pack.truncated} more items were left out to keep this short.)`);
    // Most relevant first: the order given is kept.
    expect(pack.included[0].title).toBe('Place number 0');
  });

  it('memory files allow far more', () => {
    const pack = buildContextPack(many, { tree, kind: 'file', now: new Date(2026, 11, 7).getTime() });
    expect(pack.truncated).toBe(0);
    expect(pack.text.startsWith('# My Forward memory')).toBe(true);
    expect(pack.text).toContain('Exported: 2026-12-07');
  });

  it('respects a custom limit and uses the singular for one item', () => {
    const pack = buildContextPack(many.slice(0, 2), { tree, maxChars: 1200 });
    expect(pack.included).toHaveLength(1);
    expect(pack.text).toContain('(1 more item was left out to keep this short.)');
  });
});

describe('memoryFileName', () => {
  const now = new Date(2026, 11, 7, 9).getTime();
  it('makes a safe, dated file name', () => {
    expect(memoryFileName('Bangalore › Food', now)).toBe('forward-memory-bangalore-food-2026-12-07.md');
    expect(memoryFileName('Café Société!', now)).toBe('forward-memory-cafe-societe-2026-12-07.md');
    expect(memoryFileName(undefined, now)).toBe('forward-memory-all-2026-12-07.md');
    expect(memoryFileName('🎉🎉', now)).toBe('forward-memory-all-2026-12-07.md');
    expect(memoryFileName('../../etc/passwd', now)).toBe('forward-memory-etc-passwd-2026-12-07.md');
  });
});
