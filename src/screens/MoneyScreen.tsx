import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { formatDay, formatMoney, parseAmount } from '../bills/plan';
import { categoryOf, methodLabel } from '../money/categories';
import {
  balancesWithPeople,
  billsLeftThisMonth,
  budgetStatus,
  cardCheck,
  dayHeading,
  entriesByDay,
  lastIncome,
  monthSummary,
  MONTH_LONG,
} from '../money/plan';
import { radius, space, useTheme } from '../theme';
import { Button, Card, EmptyState, Header, IconButton, Screen, TextField, Txt } from '../ui/primitives';
import { Sheet } from '../ui/Sheet';
import { BudgetBar, MoneyRow, MonthSwitcher, ShareBar } from '../ui/money';
import { toast } from '../ui/Toast';
import { MoneyEntry } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const PAGE = 40;

/**
 * Money: what went out and came in this month, by UPI, card and cash; a budget;
 * card bills compared with what was logged; money between people. All on the phone.
 */
export default function MoneyScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const money = useVault(s => s.money);
  const bills = useVault(s => s.bills);
  const items = useVault(s => s.items);
  const settings = useVault(s => s.settings);
  const updateSettings = useVault(s => s.updateSettings);
  const addMoney = useVault(s => s.addMoney);
  const updateMoney = useVault(s => s.updateMoney);
  const now = Date.now();
  const today = new Date(now);
  const [ym, setYm] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [shown, setShown] = useState(PAGE);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [budgetText, setBudgetText] = useState(settings.monthlyBudget ? String(settings.monthlyBudget) : '');
  const currency = settings.moneyCurrency || 'INR';
  const isThisMonth = ym.y === today.getFullYear() && ym.m === today.getMonth();

  const summary = useMemo(() => monthSummary(money, ym.y, ym.m, currency), [money, ym, currency]);
  const budget = budgetStatus(settings.monthlyBudget, summary.spent, ym.y, ym.m, now);
  const days = useMemo(() => entriesByDay(money, ym.y, ym.m), [money, ym]);
  const people = useMemo(() => balancesWithPeople(money), [money]);
  const toPay = useMemo(() => (isThisMonth ? billsLeftThisMonth(bills, money, now) : []), [bills, money, isThisMonth, now]);
  const checks = useMemo(
    () => bills.map(b => ({ bill: b, check: cardCheck(b, money, settings.dismissedChecks) })).filter(x => x.check),
    [bills, money, settings.dismissedChecks],
  );
  const salary = lastIncome(money, 'salary');
  const salaryThisMonth = money.some(e => e.kind === 'income' && e.category === 'salary' && new Date(e.at).getMonth() === today.getMonth() && new Date(e.at).getFullYear() === today.getFullYear());

  const cardLabel = (id?: string) => {
    const card = id ? items.find(i => i.id === id)?.meta.card : undefined;
    return card ? `${card.issuer || card.brand.toUpperCase()} ••${card.last4}` : undefined;
  };

  const move = (delta: number) => {
    const d = new Date(ym.y, ym.m + delta, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() });
    setShown(PAGE);
  };

  const toPayTotal = toPay.filter(t => t.bill.currency === currency).reduce((s, t) => s + t.left, 0);
  const maxCat = summary.byCategory[0]?.amount ?? 0;
  let rendered = 0;

  const settlePerson = (person: string, entries: MoneyEntry[], amount: number) =>
    Alert.alert(
      amount > 0 ? `Did ${person} pay you back?` : `Did you pay ${person} back?`,
      `${formatMoney(Math.abs(amount), entries[0].currency)} will be marked as settled.`,
      [
        { text: 'Not yet', style: 'cancel' },
        {
          text: 'Yes, settled',
          onPress: async () => {
            for (const e of entries) await updateMoney(e.id, { settledAt: Date.now() });
            toast('Marked as settled');
          },
        },
      ],
    );

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <Header
          onBack={() => nav.goBack()}
          title="Money"
          subtitle="Spending, income and money lent. Only on this phone."
          right={<IconButton name="add" filled label="Add spending or income" onPress={() => nav.navigate('MoneyEdit')} />}
        />
        <View style={{ paddingHorizontal: space.lg }}>
          <MonthSwitcher
            label={`${MONTH_LONG[ym.m]}${ym.y !== today.getFullYear() ? ` ${ym.y}` : ''}`}
            onPrev={() => move(-1)}
            onNext={() => move(1)}
            nextDisabled={isThisMonth}
          />

          <Card style={{ gap: space.md }}>
            <View style={styles.cols}>
              <View style={styles.col}>
                <Txt variant="label" color={c.textMuted}>
                  Spent
                </Txt>
                <Txt variant="title">{formatMoney(Math.round(summary.spent), currency)}</Txt>
              </View>
              <View style={styles.col}>
                <Txt variant="label" color={c.textMuted}>
                  Came in
                </Txt>
                <Txt variant="title" color={c.success}>
                  {formatMoney(Math.round(summary.income), currency)}
                </Txt>
              </View>
            </View>
            {summary.income > 0 ? (
              <Txt variant="caption" color={summary.left >= 0 ? c.textSecondary : c.danger}>
                {summary.left >= 0
                  ? `${formatMoney(Math.round(summary.left), currency)} left from what came in`
                  : `${formatMoney(Math.round(-summary.left), currency)} more went out than came in`}
              </Txt>
            ) : null}
            {budget ? (
              <Pressable onPress={() => setBudgetOpen(true)} accessibilityRole="button" accessibilityLabel="Change monthly budget">
                <BudgetBar status={budget} currency={currency} />
              </Pressable>
            ) : (
              <Pressable onPress={() => setBudgetOpen(true)} accessibilityRole="button" style={styles.link}>
                <Ionicons name="speedometer-outline" size={16} color={c.accent} />
                <Txt variant="caption" color={c.accent}>
                  Set a monthly budget
                </Txt>
              </Pressable>
            )}
            {summary.byMethod.length ? (
              <View style={styles.methods}>
                {summary.byMethod.map(m => (
                  <View key={m.method} style={[styles.method, { backgroundColor: c.surfaceAlt }]}>
                    <Txt variant="small" color={c.textSecondary}>
                      {methodLabel(m.method)}
                    </Txt>
                    <Txt variant="caption">{formatMoney(Math.round(m.amount), currency)}</Txt>
                  </View>
                ))}
              </View>
            ) : null}
            {summary.cardBillsPaid > 0 ? (
              <Txt variant="small" color={c.textMuted}>
                {formatMoney(Math.round(summary.cardBillsPaid), currency)} paid to credit cards isn’t counted again: those spends are already in.
              </Txt>
            ) : null}
          </Card>

          <View style={styles.quick}>
            <Pressable
              onPress={() => nav.navigate('MoneyPaste')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.quickBtn, { backgroundColor: c.accentSoft, opacity: pressed ? 0.85 : 1 }]}
            >
              <Ionicons name="chatbox-ellipses-outline" size={20} color={c.accent} />
              <Txt variant="bodyStrong">Paste bank messages</Txt>
              <Txt variant="small" color={c.textSecondary}>
                UPI and card SMS, read on the phone
              </Txt>
            </Pressable>
            {salary && !salaryThisMonth && isThisMonth ? (
              <Pressable
                onPress={async () => {
                  await addMoney([{ ...salary, id: undefined, at: Date.now(), source: 'manual', settledAt: undefined }]);
                  toast(`Salary added · ${formatMoney(salary.amount, salary.currency)}`, 'checkmark-circle');
                }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.quickBtn, { backgroundColor: c.successSoft, opacity: pressed ? 0.85 : 1 }]}
              >
                <Ionicons name="briefcase-outline" size={20} color={c.success} />
                <Txt variant="bodyStrong">Salary came in</Txt>
                <Txt variant="small" color={c.textSecondary}>
                  {formatMoney(salary.amount, salary.currency)}, same as last time
                </Txt>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => nav.navigate('MoneyEdit', { kind: 'income' })}
                accessibilityRole="button"
                style={({ pressed }) => [styles.quickBtn, { backgroundColor: c.successSoft, opacity: pressed ? 0.85 : 1 }]}
              >
                <Ionicons name="arrow-down-circle-outline" size={20} color={c.success} />
                <Txt variant="bodyStrong">Money came in</Txt>
                <Txt variant="small" color={c.textSecondary}>
                  Salary, bonus, refund
                </Txt>
              </Pressable>
            )}
          </View>

          {checks.map(({ bill, check }) => (
            <Card key={check!.key} style={{ marginTop: space.md, borderColor: c.warning, gap: space.sm }}>
              <Txt variant="bodyStrong">
                {bill.name}: {formatMoney(check!.statement, bill.currency)} on the bill
              </Txt>
              <Txt variant="caption" color={c.textSecondary} style={{ fontWeight: '400' }}>
                {check!.difference > 0
                  ? `You logged ${formatMoney(check!.logged, bill.currency)} on this card from ${formatDay(check!.from, now)} to ${formatDay(check!.to, now)}. ${formatMoney(check!.difference, bill.currency)} of it isn’t in your spending yet.`
                  : `You logged ${formatMoney(check!.logged, bill.currency)} on this card, ${formatMoney(-check!.difference, bill.currency)} more than the bill. Some spends may be on next month’s bill.`}
              </Txt>
              <View style={styles.row}>
                {check!.difference > 0 ? (
                  <Button
                    title={`Add ${formatMoney(check!.difference, bill.currency)}`}
                    compact
                    onPress={async () => {
                      await addMoney([
                        {
                          kind: 'expense',
                          amount: check!.difference,
                          currency: bill.currency,
                          category: 'card-spends',
                          method: 'card',
                          cardItemId: bill.cardItemId,
                          note: `${bill.name}: spends not logged`,
                          at: check!.to - 60 * 60 * 1000,
                          source: 'manual',
                        },
                      ]);
                      await updateSettings({ dismissedChecks: [...settings.dismissedChecks, check!.key].slice(-50) });
                      toast('Added to spending');
                    }}
                  />
                ) : null}
                <Button
                  title="It’s fine"
                  variant="secondary"
                  compact
                  onPress={() => void updateSettings({ dismissedChecks: [...settings.dismissedChecks, check!.key].slice(-50) })}
                />
              </View>
            </Card>
          ))}

          {toPay.length ? (
            <View style={{ marginTop: space.xl }}>
              <View style={styles.head}>
                <Txt variant="label" color={c.textMuted}>
                  Still to pay this month
                </Txt>
                {toPayTotal ? <Txt variant="caption">{formatMoney(Math.round(toPayTotal), currency)}</Txt> : null}
              </View>
              {toPay.slice(0, 4).map(t => (
                <Pressable
                  key={`${t.bill.id}:${t.dueAt}`}
                  onPress={() => nav.navigate('BillPay', { billId: t.bill.id })}
                  accessibilityRole="button"
                  style={[styles.toPay, { borderBottomColor: c.border }]}
                >
                  <Txt variant="body" style={{ fontSize: 16 }}>
                    {t.bill.emoji}
                  </Txt>
                  <Txt variant="body" numberOfLines={1} style={{ flex: 1 }}>
                    {t.bill.name}
                  </Txt>
                  <Txt variant="small" color={c.textSecondary}>
                    {formatDay(t.dueAt, now)}
                  </Txt>
                  <Txt variant="bodyStrong">{formatMoney(t.left, t.bill.currency)}</Txt>
                </Pressable>
              ))}
              {toPay.length > 4 ? (
                <Txt variant="small" color={c.textMuted} style={{ marginTop: space.xs }}>
                  and {toPay.length - 4} more in Bills
                </Txt>
              ) : null}
            </View>
          ) : null}

          {people.length ? (
            <View style={{ marginTop: space.xl }}>
              <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
                Between people
              </Txt>
              {people.map(p => (
                <Pressable
                  key={`${p.person}|${p.currency}`}
                  onPress={() => settlePerson(p.person, p.entries, p.amount)}
                  accessibilityRole="button"
                  style={[styles.toPay, { borderBottomColor: c.border }]}
                >
                  <Txt variant="body" style={{ fontSize: 16 }}>
                    🤝
                  </Txt>
                  <Txt variant="body" numberOfLines={1} style={{ flex: 1 }}>
                    {p.amount > 0 ? `${p.person} owes you` : `You owe ${p.person}`}
                  </Txt>
                  <Txt variant="bodyStrong" color={p.amount > 0 ? c.success : c.danger}>
                    {formatMoney(Math.abs(p.amount), p.currency)}
                  </Txt>
                </Pressable>
              ))}
            </View>
          ) : null}

          {summary.byCategory.length ? (
            <View style={{ marginTop: space.xl }}>
              <Txt variant="label" color={c.textMuted}>
                Where it went
              </Txt>
              {summary.byCategory.slice(0, 6).map(cat => {
                const def = categoryOf(cat.category);
                return <ShareBar key={cat.category} label={def.label} emoji={def.emoji} amount={cat.amount} max={maxCat} currency={currency} />;
              })}
            </View>
          ) : null}

          {days.length ? (
            days.map(d => {
              if (rendered >= shown) return null;
              const list = d.entries.slice(0, shown - rendered);
              rendered += list.length;
              return (
                <View key={d.day} style={{ marginTop: space.xl }}>
                  <Txt variant="label" color={c.textMuted}>
                    {dayHeading(d.day, now)}
                  </Txt>
                  {list.map(e => (
                    <MoneyRow key={e.id} entry={e} cardLabel={cardLabel(e.cardItemId)} onPress={() => nav.navigate('MoneyEdit', { entryId: e.id })} />
                  ))}
                </View>
              );
            })
          ) : (
            <EmptyState
              emoji="🪙"
              title={isThisMonth ? 'Nothing logged this month' : 'Nothing logged that month'}
              body="Add what you spend by UPI, card or cash in a few taps, or paste your bank messages and Forward reads them. Bills you mark paid land here too."
              action={{ label: 'Add spending', icon: 'add', onPress: () => nav.navigate('MoneyEdit') }}
            />
          )}
          {days.reduce((n, d) => n + d.entries.length, 0) > shown ? (
            <Button title="Show more" variant="secondary" onPress={() => setShown(s => s + PAGE)} style={{ marginTop: space.lg }} />
          ) : null}
        </View>
      </ScrollView>

      <Sheet visible={budgetOpen} onClose={() => setBudgetOpen(false)} title="Monthly budget" subtitle="How much you want to spend in a month. Bills you pay count too.">
        <View style={{ paddingHorizontal: space.lg }}>
          <TextField
            label={`Amount (${currency})`}
            value={budgetText}
            onChangeText={setBudgetText}
            keyboardType="decimal-pad"
            placeholder="40000"
            autoFocus
          />
          <Button
            title={budgetText.trim() ? 'Save budget' : 'No budget'}
            onPress={async () => {
              const v = parseAmount(budgetText) ?? 0;
              await updateSettings({ monthlyBudget: v });
              setBudgetOpen(false);
              toast(v ? `Budget set · ${formatMoney(v, currency)} a month` : 'Budget removed');
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: 'row', gap: space.lg },
  col: { flex: 1, gap: 2 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  methods: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  method: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.sm, gap: 1 },
  quick: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  quickBtn: { flex: 1, padding: space.lg, borderRadius: radius.xl, gap: 2 },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xs },
  toPay: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth },
});
