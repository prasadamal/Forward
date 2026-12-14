import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View, Pressable } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { MoneyKind, PayMethod } from '../types';
import { CURRENCIES, dayNoon, daysUntil, formatDay, formatMoney, parseAmount } from '../bills/plan';
import { categoriesFor, guessCategory } from '../money/categories';
import { radius, space, useTheme } from '../theme';
import { Button, Chip, Header, ListRow, Screen, Section, TextField, Txt } from '../ui/primitives';
import { ChoiceSheet } from '../ui/ChoiceSheet';
import { MonthCalendar } from '../ui/bills';
import { MethodChips } from '../ui/money';
import { toast } from '../ui/Toast';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'MoneyEdit'>;

const KINDS: { key: MoneyKind; label: string }[] = [
  { key: 'expense', label: 'Spent' },
  { key: 'income', label: 'Came in' },
  { key: 'lent', label: 'Lent' },
  { key: 'borrowed', label: 'Borrowed' },
];

const DAY = 24 * 60 * 60 * 1000;

/** Add or edit one money entry: as few taps as possible for "₹120, chai, UPI". */
export default function MoneyEditScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const params = useRoute<Route>().params ?? {};
  const existing = useVault(s => (params.entryId ? s.money.find(e => e.id === params.entryId) : undefined));
  const items = useVault(s => s.items);
  const settings = useVault(s => s.settings);
  const addMoney = useVault(s => s.addMoney);
  const updateMoney = useVault(s => s.updateMoney);
  const deleteMoney = useVault(s => s.deleteMoney);
  const now = Date.now();

  const [kind, setKind] = useState<MoneyKind>(existing?.kind ?? params.kind ?? 'expense');
  const [amountText, setAmountText] = useState(
    existing ? String(existing.amount) : params.amount ? String(params.amount) : '',
  );
  const [currency, setCurrency] = useState(existing?.currency ?? params.currency ?? settings.moneyCurrency ?? 'INR');
  const [category, setCategory] = useState(existing?.category ?? params.category ?? (kind === 'income' ? 'salary' : 'food'));
  const [categoryTouched, setCategoryTouched] = useState(!!existing || !!params.category);
  const [method, setMethod] = useState<PayMethod>(existing?.method ?? params.method ?? 'upi');
  const [cardItemId, setCardItemId] = useState<string | undefined>(existing?.cardItemId ?? params.cardItemId);
  const [person, setPerson] = useState(existing?.person ?? '');
  const [note, setNote] = useState(existing?.note ?? params.note ?? '');
  const [at, setAt] = useState(existing?.at ?? params.at ?? now);
  const [settled, setSettled] = useState(!!existing?.settledAt);
  const [pickDay, setPickDay] = useState(false);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const cards = useMemo(() => items.filter(i => i.type === 'card' && !i.trashedAt && i.meta.card), [items]);
  const cardLabel = (id: string) => {
    const card = cards.find(i => i.id === id)?.meta.card;
    return card ? `${card.issuer || card.brand.toUpperCase()} ••${card.last4}` : 'Card';
  };
  const amount = parseAmount(amountText);
  const people = kind === 'lent' || kind === 'borrowed';
  const isCardPay = existing?.kind === 'cardpay';
  const cats = categoriesFor(kind);

  const pickKind = (k: MoneyKind) => {
    setKind(k);
    if (!categoryTouched || !categoriesFor(k).some(x => x.key === category)) {
      const guess = k === 'expense' || k === 'income' ? guessCategory(note, k) : 'people';
      setCategory(guess !== 'other' ? guess : k === 'income' ? 'salary' : k === 'expense' ? 'food' : 'people');
    }
  };

  const onNote = (v: string) => {
    setNote(v);
    if (!categoryTouched && (kind === 'expense' || kind === 'income')) {
      const g = guessCategory(v, kind);
      if (g !== 'other') setCategory(g);
    }
  };

  // "Today 2:30 PM" keeps the time; another day is that day at noon.
  const setDay = (day: number) => setAt(daysUntil(day, now) === 0 ? now : dayNoon(day));

  const save = async () => {
    if (!amount) {
      Alert.alert('How much?', 'Type the amount, like 120.');
      return;
    }
    if (people && !person.trim()) {
      Alert.alert('Who?', kind === 'lent' ? 'Type who you lent it to.' : 'Type who you borrowed it from.');
      return;
    }
    setSaving(true);
    const fields = {
      kind: isCardPay ? 'cardpay' as const : kind,
      amount,
      currency,
      category: isCardPay ? 'card-bill' : people ? 'people' : category,
      method,
      cardItemId: method === 'card' || isCardPay ? cardItemId : undefined,
      person: people ? person.trim() : undefined,
      settledAt: people && settled ? existing?.settledAt ?? Date.now() : undefined,
      note: note.trim(),
      at,
    };
    try {
      if (existing) {
        await updateMoney(existing.id, fields);
        toast('Saved');
      } else {
        await addMoney([{ ...fields, source: params.fromMessage ? 'message' : 'manual' }]);
        toast(`${kind === 'income' ? 'Added' : 'Logged'} · ${formatMoney(amount, currency)}`, 'checkmark-circle');
      }
      nav.goBack();
    } catch (e) {
      Alert.alert('Couldn’t save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    Alert.alert('Delete this?', existing?.billId ? 'It also stops counting towards its bill.' : undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteMoney([existing!.id]);
          toast('Deleted');
          nav.goBack();
        },
      },
    ]);

  const dayChips = [
    { label: 'Today', day: dayNoon(now) },
    { label: 'Yesterday', day: dayNoon(now - DAY) },
  ];

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Header onBack={() => nav.goBack()} backLabel="Cancel" right={<Button title="Save" compact onPress={() => void save()} loading={saving} />} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 60 }}>
          {isCardPay ? (
            <Txt variant="title" style={{ marginBottom: space.lg }}>
              Card bill payment
            </Txt>
          ) : (
            <View style={[styles.segment, { backgroundColor: c.surfaceAlt }]}>
              {KINDS.map(k => (
                <Pressable
                  key={k.key}
                  onPress={() => pickKind(k.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: kind === k.key }}
                  style={[styles.segBtn, kind === k.key && { backgroundColor: c.surface, borderColor: c.border }]}
                >
                  <Txt variant="caption" color={kind === k.key ? c.text : c.textSecondary}>
                    {k.label}
                  </Txt>
                </Pressable>
              ))}
            </View>
          )}

          <View style={styles.amountRow}>
            <Pressable onPress={() => setCurrencyOpen(true)} accessibilityRole="button" accessibilityLabel={`Currency ${currency}`}>
              <Text style={[styles.symbol, { color: c.textMuted }]}>{CURRENCIES.find(x => x.code === currency)?.symbol.trim() ?? currency}</Text>
            </Pressable>
            <TextField
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="decimal-pad"
              placeholder="0"
              autoFocus={!existing && !params.amount}
              style={{ flex: 1, marginBottom: 0 }}
              inputStyle={styles.bigInput}
              accessibilityLabel="Amount"
            />
          </View>
          {kind === 'expense' && amount && amount >= 5000 ? (
            <Txt variant="small" color={c.textMuted} style={{ marginTop: space.xs }}>
              A big one. It counts this month; split it in a note if it’s really for many months.
            </Txt>
          ) : null}

          {people ? (
            <TextField
              label={kind === 'lent' ? 'Lent to' : 'Borrowed from'}
              value={person}
              onChangeText={setPerson}
              placeholder="Name"
              style={{ marginTop: space.lg }}
              maxLength={60}
            />
          ) : !isCardPay ? (
            <>
              <Txt variant="label" color={c.textMuted} style={styles.label}>
                {kind === 'income' ? 'What came in' : 'What for'}
              </Txt>
              <View style={styles.chips}>
                {cats.map(cat => (
                  <Chip
                    key={cat.key}
                    icon={cat.emoji}
                    label={cat.label}
                    selected={category === cat.key}
                    onPress={() => {
                      setCategory(cat.key);
                      setCategoryTouched(true);
                    }}
                  />
                ))}
              </View>
            </>
          ) : null}

          <Txt variant="label" color={c.textMuted} style={styles.label}>
            {kind === 'income' || kind === 'borrowed' ? 'Came by' : 'Paid by'}
          </Txt>
          <MethodChips value={method} onChange={setMethod} />
          {(method === 'card' || isCardPay) && cards.length ? (
            <View style={[styles.chips, { marginTop: space.sm }]}>
              {cards.map(card => (
                <Chip key={card.id} icon="💳" label={cardLabel(card.id)} selected={cardItemId === card.id} onPress={() => setCardItemId(card.id)} />
              ))}
            </View>
          ) : null}

          <Txt variant="label" color={c.textMuted} style={styles.label}>
            When · {daysUntil(at, now) === 0 ? 'Today' : formatDay(at, now)}
          </Txt>
          <View style={styles.chips}>
            {dayChips.map(d => (
              <Chip key={d.label} label={d.label} selected={daysUntil(at, now) === daysUntil(d.day, now)} onPress={() => setDay(d.day)} />
            ))}
            <Chip label="Pick a day" selected={pickDay} onPress={() => setPickDay(v => !v)} />
          </View>
          {pickDay ? (
            <View style={{ marginTop: space.sm }}>
              <MonthCalendar value={dayNoon(at)} onChange={setDay} now={now} />
            </View>
          ) : null}

          <TextField
            label="Note (optional)"
            value={note}
            onChangeText={onNote}
            placeholder={kind === 'income' ? 'December salary' : 'Swiggy dinner, auto to office…'}
            multiline={note.length > 60}
            maxLength={600}
            style={{ marginTop: space.lg }}
          />

          {existing && people ? (
            <Section>
              <ListRow
                title={kind === 'lent' ? 'They paid me back' : 'I paid them back'}
                icon="checkmark-done-outline"
                switchValue={settled}
                onSwitch={setSettled}
                last
              />
            </Section>
          ) : null}

          {existing ? (
            <Section>
              <ListRow title="Delete" icon="trash-outline" destructive last onPress={remove} />
            </Section>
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
  segment: { flexDirection: 'row', borderRadius: radius.md, padding: 3, marginBottom: space.lg },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent' },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  symbol: { fontSize: 32, fontWeight: '600' },
  bigInput: { fontSize: 32, fontWeight: '700', height: 64 },
  label: { marginBottom: space.sm, marginTop: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
