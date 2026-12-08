import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { sortItems, useFolderTree } from '../store/selectors';
import { getDescendantIds, pathLabel } from '../folders/tree';
import { buildContextPack, selectForAI } from '../memory/contextPack';
import { shareContextText, shareMemoryFile } from '../memory/shareOut';
import { copyText } from '../security/clipboard';
import { radius, space, useTheme } from '../theme';
import { Button, Chip, Header, Screen, TextField, Txt } from '../ui/primitives';
import { toast } from '../ui/Toast';
import { Item } from '../types';

type Route = RouteProp<RootStackParamList, 'AskAI'>;

/**
 * "Ask an AI about this": shows exactly what would leave the app before the
 * user shares or copies it. Nothing is sent by Forward itself.
 */
export default function AskAIScreen() {
  const { c } = useTheme();
  const nav = useNavigation();
  const { folderId, itemIds, scope: scopeParam, question: initialQuestion } = useRoute<Route>().params;
  const tree = useFolderTree();
  const allItems = useVault(s => s.items);

  const candidates = useMemo(() => {
    if (itemIds) {
      const byId = new Map(allItems.map(i => [i.id, i]));
      return itemIds.map(id => byId.get(id)).filter((i): i is Item => !!i);
    }
    if (folderId && tree.byId.has(folderId)) {
      const ids = new Set([folderId, ...getDescendantIds(tree, folderId)]);
      return sortItems(allItems.filter(i => !i.trashedAt && i.folderIds.some(f => ids.has(f))));
    }
    return [];
  }, [allItems, folderId, itemIds, tree]);

  const scope = scopeParam ?? (folderId && tree.byId.has(folderId) ? pathLabel(tree, folderId) : undefined);
  const [question, setQuestion] = useState(initialQuestion ?? '');
  const [removed, setRemoved] = useState<string[]>([]);
  const [view, setView] = useState<'items' | 'text'>('items');
  const [busy, setBusy] = useState(false);

  const { shareable, privateLeftOut } = useMemo(() => selectForAI(candidates), [candidates]);
  const chosen = useMemo(() => shareable.filter(i => !removed.includes(i.id)), [shareable, removed]);
  const pack = useMemo(() => buildContextPack(chosen, { tree, question, scope }), [chosen, tree, question, scope]);
  const includedIds = useMemo(() => new Set(pack.included.map(i => i.id)), [pack]);

  const share = async () => {
    try {
      await shareContextText(pack.text);
    } catch {
      toast('Could not open the share sheet');
    }
  };

  const copy = async () => {
    await copyText(pack.text);
    toast('Copied. Paste it into your AI app.', 'copy-outline');
  };

  const saveFile = async () => {
    setBusy(true);
    try {
      const result = await shareMemoryFile(chosen, { tree, scope });
      if (!result) Alert.alert('Nothing to save', 'There are no items left to put in the file.');
    } catch (e) {
      Alert.alert('Could not create the file', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const nothing = pack.included.length === 0;

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Header
          onBack={() => nav.goBack()}
          title="Ask an AI"
          subtitle={scope ? `About: ${scope}` : 'About the items you picked'}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 140 }}>
          <View style={[styles.note, { backgroundColor: c.accentSoft }]}>
            <Ionicons name="shield-checkmark-outline" size={18} color={c.accent} />
            <Txt variant="small" color={c.textSecondary} style={{ flex: 1, lineHeight: 17 }}>
              Forward doesn’t send this anywhere. You choose the app (ChatGPT, Claude, Gemini or any other). Cards,
              passwords, hidden items and file contents are never included.
            </Txt>
          </View>

          <TextField
            label="Your question"
            value={question}
            onChangeText={setQuestion}
            placeholder="e.g. Plan a Saturday from these places"
            multiline
            maxLength={1000}
            accessibilityLabel="Your question for the AI"
          />

          <View style={styles.statsRow}>
            <Txt variant="bodyStrong" style={{ flex: 1 }}>
              {pack.included.length} {pack.included.length === 1 ? 'item' : 'items'} · {pack.chars.toLocaleString()} characters
            </Txt>
          </View>
          {pack.truncated > 0 ? (
            <Txt variant="small" color={c.warning} style={{ marginBottom: space.xs }}>
              {pack.truncated} more {pack.truncated === 1 ? 'item doesn’t' : 'items don’t'} fit in one message. Remove some,
              or save a memory file instead.
            </Txt>
          ) : null}
          {privateLeftOut > 0 ? (
            <Txt variant="small" color={c.textMuted} style={{ marginBottom: space.xs }}>
              {privateLeftOut} private {privateLeftOut === 1 ? 'item stays' : 'items stay'} on your phone (wallet, hidden or in
              Trash).
            </Txt>
          ) : null}

          <View style={styles.toggle}>
            <Chip label="Items" icon="🗂️" selected={view === 'items'} onPress={() => setView('items')} />
            <Chip label="Exact text" icon="👀" selected={view === 'text'} onPress={() => setView('text')} />
          </View>

          {view === 'text' ? (
            <View style={[styles.preview, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Txt variant="small" selectable color={c.text} style={{ lineHeight: 18 }}>
                {pack.text}
              </Txt>
            </View>
          ) : (
            <View>
              {shareable.map(item => {
                const out = removed.includes(item.id);
                const inPack = includedIds.has(item.id);
                return (
                  <View key={item.id} style={[styles.row, { borderColor: c.border, opacity: out ? 0.5 : 1 }]}>
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyStrong" numberOfLines={2}>
                        {item.title || item.url || 'Untitled'}
                      </Txt>
                      <Txt variant="small" color={c.textMuted}>
                        {out ? 'Removed' : inPack ? 'Included' : 'Doesn’t fit'}
                      </Txt>
                    </View>
                    <Pressable
                      onPress={() => setRemoved(r => (out ? r.filter(x => x !== item.id) : [...r, item.id]))}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={out ? `Add back ${item.title}` : `Remove ${item.title}`}
                      style={[styles.remove, { backgroundColor: out ? c.accentSoft : c.surfaceAlt }]}
                    >
                      <Ionicons name={out ? 'add' : 'close'} size={18} color={out ? c.accent : c.textSecondary} />
                    </Pressable>
                  </View>
                );
              })}
              {!shareable.length ? (
                <Txt variant="caption" color={c.textMuted} style={{ marginTop: space.md }}>
                  Nothing here can be shared with an AI. Only links, notes, photos and files that aren’t hidden can go out.
                </Txt>
              ) : null}
            </View>
          )}
        </ScrollView>

        <View style={[styles.bar, { backgroundColor: c.elevated, borderColor: c.border }]}>
          <Button title="Share" icon="share-outline" onPress={() => void share()} disabled={nothing} style={{ flex: 1 }} />
          <Button title="Copy" icon="copy-outline" variant="secondary" onPress={() => void copy()} disabled={nothing} />
          <Button
            title="File"
            icon="document-text-outline"
            variant="secondary"
            onPress={() => void saveFile()}
            loading={busy}
            disabled={!chosen.length}
          />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'flex-start',
    padding: space.md,
    borderRadius: radius.md,
    marginBottom: space.lg,
  },
  statsRow: { flexDirection: 'row', alignItems: 'center', marginBottom: space.xs },
  toggle: { flexDirection: 'row', gap: space.sm, marginVertical: space.md },
  preview: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  remove: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  bar: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    bottom: space.xl,
    flexDirection: 'row',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
