import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { withAutoLockSuspended } from '../security/autoLock';
import { IMPORT_GUIDES, ImportGuide } from '../import/guides';
import { describeGroup, scanPastedText } from '../import/detect';
import { ImportResult } from '../import/save';
import { ImportGroup, ImportScan } from '../import/types';
import { ImportTooLargeError } from '../import/zip';
import { radius, space, useTheme } from '../theme';
import { Banner, Button, Card, Header, IconName, ListRow, Screen, Section, TextField, Txt } from '../ui/primitives';
import { Sheet } from '../ui/Sheet';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'Import'>;

type Phase =
  | { kind: 'start' }
  | { kind: 'reading'; name: string }
  | { kind: 'preview'; scan: ImportScan; on: Set<string> }
  | { kind: 'saving'; done: number; total: number }
  | { kind: 'done'; result: ImportResult; passwords: boolean };

function mergeScans(a: ImportScan, b: ImportScan): ImportScan {
  const groups = [...a.groups];
  for (const g of b.groups) {
    const same = groups.find(x => x.id === g.id);
    if (same) same.records.push(...g.records);
    else groups.push(g);
  }
  return { groups, ignored: a.ignored + b.ignored };
}

/** "Import from other apps": pick an export, see what's in it, tick what to bring in. */
export default function ImportScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const { focus, shared } = useRoute<Route>().params ?? {};
  const scanImportFile = useVault(s => s.scanImportFile);
  const runImport = useVault(s => s.runImport);
  const autoFile = useVault(s => s.settings.autoFile);

  const [phase, setPhase] = useState<Phase>({ kind: 'start' });
  const [guide, setGuide] = useState<ImportGuide | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [keepCollections, setKeepCollections] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const guides = useMemo(
    () => (focus === 'passwords' ? [...IMPORT_GUIDES].sort((a, b) => Number(!!b.passwords) - Number(!!a.passwords)) : IMPORT_GUIDES),
    [focus],
  );

  const showPreview = (scan: ImportScan) => {
    if (!scan.groups.length) {
      setPhase({ kind: 'start' });
      setError('Nothing Forward can bring in was found in that file. Check the steps for that app, or try “Paste links”.');
      return;
    }
    const groups = [...scan.groups].sort((a, b) => b.records.length - a.records.length);
    setPhase({ kind: 'preview', scan: { ...scan, groups }, on: new Set(groups.filter(g => g.defaultOn).map(g => g.id)) });
  };

  const choose = async () => {
    setError(null);
    const picked = await withAutoLockSuspended(() =>
      DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true }),
    );
    if (picked.canceled || !picked.assets.length) return;
    let scan: ImportScan = { groups: [], ignored: 0 };
    try {
      for (const a of picked.assets) {
        setPhase({ kind: 'reading', name: a.name });
        scan = mergeScans(scan, await scanImportFile(a.uri, a.name));
      }
      showPreview(scan);
    } catch (e) {
      setPhase({ kind: 'start' });
      setError(
        e instanceof ImportTooLargeError
          ? 'That file is too big to read. In the app’s export, choose only your saved items and try again.'
          : 'Forward couldn’t read that file. If it’s a ZIP, make sure it finished downloading.',
      );
    }
  };

  // A file shared to Forward (WhatsApp "Export chat"…) is read straight away.
  const sharedRead = useRef(false);
  useEffect(() => {
    if (!shared || sharedRead.current) return;
    sharedRead.current = true;
    setPhase({ kind: 'reading', name: shared.name });
    scanImportFile(shared.uri, shared.name)
      .then(showPreview)
      .catch(() => {
        setPhase({ kind: 'start' });
        setError('Forward couldn’t read that file.');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared]);

  const findPasted = () => {
    setPasting(false);
    showPreview(scanPastedText(pasted));
    setPasted('');
  };

  const start = async () => {
    if (phase.kind !== 'preview') return;
    const groups = phase.scan.groups.filter(g => phase.on.has(g.id));
    const total = groups.reduce((n, g) => n + g.records.length, 0);
    const passwords = groups.some(g => g.app === 'passwords');
    setPhase({ kind: 'saving', done: 0, total });
    try {
      const result = await runImport(groups, { keepCollections, autoFile }, (done, t) => setPhase({ kind: 'saving', done, total: t }));
      setPhase({ kind: 'done', result, passwords });
    } catch {
      setPhase({ kind: 'start' });
      setError('The import stopped part-way. What was saved is kept; import the same file again to add the rest.');
    }
  };

  const toggle = (id: string) => {
    if (phase.kind !== 'preview') return;
    const on = new Set(phase.on);
    if (on.has(id)) on.delete(id);
    else on.add(id);
    setPhase({ ...phase, on });
  };

  const busy = phase.kind === 'reading' || phase.kind === 'saving';

  return (
    <Screen>
      <Header
        onBack={busy ? undefined : () => (phase.kind === 'preview' ? setPhase({ kind: 'start' }) : nav.goBack())}
        title={phase.kind === 'preview' ? 'Ready to bring in' : phase.kind === 'done' ? 'All done' : 'Import from other apps'}
        subtitle={
          phase.kind === 'start'
            ? 'Bring in your saved reels, videos, places, notes and passwords. Everything is read on this phone.'
            : undefined
        }
      />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        {phase.kind === 'start' ? (
          <>
            {error ? <Banner tone="warning" icon="alert-circle-outline" title="Nothing imported" body={error} onClose={() => setError(null)} /> : null}
            <View style={[styles.hero, { backgroundColor: c.accentSoft }]}>
              <Txt variant="h3">1. Download your data from the app</Txt>
              <Txt variant="small" color={c.textSecondary} style={{ marginTop: 2 }}>
                Pick an app below for the exact steps.
              </Txt>
              <Txt variant="h3" style={{ marginTop: space.md }}>
                2. Choose the file here
              </Txt>
              <Txt variant="small" color={c.textSecondary} style={{ marginTop: 2 }}>
                ZIP, JSON, CSV, HTML, TXT or Markdown. You see everything before it’s saved.
              </Txt>
              <View style={styles.heroButtons}>
                <Button title="Choose file" icon="folder-open-outline" onPress={() => void choose()} style={{ flex: 1 }} />
                <Button title="Paste links" icon="clipboard-outline" variant="secondary" onPress={() => setPasting(true)} style={{ flex: 1 }} />
              </View>
            </View>

            <Section title="Steps for each app">
              {guides.map((g, i) => (
                <ListRow
                  key={g.app + g.name}
                  title={g.name}
                  subtitle={g.gets}
                  icon={g.icon as IconName}
                  iconColor={g.color}
                  chevron
                  last={i === guides.length - 1}
                  onPress={() => setGuide(g)}
                />
              ))}
            </Section>
            <Txt variant="small" color={c.textMuted} style={{ marginTop: space.sm }}>
              Forward never signs in to these apps and has no server: the file you choose is read on this phone and its temporary copy is
              deleted right after. Links you bring in get their titles and pictures from the sites themselves, a few at a time.
            </Txt>
          </>
        ) : null}

        {phase.kind === 'reading' ? (
          <View style={styles.center}>
            <ActivityIndicator color={c.accent} />
            <Txt variant="bodyStrong" style={{ marginTop: space.md }}>
              Reading {phase.name}…
            </Txt>
            <Txt variant="small" color={c.textSecondary} style={{ marginTop: 4, textAlign: 'center' }}>
              Big ZIPs take a moment. Only the files with your saves are opened.
            </Txt>
          </View>
        ) : null}

        {phase.kind === 'preview' ? (
          <Preview
            groups={phase.scan.groups}
            on={phase.on}
            toggle={toggle}
            keepCollections={keepCollections}
            setKeepCollections={setKeepCollections}
            onStart={() => void start()}
          />
        ) : null}

        {phase.kind === 'saving' ? (
          <View style={styles.center}>
            <Txt variant="title">
              {phase.done.toLocaleString('en-IN')} / {phase.total.toLocaleString('en-IN')}
            </Txt>
            <View style={[styles.bar, { backgroundColor: c.surfaceAlt }]}>
              <View style={[styles.barFill, { backgroundColor: c.accent, width: `${phase.total ? (100 * phase.done) / phase.total : 0}%` }]} />
            </View>
            <Txt variant="small" color={c.textSecondary} style={{ marginTop: space.sm }}>
              Saving and sorting into folders. Keep Forward open.
            </Txt>
          </View>
        ) : null}

        {phase.kind === 'done' ? (
          <View>
            <View style={[styles.hero, { backgroundColor: c.successSoft, alignItems: 'center' }]}>
              <Ionicons name="checkmark-circle" size={44} color={c.success} />
              <Txt variant="title" style={{ marginTop: space.sm }}>
                {phase.result.saved.toLocaleString('en-IN')} saved
              </Txt>
              <Txt variant="caption" color={c.textSecondary} style={{ textAlign: 'center', marginTop: 4 }}>
                {[
                  phase.result.duplicates ? `${phase.result.duplicates.toLocaleString('en-IN')} were already in Forward` : '',
                  phase.result.failed ? `${phase.result.failed} couldn’t be saved` : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Everything came across.'}
              </Txt>
              {phase.result.linkIds.length ? (
                <Txt variant="small" color={c.textSecondary} style={{ textAlign: 'center', marginTop: space.sm }}>
                  Titles and pictures for {phase.result.linkIds.length.toLocaleString('en-IN')} links are being filled in, about one a
                  second, while Forward is open.
                </Txt>
              ) : null}
            </View>
            {phase.passwords ? (
              <View style={{ marginTop: space.lg }}>
                <Banner
                  tone="danger"
                  icon="trash-outline"
                  title="Now delete the passwords file"
                  body="The CSV you exported holds every password in plain text. Delete it from Downloads / Files (and Recently deleted). Forward already removed its own copy."
                />
              </View>
            ) : null}
            <Button title="Done" onPress={() => nav.goBack()} style={{ marginTop: space.xl }} />
            <Button title="Import another file" variant="ghost" onPress={() => setPhase({ kind: 'start' })} style={{ marginTop: space.sm }} />
          </View>
        ) : null}
      </ScrollView>

      <Sheet visible={!!guide} onClose={() => setGuide(null)} title={guide?.name} subtitle={guide?.gets}>
        {guide ? (
          <View style={{ paddingHorizontal: space.lg }}>
            {guide.steps.map((step, i) => (
              <View key={i} style={styles.step}>
                <View style={[styles.stepNo, { backgroundColor: c.accentSoft }]}>
                  <Txt variant="caption" color={c.accent} style={{ fontWeight: '700' }}>
                    {i + 1}
                  </Txt>
                </View>
                <Txt variant="body" style={{ flex: 1 }}>
                  {step}
                </Txt>
              </View>
            ))}
            {guide.note ? (
              <Card style={{ marginTop: space.sm, backgroundColor: guide.passwords ? c.dangerSoft : c.surfaceAlt, borderColor: 'transparent' }}>
                <Txt variant="small" color={guide.passwords ? c.danger : c.textSecondary}>
                  {guide.note}
                </Txt>
              </Card>
            ) : null}
            {guide.link ? (
              <Button
                title={guide.link.label}
                icon="open-outline"
                variant="secondary"
                onPress={() => void Linking.openURL(guide.link!.url).catch(() => undefined)}
                style={{ marginTop: space.lg }}
              />
            ) : null}
            <Button
              title="I have the file, choose it"
              icon="folder-open-outline"
              onPress={() => {
                setGuide(null);
                void choose();
              }}
              style={{ marginTop: space.sm, marginBottom: space.lg }}
            />
          </View>
        ) : null}
      </Sheet>

      <Sheet visible={pasting} onClose={() => setPasting(false)} title="Paste links" subtitle="Any text: every link in it is picked out">
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>
          <TextField
            value={pasted}
            onChangeText={setPasted}
            multiline
            placeholder="https://x.com/…  https://youtu.be/…"
            autoCapitalize="none"
            autoCorrect={false}
            inputStyle={{ minHeight: 140, textAlignVertical: 'top' }}
          />
          <Button title="Find links" icon="search" onPress={findPasted} disabled={!/https?:\/\//.test(pasted)} />
        </View>
      </Sheet>
    </Screen>
  );
}

function Preview({
  groups,
  on,
  toggle,
  keepCollections,
  setKeepCollections,
  onStart,
}: {
  groups: ImportGroup[];
  on: Set<string>;
  toggle: (id: string) => void;
  keepCollections: boolean;
  setKeepCollections: (v: boolean) => void;
  onStart: () => void;
}) {
  const { c } = useTheme();
  const chosen = groups.filter(g => on.has(g.id));
  const total = chosen.reduce((n, g) => n + g.records.length, 0);
  const collections = new Set(chosen.flatMap(g => g.records.map(r => r.collection).filter(Boolean)));
  const hasPasswords = chosen.some(g => g.app === 'passwords');
  return (
    <View>
      {groups.map(g => {
        const sample = g.records
          .slice(0, 3)
          .map(r => r.title || r.author && `@${r.author}` || r.url?.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40))
          .filter(Boolean)
          .join(' · ');
        const selected = on.has(g.id);
        return (
          <Pressable
            key={g.id}
            onPress={() => toggle(g.id)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            style={[styles.group, { backgroundColor: c.surface, borderColor: selected ? c.accent : c.border }]}
          >
            <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={24} color={selected ? c.accent : c.textMuted} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">{g.label}</Txt>
              <Txt variant="caption" color={c.accent}>
                {describeGroup(g)}
              </Txt>
              {sample && g.app !== 'passwords' ? (
                <Txt variant="small" color={c.textSecondary} numberOfLines={1}>
                  {sample}
                </Txt>
              ) : null}
            </View>
          </Pressable>
        );
      })}

      {collections.size ? (
        <Section footer={`Folders: ${[...collections].slice(0, 6).join(', ')}${collections.size > 6 ? '…' : ''}`}>
          <ListRow
            title="Keep collections as folders"
            subtitle="Playlists, bookmark folders and lists become folders. The rest is sorted by place and topic."
            icon="folder-outline"
            switchValue={keepCollections}
            onSwitch={setKeepCollections}
            last
          />
        </Section>
      ) : null}

      {hasPasswords ? (
        <Banner
          tone="success"
          icon="lock-closed-outline"
          title="Passwords go to your Wallet"
          body="They're encrypted like everything else and stay hidden until you confirm it's you."
        />
      ) : null}

      <Button
        title={total ? `Bring in ${total.toLocaleString('en-IN')}` : 'Tick something to bring in'}
        icon="download-outline"
        onPress={onStart}
        disabled={!total}
        style={{ marginTop: space.lg }}
      />
      <Txt variant="small" color={c.textMuted} style={{ marginTop: space.sm, textAlign: 'center' }}>
        Things already in Forward are skipped, so importing the same file twice is safe.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.xl, padding: space.lg, marginBottom: space.lg },
  heroButtons: { flexDirection: 'row', gap: space.sm, marginTop: space.lg },
  center: { alignItems: 'center', paddingVertical: 64, paddingHorizontal: space.lg },
  bar: { height: 8, borderRadius: 4, alignSelf: 'stretch', marginTop: space.lg, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  step: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', marginBottom: space.md },
  stepNo: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  group: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    marginBottom: space.sm,
  },
});
