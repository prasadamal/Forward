import React, { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { usePrefs } from '../store/prefs';
import { getSession, hasSession } from '../store/session';
import { biometricLabel, BiometricSupport, capitalize, getBiometricSupport } from '../security/biometrics';
import { applyScreenCapturePolicy } from '../security/privacy';
import { formatBytes } from '../utils/encoding';
import { ThemePreference } from '../types';
import { alpha, space, useTheme } from '../theme';
import { Header, ListRow, Screen, Scroll, Section, Txt } from '../ui/primitives';
import { ChoiceSheet } from '../ui/ChoiceSheet';
import { toast } from '../ui/Toast';
import { useReveal } from '../ui/useReveal';
import { sortItems, useFolderTree } from '../store/selectors';
import { shareMemoryFile } from '../memory/shareOut';
import { describeStatus, getOnDeviceStatus, OnDeviceStatus } from '../memory/onDeviceAI';
import { installHint, isInstalledWebApp } from '../platform/webInfo';

const WEB = Platform.OS === 'web';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const AUTO_LOCK = [
  { value: 0, label: 'Immediately' },
  { value: 30, label: 'After 30 seconds' },
  { value: 60, label: 'After 1 minute' },
  { value: 300, label: 'After 5 minutes' },
  { value: 900, label: 'After 15 minutes' },
];
const CLIPBOARD = [
  { value: 30, label: 'After 30 seconds' },
  { value: 45, label: 'After 45 seconds' },
  { value: 90, label: 'After 90 seconds' },
  { value: 0, label: 'Never' },
];
const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Match phone' },
];

