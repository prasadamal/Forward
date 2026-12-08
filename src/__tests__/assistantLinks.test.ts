import { findFolderByName, LINK_TEXT_MAX, parseAssistantLink } from '../assistant/links';
import { buildTree } from '../folders/tree';
import type { Folder } from '../types';

describe('parseAssistantLink', () => {
  it('reads search links', () => {
    expect(parseAssistantLink('forward://search?q=cafes%20in%20goa')).toEqual({ kind: 'search', query: 'cafes in goa' });
    expect(parseAssistantLink('forward:///search?query=trek+videos')).toEqual({ kind: 'search', query: 'trek videos' });
    expect(parseAssistantLink('FORWARD://Search/')).toEqual({ kind: 'search', query: '' });
    expect(parseAssistantLink(`forward://search?q=${'a'.repeat(500)}`)).toEqual({ kind: 'search', query: 'a'.repeat(200) });
  });

  it('reads save links, joining text and url', () => {
    expect(parseAssistantLink('forward://save?text=Try%20Truffles&url=https%3A%2F%2Fexample.com')).toEqual({
      kind: 'save',
      text: 'Try Truffles\nhttps://example.com',
    });
    expect(parseAssistantLink('forward://save?text=')).toBeNull();
    const long = parseAssistantLink(`forward://save?text=${'x'.repeat(9000)}`);
    expect(long?.kind === 'save' && long.text.length).toBe(LINK_TEXT_MAX);
  });

  it('strips control characters', () => {
    expect(parseAssistantLink('forward://save?text=hi%00%07there')).toEqual({ kind: 'save', text: 'hithere' });
  });

  it('reads folder links', () => {
    expect(parseAssistantLink('forward://folder?name=Bangalore')).toEqual({ kind: 'folder', name: 'Bangalore' });
    expect(parseAssistantLink('forward://folder')).toBeNull();
  });

  it('ignores everything else, including share-extension links', () => {
    for (const url of [
      null,
      '',
      'https://forward.app/search?q=x',
      'forward://dataUrl=forwardShareKey#text',
      'forward://delete?all=1',
      'otherapp://search?q=x',
    ]) {
      expect(parseAssistantLink(url)).toBeNull();
    }
  });

  it('treats a badly encoded value as empty', () => {
    expect(parseAssistantLink('forward://search?q=%E0%A4%A')).toEqual({ kind: 'search', query: '' });
  });
});

describe('findFolderByName', () => {
  const f = (id: string, name: string, parentId: string | null = null, keywords: string[] = []): Folder => ({
    id,
    parentId,
    name,
    emoji: '📁',
    color: '#000',
    keywords,
    auto: false,
    createdAt: id.length,
    updatedAt: 1,
  });
  const tree = buildTree([
    f('blr', 'Bangalore'),
    f('blr-food', 'Food', 'blr'),
    f('food', 'Food'),
    f('wed', 'Wedding plans', null, ['shaadi']),
  ]);

  it('matches names, shallowest first', () => {
    expect(findFolderByName(tree, 'bangalore')?.id).toBe('blr');
    expect(findFolderByName(tree, 'FOOD')?.id).toBe('food');
  });

  it('matches a spoken path, a keyword or the start of a name', () => {
    expect(findFolderByName(tree, 'Bangalore food')?.id).toBe('blr-food');
    expect(findFolderByName(tree, 'shaadi')?.id).toBe('wed');
    expect(findFolderByName(tree, 'wedding')?.id).toBe('wed');
    expect(findFolderByName(tree, 'goa')).toBeUndefined();
    expect(findFolderByName(tree, '  ')).toBeUndefined();
  });
});
