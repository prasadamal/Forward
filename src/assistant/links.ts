import type { Folder } from '../types';
import { FolderTree, getPath } from '../folders/tree';
import { normalizePhrase } from '../organizer/text';

/**
 * Links that phone assistants (Siri and Shortcuts on iPhone, App Shortcuts and
 * Google's assistant on Android) use to open Forward:
 *
 *   forward://search?q=cafes%20in%20goa   → Search, with the query filled in
 *   forward://save?text=Try%20Truffles     → the normal "Forwarded" receipt, after you confirm
 *   forward://folder?name=Bangalore        → that folder
 *
 * Every link is handled only after the vault is unlocked, so the lock screen
 * always comes first. A link can't read anything back out of Forward.
 * Pure parsing lives here so it can be tested.
 */

export type AssistantLink =
  | { kind: 'search'; query: string }
  | { kind: 'save'; text: string }
  | { kind: 'folder'; name: string };

export const LINK_QUERY_MAX = 200;
export const LINK_TEXT_MAX = 5_000;

const LINK = /^forward:\/\/\/?([a-z]+)\/?(?:\?([^#]*))?(?:#.*)?$/i;

function params(query: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (query ?? '').split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = (eq === -1 ? part : part.slice(0, eq)).toLowerCase();
    const raw = eq === -1 ? '' : part.slice(eq + 1);
    let value: string;
    try {
      value = decodeURIComponent(raw.replace(/\+/g, ' '));
    } catch {
      continue;
    }
    if (!out.has(key)) out.set(key, value);
  }
  return out;
}

function clean(s: string | undefined, max: number): string {
  // Control characters out, whitespace tidied, length capped.
  return (s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);
}

export function parseAssistantLink(url: string | null | undefined): AssistantLink | null {
  if (!url) return null;
  const m = LINK.exec(url.trim());
  if (!m) return null;
  const action = m[1].toLowerCase();
  const p = params(m[2]);
  if (action === 'search') {
    return { kind: 'search', query: clean(p.get('q') ?? p.get('query'), LINK_QUERY_MAX).replace(/\s+/g, ' ') };
  }
  if (action === 'save') {
    const text = clean([p.get('text'), p.get('url')].filter(Boolean).join('\n'), LINK_TEXT_MAX);
    return text ? { kind: 'save', text } : null;
  }
  if (action === 'folder') {
    const name = clean(p.get('name'), LINK_QUERY_MAX).replace(/\s+/g, ' ');
    return name ? { kind: 'folder', name } : null;
  }
  return null;
}

/**
 * Finds the folder someone named out loud: "Bangalore", "bangalore food" for
 * Bangalore › Food, or a folder's auto-collect keyword. Shallower folders win.
 */
export function findFolderByName(tree: FolderTree, name: string): Folder | undefined {
  const target = normalizePhrase(name);
  if (!target) return undefined;
  const folders = [...tree.byId.values()];
  const depth = (f: Folder) => getPath(tree, f.id).length;
  const best = (list: Folder[]) => list.sort((a, b) => depth(a) - depth(b) || a.createdAt - b.createdAt)[0];
  const pathOf = (f: Folder) => normalizePhrase(getPath(tree, f.id).map(x => x.name).join(' '));
  return (
    best(folders.filter(f => normalizePhrase(f.name) === target)) ??
    best(folders.filter(f => pathOf(f) === target)) ??
    best(folders.filter(f => f.keywords.some(k => normalizePhrase(k) === target))) ??
    best(folders.filter(f => normalizePhrase(f.name).startsWith(`${target} `)))
  );
}
