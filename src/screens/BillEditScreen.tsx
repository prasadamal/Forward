import React, { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { getSession } from '../store/session';
import { BillCycle, BillKind, BillPayment, PayMethod } from '../types';
import {
  CURRENCIES,
  CYCLE_LABELS,
  DEFAULT_INTERVAL_DAYS,
  dayNoon,
  dueLabel,
  formatDay,
  formatMoney,
  parseAmount,
} from '../bills/plan';
import { isWatchService, serviceByKey } from '../bills/services';
import { watchlistFor } from '../bills/watch';
import { radius, space, useTheme } from '../theme';
import { Button, Chip, Header, ListRow, Screen, Section, TextField, Txt } from '../ui/primitives';
import { ChoiceSheet } from '../ui/ChoiceSheet';
import { BillEmoji, MonthCalendar, useToneColor } from '../ui/bills';
import { toast } from '../ui/Toast';
import { MethodChips } from '../ui/money';
import { leftToPay, paidThisCycle } from '../money/plan';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'BillEdit'>;

const KINDS: { key: BillKind; label: string }[] = [
  { key: 'subscription', label: 'Subscription' },
  { key: 'bill', label: 'Bill' },
  { key: 'card', label: 'Credit card' },
  { key: 'trial', label: 'Free trial' },
];
const CYCLES: BillCycle[] = ['monthly', 'bimonthly', 'quarterly', 'halfyearly', 'yearly', 'weekly', 'biweekly', 'days', 'once'];
/** Prepaid mobile and DTH plans. */
const DAY_PLANS = [28, 56, 84, 90, 365];
const REMIND: { days: number; label: string }[] = [
  { days: 0, label: 'On the day' },
  { days: 1, label: '1 day before' },
  { days: 2, label: '2 days before' },
  { days: 3, label: '3 days before' },
  { days: 7, label: '1 week before' },
];
const DAY = 24 * 60 * 60 * 1000;
/** Tiles whose name is better typed (or taken from the chosen card). */
const BLANK_NAME = new Set(['other', 'free-trial', 'credit-card']);

export default function BillEditScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const toneColor = useToneColor();
  const { billId, service: serviceParam } = useRoute<Route>().params;
  const existing = useVault(s => (billId ? s.bills.find(b => b.id === billId) : undefined));
  const items = useVault(s => s.items);
  const createBill = useVault(s => s.createBill);
  const updateBill = useVault(s => s.updateBill);
  const deleteBill = useVault(s => s.deleteBill);
  const undoBillPayment = useVault(s => s.undoBillPayment);
  const now = Date.now();
  const preset = serviceByKey(existing?.service ?? serviceParam);

  const [name, setName] = useState(existing?.name ?? (preset && !BLANK_NAME.has(preset.key) ? preset.name : ''));
  const [kind, setKind] = useState<BillKind>(existing?.kind ?? preset?.kind ?? 'bill');
  const [amountText, setAmountText] = useState(existing?.amount ? String(existing.amount) : '');
  const [currency, setCurrency] = useState(existing?.currency ?? 'INR');
  const [cycle, setCycle] = useState<BillCycle>(existing?.cycle ?? preset?.cycle ?? 'monthly');
  const [dueAt, setDueAt] = useState(existing?.dueAt ?? (preset?.kind === 'trial' ? dayNoon(now + 7 * DAY) : dayNoon(now)));
  const [remindDays, setRemindDays] = useState(existing?.remindDays ?? preset?.remindDays ?? 2);
  const [autopay, setAutopay] = useState(existing?.autopay ?? false);
  const [cardItemId, setCardItemId] = useState<string | undefined>(existing?.cardItemId);
  const [intervalText, setIntervalText] = useState(String(existing?.intervalDays ?? DEFAULT_INTERVAL_DAYS));
  const [minDueText, setMinDueText] = useState(existing?.minDue ? String(existing.minDue) : '');
  const [payMethod, setPayMethod] = useState<PayMethod>(existing?.payMethod ?? 'upi');
  const money = useVault(s => s.money);
  const [note, setNote] = useState(existing?.note ?? '');
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [payments, setPayments] = useState<BillPayment[]>([]);
  const [saving, setSaving] = useState(false);

  const cards = useMemo(() => items.filter(i => i.type === 'card' && !i.trashedAt && i.meta.card), [items]);
  const watchCount = useMemo(
    () => (preset && isWatchService(preset.key) ? watchlistFor(items, preset.key).toWatch.length : 0),
    [items, preset],
  );

  useEffect(() => {
    if (!existing) return;
    getSession()
      .repo.listPayments(existing.id, 6)
      .then(setPayments)
      .catch(() => undefined);
  }, [existing]);

  // A free trial happens once; a credit card bill comes every month.
  const pickKind = (k: BillKind) => {
    setKind(k);
    if (k === 'trial') {
      setCycle('once');
      setRemindDays(1);
      setAutopay(false);
    } else if (cycle === 'once') {
      setCycle('monthly');
    }
  };

  const cardLabel = (id: string) => {
    const card = cards.find(i => i.id === id)?.meta.card;
    return card ? `${card.issuer || card.brand.toUpperCase()} ••${card.last4}` : 'Card';
  };

  const amount = parseAmount(amountText);
  const amountError = amountText.trim() && amount === undefined ? 'Type a number, like 649' : null;
  const finalName = name.trim() || (kind === 'card' && cardItemId ? `${cardLabel(cardItemId)} bill` : '');

  const save = async () => {
    if (!finalName) {
      Alert.alert('Give it a name', 'For example “Netflix”, “Rent” or “HDFC credit card”.');
      return;
    }
    if (amountError) return;
    setSaving(true);
    const fields = {
      kind,
      name: finalName,
      service: preset?.key === 'other' || preset?.key === 'free-trial' ? undefined : preset?.key,
      emoji: existing?.emoji ?? preset?.emoji ?? '🧾',
      amount,
      currency,
      cycle,
      dueAt,
      anchorDay: new Date(dueAt).getDate(),
      remindDays,
      autopay: kind === 'trial' ? false : autopay,
      cardItemId,
      intervalDays: cycle === 'days' ? Math.max(1, Math.min(999, Math.round(Number(intervalText) || DEFAULT_INTERVAL_DAYS))) : undefined,
      minDue: kind === 'card' ? parseAmount(minDueText) : undefined,
      payMethod,
      note: note.trim(),
    };
    try {
      if (existing) {
        await updateBill(existing.id, { ...fields, ended: false });
        toast('Saved');
      } else {
        await createBill(fields);
        toast(`${finalName} added · ${dueLabel({ ...fields, id: '', ended: false, createdAt: now, updatedAt: now }, Date.now()).text.toLowerCase()}`);
      }
      nav.goBack();
    } catch (e) {
      Alert.alert('Couldn’t save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    Alert.alert(`Delete ${existing?.name}?`, 'Its reminders and payment history are deleted too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteBill(existing!.id);
          nav.goBack();
        },
      },
    ]);

  const status = existing ? dueLabel(existing, now) : null;

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Header
          onBack={() => nav.goBack()}
          backLabel="Cancel"
          right={<Button title="Save" compact onPress={() => void save()} loading={saving} />}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 60 }}>
          <View style={styles.titleRow}>
            <BillEmoji emoji={existing?.emoji ?? preset?.emoji ?? '🧾'} size={52} />
            <View style={{ flex: 1 }}>
              <Txt variant="title" numberOfLines={2}>
                {finalName || (existing ? 'Edit' : 'New bill')}
              </Txt>
              {status ? (
                <Txt variant="caption" color={toneColor(status.tone)}>
                  {status.text}
                </Txt>
              ) : null}
            </View>
          </View>

          <TextField label="Name" value={name} onChangeText={setName} placeholder={preset?.name ?? 'e.g. Rent'} maxLength={60} />

          <Txt variant="label" color={c.textMuted} style={styles.label}>
            What is it
          </Txt>
          <View style={styles.chips}>
            {KINDS.map(k => (
              <Chip key={k.key} label={k.label} selected={kind === k.key} onPress={() => pickKind(k.key)} />
            ))}
          </View>

          <View style={styles.amountRow}>
            <TextField
              label={kind === 'card' ? 'Amount (optional, it changes)' : kind === 'trial' ? 'Price after the trial (optional)' : 'Amount (optional)'}
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="decimal-pad"
              placeholder="649"
              error={amountError}
              style={{ flex: 1 }}
            />
            <Pressable
              onPress={() => setCurrencyOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Currency ${currency}. Change`}
              style={[styles.currency, { backgroundColor: c.surface, borderColor: c.border }]}
            >
              <Txt variant="bodyStrong">{currency}</Txt>
              <Ionicons name="chevron-down" size={14} color={c.textMuted} />
            </Pressable>
          </View>

          {kind !== 'trial' ? (
            <>
              <Txt variant="label" color={c.textMuted} style={styles.label}>
                Repeats
              </Txt>
              <View style={styles.chips}>
                {CYCLES.map(cy => (
                  <Chip key={cy} label={CYCLE_LABELS[cy]} selected={cycle === cy} onPress={() => setCycle(cy)} />
                ))}
              </View>
              {cycle === 'days' ? (
                <>
                  <View style={styles.chips}>
                    {DAY_PLANS.map(d => (
                      <Chip key={d} label={`${d} days`} selected={intervalText === String(d)} onPress={() => setIntervalText(String(d))} />
                    ))}
                  </View>
                  <TextField
                    label="Or every how many days"
                    value={intervalText}
                    onChangeText={setIntervalText}
                    keyboardType="number-pad"
                    maxLength={3}
                    hint="Prepaid mobile plans often run 28, 56 or 84 days."
                  />
                </>
              ) : null}
            </>
          ) : null}
          {kind === 'card' ? (
            <TextField
              label="Minimum due (optional)"
              value={minDueText}
              onChangeText={setMinDueText}
              keyboardType="decimal-pad"
              placeholder="700"
              hint="So paying just the minimum is one tap."
            />
          ) : null}

          <Txt variant="label" color={c.textMuted} style={styles.label}>
            {kind === 'trial' ? 'Trial ends on' : existing ? 'Next due date' : 'Due date'} · {formatDay(dueAt, now)}
          </Txt>
          {kind === 'trial' ? (
            <View style={[styles.chips, { marginBottom: space.sm }]}>
              {[3, 7, 14, 30].map(d => (
                <Chip key={d} label={`In ${d} days`} onPress={() => setDueAt(dayNoon(now + d * DAY))} selected={dayNoon(now + d * DAY) === dueAt} />
              ))}
            </View>
          ) : null}
          <MonthCalendar value={dueAt} onChange={setDueAt} now={now} />
          {cycle === 'monthly' && kind !== 'trial' ? (
            <Txt variant="small" color={c.textMuted} style={{ marginTop: space.xs }}>
              Then on day {new Date(dueAt).getDate()} of every month
              {new Date(dueAt).getDate() > 28 ? ' (the last day in shorter months)' : ''}.
            </Txt>
          ) : null}

          <Txt variant="label" color={c.textMuted} style={styles.label}>
            Remind me
          </Txt>
          <View style={styles.chips}>
            {REMIND.map(r => (
              <Chip key={r.days} label={r.label} selected={remindDays === r.days} onPress={() => setRemindDays(r.days)} />
            ))}
          </View>

          <View style={{ marginTop: space.lg }}>
            {kind !== 'trial' ? (
              <Section footer="Auto-pay bills (card or UPI mandate) mark themselves paid on the due date. You still get a heads-up before.">
                <ListRow title="Pays automatically" icon="repeat-outline" switchValue={autopay} onSwitch={setAutopay} last />
              </Section>
            ) : null}
          </View>

          {cards.length && kind !== 'trial' ? (
            <>
              <Txt variant="label" color={c.textMuted} style={styles.label}>
                {kind === 'card' ? 'Which card' : 'Paid with (optional)'}
              </Txt>
              <View style={styles.chips}>
                <Chip label="None" selected={!cardItemId} onPress={() => setCardItemId(undefined)} />
                {cards.map(card => (
                  <Chip key={card.id} icon="💳" label={cardLabel(card.id)} selected={cardItemId === card.id} onPress={() => setCardItemId(card.id)} />
                ))}
              </View>
            </>
          ) : null}

          {kind !== 'trial' ? (
            <>
              <Txt variant="label" color={c.textMuted} style={styles.label}>
                {kind === 'card' ? 'Usually paid from' : 'Usually paid by'}
              </Txt>
              <MethodChips value={payMethod} onChange={setPayMethod} only={kind === 'card' ? ['upi', 'bank', 'wallet', 'cash'] : ['upi', 'card', 'bank', 'cash', 'wallet']} />
              <Txt variant="small" color={c.textMuted} style={{ marginTop: space.xs }}>
                When it’s paid, it shows in Money with this method{kind === 'card' ? ' (as a card bill payment, not new spending)' : ''}.
              </Txt>
            </>
          ) : null}

          <TextField
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
            placeholder="Account number, plan, how to cancel…"
            multiline
            maxLength={500}
            style={{ marginTop: space.lg }}
          />

          {preset && isWatchService(preset.key) ? (
            <Section>
              <ListRow
                title={`Want to watch on ${preset.name}`}
                subtitle={watchCount ? `${watchCount} on your list` : 'Keep a list of shows and films to watch'}
                emoji="🍿"
                value={watchCount ? String(watchCount) : undefined}
                chevron
                last
                onPress={() => nav.navigate('Watchlist', { service: preset.key })}
              />
            </Section>
          ) : null}

          {existing && !existing.ended && existing.kind !== 'trial' ? (
            <View style={[styles.payBox, { borderColor: c.border }]}>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">
                  {existing.amount
                    ? `${formatMoney(leftToPay(existing, money) ?? 0, existing.currency)} left to pay`
                    : 'Paid this one?'}
                </Txt>
                <Txt variant="small" color={c.textSecondary}>
                  {paidThisCycle(existing, money) > 0 && existing.amount
                    ? `${formatMoney(paidThisCycle(existing, money), existing.currency)} of ${formatMoney(existing.amount, existing.currency)} paid`
                    : 'Pay all of it, or a part now and the rest later'}
                </Txt>
              </View>
              <Button title="Pay" compact onPress={() => nav.navigate('BillPay', { billId: existing.id })} />
            </View>
          ) : null}

          {existing ? (
            <>
              {payments.length ? (
                <View style={{ marginBottom: space.xl }}>
                  <Txt variant="label" color={c.textMuted} style={styles.label}>
                    Paid
                  </Txt>
                  {payments.map(p => (
                    <View key={p.dueAt} style={[styles.payment, { borderColor: c.border }]}>
                      <Ionicons name="checkmark-circle" size={18} color={c.success} />
                      <Txt variant="caption" style={{ flex: 1 }}>
                        {formatDay(p.dueAt, now)}
                        {p.auto ? ' · automatically' : ` · paid ${formatDay(p.paidAt, now)}`}
                      </Txt>
                      {p.amount ? <Txt variant="caption">{formatMoney(p.amount, existing.currency)}</Txt> : null}
                    </View>
                  ))}
                  <Button
                    title="Undo the last payment"
                    variant="ghost"
                    compact
                    icon="arrow-undo-outline"
                    onPress={async () => {
                      await undoBillPayment(existing.id);
                      toast('Payment undone', 'arrow-undo');
                      nav.goBack();
                    }}
                    style={{ alignSelf: 'flex-start', marginTop: space.xs }}
                  />
                </View>
              ) : null}
              <Section>
                {existing.ended ? (
                  <ListRow
                    title="Start tracking again"
                    icon="play-outline"
                    last
                    onPress={async () => {
                      await updateBill(existing.id, { ended: false });
                      toast('Back on your list');
                    }}
                  />
                ) : (
                  <ListRow
                    title={kind === 'trial' ? 'I cancelled this trial' : 'I cancelled this / stop tracking'}
                    icon="stop-circle-outline"
                    last
                    onPress={async () => {
                      await updateBill(existing.id, { ended: true });
                      toast('Moved to Ended');
                      nav.goBack();
                    }}
                  />
                )}
              </Section>
              <Section>
                <ListRow title="Delete" icon="trash-outline" destructive last onPress={remove} />
              </Section>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <ChoiceSheet
        visible={currencyOpen}
        title="Currency"
        choices={CURRENCIES.map(cur => ({ value: cur.code, label: cur.label }))}
        value={currency}
        onChoose={setCurrency}
        onClose={() => setCurrencyOpen(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.lg },
  label: { marginBottom: space.sm, marginTop: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  amountRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, marginTop: space.sm },
  currency: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.lg,
  },
  payment: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  payBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: space.md,
    marginBottom: space.xl,
  },
});
