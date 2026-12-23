import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useWalletItems } from '../store/selectors';
import { ProtectFromCapture } from '../ui/ProtectFromCapture';
import { displayHost } from '../ingest/urls';
import { radius, space, useTheme } from '../theme';
import { EmptyState, Header, IconButton, KeyboardRoom, ListRow, Screen, SearchField, Section, Txt } from '../ui/primitives';
import { PaymentCard } from '../ui/PaymentCard';
import { Sheet } from '../ui/Sheet';
import { Item } from '../types';
import { useVault } from '../store/vault';
import { DocRow, TicketCard, useNow } from '../ui/passes';
import { splitTickets } from '../wallet/tickets';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const AVATAR_COLORS = ['#E8590C', '#2F9E44', '#1C7ED6', '#AE3EC9', '#F08C00', '#0CA678', '#D6336C', '#5C7CFA'];

/** A coloured letter for a login, so the list scans like a password manager's. */
function LoginAvatar({ item }: { item: Item }) {
  const name = (item.title || displayHost(item.meta.login?.website) || '?').trim();
  const letter = name[0]?.toUpperCase() ?? '?';
  const color = AVATAR_COLORS[[...name].reduce((n, ch) => n + ch.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <View style={[styles.avatar, { backgroundColor: color + '22' }]}>
      <Txt variant="bodyStrong" color={color}>
        {letter}
      </Txt>
    </View>
  );
}

export default function WalletScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const items = useWalletItems();
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [showPast, setShowPast] = useState(false);
  const all = useVault(s => s.items);
  const now = useNow();
  const tickets = useMemo(() => splitTickets(all, now), [all, now]);
  const docs = useMemo(
    () =>
      all
        .filter(i => i.meta.doc && !i.trashedAt)
        .sort((a, b) => (a.meta.doc!.expiresAt ?? Infinity) - (b.meta.doc!.expiresAt ?? Infinity) || a.title.localeCompare(b.title)),
    [all],
  );
  const passes = tickets.upcoming.length + tickets.past.length + docs.length;

  const { cards, logins, secrets } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = (i: Item) =>
      !q ||
      [i.title, i.meta.login?.username, i.meta.login?.website, i.meta.card?.issuer, i.meta.card?.last4]
        .filter(Boolean)
        .some(s => s!.toLowerCase().includes(q));
    const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title);
    const list = items.filter(hit);
    return {
      cards: list.filter(i => i.type === 'card').sort(byTitle),
      logins: list.filter(i => i.type === 'login').sort(byTitle),
      secrets: list.filter(i => i.type === 'secret').sort(byTitle),
    };
  }, [items, query]);
  const loginCount = items.filter(i => i.type === 'login').length;

  const add = (type: 'card' | 'login' | 'secret') => {
    setAdding(false);
    nav.navigate('EditItem', { type });
  };
  const addPass = (mode: 'ticket' | 'doc') => {
    setAdding(false);
    nav.navigate('PassEdit', { mode });
  };

  return (
    <Screen>
      <ProtectFromCapture id="wallet" />
      <KeyboardRoom>
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Header
          title="Wallet"
          large
          subtitle="Cards, passwords, tickets and documents. Encrypted, never uploaded."
          right={<IconButton name="add" filled label="Add to wallet" onPress={() => setAdding(true)} />}
        />
        <View style={{ paddingHorizontal: space.lg }}>
          {!query && tickets.upcoming.length ? (
            <View style={{ marginBottom: space.xl }}>
              <Txt variant="label" color={c.textMuted} style={styles.label}>
                Tickets
              </Txt>
              <View style={{ gap: space.md }}>
                {tickets.upcoming.map(t => (
                  <TicketCard key={t.id} item={t} now={now} onPress={() => nav.navigate('Item', { itemId: t.id })} />
                ))}
              </View>
            </View>
          ) : null}
          {!items.length && !passes ? (
            <>
              <EmptyState
                emoji="👛"
                title="Your secure wallet"
                body="Keep cards, net-banking logins, two-factor codes, Wi-Fi passwords and ID numbers here. They stay hidden until you confirm it’s you."
                action={{ label: 'Add a password', icon: 'key-outline', onPress: () => add('login') }}
              />
              <Section>
                <ListRow
                  title="Import passwords"
                  subtitle="From Google, Apple, 1Password, Bitwarden, LastPass…"
                  icon="download-outline"
                  chevron
                  last
                  onPress={() => nav.navigate('Import', { focus: 'passwords' })}
                />
              </Section>
            </>
          ) : (
            <View style={{ marginBottom: space.lg }}>
              <SearchField value={query} onChangeText={setQuery} placeholder="Search cards and passwords" />
            </View>
          )}

          {loginCount && !query ? (
            <View style={styles.tools}>
              <Pressable
                onPress={() => nav.navigate('PasswordHealth')}
                style={({ pressed }) => [styles.tool, { backgroundColor: c.successSoft, opacity: pressed ? 0.85 : 1 }]}
                accessibilityRole="button"
              >
                <Ionicons name="shield-checkmark-outline" size={22} color={c.success} />
                <Txt variant="bodyStrong">Password health</Txt>
                <Txt variant="small" color={c.textSecondary}>
                  Weak, reused, old
                </Txt>
              </Pressable>
              <Pressable
                onPress={() => nav.navigate('Import', { focus: 'passwords' })}
                style={({ pressed }) => [styles.tool, { backgroundColor: c.accentSoft, opacity: pressed ? 0.85 : 1 }]}
                accessibilityRole="button"
              >
                <Ionicons name="download-outline" size={22} color={c.accent} />
                <Txt variant="bodyStrong">Import</Txt>
                <Txt variant="small" color={c.textSecondary}>
                  From other managers
                </Txt>
              </Pressable>
            </View>
          ) : null}

          {cards.length ? (
            <View style={{ marginBottom: space.xl }}>
              <Txt variant="label" color={c.textMuted} style={styles.label}>
                Cards
              </Txt>
              <View style={{ gap: space.md }}>
                {cards.map(card =>
                  card.meta.card ? (
                    <PaymentCard key={card.id} meta={card.meta.card} title={card.title} compact onPress={() => nav.navigate('Item', { itemId: card.id })} />
                  ) : null,
                )}
              </View>
            </View>
          ) : null}

          {logins.length ? (
            <Section title={`Passwords · ${logins.length}`}>
              {logins.map((l, i) => (
                <ListRow
                  key={l.id}
                  title={l.title}
                  subtitle={[l.meta.login?.username, displayHost(l.meta.login?.website)].filter(Boolean).join(' · ') || 'Login'}
                  left={<LoginAvatar item={l} />}
                  right={
                    l.meta.login?.hasTotp ? (
                      <View style={[styles.badge, { backgroundColor: c.accentSoft }]}>
                        <Txt variant="small" color={c.accent} style={{ fontWeight: '700' }}>
                          2FA
                        </Txt>
                      </View>
                    ) : undefined
                  }
                  chevron
                  last={i === logins.length - 1}
                  onPress={() => nav.navigate('Item', { itemId: l.id })}
                />
              ))}
            </Section>
          ) : null}

          {secrets.length ? (
            <Section title="Secure notes">
              {secrets.map((s, i) => (
                <ListRow
                  key={s.id}
                  title={s.title}
                  subtitle="Hidden"
                  icon="lock-closed-outline"
                  iconColor="#FF7A45"
                  chevron
                  last={i === secrets.length - 1}
                  onPress={() => nav.navigate('Item', { itemId: s.id })}
                />
              ))}
            </Section>
          ) : null}

          {!query && docs.length ? (
            <Section title={`Documents · ${docs.length}`}>
              {docs.map((d, i) => (
                <DocRow key={d.id} item={d} now={now} last={i === docs.length - 1} onPress={() => nav.navigate('Item', { itemId: d.id })} />
              ))}
            </Section>
          ) : null}

          {!query && tickets.past.length ? (
            <View style={{ marginBottom: space.xl }}>
              <Pressable onPress={() => setShowPast(v => !v)} accessibilityRole="button" style={styles.pastHead}>
                <Txt variant="label" color={c.textMuted}>
                  Past tickets ({tickets.past.length})
                </Txt>
                <Ionicons name={showPast ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} />
              </Pressable>
              {showPast ? (
                <View style={{ gap: space.md, marginTop: space.sm }}>
                  {tickets.past.slice(0, 20).map(t => (
                    <TicketCard key={t.id} item={t} now={now} onPress={() => nav.navigate('Item', { itemId: t.id })} />
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {query && !cards.length && !logins.length && !secrets.length ? (
            <EmptyState emoji="🔍" title="Nothing matches" body={`No card, password or note matches “${query.trim()}”.`} />
          ) : null}
        </View>
      </ScrollView>
      </KeyboardRoom>

      <Sheet visible={adding} onClose={() => setAdding(false)} title="Add to wallet">
        <View style={{ paddingHorizontal: space.lg }}>
          <Section>
            <ListRow title="Password" subtitle="With a generator and two-factor codes" icon="key-outline" iconColor="#2EBD85" chevron onPress={() => add('login')} />
            <ListRow title="Debit or credit card" subtitle="Number, expiry, CVV and PIN" icon="card-outline" chevron onPress={() => add('card')} />
            <ListRow title="Secure note" subtitle="Wi-Fi, locker codes, ID numbers…" icon="lock-closed-outline" iconColor="#FF7A45" chevron onPress={() => add('secret')} />
            <ListRow title="Ticket" subtitle="Movie, train, bus, flight or event, with a countdown" icon="ticket-outline" iconColor="#7C3AED" chevron onPress={() => addPass('ticket')} />
            <ListRow title="Important document" subtitle="Degree certificate, ID, passport, insurance, warranty" icon="document-text-outline" iconColor="#1D4ED8" chevron onPress={() => addPass('doc')} />
            <ListRow
              title="Import passwords"
              subtitle="From another password manager"
              icon="download-outline"
              chevron
              last
              onPress={() => {
                setAdding(false);
                nav.navigate('Import', { focus: 'passwords' });
              }}
            />
          </Section>
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: space.sm, marginLeft: space.xs },
  tools: { flexDirection: 'row', gap: space.sm, marginBottom: space.xl },
  tool: { flex: 1, padding: space.lg, borderRadius: radius.xl, gap: 2 },
  avatar: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  badge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  pastHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
