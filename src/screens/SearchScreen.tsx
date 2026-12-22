import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { folderLabelFor, searchItems, sortItems, useFolderCounts, useFolderTree } from '../store/selectors';
import { childrenOf, pathLabel } from '../folders/tree';
import { normalizeText } from '../organizer/text';
import { ChipKind, chipsOf, isStructured, parseQuery, QueryChip, searchVault, withoutChip } from '../memory/query';
import { isShareableWithAI } from '../memory/contextPack';
import { smartAnswer } from '../memory/onDeviceAI';
import { radius, space, useTheme } from '../theme';
import { Button, EmptyState, KeyboardRoom, ListRow, Screen, SearchField, Section, Txt } from '../ui/primitives';
import { dueLabel, formatMoney } from '../bills/plan';
import { OCCASION_EMOJI, whenLabel } from '../occasions/plan';
import { ItemRow } from '../ui/items';
import { FolderRow } from '../ui/folders';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** The value once it has stayed the same for a moment. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** What the search understood ("📍 Bangalore"). Tapping it removes that part. */
function UnderstoodChip({ chip, onRemove }: { chip: QueryChip; onRemove: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onRemove}
      accessibilityRole="button"
      accessibilityLabel={`${chip.label}. Tap to stop filtering by this.`}
      style={({ pressed }) => [styles.chip, { backgroundColor: c.accentSoft, borderColor: c.accent, opacity: pressed ? 0.8 : 1 }]}
    >
      <Text style={{ fontSize: 13 }}>{chip.icon}</Text>
      <Txt variant="caption" color={c.text}>
        {chip.label}
      </Txt>
      <Ionicons name="close" size={14} color={c.textSecondary} />
    </Pressable>
  );
}

