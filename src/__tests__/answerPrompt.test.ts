import {
  ANSWER_MAX_CHARS,
  ANSWER_MAX_ITEMS,
  ANSWER_PROMPT_MAX_CHARS,
  buildAnswerPrompt,
  cleanAnswer,
  NO_ANSWER,
} from '../memory/answerPrompt';
import { buildTree } from '../folders/tree';
import type { Item } from '../types';

const tree = buildTree([]);
let n = 0;
const item = (over: Partial<Item>): Item => ({
  id: `a${++n}`,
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
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

describe('buildAnswerPrompt', () => {
  it('grounds the answer in the top shareable results only', () => {
    const results = [
      item({ type: 'login', title: 'Bank login' }),
      item({ title: 'Hidden', text: 'private', sensitive: true }),
      ...Array.from({ length: 10 }, (_, i) => item({ title: `Cafe ${i}` })),
    ];
    const p = buildAnswerPrompt('which cafe has wifi', results, tree)!;
    expect(p.items).toHaveLength(ANSWER_MAX_ITEMS);
    expect(p.items[0].title).toBe('Cafe 0');
    expect(p.prompt).not.toContain('Bank login');
    expect(p.prompt).not.toContain('private');
    expect(p.prompt).toContain('which cafe has wifi');
    expect(p.prompt).not.toContain(`Cafe ${ANSWER_MAX_ITEMS}`);
    expect(p.prompt.length).toBeLessThanOrEqual(ANSWER_PROMPT_MAX_CHARS);
    expect(p.instructions).toContain(NO_ANSWER);
  });

  it('needs a real question and something safe to use', () => {
    expect(buildAnswerPrompt('cafes', [item({ title: 'Cafe' })], tree)).toBeNull();
    expect(buildAnswerPrompt('which cafe', [], tree)).toBeNull();
    expect(buildAnswerPrompt('which cafe', [item({ type: 'card', title: 'Visa' })], tree)).toBeNull();
  });
});

describe('cleanAnswer', () => {
  it('drops empty and "no answer" replies', () => {
    expect(cleanAnswer(undefined)).toBeNull();
    expect(cleanAnswer('   ')).toBeNull();
    expect(cleanAnswer(NO_ANSWER)).toBeNull();
    expect(cleanAnswer(`Sorry. ${NO_ANSWER.toLowerCase()}`)).toBeNull();
  });

  it('tidies and shortens long replies at a sentence end', () => {
    expect(cleanAnswer('  Try   Truffles.\n')).toBe('Try Truffles.');
    const long = `${'Truffles has great burgers. '.repeat(30)}`;
    const out = cleanAnswer(long)!;
    expect(out.length).toBeLessThanOrEqual(ANSWER_MAX_CHARS);
    expect(out.endsWith('.')).toBe(true);
    expect(cleanAnswer('x'.repeat(900))!.endsWith('…')).toBe(true);
  });
});
