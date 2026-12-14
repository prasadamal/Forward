import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { formatMoney, groupBills, spendSummary } from '../bills/plan';
import { whatToWatch } from '../bills/watch';
import { useBillDone } from '../bills/useBillDone';
import { radius, space, useTheme } from '../theme';
import { Card, EmptyState, Header, IconButton, Screen, Txt } from '../ui/primitives';
import { AddBillSheet, BillEmoji, BillRow } from '../ui/bills';
import { Bill } from '../types';
import { budgetStatus, monthSummary, MONTH_LONG } from '../money/plan';
import { upcoming as upcomingOccasions, whenLabel } from '../occasions/plan';
import { BudgetBar } from '../ui/money';
import { MoneyCalendarCard } from '../ui/MoneyCalendar';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function BillsScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const bills = useVault(s => s.bills);
  const items = useVault(s => s.items);
  const money = useVault(s => s.money);
  const occasions = useVault(s => s.occasions);
  const settings = useVault(s => s.settings);
  const done = useBillDone();
  const [addOpen, setAddOpen] = useState(false);
  const [showEnded, setShowEnded] = useState(false);
  const now = Date.now();

  const groups = useMemo(() => groupBills(bills, now), [bills, now]);
  const spend = useMemo(() => spendSummary(bills), [bills]);
  const watch = useMemo(() => whatToWatch(bills, items), [bills, items]);
  const active = bills.filter(b => !b.ended).length;
  const today = new Date(now);
  const currency = settings.moneyCurrency || 'INR';
  const month = useMemo(() => monthSummary(money, today.getFullYear(), today.getMonth(), currency), [money, currency]); // eslint-disable-line react-hooks/exhaustive-deps
  const budget = budgetStatus(settings.monthlyBudget, month.spent, today.getFullYear(), today.getMonth(), now);
  const nextDates = useMemo(() => upcomingOccasions(occasions, now, 30).slice(0, 2), [occasions]); // eslint-disable-line react-hooks/exhaustive-deps

  const section = (title: string, list: Bill[], tone?: string) =>
    list.length ? (
      <View style={{ marginTop: space.xl }}>
        <Txt variant="label" color={tone ?? c.textMuted}>
          {title}
        </Txt>
        {list.map(b => (
          <BillRow key={b.id} bill={b} now={now} onPress={() => nav.navigate('BillEdit', { billId: b.id })} onDone={() => done(b)} />
        ))}
      </View>
    ) : null;

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <Header
          title="Bills"
          subtitle="Subscriptions, bills, card due dates and free trials"
          large
          right={<IconButton name="add" filled label="Add a bill or subscription" onPress={() => setAddOpen(true)} />}
        />
        <View style={{ paddingHorizontal: space.lg }}>
          <Pressable
            onPress={() => nav.navigate('Money')}
            accessibilityRole="button"
            accessibilityLabel={`Money. Spent ${formatMoney(Math.round(month.spent), currency)} in ${MONTH_LONG[today.getMonth()]}`}
            style={({ pressed }) => [styles.money, { backgroundColor: c.surface, borderColor: c.border, opacity: pressed ? 0.9 : 1 }]}
          >
            <View style={styles.moneyHead}>
              <View style={{ flex: 1 }}>
                <Txt variant="label" color={c.textMuted}>
                  Spent in {MONTH_LONG[today.getMonth()]}
                </Txt>
                <Txt variant="title">{formatMoney(Math.round(month.spent), currency)}</Txt>
              </View>
              {month.income ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt variant="label" color={c.textMuted}>
                    Came in
                  </Txt>
                  <Txt variant="h3" color={c.success}>
                    {formatMoney(Math.round(month.income), currency)}
                  </Txt>
                </View>
              ) : null}
              <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
            </View>
            {budget ? <BudgetBar status={budget} currency={currency} /> : null}
            <Txt variant="small" color={c.textSecondary}>
              {month.count ? 'UPI, card and cash in one place · tap to see where it went' : 'Track UPI, card and cash spending, salary and money lent'}
            </Txt>
          </Pressable>
          <MoneyCalendarCard />

          {!bills.length ? (
            <EmptyState
              emoji="🗓️"
              title="Never miss a due date"
              body="Add Netflix, rent, electricity or a credit card bill in a few taps. Forward reminds you before it’s due, and one tap marks it paid. Everything stays encrypted on this phone."
              action={{ label: 'Add the first one', icon: 'add', onPress: () => setAddOpen(true) }}
            />
          ) : null}

          {spend.length ? (
            <Card style={{ marginTop: space.md, backgroundColor: c.accentSoft, borderColor: 'transparent' }}>
              <Txt variant="label" color={c.accent}>
                Regular spending
              </Txt>
              {spend.map(line => (
                <View key={line.currency} style={{ marginTop: space.sm }}>
                  <Txt variant="title">
                    {formatMoney(Math.round(line.monthly), line.currency)}
                    <Txt variant="body" color={c.textSecondary}>
                      {' '}
                      a month
                    </Txt>
                  </Txt>
                  <Txt variant="caption" color={c.textSecondary}>
                    {formatMoney(Math.round(line.yearly), line.currency)} a year · {line.count}{' '}
                    {line.count === 1 ? 'subscription or bill' : 'subscriptions and bills'}
                  </Txt>
                </View>
              ))}
              <Txt variant="small" color={c.textMuted} style={{ marginTop: space.sm }}>
                Credit card bills and free trials aren’t counted. {active} active in total.
              </Txt>
            </Card>
          ) : null}

          {section('Overdue', groups.overdue, c.danger)}
          {section('Next 7 days', groups.soon)}

          {watch.length ? (
            <View style={{ marginTop: space.xl }}>
              <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
                What to watch
              </Txt>
              {watch.map(w => (
                <Pressable
                  key={w.service.key}
                  onPress={() => nav.navigate('Watchlist', { service: w.service.key })}
                  accessibilityRole="button"
                  accessibilityLabel={`${w.service.name}: ${w.total} on your watch list`}
                  style={({ pressed }) => [styles.watch, { backgroundColor: c.surface, borderColor: c.border, opacity: pressed ? 0.85 : 1 }]}
                >
                  <BillEmoji emoji={w.service.emoji} size={40} />
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong">{w.service.name}</Txt>
                    <Txt variant="small" color={c.textSecondary} numberOfLines={2}>
                      {w.total
                        ? w.items.map(i => i.title || 'Untitled').join(' · ') + (w.total > w.items.length ? ` +${w.total - w.items.length}` : '')
                        : 'Nothing on your list yet. Add something to watch, or is it time to cancel?'}
                    </Txt>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
                </Pressable>
              ))}
            </View>
          ) : null}

          {section('Later', groups.later)}

          <View style={{ marginTop: space.xl }}>
            <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
              Dates to remember
            </Txt>
            <Pressable
              onPress={() => nav.navigate('Occasions')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.watch, { backgroundColor: c.surface, borderColor: c.border, opacity: pressed ? 0.85 : 1 }]}
            >
              <BillEmoji emoji="🎂" size={40} />
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">Birthdays & anniversaries</Txt>
                <Txt variant="small" color={c.textSecondary} numberOfLines={2}>
                  {nextDates.length
                    ? nextDates.map(o => `${o.name} · ${whenLabel(o, now).text.toLowerCase()}`).join('  ·  ')
                    : occasions.length
                      ? `${occasions.length} saved · none in the next month`
                      : 'Add family and friends; Forward reminds you the day before'}
                </Txt>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
            </Pressable>
          </View>

          {groups.ended.length ? (
            <View style={{ marginTop: space.xl }}>
              <Pressable onPress={() => setShowEnded(v => !v)} accessibilityRole="button" style={styles.endedHead}>
                <Txt variant="label" color={c.textMuted}>
                  Ended ({groups.ended.length})
                </Txt>
                <Ionicons name={showEnded ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} />
              </Pressable>
              {showEnded
                ? groups.ended.map(b => (
                    <BillRow key={b.id} bill={b} now={now} onPress={() => nav.navigate('BillEdit', { billId: b.id })} />
                  ))
                : null}
            </View>
          ) : null}
        </View>
      </ScrollView>
      <AddBillSheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        onPick={s => {
          setAddOpen(false);
          nav.navigate('BillEdit', { service: s.key });
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  watch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.sm,
  },
  endedHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  money: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm, marginTop: space.md },
  moneyHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
