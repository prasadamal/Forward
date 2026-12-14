import React, { useMemo } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList, INBOX } from '../navigation/types';
import { useVault } from '../store/vault';
import { folderLabelFor, sortItems, useFolderCounts, useFolderTree, useLibraryItems } from '../store/selectors';
import { childrenOf } from '../folders/tree';
import { Bill, Item } from '../types';
import { fonts, space, useTheme } from '../theme';
import { Banner, Button, EmptyState, IconName, Screen, Txt } from '../ui/primitives';
import { ItemRow } from '../ui/items';
import { FolderChip } from '../ui/folders';
import { AddSheet } from '../ui/AddSheet';
import { dueLabel, dueSoon, formatMoney } from '../bills/plan';
import { useBillDone } from '../bills/useBillDone';
import { useToneColor } from '../ui/bills';
import { formatReminder, reminderLists } from '../reminders/plan';
import { paidThisCycle } from '../money/plan';
import { expiringDocs, expiryStatus, splitTickets, ticketEmoji, ticketStatus } from '../wallet/tickets';
import { OCCASION_EMOJI, upcoming as upcomingOccasions, whenLabel, yearsOn } from '../occasions/plan';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** How many bills and reminders "Needs you" shows at most, so Home stays short. */
const MAX_BILLS = 2;
const MAX_REMINDERS = 2;
/** "Just saved" starts short; "Show more" adds a page at a time. */
const RECENT_FIRST = 6;
const RECENT_PAGE = 20;

/**
 * Home, December 2026 "simpler" look (Amal's approved mockup): search, a short
 * "Needs you" list, folder chips and the latest saves as slim rows. Importing
 * moved to the top of Settings.
 */
