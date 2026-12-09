import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatCode, parseTotp, totpCode, totpSecondsLeft } from '../wallet/totp';
import { radius, space, useTheme } from '../theme';
import { Txt } from './primitives';

/** The live six-digit two-factor code, with a countdown. Tap to copy. */
export function TotpCode({ secret, onCopy }: { secret: string; onCopy: (code: string) => void }) {
  const { c } = useTheme();
  const cfg = useMemo(() => parseTotp(secret), [secret]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!cfg) {
    return (
      <Txt variant="small" color={c.danger} style={{ marginBottom: space.md }}>
        The two-factor key saved here isn’t valid. Edit the login to fix it.
      </Txt>
    );
  }
  const code = totpCode(cfg, now);
  const left = totpSecondsLeft(cfg, now);
  const urgent = left <= 5;
  return (
    <Pressable
      onPress={() => onCopy(code)}
      accessibilityRole="button"
      accessibilityLabel={`Two-factor code ${code.split('').join(' ')}, ${left} seconds left. Tap to copy.`}
      style={({ pressed }) => [styles.box, { backgroundColor: c.accentSoft, opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={{ flex: 1 }}>
        <Txt variant="small" color={c.textSecondary}>
          Two-factor code{cfg.issuer ? ` · ${cfg.issuer}` : ''}
        </Txt>
        <Txt style={[styles.code, { color: urgent ? c.danger : c.text }]}>{formatCode(code)}</Txt>
      </View>
      <View style={[styles.timer, { borderColor: urgent ? c.danger : c.accent }]}>
        <Txt variant="caption" color={urgent ? c.danger : c.accent} style={{ fontWeight: '700' }}>
          {left}
        </Txt>
      </View>
      <Ionicons name="copy-outline" size={18} color={c.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg, marginBottom: space.md },
  code: { fontSize: 30, lineHeight: 36, fontWeight: '600', letterSpacing: 2, fontVariant: ['tabular-nums'] },
  timer: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
