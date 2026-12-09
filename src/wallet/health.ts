import { passwordStrength } from './passwords';

/**
 * Password health, worked out on the phone from the decrypted passwords. The
 * passwords themselves never leave this function: only item ids and reasons do.
 */

export interface HealthInput {
  id: string;
  password: string;
  /** When the password was last changed (ms), if known. */
  changedAt: number;
  hasTotp: boolean;
}

export type HealthIssue = 'weak' | 'reused' | 'old';

export interface HealthReport {
  /** 0–100. */
  score: number;
  total: number;
  weak: string[];
  /** Groups of item ids that share one password. */
  reused: string[][];
  old: string[];
  /** Logins with a two-factor code saved. */
  withTotp: number;
  issuesById: Map<string, HealthIssue[]>;
}

export const OLD_AFTER_MS = 365 * 24 * 60 * 60 * 1000;

export function passwordHealth(entries: HealthInput[], now: number): HealthReport {
  const withPw = entries.filter(e => e.password);
  const issuesById = new Map<string, HealthIssue[]>();
  const add = (id: string, issue: HealthIssue) => issuesById.set(id, [...(issuesById.get(id) ?? []), issue]);

  const weak = withPw.filter(e => passwordStrength(e.password).score <= 1).map(e => e.id);
  weak.forEach(id => add(id, 'weak'));

  const byPw = new Map<string, string[]>();
  for (const e of withPw) byPw.set(e.password, [...(byPw.get(e.password) ?? []), e.id]);
  const reused = [...byPw.values()].filter(ids => ids.length > 1);
  reused.flat().forEach(id => add(id, 'reused'));

  const old = withPw.filter(e => e.changedAt && now - e.changedAt > OLD_AFTER_MS).map(e => e.id);
  old.forEach(id => add(id, 'old'));

  const total = withPw.length;
  const bad = new Set([...weak, ...reused.flat()]).size;
  const score = total ? Math.round(100 * (1 - (bad + old.length * 0.25) / total)) : 100;
  return {
    score: Math.max(0, Math.min(100, score)),
    total,
    weak,
    reused,
    old,
    withTotp: entries.filter(e => e.hasTotp).length,
    issuesById,
  };
}