export default function SettingsScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const settings = useVault(s => s.settings);
  const keyringState = useVault(s => s.keyringState);
  const items = useVault(s => s.items);
  const folders = useVault(s => s.folders);
  const updateSettings = useVault(s => s.updateSettings);
  const { ensure, prompt } = useReveal('Show secrets without asking', 'Needed to turn this off.');
  const setBiometrics = useVault(s => s.setBiometrics);
  const lock = useVault(s => s.lock);
  const eraseVault = useVault(s => s.eraseVault);
  const emptyTrash = useVault(s => s.emptyTrash);
  const theme = usePrefs(s => s.theme);
  const setTheme = usePrefs(s => s.setTheme);
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [sheet, setSheet] = useState<'lock' | 'clipboard' | 'theme' | null>(null);
  const [bytes, setBytes] = useState<number | null>(null);
  const [aiStatus, setAiStatus] = useState<OnDeviceStatus | null>(null);
  const [exporting, setExporting] = useState(false);
  const tree = useFolderTree();

  useEffect(() => {
    getOnDeviceStatus().then(setAiStatus);
  }, []);

  const exportMemory = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const pack = await shareMemoryFile(sortItems(items), { tree });
      if (!pack) Alert.alert('Nothing to export yet', 'Save some links, notes or places first. Cards, passwords and hidden items are never exported.');
    } catch (e) {
      Alert.alert('Could not create the file', e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    getBiometricSupport().then(setSupport);
    if (!hasSession()) return;
    getSession()
      .repo.stats()
      .then(s => setBytes(s.bytes))
      .catch(() => undefined);
  }, [items.length]);

  const bioName = biometricLabel(support?.kind ?? 'none');
  const trashed = items.filter(i => i.trashedAt).length;

  const toggleBio = async (on: boolean) => {
    const ok = await setBiometrics(on).catch(() => false);
    if (ok) toast(on ? `${capitalize(bioName)} is on` : `${capitalize(bioName)} is off`);
    else if (on) Alert.alert(`Couldn’t turn on ${bioName}`, `Check that ${bioName} is set up in your phone’s settings.`);
    else Alert.alert(`Couldn’t turn off ${bioName}`, 'Please try again.');
  };

  const setRevealNeedsAuth = async (on: boolean) => {
    // Turning it off opens every secret, so that asks once more.
    if (on || (await ensure())) await updateSettings({ revealNeedsAuth: on });
  };

  const erase = () =>
    Alert.alert('Erase everything?', 'All items, folders, cards and passwords on this phone will be permanently deleted. Make a backup first if you might need them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Erase',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Are you sure?', 'This can’t be undone.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Erase vault', style: 'destructive', onPress: () => void eraseVault() },
          ]),
      },
    ]);

  return (
    <Screen>
      <Scroll contentStyle={{ paddingHorizontal: 0 }}>
        <Header title="Settings" large />
        <View style={{ paddingHorizontal: space.lg }}>
          <Pressable
            onPress={() => nav.navigate('Import')}
            accessibilityRole="button"
            accessibilityLabel="Bring in what you’ve saved: Instagram, YouTube, Maps, Keep, bookmarks and passwords"
            style={({ pressed }) => [
              styles.importCard,
              { backgroundColor: c.accentSoft, borderColor: alpha(c.accentFill, 0.22), opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <View style={[styles.importIcon, { backgroundColor: c.surface }]}>
              <Ionicons name="download-outline" size={20} color={c.accentFill} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="bodyStrong" style={{ fontSize: 16 }}>
                Bring in what you’ve saved
              </Txt>
              <Txt variant="caption" color={c.textSecondary} style={{ fontWeight: '400', lineHeight: 18 }}>
                Instagram, YouTube, Maps, Keep, bookmarks and passwords
              </Txt>
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.accent} />
          </Pressable>

          <Section title="Security">
            {support?.available ? (
              <ListRow
                title={`Unlock with ${bioName}`}
                icon={support.kind === 'face' ? 'happy-outline' : 'finger-print'}
                switchValue={!!keyringState?.biometrics}
                onSwitch={v => void toggleBio(v)}
              />
            ) : null}
            <ListRow
              title="Auto-lock"
              icon="timer-outline"
              value={AUTO_LOCK.find(o => o.value === settings.autoLockSeconds)?.label ?? `${settings.autoLockSeconds}s`}
              chevron
              onPress={() => setSheet('lock')}
            />
            <ListRow
              title="Ask before showing secrets"
              subtitle="Card numbers, CVVs and passwords"
              icon="eye-off-outline"
              switchValue={settings.revealNeedsAuth}
              onSwitch={v => void setRevealNeedsAuth(v)}
            />
            {WEB ? null : (
            <ListRow
              title="Block screenshots"
              subtitle="Also hides Adukku in the app switcher"
              icon="phone-portrait-outline"
              switchValue={settings.blockScreenshots}
              onSwitch={async v => {
                await updateSettings({ blockScreenshots: v });
                await applyScreenCapturePolicy(v);
              }}
            />
            )}
            <ListRow
              title="Clear clipboard after"
              icon="clipboard-outline"
              value={CLIPBOARD.find(o => o.value === settings.clipboardClearSeconds)?.label ?? `${settings.clipboardClearSeconds}s`}
              chevron
              onPress={() => setSheet('clipboard')}
            />
            <ListRow title="Change passcode" icon="keypad-outline" chevron onPress={() => nav.navigate('ChangePasscode')} />
            <ListRow title="Lock now" icon="lock-closed-outline" last onPress={() => void lock()} />
          </Section>

          <Section
            title="Sorting"
            footer="Link details come straight from the site you shared (for example YouTube’s own oEmbed service). Adukku has no servers and never sees your data. Turn previews off to keep everything offline."
          >
            <ListRow
              title="Sort automatically"
              subtitle="Places & topics, e.g. Bangalore › Food"
              icon="sparkles-outline"
              switchValue={settings.autoFile}
              onSwitch={v => void updateSettings({ autoFile: v })}
            />
            <ListRow
              title="Link previews"
              subtitle="Fetch titles & thumbnails to sort links better"
              icon="globe-outline"
              switchValue={settings.linkPreviews}
              onSwitch={v => void updateSettings({ linkPreviews: v })}
              last
            />
          </Section>

          {WEB ? null : (
          <Section
            title="Bills"
            footer="Bill reminders come a few days before and on the due day, at 9 am. Your lock screen isn’t private, so by default they only say “A payment is due tomorrow”."
          >
            <ListRow
              title="Show names in bill reminders"
              subtitle="e.g. “Netflix · ₹649 is due tomorrow”"
              icon="notifications-outline"
              switchValue={settings.billDetailsInNotifications}
              onSwitch={v => void updateSettings({ billDetailsInNotifications: v })}
              last
            />
          </Section>
          )}

          <Section
            title="AI memory"
            footer="Adukku never sends anything to an AI service. A memory file is a Markdown file you can upload to a Claude or ChatGPT project. Cards, passwords, hidden items and the contents of photos and files are always left out."
          >
            <ListRow
              title="Export as AI memory file"
              subtitle="Everything you saved, as one .md file"
              icon="document-text-outline"
              value={exporting ? '…' : undefined}
              chevron
              last={WEB}
              onPress={() => void exportMemory()}
            />
            {WEB ? null : (
            <ListRow
              title="Smart answers on this phone"
              subtitle={describeStatus(aiStatus)}
              icon="sparkles-outline"
              switchValue={settings.smartAnswers && aiStatus === 'available'}
              onSwitch={v => {
                if (aiStatus !== 'available') {
                  toast('This phone doesn’t have a built-in AI model Adukku can use yet');
                  return;
                }
                void updateSettings({ smartAnswers: v });
              }}
              last
            />
            )}
          </Section>

          {WEB ? (
            <Section
              title="On this device"
              footer="Your vault lives in this browser, on this device only. Clearing this site’s data or the browser’s storage deletes it, so keep a backup file."
            >
              {isInstalledWebApp() ? (
                <ListRow title="Installed on your Home Screen" icon="checkmark-circle-outline" last />
              ) : (
                <ListRow title="Add to Home Screen" subtitle={installHint()} icon="phone-portrait-outline" last />
              )}
            </Section>
          ) : null}

          <Section
            title="Back up"
            footer={
              WEB
                ? 'A backup is one encrypted file. Save it to Files or Drive, and restore it in Adukku on the web.'
                : 'Imports are read on this phone. Backups are a single encrypted file you keep wherever you like; use one to move to a new phone.'
            }
          >
            <ListRow title="Back up or restore" icon="cloud-download-outline" chevron last onPress={() => nav.navigate('Backup')} />
          </Section>

          <Section title="Appearance">
            <ListRow
              title="Theme"
              icon="contrast-outline"
              value={THEMES.find(t => t.value === theme)?.label}
              chevron
              last
              onPress={() => setSheet('theme')}
            />
          </Section>

          <Section title="Your vault">
            <ListRow title="Items" icon="albums-outline" value={String(items.filter(i => !i.trashedAt).length)} />
            <ListRow title="Folders" icon="folder-outline" value={String(folders.length)} />
            <ListRow title="Stored files" icon="server-outline" value={bytes === null ? '…' : formatBytes(bytes)} />
            <ListRow
              title="Empty Trash"
              icon="trash-outline"
              value={String(trashed)}
              last
              onPress={() =>
                trashed
                  ? Alert.alert('Empty Trash?', `${trashed} ${trashed === 1 ? 'item' : 'items'} will be deleted permanently.`, [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => void emptyTrash() },
                    ])
                  : toast('Trash is already empty')
              }
            />
          </Section>

          <Section title="About">
            <ListRow title="Privacy & security" icon="shield-checkmark-outline" chevron onPress={() => nav.navigate('Privacy')} />
            <ListRow title="Version" icon="information-circle-outline" value={Constants.expoConfig?.version ?? '—'} last />
          </Section>

          <Section>
            <ListRow title="Erase vault" icon="nuclear-outline" destructive last onPress={erase} />
          </Section>
          <Txt variant="small" color={c.textMuted} style={{ textAlign: 'center' }}>
            No account. No cloud. No tracking. No AI service.
          </Txt>
        </View>
      </Scroll>

      <ChoiceSheet
        visible={sheet === 'lock'}
        title="Auto-lock"
        choices={AUTO_LOCK}
        value={settings.autoLockSeconds}
        onChoose={v => void updateSettings({ autoLockSeconds: v })}
        onClose={() => setSheet(null)}
      />
      <ChoiceSheet
        visible={sheet === 'clipboard'}
        title="Clear clipboard after"
        choices={CLIPBOARD}
        value={settings.clipboardClearSeconds}
        onChoose={v => void updateSettings({ clipboardClearSeconds: v })}
        onClose={() => setSheet(null)}
      />
      <ChoiceSheet
        visible={sheet === 'theme'}
        title="Theme"
        choices={THEMES}
        value={theme}
        onChoose={v => void setTheme(v)}
        onClose={() => setSheet(null)}
      />
      {prompt}
    </Screen>
  );
}

const styles = StyleSheet.create({
  importCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: space.lg,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: space.xl,
  },
  importIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
