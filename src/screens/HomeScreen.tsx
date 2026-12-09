import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList, INBOX } from '../navigation/types';
import { useVault } from '../store/vault';
import { folderLabelFor, sortItems, useFolderCounts, useFolderTree, useLibraryItems } from '../store/selectors';
import { childrenOf } from '../folders/tree';
import { ItemType } from '../types';
import { radius, space, useTheme } from '../theme';
import { Banner, Chip, EmptyState, IconButton, Screen, Txt } from '../ui/primitives';
import { ItemRow } from '../ui/items';
import { FolderTile } from '../ui/folders';
import { AddSheet } from '../ui/AddSheet';
import { RemindersSection } from '../ui/Reminder';
import { BillsDueSection } from '../ui/bills';
import { dueSoon } from '../bills/plan';
import { useBillDone } from '../bills/useBillDone';
import { groupByDate } from '../utils/dateUtils';
import { Item } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function greeting(now = new Date()): string {
  const h = now.getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function pairs<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += 2) out.push(list.slice(i, i + 2));
  return out;
}
type Filter = 'all' | Extract<ItemType, 'link' | 'image' | 'video' | 'note' | 'file'>;

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'link', label: 'Links' },
  { key: 'image', label: 'Images' },
  { key: 'video', label: 'Videos' },
  { key: 'note', label: 'Notes' },
  { key: 'file', label: 'Files' },
];

