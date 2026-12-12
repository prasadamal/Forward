import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { Recognition } from '../recognize/rules';
import { dayNoon, formatDay, formatMoney } from '../bills/plan';
import { space, useTheme } from '../theme';
import { Button, IconName, Txt } from './primitives';
import { Sheet } from './Sheet';
import { toast } from './Toast';

const HEADINGS: Record<Recognition['kind'], { title: (r: Recognition) => string; icon: IconName }> = {
  bill: { title: r => (r.kind === 'bill' && r.bill.kind === 'card' ? 'Looks like a card bill' : 'Looks like a bill'), icon: 'card-outline' },
  login: { title: () => 'Looks like a login', icon: 'key-outline' },
  '2fa': { title: () => 'Looks like a two-factor QR code', icon: 'qr-code-outline' },
};

/**
 * Shown after a screenshot is forwarded and the phone's own text reader recognised
 * it. Always asks: nothing goes to Bills or the Wallet unless the user taps the
 * main button. "Just keep the picture" leaves it as a normal saved image.
 */
export function RecognitionSheet({
  imageItemId,
  result,
  onClose,
}: {
  imageItemId: string;
  result: Recognition | null;
  onClose: () => void;
}) {
  const { c } = useTheme();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const createBill = useVault(s => s.createBill);
  const createItem = useVault(s => s.createItem);
  const updateItem = useVault(s => s.updateItem);
  const items = useVault(s => s.items);
  const [busy, setBusy] = useState(false);
  if (!result) return null;
  const now = Date.now();
  const heading = HEADINGS[result.kind];

  const rows: [string, string, boolean?][] = [];
  let note = '';
  let primary = '';
  if (result.kind === 'bill') {
    const b = result.bill;
    if (b.issuer) rows.push(['From', b.issuer]);
    if (b.last4) rows.push(['Card', `Ending ${b.last4}`]);
    if (b.amount !== undefined) rows.push(['Amount due', formatMoney(b.amount, b.currency)]);
    if (b.minimum !== undefined) rows.push(['Minimum due', formatMoney(b.minimum, b.currency)]);
    if (b.dueAt) rows.push(['Due on', formatDay(b.dueAt, now), true]);
    const card = b.last4 ? walletCard(b.last4) : undefined;
    note = b.dueAt
      ? `${card ? 'Links to the card in your Wallet and reminds' : 'Reminds'} you 3 days before`
      : 'No due date found, so you’ll pick it next';
    primary = b.dueAt ? 'Add to Bills' : 'Add to Bills…';
  } else if (result.kind === 'login') {
    const l = result.login;
    if (l.website) rows.push(['Website', l.website]);
    if (l.username) rows.push(['Username', l.username]);
    rows.push(['Password', '•'.repeat(Math.min(12, Math.max(8, l.password.length)))]);
    note = 'Saved in your Wallet, and the screenshot gets hidden';
    primary = 'Save to Wallet';
  } else {
    const t = result.totp;
    if (t.issuer) rows.push(['For', t.issuer]);
    if (t.account) rows.push(['Account', t.account]);
    note = 'Your Wallet will show the 6-digit codes, and the screenshot gets hidden';
    primary = 'Add to Wallet';
  }

  function walletCard(last4: string) {
    return items.find(i => i.type === 'card' && !i.trashedAt && i.meta.card?.last4 === last4);
  }

  const accept = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (result.kind === 'bill') {
        const b = result.bill;
        const isCard = b.kind === 'card';
        if (!b.dueAt) {
          onClose();
          nav.navigate('BillEdit', { service: isCard ? 'credit-card' : 'other' });
          return;
        }
        const card = b.last4 ? walletCard(b.last4) : undefined;
        const name = b.issuer ? `${b.issuer} card` : b.last4 ? `Card ending ${b.last4}` : isCard ? 'Credit card bill' : 'Bill';
        const due = dayNoon(b.dueAt);
        await createBill({
          kind: isCard ? 'card' : 'bill',
          name: isCard ? name : b.issuer ?? 'Bill',
          service: isCard ? 'credit-card' : undefined,
          emoji: isCard ? '💳' : '🧾',
          amount: b.amount,
          currency: b.currency,
          cycle: 'monthly',
          dueAt: due,
          anchorDay: new Date(due).getDate(),
          remindDays: 3,
          autopay: false,
          cardItemId: card?.id,
          note: b.minimum !== undefined ? `Minimum due ${formatMoney(b.minimum, b.currency)}` : '',
        });
        toast('Added to Bills');
      } else if (result.kind === 'login') {
        const l = result.login;
        await createItem(
          {
            type: 'login',
            title: l.website ?? l.username ?? 'Login',
            source: 'manual',
            sensitive: true,
            meta: { login: { username: l.username ?? '', website: l.website ?? '', passwordChangedAt: Date.now() } },
            secret: { login: { password: l.password } },
          },
          { autoFile: false },
        );
        await updateItem(imageItemId, { sensitive: true });
        toast('Saved to your Wallet');
      } else {
        const t = result.totp;
        await createItem(
          {
            type: 'login',
            title: t.issuer ?? t.account ?? 'Two-factor code',
            source: 'manual',
            sensitive: true,
            meta: { login: { username: t.account ?? '', website: '', hasTotp: true } },
            secret: { login: { password: '', totp: t.uri } },
          },
          { autoFile: false },
        );
        await updateItem(imageItemId, { sensitive: true });
        toast('Two-factor codes added to your Wallet');
      }
      onClose();
    } catch (e) {
      Alert.alert('Couldn’t save', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={onClose}>
      <View style={{ gap: space.lg }}>
        <View style={styles.head}>
          <View style={[styles.icon, { backgroundColor: c.surfaceAlt }]}>
            <Ionicons name={heading.icon} size={20} color={c.text} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="h2">{heading.title(result)}</Txt>
            <Txt variant="caption" color={c.textMuted} style={{ fontWeight: '400' }}>
              Read on this phone. Nothing left it.
            </Txt>
          </View>
        </View>

        {rows.length ? (
          <View style={[styles.box, { borderColor: c.border }]}>
            {rows.map(([label, value, warn], i) => (
              <View key={label} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                <Txt variant="body" color={c.textSecondary}>
                  {label}
                </Txt>
                <Txt variant="bodyStrong" color={warn ? c.warning : c.text} numberOfLines={1} style={{ flexShrink: 1, textAlign: 'right' }}>
                  {value}
                </Txt>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.note}>
          <Ionicons name="checkmark" size={16} color={c.success} />
          <Txt variant="caption" color={c.textSecondary} style={{ flex: 1, fontWeight: '400' }}>
            {note}
          </Txt>
        </View>

        <View style={{ gap: 10 }}>
          <Button title={primary} onPress={() => void accept()} loading={busy} />
          <Button title="Just keep the picture" variant="secondary" onPress={onClose} disabled={busy} />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  box: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: 46, paddingHorizontal: 14 },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
