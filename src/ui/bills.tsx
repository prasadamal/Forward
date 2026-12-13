import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Bill } from '../types';
import { dayNoon, daysUntil, dueLabel, DueTone, formatMoney, noonOf } from '../bills/plan';
import { SERVICE_GROUPS, SERVICES, ServiceDef } from '../bills/services';
import { useVault } from '../store/vault';
import { paidThisCycle } from '../money/plan';
import { radius, space, useTheme } from '../theme';
import { Txt } from './primitives';
import { Sheet } from './Sheet';

export function useToneColor(): (tone: DueTone) => string {
  const { c } = useTheme();
  return tone => (tone === 'danger' ? c.danger : tone === 'warning' ? c.warning : tone === 'muted' ? c.textMuted : c.textSecondary);
}

export function BillEmoji({ emoji, size = 44 }: { emoji: string; size?: number }) {
  const { c } = useTheme();
  return (
    <View style={[styles.emoji, { width: size, height: size, borderRadius: size / 3, backgroundColor: c.surfaceAlt }]}>
      <Text style={{ fontSize: size * 0.5 }}>{emoji}</Text>
    </View>
  );
}

/**
 * One bill: icon, name, when it's due, amount, and a round button to mark it
 * paid (or, for a free trial, cancelled).
 */
export function BillRow({
  bill,
  now,
  onPress,
  onDone,
}: {
  bill: Bill;
  now: number;
  onPress: () => void;
  onDone?: () => void;
}) {
  const { c } = useTheme();
  const toneColor = useToneColor();
  const label = dueLabel(bill, now);
  const paid = useVault(s => (bill.amount && !bill.ended ? paidThisCycle(bill, s.money) : 0));
  const left = bill.amount && paid > 0 ? Math.max(0, bill.amount - paid) : undefined;
  const doneLabel = bill.kind === 'trial' ? `Mark ${bill.name} trial as cancelled` : `Mark ${bill.name} as paid`;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${bill.name}. ${label.text}${bill.amount ? `. ${formatMoney(bill.amount, bill.currency)}` : ''}`}
      style={({ pressed }) => [styles.row, { borderColor: c.border, opacity: pressed ? 0.85 : 1 }]}
    >
      <BillEmoji emoji={bill.emoji} />
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong" numberOfLines={1}>
          {bill.name}
        </Txt>
        <Txt variant="small" color={toneColor(label.tone)} numberOfLines={1}>
          {label.text}
          {left !== undefined ? ` · ${formatMoney(paid, bill.currency)} paid` : ''}
        </Txt>
      </View>
      {bill.amount ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Txt variant="bodyStrong" color={bill.ended ? c.textMuted : c.text}>
            {formatMoney(left ?? bill.amount, bill.currency)}
          </Txt>
          {left !== undefined ? (
            <Txt variant="small" color={c.textMuted}>
              left of {formatMoney(bill.amount, bill.currency)}
            </Txt>
          ) : null}
        </View>
      ) : null}
      {onDone && !bill.ended ? (
        <Pressable
          onPress={onDone}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={doneLabel}
          style={({ pressed }) => [styles.done, { borderColor: c.success, opacity: pressed ? 0.6 : 1 }]}
        >
          <Ionicons name="checkmark" size={20} color={c.success} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
];

/** A small month calendar for picking a due date. Value and result are local noon (ms). */
export function MonthCalendar({ value, onChange, now }: { value: number; onChange: (ms: number) => void; now: number }) {
  const { c } = useTheme();
  const v = new Date(value);
  const [shown, setShown] = useState({ y: v.getFullYear(), m: v.getMonth() });
  // Jump to the chosen date's month when it changes from outside (e.g. "In 30 days").
  useEffect(() => {
    const d = new Date(value);
    setShown(prev => (prev.y === d.getFullYear() && prev.m === d.getMonth() ? prev : { y: d.getFullYear(), m: d.getMonth() }));
  }, [value]);
  const cells = useMemo(() => {
    const first = new Date(shown.y, shown.m, 1);
    const lead = (first.getDay() + 6) % 7; // Monday first
    const days = new Date(shown.y, shown.m + 1, 0).getDate();
    return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)] as (number | null)[];
  }, [shown]);
  const move = (delta: number) => {
    const d = new Date(shown.y, shown.m + delta, 1);
    setShown({ y: d.getFullYear(), m: d.getMonth() });
  };
  const selected = dayNoon(value);
  return (
    <View style={[styles.calendar, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.calHead}>
        <Pressable onPress={() => move(-1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Previous month">
          <Ionicons name="chevron-back" size={20} color={c.accent} />
        </Pressable>
        <Txt variant="bodyStrong">
          {MONTH_NAMES[shown.m]} {shown.y}
        </Txt>
        <Pressable onPress={() => move(1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Next month">
          <Ionicons name="chevron-forward" size={20} color={c.accent} />
        </Pressable>
      </View>
      <View style={styles.grid}>
        {WEEK.map((w, i) => (
          <View key={`h${i}`} style={styles.cell}>
            <Txt variant="small" color={c.textMuted}>
              {w}
            </Txt>
          </View>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <View key={`e${i}`} style={styles.cell} />;
          const ms = noonOf(shown.y, shown.m, d);
          const isSel = ms === selected;
          const isToday = daysUntil(ms, now) === 0;
          return (
            <Pressable
              key={d}
              onPress={() => onChange(ms)}
              accessibilityRole="button"
              accessibilityState={{ selected: isSel }}
              accessibilityLabel={`${d} ${MONTH_NAMES[shown.m]}${isToday ? ', today' : ''}`}
              style={styles.cell}
            >
              <View
                style={[
                  styles.dayDot,
                  isSel ? { backgroundColor: c.accent } : isToday ? { borderWidth: 1, borderColor: c.accent } : null,
                ]}
              >
                <Txt variant="caption" color={isSel ? c.onAccent : c.text}>
                  {d}
                </Txt>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** "What are you adding?": tiles for popular services and bills. */
export function AddBillSheet({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (service: ServiceDef) => void;
}) {
  const { c } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title="Add a bill or subscription" subtitle="Pick one; you can change anything next." fullHeight>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl }}>
        {SERVICE_GROUPS.map(g => (
          <View key={g.key} style={{ marginBottom: space.lg }}>
            <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
              {g.label}
            </Txt>
            <View style={styles.tiles}>
              {SERVICES.filter(s => s.group === g.key).map(s => (
                <Pressable
                  key={s.key}
                  onPress={() => onPick(s)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${s.name}`}
                  style={({ pressed }) => [styles.tile, { backgroundColor: c.surface, borderColor: c.border, opacity: pressed ? 0.8 : 1 }]}
                >
                  <Text style={{ fontSize: 24 }}>{s.emoji}</Text>
                  <Txt variant="small" numberOfLines={2} style={{ textAlign: 'center' }}>
                    {s.name}
                  </Txt>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  emoji: { alignItems: 'center', justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  done: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendar: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space.md },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center' },
  dayDot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    width: '31%',
    minHeight: 84,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    padding: space.sm,
  },
});

