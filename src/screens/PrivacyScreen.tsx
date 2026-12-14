import React from 'react';
import { Alert, Linking, Platform, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useNavigation } from '@react-navigation/native';
import { space, useTheme } from '../theme';
import { Button, Card, Header, IconName, Screen, Scroll, Txt } from '../ui/primitives';

/** Set `expo.extra.privacyPolicyUrl` in app.json once the policy is hosted (see PRIVACY.md). */
const POLICY_URL = Constants.expoConfig?.extra?.privacyPolicyUrl as string | undefined;

const WEB_SECTIONS: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'phone-portrait-outline',
    title: 'Everything stays on this device',
    body: 'Adukku on the web has no servers and no accounts. Your vault is stored in this browser on this device only. Nothing you save is uploaded, synced or seen by anyone else — including the people who make Adukku.',
  },
  {
    icon: 'lock-closed-outline',
    title: 'Encrypted at rest',
    body: 'Your vault is encrypted with AES-256 before the browser stores it. The key is random and is itself locked by your passcode, stretched with PBKDF2 (600,000 rounds) and mixed with a device key the browser keeps but never hands out. A long password is safer than a 6-digit PIN here.',
  },
  {
    icon: 'cloud-download-outline',
    title: 'Keep a backup',
    body: 'Clearing this site’s data, or the browser’s storage, deletes the vault. Add Adukku to your Home Screen so the browser keeps it, and save a backup file now and then (Settings › Back up).',
  },
];

const SECTIONS: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'phone-portrait-outline',
    title: 'Everything stays on this phone',
    body: 'Adukku has no servers and no accounts. Nothing you save is uploaded, synced or seen by anyone else — including the people who make Adukku.',
  },
  {
    icon: 'lock-closed-outline',
    title: 'Encrypted at rest',
    body: 'Your vault is an AES-256 encrypted database (SQLCipher). The key is random and is itself locked by your passcode plus a secret that never leaves this phone’s secure hardware (Keychain on iPhone, Keystore on Android).',
  },
  {
    icon: 'finger-print',
    title: 'Fingerprint & face unlock',
    body: 'Quick unlock keeps a copy of the key behind your phone’s biometrics. If the fingerprints or faces on your phone change, that copy is discarded automatically and your passcode is needed.',
  },
  {
    icon: 'eye-off-outline',
    title: 'Secrets stay hidden',
    body: 'Card numbers, CVVs, PINs, passwords and two-factor keys are only loaded when you open them and confirm it’s you. Screens with secrets block screenshots. A copied secret is marked sensitive on Android (hidden in the “copied” preview), stays on this iPhone (no copying to your Mac or iPad), and is wiped from the clipboard after the time you choose.',
  },
  {
    icon: 'download-outline',
    title: 'Importing from other apps',
    body: 'Adukku never signs in to Instagram, Google or any other app. You download your own data from them and choose the file; it is read on this phone and Adukku deletes its temporary copy straight away. A passwords file holds everything in plain text, so delete it yourself once it’s imported.',
  },
  {
    icon: 'globe-outline',
    title: 'What goes online',
    body: 'Only link previews: when you forward or import a link, Adukku asks that site, its image server or its public preview service (YouTube, X) for the title and thumbnail so it can sort it. Some apps, like Instagram, hide post details from anyone not logged in; a short note does the job instead. You can turn previews off in Settings; sorting then works from the text you share.',
  },
  {
    icon: 'sparkles-outline',
    title: 'AI, only when you choose',
    body: 'Adukku never sends anything to an AI service. “Ask an AI” and AI memory files make text you see first and then share yourself, with any app you pick. Cards, passwords, hidden items and the contents of photos and files are never included. Siri, Shortcuts and Android shortcuts only open Adukku, after the lock screen; nothing is added to your phone’s search index.',
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Permissions',
    body: 'No contacts, location, camera or storage permissions. Photos and files are picked with the system pickers, which only hand over what you choose. Notifications are asked for only when you set a reminder or add a bill. They never show what the item is, and bill reminders only show the bill’s name if you turn that on.',
  },
  {
    icon: 'key-outline',
    title: 'If you forget your passcode',
    body: 'Nobody can reset it — that’s what keeps it private. Use your fingerprint or face unlock to get in and set a new one, or erase and restore from an encrypted backup.',
  },
  {
    icon: 'cloud-download-outline',
    title: 'Backups',
    body: 'Backups are a single file encrypted with a password you choose. Keep it wherever you like; it is useless without that password.',
  },
];

const PHONE_ONLY = ['Everything stays on this phone', 'Encrypted at rest', 'Fingerprint & face unlock', 'Permissions', 'Secrets stay hidden'];
const WEB_SHOWN = [...WEB_SECTIONS, ...SECTIONS.filter(s => !PHONE_ONLY.includes(s.title))];

export default function PrivacyScreen() {
  const { c } = useTheme();
  const nav = useNavigation();
  return (
    <Screen>
      <Header onBack={() => nav.goBack()} title="Privacy & security" subtitle="How Adukku keeps your things yours." />
      <Scroll>
        {(Platform.OS === 'web' ? WEB_SHOWN : SECTIONS).map(s => (
          <Card key={s.title} style={{ marginBottom: space.md }}>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <Ionicons name={s.icon} size={22} color={c.accent} />
              <View style={{ flex: 1 }}>
                <Txt variant="h3">{s.title}</Txt>
                <Txt variant="caption" color={c.textSecondary} style={{ marginTop: space.xs, lineHeight: 19 }}>
                  {s.body}
                </Txt>
              </View>
            </View>
          </Card>
        ))}
        {POLICY_URL ? (
          <Button
            title="Read the full privacy policy"
            variant="secondary"
            icon="document-text-outline"
            onPress={() => Linking.openURL(POLICY_URL).catch(() => Alert.alert('Can’t open link', POLICY_URL))}
          />
        ) : null}
      </Scroll>
    </Screen>
  );
}