export default function SearchScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const items = useVault(s => s.items);
  const smartAnswersOn = useVault(s => s.settings.smartAnswers);
  const tree = useFolderTree();
  const counts = useFolderCounts();
  const initialQuery = useRoute<RouteProp<RootStackParamList, 'Search'>>().params?.query ?? '';
  const [typed, setTyped] = useState(initialQuery);
  // Everything below follows once the typing pauses, so the keyboard stays quick with thousands of saves.
  const query = useSettled(typed, 150);
  const [removed, setRemoved] = useState<ChipKind[]>([]);
  const [answer, setAnswer] = useState<string | null>(null);

  // An assistant link can open Search again with a new query.
  useEffect(() => {
    if (initialQuery) setTyped(initialQuery);
  }, [initialQuery]);

  // A new query starts with every understood part switched on again.
  useEffect(() => setRemoved([]), [query]);

  const folderHits = useMemo(() => {
    const q = normalizeText(query).trim();
    if (!q) return [];
    return [...tree.byId.values()]
      .filter(f => normalizeText(`${f.name} ${f.keywords.join(' ')}`).includes(` ${q}`))
      .slice(0, 6);
  }, [query, tree]);

  // Bills and birthdays live outside folders; "netflix" or "amma" should still find them.
  const bills = useVault(s => s.bills);
  const occasions = useVault(s => s.occasions);
  const otherHits = useMemo(() => {
    const words = normalizeText(query).trim().split(' ').filter(Boolean);
    if (!words.length) return { bills: [], occasions: [] };
    const hit = (text: string) => {
      const hay = normalizeText(text);
      return words.every(w => hay.includes(` ${w}`));
    };
    return {
      bills: bills.filter(b => hit(`${b.name} ${b.service ?? ''} ${b.note}`)).slice(0, 4),
      occasions: occasions.filter(o => hit(`${o.name} ${o.note}`)).slice(0, 4),
    };
  }, [query, bills, occasions]);

  const parsed = useMemo(() => parseQuery(query, Date.now()), [query]);
  const active = useMemo(() => removed.reduce(withoutChip, parsed), [parsed, removed]);
  const chips = chipsOf(active);
  const understood = isStructured(parsed);

  const results = useMemo(() => {
    // Plain words keep the classic search; sentences use the query understander.
    if (!understood) return sortItems(searchItems(items, tree, query)).slice(0, 300);
    return searchVault(items, active, { tree, now: Date.now() });
  }, [items, tree, query, understood, active]);

  const shareable = useMemo(() => results.filter(isShareableWithAI), [results]);

  // Optional: a short answer from the phone's own model, grounded in the top results.
  useEffect(() => {
    setAnswer(null);
    if (!smartAnswersOn || !shareable.length) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      smartAnswer(query, shareable, tree).then(a => {
        if (!cancelled) setAnswer(a);
      });
    }, 900);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [smartAnswersOn, query, shareable, tree]);

  const header = (
    <View>
      {chips.length || (understood && removed.length) ? (
        <View style={{ marginBottom: space.md }}>
          <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
            Looking for
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {chips.map(chip => (
              <UnderstoodChip key={chip.kind} chip={chip} onRemove={() => setRemoved(r => [...r, chip.kind])} />
            ))}
            {removed.length ? (
              <Button title="Reset" variant="ghost" compact onPress={() => setRemoved([])} />
            ) : null}
          </ScrollView>
        </View>
      ) : null}

      {answer ? (
        <View
          style={[styles.answer, { backgroundColor: c.surface, borderColor: c.border }]}
          accessible
          accessibilityLabel={`Answer from this phone’s AI: ${answer}`}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: space.xs }}>
            <Ionicons name="sparkles" size={14} color={c.accent} />
            <Txt variant="label" color={c.textMuted}>
              Answer from this phone
            </Txt>
          </View>
          <Txt>{answer}</Txt>
          <Txt variant="small" color={c.textMuted} style={{ marginTop: space.xs }}>
            Made on your phone from the results below. Check before you rely on it.
          </Txt>
        </View>
      ) : null}

      {folderHits.length ? (
        <View style={{ marginBottom: space.md }}>
          <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
            Folders
          </Txt>
          {folderHits.map(f => (
            <FolderRow
              key={f.id}
              folder={{ ...f, name: pathLabel(tree, f.id) }}
              count={counts.total.get(f.id) ?? 0}
              subfolders={childrenOf(tree, f.id).length}
              onPress={() => nav.navigate('Folder', { folderId: f.id })}
            />
          ))}
        </View>
      ) : null}

      {otherHits.bills.length || otherHits.occasions.length ? (
        <View style={{ marginBottom: space.md }}>
          <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
            Bills and dates
          </Txt>
          <Section>
            {[
              ...otherHits.bills.map(b => ({
                key: b.id,
                title: b.name,
                subtitle: `${b.amount != null ? `${formatMoney(b.amount, b.currency)} · ` : ''}${dueLabel(b, Date.now()).text}`,
                icon: 'receipt-outline' as const,
                emoji: undefined,
                onPress: () => nav.navigate('BillEdit', { billId: b.id }),
              })),
              ...otherHits.occasions.map(o => ({
                key: o.id,
                title: o.name,
                subtitle: whenLabel(o, Date.now()).text,
                icon: undefined,
                emoji: OCCASION_EMOJI[o.kind],
                onPress: () => nav.navigate('Occasions'),
              })),
            ].map((r, i, all) => (
              <ListRow key={r.key} title={r.title} subtitle={r.subtitle} icon={r.icon} emoji={r.emoji} chevron last={i === all.length - 1} onPress={r.onPress} />
            ))}
          </Section>
        </View>
      ) : null}

      {results.length ? (
        <View style={styles.itemsHeader}>
          <Txt variant="label" color={c.textMuted} style={{ flex: 1 }}>
            {results.length} {results.length === 1 ? 'item' : 'items'}
          </Txt>
          {shareable.length ? (
            <Button
              title="Ask an AI"
              icon="sparkles-outline"
              variant="ghost"
              compact
              onPress={() =>
                nav.navigate('AskAI', {
                  itemIds: shareable.map(i => i.id),
                  scope: `Search: ${query.trim()}`,
                  question: query.trim(),
                })
              }
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen>
      <KeyboardRoom>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md }}>
        <View style={{ flex: 1 }}>
          <SearchField
            value={typed}
            onChangeText={setTyped}
            placeholder="Try “cafés in Bangalore last month”"
            autoFocus
          />
        </View>
        <Button title="Cancel" variant="ghost" compact onPress={() => nav.goBack()} />
      </View>
      <FlatList
        data={results}
        keyExtractor={i => i.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 48 }}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <ItemRow item={item} folderLabel={folderLabelFor(tree, item)} onPress={() => nav.navigate('Item', { itemId: item.id })} />
        )}
        ListEmptyComponent={
          query.trim() && !folderHits.length && !otherHits.bills.length && !otherHits.occasions.length ? (
            <EmptyState
              emoji="🔍"
              title="No matches"
              body={
                chips.length
                  ? 'Tap a filter above to loosen the search.'
                  : 'Try a place, a topic, an app or a time, like “Goa reels from Instagram”.'
              }
            />
          ) : !query.trim() ? (
            <EmptyState
              emoji="🔎"
              title="Ask your vault"
              body="Search in your own words: “that trek video from Instagram”, “cafés in Bangalore I saved last month”. It all happens on your phone. Secret values are never searched."
            />
          ) : null
        }
      />
      </KeyboardRoom>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.md,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  answer: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: space.md,
    marginBottom: space.md,
  },
  itemsHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: space.sm },
});