export default function HomeScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const items = useLibraryItems();
  const tree = useFolderTree();
  const counts = useFolderCounts();
  const lock = useVault(s => s.lock);
  const importTipDismissed = useVault(s => s.settings.importTipDismissed);
  const updateSettings = useVault(s => s.updateSettings);
  const notice = useVault(s => s.notice);
  const dismissNotice = useVault(s => s.dismissNotice);
  const [filter, setFilter] = useState<Filter>('all');
  const [addOpen, setAddOpen] = useState(false);
  const bills = useVault(s => s.bills);
  const billsDue = useMemo(() => dueSoon(bills, Date.now()), [bills]);
  const billDone = useBillDone();

  const inboxCount = useMemo(() => items.filter(i => i.folderIds.length === 0).length, [items]);
  const topFolders = useMemo(
    () =>
      [...childrenOf(tree, null)]
        .sort((a, b) => (counts.total.get(b.id) ?? 0) - (counts.total.get(a.id) ?? 0) || a.name.localeCompare(b.name))
        .slice(0, 12),
    [tree, counts],
  );
  const visible = useMemo(() => sortItems(filter === 'all' ? items : items.filter(i => i.type === filter)), [items, filter]);
  // Pinned first, then grouped by day: Today, Yesterday, This week…
  const rows = useMemo(() => {
    const pinned = visible.filter(i => i.pinned);
    const rest = visible.filter(i => !i.pinned);
    const out: ({ kind: 'head'; key: string; label: string } | { kind: 'item'; key: string; item: Item })[] = [];
    if (pinned.length) {
      out.push({ kind: 'head', key: 'h-pinned', label: 'Pinned' });
      pinned.forEach(item => out.push({ kind: 'item', key: item.id, item }));
    }
    for (const g of groupByDate(rest, i => i.createdAt)) {
      out.push({ kind: 'head', key: `h-${g.label}`, label: g.label });
      g.items.forEach(item => out.push({ kind: 'item', key: item.id, item }));
    }
    return out;
  }, [visible]);
  const typeCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) m.set(i.type, (m.get(i.type) ?? 0) + 1);
    return m;
  }, [items]);

  const header = (
    <View>
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Txt variant="caption" color={c.textSecondary}>
            {greeting()} · {items.length} saved, encrypted here
          </Txt>
          <Txt variant="largeTitle" style={{ marginTop: 4 }}>
            What are you looking for?
          </Txt>
        </View>
        <IconButton name="lock-closed-outline" label="Lock now" onPress={() => void lock()} />
      </View>

      <Pressable
        onPress={() => nav.navigate('Search')}
        style={[styles.searchStub, { backgroundColor: c.surface, borderColor: c.border }]}
        accessibilityRole="search"
        accessibilityLabel="Search everything"
      >
        <Ionicons name="search" size={18} color={c.textMuted} />
        <Txt variant="body" color={c.textMuted}>
          Try “cafés in Bangalore”
        </Txt>
      </Pressable>

      {notice ? (
        <View style={styles.block}>
          <Banner tone="success" icon="shield-checkmark" title="Upgraded to an encrypted vault" body={notice} onClose={dismissNotice} />
        </View>
      ) : null}

      {items.length < 15 && !importTipDismissed ? (
        <View style={styles.block}>
          <Banner
            tone="success"
            icon="download-outline"
            title="Bring in what you’ve already saved"
            body="Instagram saves, YouTube Watch later, Maps places, Keep notes, bookmarks and passwords."
            onPress={() => nav.navigate('Import')}
            onClose={() => void updateSettings({ importTipDismissed: true })}
          />
        </View>
      ) : null}

      {inboxCount > 0 ? (
        <View style={styles.block}>
          <Banner
            icon="file-tray-full-outline"
            title={`${inboxCount} ${inboxCount === 1 ? 'item needs' : 'items need'} a folder`}
            body="Forward couldn’t tell where these belong. Tap to sort them."
            onPress={() => nav.navigate('Folder', { folderId: INBOX })}
          />
        </View>
      ) : null}

      <BillsDueSection
        bills={billsDue}
        onOpen={id => nav.navigate('BillEdit', { billId: id })}
        onDone={billDone}
        onSeeAll={() => nav.navigate('Tabs', { screen: 'Bills' })}
      />

      <RemindersSection onOpen={id => nav.navigate('Item', { itemId: id })} />

      {topFolders.length ? (
        <>
          <View style={styles.sectionHead}>
            <Txt variant="h2">Folders</Txt>
            <Pressable onPress={() => nav.navigate('Tabs', { screen: 'Folders' })} hitSlop={8} accessibilityRole="button">
              <Txt variant="caption" color={c.accent}>
                See all
              </Txt>
            </Pressable>
          </View>
          <View style={styles.grid}>
            {pairs(topFolders.slice(0, 4)).map(row => (
              <View key={row.map(f => f.id).join()} style={styles.gridRow}>
                {row.map(f => (
                  <FolderTile key={f.id} folder={f} count={counts.total.get(f.id) ?? 0} onPress={() => nav.navigate('Folder', { folderId: f.id })} />
                ))}
                {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
              </View>
            ))}
          </View>
        </>
      ) : null}

      <View style={styles.sectionHead}>
        <Txt variant="h2">Just saved</Txt>
      </View>
      <FlatList
        horizontal
        data={FILTERS.filter(f => f.key === 'all' || typeCounts.get(f.key))}
        keyExtractor={f => f.key}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.md }}
        renderItem={({ item: f }) => (
          <Chip
            label={f.label}
            selected={filter === f.key}
            count={f.key === 'all' ? undefined : typeCounts.get(f.key)}
            onPress={() => setFilter(f.key)}
          />
        )}
      />
    </View>
  );

  return (
    <Screen>
      <FlatList
        data={rows}
        keyExtractor={r => r.key}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: 120 }}
        renderItem={({ item: row }) =>
          row.kind === 'head' ? (
            <Txt variant="label" color={c.textMuted} style={styles.groupHead}>
              {row.label}
            </Txt>
          ) : (
            <View style={{ paddingHorizontal: space.lg }}>
              <ItemRow
                item={row.item}
                folderLabel={folderLabelFor(tree, row.item)}
                onPress={() => nav.navigate('Item', { itemId: row.item.id })}
              />
            </View>
          )
        }
        ListEmptyComponent={
          <EmptyState
            emoji="📮"
            title={items.length ? 'Nothing here' : 'Nothing forwarded yet'}
            body={
              items.length
                ? 'Try another filter.'
                : 'In YouTube, Instagram, X, WhatsApp or Photos, tap Share and choose Forward. It’ll be saved and sorted here.'
            }
            action={items.length ? undefined : { label: 'Add something', icon: 'add', onPress: () => setAddOpen(true) }}
          />
        }
      />
      <Pressable
        onPress={() => setAddOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Add"
        style={({ pressed }) => [styles.fab, { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 }]}
      >
        <Ionicons name="add" size={30} color={c.onAccent} />
      </Pressable>
      <AddSheet visible={addOpen} onClose={() => setAddOpen(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md },
  searchStub: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: space.lg,
    marginTop: space.lg,
    height: 50,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: space.lg,
  },
  grid: { paddingHorizontal: space.lg, gap: space.sm },
  gridRow: { flexDirection: 'row', gap: space.sm },
  block: { paddingHorizontal: space.lg, marginTop: space.md },
  groupHead: { paddingHorizontal: space.lg, marginTop: space.md, marginBottom: space.sm },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    marginTop: space.xl,
    marginBottom: space.md,
  },
  fab: {
    position: 'absolute',
    right: space.xl,
    bottom: space.xl,
    width: 60,
    height: 60,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
});
