import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { useWalletItems } from '../store/selectors';
import { HealthReport, passwordHealth } from '../wallet/health';
import { displayHost } from '../ingest/urls';
import { useReveal } from '../ui/useReveal';
import { ProtectFromCapture } from '../ui/ProtectFromCapture';
import { radius, space, useTheme } from '../theme';
import { Button, EmptyState, Header, ListRow, Screen, Section, Txt } from '../ui/primitives';
import { Item } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/**
 * Weak, reused and old passwords. Passwords are decrypted only to be checked,
 * on this phone; the screen keeps nothing but item ids and the findings.
 */
export default function PasswordHealthScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const getSecret = useVault(s => s.getSecret);
  const items = useWalletItems();
  const logins = useMemo(() => items.filter(i => i.type === 'login'), [items]);
  const { ensure } = useReveal('Check your passwords');
  const [report, setReport] = useState<HealthReport | null>(null);
  const [state, setState] = useState<'idle' | 'checking' | 'denied'>('idle');

  const check = useCallback(async () => {
    if (!(await ensure())) {
      setState('denied');
      return;
    }
    setState('checking');
    const entries = [];
    for (const l of logins) {
      const s = await getSecret(l.id);
      entries.push({
        id: l.id,
        password: s?.login?.password ?? '',
        changedAt: l.meta.login?.passwordChangedAt ?? l.createdAt,
        hasTotp: !!l.meta.login?.hasTotp,
      });
    }
    setReport(passwordHealth(entries, Date.now()));
    entries.length = 0;
    setState('idle');
  }, [ensure, getSecret, logins]);

  useEffect(() => {
    void check();
    // Re-check only when the list of logins changes, not on every store update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logins.length]);

  const byId = useMemo(() => new Map(logins.map(l => [l.id, l])), [logins]);
  const row = (id: string, subtitle: string, last: boolean) => {
    const l = byId.get(id);
    if (!l) return null;
    return (
      <ListRow
        key={id + subtitle}
        title={l.title}
        subtitle={subtitle}
        icon="key-outline"
        iconColor="#2EBD85"
        chevron
        last={last}
        onPress={() => nav.navigate('Item', { itemId: id })}
      />
    );
  };
  const who = (l: Item | undefined) => (l ? l.meta.login?.username || displayHost(l.meta.login?.website) || '' : '');

  const tone = !report ? c.textMuted : report.score >= 80 ? c.success : report.score >= 50 ? c.warning : c.danger;
  const verdict = !report ? '' : report.score >= 80 ? 'Looking good' : report.score >= 50 ? 'Some work to do' : 'Needs attention';

  return (
    <Screen>
      <ProtectFromCapture id="password-health" />
      <Header onBack={() => nav.goBack()} title="Password health" subtitle="Checked on this phone. Nothing is sent anywhere." />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 64 }}>
        {!logins.length ? (
          <EmptyState emoji="🔑" title="No passwords yet" body="Add or import your passwords and Forward will point out weak and reused ones." />
        ) : state === 'denied' ? (
          <EmptyState emoji="🔒" title="Confirm it’s you" body="Passwords are checked only after you unlock them." action={{ label: 'Try again', onPress: () => void check() }} />
        ) : !report || state === 'checking' ? (
          <View style={{ paddingVertical: 64, alignItems: 'center' }}>
            <ActivityIndicator color={c.accent} />
          </View>
        ) : (
          <>
            <View style={[styles.hero, { backgroundColor: c.surface, borderColor: c.border }]}>
              <View style={[styles.ring, { borderColor: tone }]}>
                <Txt variant="title" color={tone}>
                  {report.score}
                </Txt>
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="h3">{verdict}</Txt>
                <Txt variant="small" color={c.textSecondary}>
                  {report.total} passwords · {report.withTotp} with two-factor codes
                </Txt>
              </View>
            </View>
            <View style={styles.stats}>
              <Stat label="Weak" n={report.weak.length} color={c.danger} />
              <Stat label="Reused" n={report.reused.flat().length} color={c.warning} />
              <Stat label="Over a year old" n={report.old.length} color={c.textSecondary} />
            </View>

            {report.weak.length ? (
              <Section title="Weak" footer="Short or common passwords are guessed in seconds. Open each one, tap the dice to make a strong one, then change it on the website.">
                {report.weak.map((id, i) => row(id, who(byId.get(id)), i === report.weak.length - 1))}
              </Section>
            ) : null}
            {report.reused.map((group, gi) => (
              <Section
                key={gi}
                title={gi === 0 ? 'Used in more than one place' : undefined}
                footer={gi === report.reused.length - 1 ? 'If one of these sites leaks, the others can be opened too. Give each its own password.' : undefined}
              >
                {group.map((id, i) => row(id, `Same password as ${group.length - 1} other${group.length > 2 ? 's' : ''}`, i === group.length - 1))}
              </Section>
            ))}
            {report.old.length ? (
              <Section title="Not changed for over a year" footer="Worth changing for banking and email.">
                {report.old.map((id, i) => row(id, who(byId.get(id)), i === report.old.length - 1))}
              </Section>
            ) : null}
            {!report.weak.length && !report.reused.length && !report.old.length ? (
              <EmptyState emoji="✅" title="No problems found" body="Every password is strong and used only once." />
            ) : null}
            <Button title="Check again" variant="ghost" icon="refresh" onPress={() => void check()} style={{ marginTop: space.md }} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function Stat({ label, n, color }: { label: string; n: number; color: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Txt variant="title" color={n ? color : c.textMuted}>
        {n}
      </Txt>
      <Txt variant="small" color={c.textSecondary} style={{ textAlign: 'center' }}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.lg, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  ring: { width: 72, height: 72, borderRadius: 36, borderWidth: 5, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', gap: space.sm, marginTop: space.md, marginBottom: space.lg },
  stat: { flex: 1, alignItems: 'center', paddingVertical: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