/**
 * Home: bills that are overdue or due in the next 3 days, each with a ✓ to mark
 * it paid. Hidden when nothing is due.
 */
export function BillsDueSection({
  bills,
  onOpen,
  onDone,
  onSeeAll,
}: {
  bills: Bill[];
  onOpen: (billId: string) => void;
  onDone: (bill: Bill) => void;
  onSeeAll: () => void;
}) {
  const { c } = useTheme();
  if (!bills.length) return null;
  const now = Date.now();
  // One line that says it all: "2 bills due soon · ₹18,649" (per currency when mixed).
  const totals = new Map<string, number>();
  for (const b of bills) if (b.amount) totals.set(b.currency, (totals.get(b.currency) ?? 0) + b.amount);
  const totalText = [...totals].map(([cur, sum]) => formatMoney(sum, cur)).join(' + ');
  return (
    <View style={{ paddingHorizontal: space.lg, marginTop: space.xl }}>
      <View style={[homeStyles.list, { backgroundColor: c.accentSoft, borderColor: 'transparent' }]}>
        <Pressable onPress={onSeeAll} accessibilityRole="button" style={homeStyles.head}>
          <View style={{ flex: 1 }}>
            <Txt variant="h3">
              {bills.length} {bills.length === 1 ? 'bill' : 'bills'} due soon
            </Txt>
            <Txt variant="small" color={c.textSecondary}>
              Tap ✓ when paid · see all bills
            </Txt>
          </View>
          {totalText ? (
            <Txt variant="h3" color={c.accent}>
              {totalText}
            </Txt>
          ) : null}
        </Pressable>
        {bills.slice(0, 4).map(b => (
          <View key={b.id} style={{ paddingHorizontal: space.md }}>
            <BillRow bill={b} now={now} onPress={() => onOpen(b.id)} onDone={() => onDone(b)} />
          </View>
        ))}
      </View>
    </View>
  );
}

const homeStyles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs },
  list: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', paddingBottom: space.xs },
});
