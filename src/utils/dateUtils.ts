export function formatRelativeDate(isoDate: string | number): string {
  const now = new Date();
  const date = new Date(isoDate);
  const diff = now.getTime() - date.getTime();

  // Handle future dates or invalid timestamps gracefully
  if (isNaN(diff) || diff < 0) return 'just now';

  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30);

  if (seconds < 60) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  if (weeks < 4) return `${weeks}w ago`;
  if (months < 12) return `${months}mo ago`;
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function formatFullDate(isoDate: string | number): string {
  return new Date(isoDate).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Heading for a list grouped by when things were saved: Today, Yesterday, This week, This month, Earlier. */
export function dateGroupLabel(ms: number, now: number = Date.now()): string {
  const day = (t: number) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const days = Math.round((day(now) - day(ms)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return 'This week';
  const n = new Date(now);
  const d = new Date(ms);
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth()) return 'This month';
  return 'Earlier';
}

/** Splits an already-sorted list into labelled groups, keeping the order. */
export function groupByDate<T>(list: readonly T[], at: (x: T) => number, now: number = Date.now()): { label: string; items: T[] }[] {
  const out: { label: string; items: T[] }[] = [];
  for (const x of list) {
    const label = dateGroupLabel(at(x), now);
    const last = out[out.length - 1];
    if (last && last.label === label) last.items.push(x);
    else out.push({ label, items: [x] });
  }
  return out;
}
