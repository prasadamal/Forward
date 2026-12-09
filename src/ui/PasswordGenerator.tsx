import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { DEFAULT_PASSWORD_OPTIONS, generatePassword, PasswordOptions, passwordStrength } from '../wallet/passwords';
import { secureRandomBytes } from '../utils/ids';
import { radius, space, useTheme } from '../theme';
import { Button, Chip, ListRow, Section, Txt } from './primitives';
import { Sheet } from './Sheet';

const LENGTHS = [12, 16, 20, 24, 32];

/** "Make a password": length and character choices, with a fresh password each tap. */
export function PasswordGeneratorSheet({ visible, onClose, onUse }: { visible: boolean; onClose: () => void; onUse: (pw: string) => void }) {
  const { c } = useTheme();
  const [opts, setOpts] = useState<PasswordOptions>(DEFAULT_PASSWORD_OPTIONS);
  const [pw, setPw] = useState('');
  const make = useCallback((o: PasswordOptions) => setPw(generatePassword(o, secureRandomBytes)), []);
  useEffect(() => {
    if (visible) make(opts);
    else setPw('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const update = (patch: Partial<PasswordOptions>) => {
    const next = { ...opts, ...patch };
    setOpts(next);
    make(next);
  };
  const s = passwordStrength(pw);
  return (
    <Sheet visible={visible} onClose={onClose} title="Make a strong password" subtitle="Made on this phone with its secure random generator">
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>
        <View style={[styles.preview, { backgroundColor: c.surfaceAlt }]}>
          <Txt style={[styles.pw, { color: c.text }]} selectable={false}>
            {pw}
          </Txt>
          <Txt variant="small" color={s.score >= 3 ? c.success : c.warning} style={{ marginTop: 4 }}>
            {s.label}
          </Txt>
        </View>
        <Txt variant="label" color={c.textMuted} style={{ marginTop: space.lg, marginBottom: space.sm }}>
          Length
        </Txt>
        <View style={styles.row}>
          {LENGTHS.map(n => (
            <Chip key={n} label={String(n)} selected={opts.length === n} onPress={() => update({ length: n })} />
          ))}
        </View>
        <Section>
          <ListRow title="Numbers" subtitle="2–9" switchValue={opts.digits} onSwitch={v => update({ digits: v })} />
          <ListRow title="Symbols" subtitle="! @ # $ % …" switchValue={opts.symbols} onSwitch={v => update({ symbols: v })} />
          <ListRow title="Capital letters" switchValue={opts.uppercase} onSwitch={v => update({ uppercase: v })} last />
        </Section>
        <View style={[styles.row, { marginTop: space.sm }]}>
          <Button title="Another" icon="refresh" variant="secondary" onPress={() => make(opts)} style={{ flex: 1 }} />
          <Button
            title="Use this"
            icon="checkmark"
            onPress={() => {
              onUse(pw);
              onClose();
            }}
            style={{ flex: 1 }}
          />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  preview: { padding: space.lg, borderRadius: radius.lg, alignItems: 'center' },
  pw: { fontSize: 20, lineHeight: 28, fontWeight: '600', letterSpacing: 0.5, textAlign: 'center', fontFamily: undefined },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
});
