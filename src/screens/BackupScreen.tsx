import React, { useEffect, useState } from 'react';
import { Alert, Platform, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { shareFile } from '../actions/shareFile';
import { useNavigation } from '@react-navigation/native';
import { deleteExportedBackup, useVault } from '../store/vault';
import { hasSession } from '../store/session';
import { deleteImportedCopy } from '../ingest/media';
import { withAutoLockSuspended } from '../security/autoLock';
import { BackupFormatError, MIN_BACKUP_PASSWORD, WrongBackupPasswordError } from '../db/backup';
import { checkBackupFile } from '../db/backupFile';
import { passwordStrength } from '../wallet/passwords';
import { space, useTheme } from '../theme';
import { Button, Card, Header, KeyboardRoom, Screen, Scroll, TextField, Txt } from '../ui/primitives';
import { toast } from '../ui/Toast';
import { useReveal } from '../ui/useReveal';

export default function BackupScreen() {
  const { c } = useTheme();
  const nav = useNavigation();
  const exportBackup = useVault(s => s.exportBackup);
  const importBackup = useVault(s => s.importBackup);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [exporting, setExporting] = useState(false);

  const [file, setFile] = useState<{ uri: string; name: string } | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoring, setRestoring] = useState(false);
  // Our copy of the picked file goes when it is no longer needed: restored, another one chosen, or this page left.
  const picked = file?.uri;
  useEffect(() => () => deleteImportedCopy(picked), [picked]);

  // A backup holds every card number and password, so making one asks like showing one does.
  const { ensure, prompt } = useReveal('Back up your vault', 'Needed to make a backup: it holds your card numbers and passwords.');

  const strength = passwordStrength(password);
  const exportError =
    password && password.length < MIN_BACKUP_PASSWORD
      ? `Use at least ${MIN_BACKUP_PASSWORD} characters`
      : confirm && confirm !== password
        ? 'Passwords don’t match'
        : null;

  const doExport = async () => {
    if (exportError || !password || confirm !== password) return;
    if (!(await ensure())) return;
    setExporting(true);
    let uri: string | null = null;
    try {
      uri = await exportBackup(password);
      if (!hasSession()) return; // locked meanwhile: no share sheet over the lock screen
      const target = uri;
      await withAutoLockSuspended(() =>
        shareFile(target, { mimeType: 'application/octet-stream', UTI: 'public.data', title: 'Save your Adukku backup' }),
      );
      setPassword('');
      setConfirm('');
      toast('Backup created');
    } catch (e) {
      Alert.alert('Backup failed', e instanceof Error ? e.message : String(e));
    } finally {
      if (uri) deleteExportedBackup(uri);
      setExporting(false);
    }
  };

  const chooseFile = async () => {
    const result = await withAutoLockSuspended(() =>
      DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false }),
    );
    if (result.canceled || !result.assets?.[0]) return;
    const chosen = { uri: result.assets[0].uri, name: result.assets[0].name };
    try {
      await checkBackupFile(chosen.uri, chosen.name);
    } catch (e) {
      deleteImportedCopy(chosen.uri);
      Alert.alert('Can’t restore this file', e instanceof Error ? e.message : String(e));
      return;
    }
    setFile(chosen);
  };

  const doRestore = async () => {
    if (!file || !restorePassword) return;
    setRestoring(true);
    try {
      const r = await importBackup(file.uri, restorePassword);
      setFile(null);
      setRestorePassword('');
      Alert.alert(
        'Backup restored',
        r.items || r.folders || r.bills
          ? `Added ${r.items} ${r.items === 1 ? 'item' : 'items'}, ${r.folders} ${r.folders === 1 ? 'folder' : 'folders'} and ${r.bills} ${r.bills === 1 ? 'bill' : 'bills'}. Things you already had were kept.`
          : 'Everything in this backup was already in your vault.',
      );
    } catch (e) {
      if (e instanceof BackupFormatError) {
        Alert.alert('Can’t restore this file', e.message);
        setFile(null);
      } else if (e instanceof WrongBackupPasswordError) {
        Alert.alert('Can’t open backup', e.message);
      } else {
        Alert.alert('Restore failed', e instanceof Error ? e.message : String(e));
        setFile(null);
      }
    } finally {
      setRestoring(false);
    }
  };

  return (
    <Screen>
      <KeyboardRoom>
        <Header onBack={() => nav.goBack()} title="Backup" subtitle={`Your vault never leaves this ${Platform.OS === 'web' ? 'device' : 'phone'} unless you export it.`} />
        <Scroll>
          <Card style={{ marginBottom: space.xl }}>
            <Txt variant="h3">Create an encrypted backup</Txt>
            <Txt variant="caption" color={c.textSecondary} style={{ marginTop: space.xs, marginBottom: space.lg, lineHeight: 19 }}>
              One file with everything — folders, links, memes, files, cards, passwords and bills — locked with a password you
              choose. Save it to Files, Google Drive, or send it to your laptop. Without the password it’s unreadable, and
              it can’t be recovered if you forget it.
            </Txt>
            <TextField
              label="Backup password"
              secure
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              autoCorrect={false}
              hint={password ? `Strength: ${strength.label}` : 'At least 8 characters. Different from your passcode is best.'}
            />
            <TextField
              label="Confirm password"
              secure
              value={confirm}
              onChangeText={setConfirm}
              autoCapitalize="none"
              autoCorrect={false}
              error={exportError}
            />
            <Button
              title="Create backup"
              icon="download-outline"
              onPress={() => void doExport()}
              loading={exporting}
              disabled={!password || confirm !== password || !!exportError}
            />
          </Card>

          <Card>
            <Txt variant="h3">Restore a backup</Txt>
            <Txt variant="caption" color={c.textSecondary} style={{ marginTop: space.xs, marginBottom: space.lg, lineHeight: 19 }}>
              Adds everything from an Adukku backup to this vault. Nothing you already have is removed, and restoring the same
              backup twice doesn’t create duplicates.
            </Txt>
            {file ? (
              <View>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ marginBottom: space.md }}>
                  {file.name}
                </Txt>
                <TextField
                  label="Backup password"
                  secure
                  value={restorePassword}
                  onChangeText={setRestorePassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoFocus
                />
                <Button title="Restore" icon="refresh" onPress={() => void doRestore()} loading={restoring} disabled={!restorePassword} />
                <Button title="Choose a different file" variant="ghost" onPress={() => void chooseFile()} style={{ marginTop: space.sm }} />
              </View>
            ) : (
              <Button title="Choose backup file" variant="secondary" icon="folder-open-outline" onPress={() => void chooseFile()} />
            )}
          </Card>
        </Scroll>
      </KeyboardRoom>
      {prompt}
    </Screen>
  );
}
