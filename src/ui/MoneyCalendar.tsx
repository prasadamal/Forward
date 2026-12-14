import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { dayNoon, daysUntil, formatDay, formatMoney } from '../bills/plan';
import { buildMoneyCalendar, CalEvent } from '../money/calendar';
import { monthSummary, MONTH_LONG } from '../money/plan';
import { radius, space, useTheme } from '../theme';
import { Chip, Txt } from './primitives';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const DAY = 24 * 60 * 60 * 1000;
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const PAYDAYS: { day: number; label: string }[] = [
  { day: 1, label: '1st' },
  { day: 5, label: '5th' },
  { day: 7, label: '7th' },
  { day: 10, label: '10th' },
  { day: 25, label: '25th' },
  { day: 28, label: '28th' },
  { day: 31, label: 'Last day' },
];

/**
 * "Until payday": a line from today to salary with each bill on it, and what the
 * bills before payday add up to. Opens into a small calendar with every bill,
 * salary, birthday and ticket, and a running total.
 */
export function MoneyCalendarCard() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const bills = useVault(s => s.bills);
  const money = useVault(s => s.money);
  const occasions = useVault(s => s.occasions);
  const items = useVault(s => s.items);
  const settings = useVault(s => s.settings);
  const updateSettings = useVault(s => s.updateSettings);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const now = Date.now();
  const today = dayNoon(now);
  const currency = settings.moneyCurrency || 'INR';

  const cal = useMemo(
    () => buildMoneyCalendar({ bills, entries: money, occasions, items, now, salaryDay: settings.salaryDay, currency }),
    [bills, money, occasions, items, settings.salaryDay, currency], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const d = new Date(now);
  const month = useMemo(() => monthSummary(money, d.getFullYear(), d.getMonth(), currency), [money, currency]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!cal.events.length && !cal.payday) return null;

  const span = Math.max(1, Math.round(((cal.payday?.day ?? cal.until) - today) / DAY));
  const daysToPay = cal.payday ? daysUntil(cal.payday.day, now) : undefined;
  const lineEvents = cal.events.filter(e => e.kind === 'bill' || e.kind === 'salary').filter(e => e.day <= (cal.payday?.day ?? cal.until));
  const leftFromIncome = month.income > 0 ? Math.round(month.income - month.spent - cal.neededBefore) : undefined;

  const open1 = (e: CalEvent) => {
    if (e.billId) nav.navigate('BillPay', { billId: e.billId });
    else if (e.itemId) nav.navigate('Item', { itemId: e.itemId });
    else if (e.kind === 'birthday') nav.navigate('Occasions');
    else if (e.kind === 'salary') nav.navigate('Money');
  };

  // Calendar grid: from this week's Monday to the end of the week holding the last day shown.
  const startDate = new Date(today);
  const lead = (startDate.getDay() + 6) % 7;
  const gridStart = today - lead * DAY;
  const weeks = Math.ceil((Math.round((cal.until - gridStart) / DAY) + 1) / 7);
  const byDay = new Map<number, CalEvent[]>();
  for (const e of cal.events) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const listed = picked !== null ? byDay.get(picked) ?? [] : cal.events;
  let running = 0;

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Pressable
        onPress={() => {
          setOpen(v => !v);
          setPicked(null);
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.head}
      >
        <Txt variant="h3" style={{ fontSize: 16 }}>
          {cal.payday ? (daysToPay === 0 ? 'Payday is today' : `Until payday · ${daysToPay} ${daysToPay === 1 ? 'day' : 'days'}`) : 'Next 30 days'}
        </Txt>
        <Txt variant="caption" color={c.accent}>
          {open ? 'Less' : 'Calendar'}
        </Txt>
      </Pressable>

      <View style={styles.line} accessible accessibilityLabel={lineEvents.map(e => `${e.title} ${formatDay(e.day, now)}`).join(', ')}>
        <View style={[styles.rail, { backgroundColor: c.surfaceAlt }]} />
        <View style={[styles.dot, { backgroundColor: c.accentFill, left: 0 }]} />
        {lineEvents.slice(0, 12).map((e, i) => {
          const pct = Math.max(5, Math.min(95, ((e.day - today) / DAY / span) * 100));
          const isPay = e.kind === 'salary';
          return (
            <View
              key={`${e.kind}${e.billId ?? ''}${e.day}${i}`}
              style={[
                styles.mark,
                {
                  left: `${pct}%`,
                  top: isPay ? 4 : i % 2 ? 12 : 0,
                  backgroundColor: isPay ? c.successSoft : e.overdue ? c.dangerSoft : c.surface,
                  borderColor: isPay ? c.success : e.overdue ? c.danger : c.border,
                },
              ]}
            >
              <Text style={{ fontSize: 13 }}>{e.emoji}</Text>
            </View>
          );
        })}
      </View>
      <View style={styles.ends}>
        <Txt variant="small" color={c.textMuted}>
          Today
        </Txt>
        <Txt variant="small" color={c.textMuted}>
          {cal.payday ? `Salary · ${formatDay(cal.payday.day, now)}` : formatDay(cal.until, now)}
        </Txt>
      </View>

      <Txt variant="body">
        <Txt variant="bodyStrong">{formatMoney(Math.round(cal.neededBefore), currency)}</Txt>
        {cal.payday ? ' of bills before salary' : ' of bills in the next 30 days'}
        {cal.onPayday ? `, and ${formatMoney(Math.round(cal.onPayday), currency)} on payday` : ''}.
        {cal.overdueCount ? (
          <Txt variant="body" color={c.danger}>
            {` ${cal.overdueCount} overdue.`}
          </Txt>
        ) : null}
      </Txt>
      {leftFromIncome !== undefined && cal.payday ? (
        <Txt variant="small" color={c.textMuted}>
          {leftFromIncome >= 0
            ? `About ${formatMoney(leftFromIncome, currency)} of ${MONTH_LONG[d.getMonth()]}’s income is left after them, going by what you logged.`
            : `That’s about ${formatMoney(-leftFromIncome, currency)} more than is left of ${MONTH_LONG[d.getMonth()]}’s income, going by what you logged.`}
        </Txt>
      ) : !cal.payday ? (
        <Pressable onPress={() => setPayOpen(v => !v)} accessibilityRole="button">
          <Txt variant="caption" color={c.accent}>
            Set your payday to see what’s needed before salary
          </Txt>
        </Pressable>
      ) : null}

      {open || payOpen ? (
        <View style={{ marginTop: space.sm, gap: space.sm }}>
          <View style={styles.chips}>
            <Txt variant="caption" color={c.textSecondary} style={{ alignSelf: 'center' }}>
              Payday
            </Txt>
            {PAYDAYS.map(p => (
              <Chip
                key={p.day}
                label={p.label}
                selected={settings.salaryDay === p.day}
                onPress={() => {
                  void updateSettings({ salaryDay: settings.salaryDay === p.day ? 0 : p.day });
                  setPicked(null);
                }}
              />
            ))}
          </View>
          {settings.salaryDay === 0 && cal.payday ? (
            <Txt variant="small" color={c.textMuted}>
              Guessed from the last salary you logged. Pick a day to fix it.
            </Txt>
          ) : null}
        </View>
      ) : null}

      {open ? (
        <>
          <View style={styles.grid}>
            {WEEK.map((w, i) => (
              <View key={`w${i}`} style={styles.cell}>
                <Txt variant="small" color={c.textMuted}>
                  {w}
                </Txt>
              </View>
            ))}
            {Array.from({ length: weeks * 7 }, (_, i) => {
              const day = dayNoon(gridStart + i * DAY);
              const evs = byDay.get(day) ?? [];
              const outside = day < today || day > cal.until;
              const pay = evs.some(e => e.kind === 'salary');
              const sel = picked === day;
              return (
                <Pressable
                  key={day}
                  disabled={outside}
                  onPress={() => setPicked(sel ? null : day)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: sel }}
                  accessibilityLabel={`${formatDay(day, now)}${evs.length ? `, ${evs.map(e => e.title).join(', ')}` : ''}`}
                  style={styles.cell}
                >
                  <View
                    style={[
                      styles.day,
                      { backgroundColor: outside ? 'transparent' : pay ? c.successSoft : evs.length ? c.accentSoft : c.surfaceAlt },
                      sel && { borderWidth: 2, borderColor: c.accentFill },
                    ]}
                  >
                    <Txt variant="small" color={outside ? c.textMuted : day === today ? c.accent : c.text} style={{ fontWeight: day === today ? '700' : '500' }}>
                      {new Date(day).getDate()}
                    </Txt>
                    <Text style={{ fontSize: 10, lineHeight: 12 }}>{evs.slice(0, 2).map(e => e.emoji).join('')}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <Txt variant="label" color={c.textMuted} style={{ marginTop: space.md }}>
            {picked !== null ? formatDay(picked, now) : 'Coming up'}
          </Txt>
          {listed.length ? (
            listed.map((e, i) => {
              const counts = e.kind === 'bill' && !!e.amount && e.currency === currency;
              if (counts && picked === null) running += e.amount!;
              return (
                <Pressable
                  key={`${e.kind}${e.billId ?? e.itemId ?? e.title}${e.day}${i}`}
                  onPress={() => open1(e)}
                  accessibilityRole="button"
                  style={[styles.row, { borderBottomColor: c.border }]}
                >
                  <Text style={{ fontSize: 17 }}>{e.emoji}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt variant="body" numberOfLines={1} style={{ fontWeight: '500' }}>
                      {e.title}
                    </Txt>
                    <Txt variant="small" color={e.overdue ? c.danger : c.textSecondary} numberOfLines={1}>
                      {[e.overdue ? 'Overdue' : formatDay(e.day, now), e.auto ? 'auto-pay' : '', e.kind === 'salary' ? 'payday' : ''].filter(Boolean).join(' · ')}
                    </Txt>
                  </View>
                  {e.amount ? (
                    <View style={{ alignItems: 'flex-end' }}>
                      <Txt variant="bodyStrong" color={e.kind === 'salary' ? c.success : c.text}>
                        {e.kind === 'salary' ? '+' : ''}
                        {formatMoney(e.amount, e.currency)}
                      </Txt>
                      {counts && picked === null ? (
                        <Txt variant="small" color={c.textMuted}>
                          {formatMoney(Math.round(running), currency)} so far
                        </Txt>
                      ) : null}
                    </View>
                  ) : null}
                </Pressable>
              );
            })
          ) : (
            <Txt variant="small" color={c.textMuted} style={{ marginTop: space.xs }}>
              Nothing that day.
            </Txt>
          )}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, padding: space.lg, gap: space.sm, marginTop: space.md },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  line: { height: 44, marginHorizontal: 14, marginTop: space.xs },
  rail: { position: 'absolute', left: 0, right: 0, top: 20, height: 4, borderRadius: 2 },
  dot: { position: 'absolute', top: 16, width: 12, height: 12, borderRadius: 6, marginLeft: -6 },
  mark: {
    position: 'absolute',
    width: 28,
    height: 28,
    marginLeft: -14,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md },
  cell: { width: `${100 / 7}%`, padding: 2, alignItems: 'center' },
  day: { width: '100%', minHeight: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
});