export default function HomeScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const items = useLibraryItems();
  const tree = useFolderTree();
  const counts = useFolderCounts();
  const lock = useVault(s => s.lock);
  const notice = useVault(s => s.notice);
  const dismissNotice = useVault(s => s.dismissNotice);
  const allItems = useVault(s => s.items);
  const bills = useVault(s => s.bills);
  const occasions = useVault(s => s.occasions);
  const billDone = useBillDone();
  const [recentShown, setRecentShown] = React.useState(RECENT_FIRST);
  const toneColor = useToneColor();
  const [addOpen, setAddOpen] = React.useState(false);

  // Re-check every minute so a reminder or bill moves into "Needs you" while Home is open.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const inboxCount = useMemo(() => items.filter(i => i.folderIds.length === 0).length, [items]);
  const billsDue = useMemo(() => dueSoon(bills, now), [bills, now]);
  const reminders = useMemo(() => reminderLists(allItems, now), [allItems, now]);
  const reminderRows = reminders.due.length ? reminders.due.slice(0, MAX_REMINDERS) : reminders.upcoming.slice(0, 1);
  const topFolders = useMemo(
    () =>
      [...childrenOf(tree, null)]
        .sort((a, b) => (counts.total.get(b.id) ?? 0) - (counts.total.get(a.id) ?? 0) || a.name.localeCompare(b.name))
        .slice(0, 12),
    [tree, counts],
  );
  const recent = useMemo(() => sortItems(items), [items]);
  // Tickets in the next 24 hours, birthdays today or tomorrow, documents running out within two weeks.
  const ticketsSoon = useMemo(
    () => splitTickets(allItems, now).upcoming.filter(t => t.meta.ticket!.startsAt - now < 24 * 60 * 60 * 1000).slice(0, 1),
    [allItems, now],
  );
  const datesSoon = useMemo(() => upcomingOccasions(occasions, now, 1).slice(0, 1), [occasions, now]);
  const docsSoon = useMemo(() => expiringDocs(allItems, now, 14).slice(0, 1), [allItems, now]);
  const needsYou =
    inboxCount > 0 || billsDue.length > 0 || reminderRows.length > 0 || ticketsSoon.length > 0 || datesSoon.length > 0 || docsSoon.length > 0;

  const header = (
    <View style={styles.top}>
      <View style={styles.brandRow}>
        <View style={styles.brand}>
          <Ionicons name="paper-plane-outline" size={22} color={c.accentFill} />
          <Txt variant="h2" style={{ fontFamily: fonts.display, fontSize: 20 }}>
            Adukku
          </Txt>
        </View>
        <Pressable
          onPress={() => void lock()}
          accessibilityRole="button"
          accessibilityLabel="Lock now"
          hitSlop={4}
          style={({ pressed }) => [styles.round, { borderColor: c.border, backgroundColor: pressed ? c.surfaceAlt : c.surface }]}
        >
          <Ionicons name="lock-closed-outline" size={18} color={c.text} />
        </Pressable>
      </View>

      <Txt variant="largeTitle">What are you looking for?</Txt>

      <Pressable
        onPress={() => nav.navigate('Search')}
        style={[styles.search, { backgroundColor: c.surfaceAlt }]}
        accessibilityRole="search"
        accessibilityLabel="Search your saves"
      >
        <Ionicons name="search" size={18} color={c.textMuted} />
        <Txt variant="body" color={c.textMuted}>
          Try “cafés in Bangalore”
        </Txt>
      </Pressable>

      {notice ? <Banner tone="success" icon="shield-checkmark" title="Upgraded to an encrypted vault" body={notice} onClose={dismissNotice} /> : null}

      {needsYou ? (
        <View style={{ gap: space.sm }}>
          <Txt variant="label" color={c.textMuted}>
            Needs you
          </Txt>
          <View style={[styles.box, { borderColor: c.border }]}>
            {inboxCount > 0 ? (
              <NeedRow
                icon="file-tray-outline"
                tint={c.accentSoft}
                ink={c.accentFill}
                title={`${inboxCount} ${inboxCount === 1 ? 'save needs' : 'saves need'} a folder`}
                action="Sort"
                onPress={() => nav.navigate('Folder', { folderId: INBOX })}
              />
            ) : null}
            {billsDue.slice(0, MAX_BILLS).map(b => (
              <BillNeed
                key={b.id}
                bill={b}
                now={now}
                toneColor={toneColor}
                onOpen={() => nav.navigate('BillEdit', { billId: b.id })}
                onDone={() => billDone(b)}
              />
            ))}
            {billsDue.length > MAX_BILLS ? (
              <NeedRow
                icon="calendar-outline"
                tint={c.surfaceAlt}
                ink={c.textSecondary}
                title={`${billsDue.length - MAX_BILLS} more ${billsDue.length - MAX_BILLS === 1 ? 'bill' : 'bills'} due soon`}
                action="See all"
                onPress={() => nav.navigate('Tabs', { screen: 'Bills' })}
              />
            ) : null}
            {ticketsSoon.map(t => {
              const st = ticketStatus(t.meta.ticket!, now);
              return (
                <NeedRow
                  key={t.id}
                  emoji={ticketEmoji(t.meta.ticket!.kind)}
                  tint={c.accentSoft}
                  ink={c.accentFill}
                  title={t.title || 'Ticket'}
                  detail={st.phase === 'now' ? `Happening now · ${st.when}` : `Starts in ${st.big} · ${st.when}`}
                  detailColor={c.accent}
                  onPress={() => nav.navigate('Item', { itemId: t.id })}
                />
              );
            })}
            {datesSoon.map(o => (
              <NeedRow
                key={o.id}
                emoji={OCCASION_EMOJI[o.kind]}
                tint={c.accentSoft}
                ink={c.accentFill}
                title={`${o.name}'s ${o.kind === 'other' ? 'day' : o.kind}`}
                detail={[whenLabel(o, now).text, yearsOn(o, now)].filter(Boolean).join(' · ')}
                detailColor={c.accent}
                onPress={() => nav.navigate('Occasions')}
              />
            ))}
            {docsSoon.map(d => (
              <NeedRow
                key={d.id}
                icon="document-text-outline"
                tint={c.surfaceAlt}
                ink={c.textSecondary}
                title={d.title || 'Document'}
                detail={expiryStatus(d.meta.doc!, now)?.text}
                detailColor={c.warning}
                onPress={() => nav.navigate('Item', { itemId: d.id })}
              />
            ))}
            {reminderRows.map(item => {
              const due = reminders.due.includes(item);
              return (
                <NeedRow
                  key={item.id}
                  icon={due ? 'alarm' : 'alarm-outline'}
                  tint={due ? c.accentSoft : c.surfaceAlt}
                  ink={due ? c.accentFill : c.textSecondary}
                  title={item.title || 'Untitled'}
                  detail={`${due ? 'Reminder due · ' : 'Reminder · '}${formatReminder(item.meta.reminder!.at, new Date(now))}`}
                  detailColor={due ? c.accent : c.textSecondary}
                  onPress={() => nav.navigate('Item', { itemId: item.id })}
                />
              );
            })}
          </View>
        </View>
      ) : null}

      {topFolders.length ? (
        <View style={{ gap: 10 }}>
          <View style={styles.sectionHead}>
            <Txt variant="h2">Folders</Txt>
            <Pressable onPress={() => nav.navigate('Tabs', { screen: 'Folders' })} hitSlop={10} accessibilityRole="button">
              <Txt variant="bodyStrong" color={c.accent} style={{ fontSize: 14 }}>
                See all
              </Txt>
            </Pressable>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -space.xl }}
            contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.sm }}
          >
            {topFolders.map(f => (
              <FolderChip
                key={f.id}
                folder={f}
                count={counts.total.get(f.id) ?? 0}
                onPress={() => nav.navigate('Folder', { folderId: f.id })}
                onLongPress={() => nav.navigate('FolderEdit', { folderId: f.id })}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {recent.length ? <Txt variant="h2">Just saved</Txt> : null}
    </View>
  );

  return (
    <Screen>
      <FlatList
        data={recent.slice(0, recentShown)}
        keyExtractor={i => i.id}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: 120 }}
        renderItem={({ item }: { item: Item }) => (
          <View style={{ paddingHorizontal: space.xl }}>
            <ItemRow item={item} folderLabel={folderLabelFor(tree, item)} onPress={() => nav.navigate('Item', { itemId: item.id })} />
          </View>
        )}
        ListFooterComponent={
          recent.length > recentShown ? (
            <View style={{ paddingHorizontal: space.xl, paddingTop: space.md, gap: space.xs, alignItems: 'center' }}>
              <Button title="Show more" variant="secondary" compact icon="chevron-down" onPress={() => setRecentShown(n => n + RECENT_PAGE)} />
              <Txt variant="small" color={c.textMuted}>
                {recentShown} of {recent.length} · everything is also in Folders and Search
              </Txt>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <EmptyState
            emoji="📮"
            title="Nothing saved yet"
            body={
              Platform.OS === 'web'
                ? 'Copy a link from YouTube, Instagram or X and tap +. Notes, photos and files work too. It’ll be saved and sorted here.'
                : 'In YouTube, Instagram, X, WhatsApp or Photos, tap Share and choose Adukku. It’ll be saved and sorted here.'
            }
            action={{ label: 'Add something', icon: 'add', onPress: () => setAddOpen(true) }}
          />
        }
      />
      <Pressable
        onPress={() => setAddOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Add something"
        style={({ pressed }) => [styles.fab, { backgroundColor: c.accentFill, opacity: pressed ? 0.85 : 1 }]}
      >
        <Ionicons name="add" size={28} color={c.onAccent} />
      </Pressable>
      <AddSheet visible={addOpen} onClose={() => setAddOpen(false)} />
    </Screen>
  );
}

function NeedRow({
  icon,
  emoji,
  tint,
  ink,
  title,
  detail,
  detailColor,
  action,
  onPress,
}: {
  icon?: IconName;
  emoji?: string;
  tint: string;
  ink: string;
  title: string;
  detail?: string;
  detailColor?: string;
  action?: string;
  onPress: () => void;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.need, { borderBottomColor: c.border, backgroundColor: pressed ? c.surfaceAlt : 'transparent' }]}
    >
      <View style={[styles.needIcon, { backgroundColor: tint }]}>
        {emoji ? (
          <Txt variant="body" style={{ fontSize: 15 }}>
            {emoji}
          </Txt>
        ) : (
          <Ionicons name={icon ?? 'ellipse-outline'} size={16} color={ink} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="body" numberOfLines={1} style={{ fontWeight: '500' }}>
          {title}
        </Txt>
        {detail ? (
          <Txt variant="caption" color={detailColor ?? c.textSecondary} numberOfLines={1} style={{ fontWeight: '400' }}>
            {detail}
          </Txt>
        ) : null}
      </View>
      {action ? (
        <Txt variant="bodyStrong" color={c.accent} style={{ fontSize: 14 }}>
          {action}
        </Txt>
      ) : (
        <Ionicons name="chevron-forward" size={16} color={c.textMuted} />
      )}
    </Pressable>
  );
}

function BillNeed({
  bill,
  now,
  toneColor,
  onOpen,
  onDone,
}: {
  bill: Bill;
  now: number;
  toneColor: ReturnType<typeof useToneColor>;
  onOpen: () => void;
  onDone: () => void;
}) {
  const { c } = useTheme();
  const due = dueLabel(bill, now);
  // A bill paid in part shows what's left.
  const paid = useVault(s => (bill.amount ? paidThisCycle(bill, s.money) : 0));
  const title = bill.amount
    ? `${bill.name} · ${paid > 0 ? `${formatMoney(Math.max(0, bill.amount - paid), bill.currency)} left` : formatMoney(bill.amount, bill.currency)}`
    : bill.name;
  return (
    <View style={[styles.need, { borderBottomColor: c.border }]}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${title}, ${due.text}`} style={styles.needMain}>
        <View style={[styles.needIcon, { backgroundColor: c.surfaceAlt }]}>
          <Txt variant="body" style={{ fontSize: 15 }}>
            {bill.emoji}
          </Txt>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="body" numberOfLines={1} style={{ fontWeight: '500' }}>
            {title}
          </Txt>
          <Txt variant="caption" color={toneColor(due.tone)} numberOfLines={1} style={{ fontWeight: '400' }}>
            {due.text}
          </Txt>
        </View>
      </Pressable>
      <Pressable
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel={bill.kind === 'trial' ? `Update ${bill.name} free trial` : `Mark ${bill.name} as paid`}
        hitSlop={4}
        style={({ pressed }) => [styles.done, { borderColor: c.success, backgroundColor: pressed ? c.successSoft : c.surface }]}
      >
        <Ionicons name="checkmark" size={18} color={c.success} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: 18 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, paddingHorizontal: space.lg, borderRadius: 24 },
  box: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  need: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: -StyleSheet.hairlineWidth,
  },
  needMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  needIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  done: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fab: {
    position: 'absolute',
    right: space.xl,
    bottom: space.xl,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#C2410C',
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
});
