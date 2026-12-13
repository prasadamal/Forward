import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { PayMethod } from '../types';
import { dayNoon, dueLabel, formatDay, formatMoney, parseAmount } from '../bills/plan';
import { leftToPay, paidThisCycle } from '../money/plan';
import { space, useTheme } from '../theme';
import { Button, Card, Chip, Header, Screen, TextField, Txt } from '../ui/primitives';
import { BillEmoji, useToneColor } from '../ui/bills';
import { MethodChips } from '../ui/money';
import { toast } from '../ui/Toast';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'BillPay'>;

const DAY = 24 * 60 * 60 * 1000;

/**
 * Pay a bill, all of it or a part: "₹14,000 bill, paid ₹4,000 now, ₹10,000 left".
 * Parts add up until the due date is settled, then the bill moves to its next date.
 */
export default function BillPayScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const toneColor = useToneColor();
  const { billId } = useRoute<Route>().params;
  const bill = useVault(s => s.bills.find(b => b.id === billId));
  const money = useVault(s => s.money);
  const items = useVault(s => s.items);
  const payBill = useVault(s => s.payBill);
  const undoBillPayment = useVault(s => s.undoBillPayment);
  const deleteMoney = useVault(s => s.deleteMoney);
  const now = Date.now();

  const paid = bill ? paidThisCycle(bill, money) : 0;
  const left = bill ? leftToPay(bill, money) : undefined;
  const [amountText, setAmountText] = useState(left ? String(left) : '');
  const [method, setMethod] = useState<PayMethod>(bill?.payMethod ?? (bill?.kind === 'card' ? 'upi' : 'upi'));
  const [cardItemId, setCardItemId] = useState<string | undefined>(bill?.kind === 'card' ? undefined : bill?.cardItemId);
  const [yesterday, setYesterday] = useState(false);
  const [saving, setSaving] = useState(false);
  const cards = useMemo(() => items.filter(i => i.type === 'card' && !i.trashedAt && i.meta.card), [items]);
  const parts = useMemo(
    () => (bill ? money.filter(e => e.billId === bill.id && e.billDueAt === bill.dueAt).sort((a, b) => a.at - b.at) : []),
    [bill, money],
  );

  if (!bill) {
    return (
      <Screen>
        <Header onBack={() => nav.goBack()} title="Bill not found" />
      </Screen>
    );
  }

  const amount = parseAmount(amountText);
  const due = dueLabel(bill, now);
  const isCard = bill.kind === 'card';
  const willSettle = !bill.amount || !amount || amount >= (left ?? 0) - 0.5;

  const pay = async () => {
    if (bill.amount && !amount) {
      Alert.alert('How much did you pay?', 'Type the amount, like 4000.');
      return;
    }
    setSaving(true);
    try {
      const after = await payBill(bill.id, {
        amount,
        method,
        cardItemId: method === 'card' ? cardItemId : undefined,
        at: yesterday ? dayNoon(now - DAY) : Date.now(),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      const moved = after && after.dueAt !== bill.dueAt;
      toast(
        moved || after?.ended
          ? after?.ended
            ? `${bill.name} paid. All done.`
            : `${bill.name} paid · next ${formatDay(after!.dueAt, Date.now())}`
          : `${formatMoney(amount ?? 0, bill.currency)} paid · ${formatMoney(Math.max(0, (left ?? 0) - (amount ?? 0)), bill.currency)} left`,
        'checkmark-circle',
        moved
          ? { label: 'Undo', run: () => void undoBillPayment(bill.id).then(() => toast('Payment undone', 'arrow-undo')) }
          : undefined,
      );
      nav.goBack();
    } catch (e) {
      Alert.alert('Couldn’t save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const quick: { label: string; value: number }[] = [];
  if (left) quick.push({ label: `All ${formatMoney(left, bill.currency)}`, value: left });
  if (isCard && bill.minDue && left && bill.minDue - paid > 0 && bill.minDue - paid < left) {
    quick.push({ label: `Minimum ${formatMoney(bill.minDue - paid, bill.currency)}`, value: Math.round((bill.minDue - paid) * 100) / 100 });
  }
  if (left && left >= 2000) quick.push({ label: 'Half', value: Math.round(left / 2) });

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Header onBack={() => nav.goBack()} backLabel="Cancel" />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 60 }}>
          <View style={styles.titleRow}>
            <BillEmoji emoji={bill.emoji} size={52} />
            <View style={{ flex: 1 }}>
              <Txt variant="title" numberOfLines={2}>
                Pay {bill.name}
              </Txt>
              <Txt variant="caption" color={toneColor(due.tone)}>
                {due.text}
              </Txt>
            </View>
          </View>

          {bill.amount ? (
            <Card style={{ gap: 4, marginBottom: space.lg }}>
              <Txt variant="label" color={c.textMuted}>
                Left to pay
              </Txt>
              <Txt variant="title">{formatMoney(left ?? 0, bill.currency)}</Txt>
              <Txt variant="caption" color={c.textSecondary} style={{ fontWeight: '400' }}>
                {paid > 0
                  ? `${formatMoney(paid, bill.currency)} of ${formatMoney(bill.amount, bill.currency)} paid so far`
                  : `The bill is ${formatMoney(bill.amount, bill.currency)}${bill.minDue ? `, minimum ${formatMoney(bill.minDue, bill.currency)}` : ''}`}
              </Txt>
            </Card>
          ) : null}

          <TextField
            label="Paid now"
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="decimal-pad"
            placeholder={bill.amount ? String(left) : 'Amount (optional)'}
            autoFocus={!left}
          />
          {quick.length ? (
            <View style={[styles.chips, { marginTop: -space.sm, marginBottom: space.md }]}>
              {quick.map(q => (
                <Chip key={q.label} label={q.label} selected={amount === q.value} onPress={() => setAmountText(String(q.value))} />
              ))}
            </View>
          ) : null}

          <Txt variant="label" color={c.textMuted} style={styles.label}>
            Paid with
          </Txt>
          <MethodChips value={method} onChange={setMethod} only={isCard ? ['upi', 'bank', 'wallet', 'cash', 'other'] : undefined} />
          {method === 'card' && cards.length ? (
            <View style={[styles.chips, { marginTop: space.sm }]}>
              {cards.map(card => (
                <Chip
                  key={card.id}
                  icon="💳"
                  label={`${card.meta.card!.issuer || card.meta.card!.brand.toUpperCase()} ••${card.meta.card!.last4}`}
                  selected={cardItemId === card.id}
                  onPress={() => setCardItemId(card.id)}
                />
              ))}
            </View>
          ) : null}

          <Txt variant="label" color={c.textMuted} style={styles.label}>
            When
          </Txt>
          <View style={styles.chips}>
            <Chip label="Today" selected={!yesterday} onPress={() => setYesterday(false)} />
            <Chip label="Yesterday" selected={yesterday} onPress={() => setYesterday(true)} />
          </View>

          <Txt variant="small" color={c.textMuted} style={{ marginTop: space.lg }}>
            {willSettle
              ? isCard
                ? 'Settles this bill. Card bill payments aren’t counted as new spending: the spends on the card already were.'
                : 'Settles this due date and moves the bill to the next one. It shows in your spending.'
              : `A part payment. The bill stays on your list with ${formatMoney(Math.max(0, (left ?? 0) - (amount ?? 0)), bill.currency)} left.`}
          </Txt>
          <Button
            title={amount ? `Paid ${formatMoney(amount, bill.currency)}` : 'Mark paid'}
            onPress={() => void pay()}
            loading={saving}
            style={{ marginTop: space.lg }}
          />

          {parts.length ? (
            <View style={{ marginTop: space.xl }}>
              <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
                Paid towards this bill
              </Txt>
              {parts.map(p => (
                <View key={p.id} style={[styles.part, { borderBottomColor: c.border }]}>
                  <Txt variant="caption" style={{ flex: 1 }}>
                    {formatDay(p.at, now)}
                  </Txt>
                  <Txt variant="caption">{formatMoney(p.amount, p.currency)}</Txt>
                  <Button
                    title="Remove"
                    variant="ghost"
                    compact
                    onPress={() =>
                      Alert.alert('Remove this payment?', undefined, [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Remove', style: 'destructive', onPress: () => void deleteMoney([p.id]) },
                      ])
                    }
                  />
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.lg },
  label: { marginBottom: space.sm, marginTop: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  part: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth },
});
