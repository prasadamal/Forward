import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { keepOpen } from '../store/session';
import { dayNoon, formatDay, formatMoney } from '../bills/plan';
import { categoryOf, methodLabel } from '../money/categories';
import { isCashWithdrawal, MessageGuess, readMessages } from '../money/messages';
import { useApplyStatement } from '../money/useApplyStatement';
import { NewMoneyInput } from '../db/repository';
import { space, useTheme } from '../theme';
import { Button, Header, KeyboardRoom, Screen, TextField, Txt } from '../ui/primitives';
import { toast } from '../ui/Toast';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'MoneyPaste'>;

/**
 * Paste bank and UPI messages (one or fifty), check what Adukku read, add them
 * in one go. Read with plain rules on the phone; Adukku doesn't read the SMS
 * inbox itself.
 */
export default function MoneyPasteScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const params = useRoute<Route>().params;
  const money = useVault(s => s.money);
  const items = useVault(s => s.items);
  const addMoney = useVault(s => s.addMoney);
  const applyStatement = useApplyStatement();
  const [text, setText] = useState(params?.text ?? '');
  const [off, setOff] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const now = Date.now();

  const guesses = useMemo(() => readMessages(text, now), [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = useMemo(() => new Set(money.filter(e => e.source === 'message').map(e => e.note.split('\n').slice(1).join('\n'))), [money]);

  const cardFor = (last4?: string) =>
    last4 ? items.find(i => i.type === 'card' && !i.trashedAt && i.meta.card?.last4 === last4) : undefined;

  /** Why a message isn't ticked by default. */
  const skipReason = (g: MessageGuess): string | null => {
    if (g.kind !== 'statement' && known.has(g.text)) return 'Already added';
    if (isCashWithdrawal(g)) return 'Cash withdrawal: log the cash as you spend it';
    return null;
  };
  const isOn = (i: number) => (off.has(i) ? false : !skipReason(guesses[i]) || off.has(-i - 1));
  const toggle = (i: number) =>
    setOff(prev => {
      const next = new Set(prev);
      if (skipReason(guesses[i])) {
        // Default off: the negative key means "turned on by hand".
        if (next.has(-i - 1)) next.delete(-i - 1);
        else next.add(-i - 1);
      } else if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const chosen = guesses.map((g, i) => ({ g, i })).filter(x => isOn(x.i));

  const add = async () => {
    if (!chosen.length) return;
    setBusy(true);
    try {
      const entries: NewMoneyInput[] = [];
      const notes: string[] = [];
      await keepOpen(async () => {
        for (const { g } of chosen) {
          if (g.kind === 'statement') {
            notes.push(await applyStatement(g));
            continue;
          }
          const card = g.method === 'card' ? cardFor(g.last4) : undefined;
          entries.push({
            kind: g.kind,
            amount: g.amount,
            currency: g.currency,
            category: g.category,
            method: g.method,
            cardItemId: card?.id,
            note: `${g.party ?? categoryOf(g.category).label}\n${g.text}`,
            at: g.day ? (dayNoon(g.day) === dayNoon(now) ? now : g.day) : now,
            source: 'message',
          });
        }
        if (entries.length) await addMoney(entries);
      });
      const spent = entries.filter(e => e.kind === 'expense').length;
      const came = entries.length - spent;
      const parts = [spent ? `${spent} spent` : '', came ? `${came} came in` : '', ...notes].filter(Boolean);
      toast(parts.join(' · ') || 'Done', 'checkmark-circle');
      nav.goBack();
    } catch (e) {
      Alert.alert('Couldn’t add', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const paste = async () => {
    const t = await Clipboard.getStringAsync().catch(() => '');
    if (t) setText(prev => (prev.trim() ? `${prev}\n\n${t}` : t));
    else toast('Nothing copied yet', 'clipboard-outline');
  };

  return (
    <Screen>
      <KeyboardRoom>
        <Header
          onBack={() => nav.goBack()}
          backLabel="Cancel"
          right={<Button title={chosen.length ? `Add ${chosen.length}` : 'Add'} compact disabled={!chosen.length} loading={busy} onPress={() => void add()} />}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 60 }}>
          <Txt variant="title">Bank messages</Txt>
          <Txt variant="caption" color={c.textSecondary} style={{ marginTop: 2, marginBottom: space.lg, fontWeight: '400' }}>
            In your SMS app, long-press a bank or UPI message (or select many), copy, and paste here. Or share it to Adukku. Card
            statements update that card’s bill. Read on this phone only.
          </Txt>
          <TextField
            value={text}
            onChangeText={setText}
            multiline
            placeholder="Rs.499.00 debited from A/c XX1234 to swiggy@icici on 12-12-26…"
            autoFocus={!text}
            right={
              <Pressable onPress={() => void paste()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Paste">
                <Ionicons name="clipboard-outline" size={20} color={c.accent} />
              </Pressable>
            }
          />

          {text.trim() && !guesses.length ? (
            <Txt variant="caption" color={c.textMuted}>
              No money messages found yet. OTPs and offers are skipped.
            </Txt>
          ) : null}

          {guesses.map((g, i) => {
            const on = isOn(i);
            const reason = skipReason(g);
            const title =
              g.kind === 'statement'
                ? `${g.issuer ?? 'Card'}${g.last4 ? ` ••${g.last4}` : ''} bill · ${formatMoney(g.amount, g.currency)}`
                : `${g.kind === 'income' ? '+' : '−'}${formatMoney(g.amount, g.currency)} · ${g.party ?? categoryOf(g.category).label}`;
            const sub =
              g.kind === 'statement'
                ? [g.minimum ? `minimum ${formatMoney(g.minimum, g.currency)}` : '', g.dueAt ? `due ${formatDay(g.dueAt, now)}` : '', 'updates the card’s bill']
                    .filter(Boolean)
                    .join(' · ')
                : [categoryOf(g.category).label, methodLabel(g.method) + (g.last4 ? ` ••${g.last4}` : ''), g.day ? formatDay(g.day, now) : 'today']
                    .filter(Boolean)
                    .join(' · ');
            return (
              <Pressable
                key={i}
                onPress={() => toggle(i)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={[styles.row, { borderBottomColor: c.border, opacity: on ? 1 : 0.6 }]}
              >
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? c.accentFill : c.textMuted} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="body" numberOfLines={1} style={{ fontWeight: '500' }} color={g.kind === 'income' ? c.success : c.text}>
                    {title}
                  </Txt>
                  <Txt variant="small" color={c.textSecondary} numberOfLines={2}>
                    {reason && !on ? reason : sub}
                  </Txt>
                </View>
              </Pressable>
            );
          })}
          {guesses.length ? (
            <Txt variant="small" color={c.textMuted} style={{ marginTop: space.md }}>
              Wrong category or method? Add them, then tap one in Money to change it.
            </Txt>
          ) : null}
        </ScrollView>
      </KeyboardRoom>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 58, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
