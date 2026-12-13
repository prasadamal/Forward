import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { MoneyEntry, PayMethod } from '../types';
import { formatMoney } from '../bills/plan';
import { categoryOf, methodLabel, METHODS } from '../money/categories';
import { BudgetStatus } from '../money/plan';
import { radius, space, useTheme } from '../theme';
import { Chip, Txt } from './primitives';

/** "−₹499" in ink, "+₹85,000" in green. */
export function signedAmount(e: Pick<MoneyEntry, 'kind' | 'amount' | 'currency'>): string {
  const plus = e.kind === 'income' || e.kind === 'borrowed';
  return `${plus ? '+' : '−'}${formatMoney(e.amount, e.currency)}`;
}

export function entryTitle(e: MoneyEntry): string {
  if (e.kind === 'lent') return `Lent to ${e.person || 'someone'}`;
  if (e.kind === 'borrowed') return `Borrowed from ${e.person || 'someone'}`;
  const firstLine = e.note.split('\n')[0].trim();
  // A pasted bank message is long; the category reads better as the title then.
  if (firstLine && firstLine.length <= 40) return firstLine;
  return categoryOf(e.category).label;
}

/** One line of spending or income. */
export function MoneyRow({ entry, onPress, cardLabel }: { entry: MoneyEntry; onPress: () => void; cardLabel?: string }) {
  const { c } = useTheme();
  const cat = categoryOf(entry.category);
  const plus = entry.kind === 'income' || entry.kind === 'borrowed';
  const bits = [
    entry.kind === 'cardpay' ? 'Card bill, not counted as spending' : cat.label,
    entry.method === 'card' && cardLabel ? cardLabel : methodLabel(entry.method),
  ];
  if ((entry.kind === 'lent' || entry.kind === 'borrowed') && entry.settledAt) bits.push('paid back');
  if (entry.source === 'part') bits.push('part payment');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${entryTitle(entry)}, ${signedAmount(entry)}`}
      style={({ pressed }) => [styles.row, { borderBottomColor: c.border, backgroundColor: pressed ? c.surfaceAlt : 'transparent' }]}
    >
      <View style={[styles.emoji, { backgroundColor: c.surfaceAlt }]}>
        <Text style={{ fontSize: 17 }}>{cat.emoji}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="body" numberOfLines={1} style={{ fontWeight: '500' }}>
          {entryTitle(entry)}
        </Txt>
        <Txt variant="small" color={c.textSecondary} numberOfLines={1}>
          {bits.join(' · ')}
        </Txt>
      </View>
      <Txt
        variant="bodyStrong"
        color={plus ? c.success : entry.kind === 'cardpay' || entry.settledAt ? c.textMuted : c.text}
        style={entry.settledAt ? { textDecorationLine: 'line-through' } : undefined}
      >
        {signedAmount(entry)}
      </Txt>
    </Pressable>
  );
}

/** How it was paid: UPI · Card · Cash · Bank · Wallet. */
export function MethodChips({ value, onChange, only }: { value: PayMethod; onChange: (m: PayMethod) => void; only?: PayMethod[] }) {
  return (
    <View style={styles.chips}>
      {METHODS.filter(m => !only || only.includes(m.key)).map(m => (
        <Chip key={m.key} icon={m.icon} label={m.label} selected={value === m.key} onPress={() => onChange(m.key)} />
      ))}
    </View>
  );
}

/** A thin bar: how much of the budget is used. */
export function BudgetBar({ status, currency }: { status: BudgetStatus; currency: string }) {
  const { c } = useTheme();
  const pct = Math.min(1, status.used);
  const color = status.over ? c.danger : status.used > 0.85 ? c.warning : c.success;
  return (
    <View style={{ gap: 6 }}>
      <View style={[styles.track, { backgroundColor: c.surfaceAlt }]}>
        <View style={[styles.fill, { width: `${Math.round(pct * 100)}%`, backgroundColor: color }]} />
      </View>
      <Txt variant="small" color={status.over ? c.danger : c.textSecondary}>
        {status.over
          ? `${formatMoney(-status.left, currency)} over the ${formatMoney(status.budget, currency)} budget`
          : status.daysLeft > 0
            ? `${formatMoney(status.left, currency)} left of ${formatMoney(status.budget, currency)} · about ${formatMoney(status.perDay, currency)} a day for ${status.daysLeft} ${status.daysLeft === 1 ? 'day' : 'days'}`
            : `${formatMoney(status.left, currency)} left of ${formatMoney(status.budget, currency)}`}
      </Txt>
    </View>
  );
}

/** Horizontal bar for one category's share. */
export function ShareBar({ label, emoji, amount, max, currency }: { label: string; emoji: string; amount: number; max: number; currency: string }) {
  const { c } = useTheme();
  return (
    <View style={styles.share}>
      <Text style={{ fontSize: 15, width: 22 }}>{emoji}</Text>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.shareHead}>
          <Txt variant="caption" numberOfLines={1} style={{ flex: 1 }}>
            {label}
          </Txt>
          <Txt variant="caption">{formatMoney(Math.round(amount), currency)}</Txt>
        </View>
        <View style={[styles.track, { backgroundColor: c.surfaceAlt, height: 6 }]}>
          <View style={[styles.fill, { width: `${max ? Math.max(3, Math.round((amount / max) * 100)) : 0}%`, backgroundColor: c.accentFill }]} />
        </View>
      </View>
    </View>
  );
}

/** ‹ December 2026 › */
export function MonthSwitcher({ label, onPrev, onNext, nextDisabled }: { label: string; onPrev: () => void; onNext: () => void; nextDisabled?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={styles.switcher}>
      <Pressable onPress={onPrev} hitSlop={12} accessibilityRole="button" accessibilityLabel="Previous month" style={styles.arrow}>
        <Ionicons name="chevron-back" size={20} color={c.accent} />
      </Pressable>
      <Txt variant="h3">{label}</Txt>
      <Pressable
        onPress={onNext}
        disabled={nextDisabled}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Next month"
        style={[styles.arrow, { opacity: nextDisabled ? 0.3 : 1 }]}
      >
        <Ionicons name="chevron-forward" size={20} color={c.accent} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 60,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  emoji: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
  share: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.md },
  shareHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  switcher: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  arrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
