import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { serviceByKey } from '../bills/services';
import { watchlistFor } from '../bills/watch';
import { formatDay } from '../bills/plan';
import { space, useTheme } from '../theme';
import { Button, Header, Screen, TextField, Txt } from '../ui/primitives';
import { toast } from '../ui/Toast';
import { Item } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'Watchlist'>;

/** "Want to watch on Netflix": add titles, tick them off, ask an AI what to watch tonight. */
export default function WatchlistScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const { service } = useRoute<Route>().params;
  const def = serviceByKey(service);
  const items = useVault(s => s.items);
  const subscribed = useVault(s => s.bills.some(b => b.service === service && !b.ended));
  const addToWatchlist = useVault(s => s.addToWatchlist);
  const setWatched = useVault(s => s.setWatched);
  const [title, setTitle] = useState('');
  const [showWatched, setShowWatched] = useState(false);
  const { toWatch, watched } = useMemo(() => watchlistFor(items, service), [items, service]);
  const name = def?.name ?? service;

  const add = async () => {
    const t = title.trim();
    if (!t) return;
    setTitle('');
    await addToWatchlist(service, t);
    toast(`Added to ${name}`);
  };

  const row = (item: Item, isWatched: boolean) => (
    <View key={item.id} style={[styles.row, { borderColor: c.border }]}>
      <Pressable
        onPress={async () => {
          await setWatched(item.id, !isWatched);
          if (!isWatched) toast(`Watched ${item.title || 'it'} ✓`);
        }}
        hitSlop={10}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isWatched }}
        accessibilityLabel={`${item.title}. ${isWatched ? 'Watched' : 'Not watched yet'}`}
      >
        <Ionicons name={isWatched ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={isWatched ? c.success : c.textMuted} />
      </Pressable>
      <Pressable style={{ flex: 1 }} onPress={() => nav.navigate('Item', { itemId: item.id })} accessibilityRole="button">
        <Txt variant="bodyStrong" numberOfLines={2} color={isWatched ? c.textMuted : c.text}>
          {item.title || item.url || 'Untitled'}
        </Txt>
        <Txt variant="small" color={c.textMuted}>
          {isWatched && item.meta.watch?.watchedAt
            ? `Watched ${formatDay(item.meta.watch.watchedAt, Date.now())}`
            : item.url
              ? 'Saved link'
              : `Added ${formatDay(item.createdAt, Date.now())}`}
        </Txt>
      </Pressable>
    </View>
  );

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Header
          onBack={() => nav.goBack()}
          title={`${def?.emoji ?? '🎬'} Want to watch`}
          subtitle={`On ${name}${subscribed ? '' : ' · you don’t track a subscription for it'}`}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 60 }}>
          <View style={styles.addRow}>
            <TextField
              value={title}
              onChangeText={setTitle}
              placeholder="A show or film, e.g. Kohrra"
              returnKeyType="done"
              onSubmitEditing={() => void add()}
              maxLength={120}
              accessibilityLabel={`Add something to watch on ${name}`}
              style={{ flex: 1, marginBottom: 0 }}
            />
            <Button title="Add" icon="add" compact onPress={() => void add()} disabled={!title.trim()} />
          </View>
          <Txt variant="small" color={c.textMuted} style={{ marginTop: space.sm }}>
            Links you share into Forward from {name} show up here by themselves.
          </Txt>

          {toWatch.length ? (
            <>
              <View style={styles.listHead}>
                <Txt variant="label" color={c.textMuted} style={{ flex: 1 }}>
                  To watch ({toWatch.length})
                </Txt>
                <Button
                  title="Ask an AI what to watch"
                  icon="sparkles-outline"
                  variant="ghost"
                  compact
                  onPress={() =>
                    nav.navigate('AskAI', {
                      itemIds: toWatch.map(i => i.id),
                      scope: `Want to watch on ${name}`,
                      question: `I want to watch something on ${name} tonight. Which one of these should I pick, and why? Keep it short.`,
                    })
                  }
                />
              </View>
              {toWatch.map(i => row(i, false))}
            </>
          ) : (
            <Txt variant="body" color={c.textSecondary} style={{ marginTop: space.xl }}>
              Nothing on your list yet. When a friend recommends a show, add it here so it’s waiting for you.
            </Txt>
          )}

          {watched.length ? (
            <View style={{ marginTop: space.xl }}>
              <Pressable onPress={() => setShowWatched(v => !v)} accessibilityRole="button" style={styles.listHeadPlain}>
                <Txt variant="label" color={c.textMuted}>
                  Watched ({watched.length})
                </Txt>
                <Ionicons name={showWatched ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} />
              </Pressable>
              {showWatched ? watched.map(i => row(i, true)) : null}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  addRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.md },
  listHead: { flexDirection: 'row', alignItems: 'center', marginTop: space.xl, marginBottom: space.xs },
  listHeadPlain: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: space.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
