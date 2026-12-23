import React from 'react';
import { AlertButton, Modal, Pressable, StyleSheet, View } from 'react-native';
import { create } from 'zustand';
import { useBackCloses } from '../navigation/browserBack';
import { radius, space, useTheme } from '../theme';
import { Button, Txt } from './primitives';

/**
 * In-app alerts for the web version. React Native's Alert.alert does nothing in
 * a browser, so on the web it is pointed here (see platform/setup.web.ts) and
 * every confirmation (delete, discard, restore…) works the same as on a phone.
 */

interface AlertRequest {
  title: string;
  message?: string;
  buttons: AlertButton[];
  cancelable: boolean;
}

interface AlertState {
  queue: AlertRequest[];
  push: (r: AlertRequest) => void;
  shift: () => void;
}

const useAlerts = create<AlertState>(set => ({
  queue: [],
  push: r => set(s => ({ queue: [...s.queue, r] })),
  shift: () => set(s => ({ queue: s.queue.slice(1) })),
}));

export function showAlert(title: string, message?: string, buttons?: AlertButton[], options?: { cancelable?: boolean }): void {
  const list = buttons?.length ? buttons : [{ text: 'OK' }];
  useAlerts.getState().push({
    title,
    message,
    buttons: list,
    cancelable: options?.cancelable ?? list.some(b => b.style === 'cancel'),
  });
}

export function AlertHost() {
  const { c } = useTheme();
  const current = useAlerts(s => s.queue[0]);
  const shift = useAlerts(s => s.shift);
  const press = (b?: AlertButton) => {
    shift();
    b?.onPress?.();
  };
  const cancel = current?.buttons.find(b => b.style === 'cancel');
  const close = () => {
    if (current?.cancelable) press(cancel);
  };
  useBackCloses(!!current, close);
  if (!current) return null;

  // Cancel last on the page, like a phone sheet: the action you came for sits on top.
  const ordered = [...current.buttons.filter(b => b.style !== 'cancel'), ...(cancel ? [cancel] : [])];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={styles.wrap}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]}
          onPress={close}
          accessibilityLabel="Close"
        />
        <View style={[styles.box, { backgroundColor: c.surface, borderColor: c.border }]} accessibilityRole="alert">
          <Txt variant="h2">{current.title}</Txt>
          {current.message ? (
            <Txt color={c.textSecondary} style={{ marginTop: space.sm }}>
              {current.message}
            </Txt>
          ) : null}
          <View style={{ marginTop: space.lg, gap: space.sm }}>
            {ordered.map((b, i) => (
              <Button
                key={`${b.text}-${i}`}
                title={b.text ?? 'OK'}
                compact
                variant={b.style === 'destructive' ? 'danger' : b.style === 'cancel' ? 'secondary' : i === 0 ? 'primary' : 'secondary'}
                onPress={() => press(b)}
              />
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  box: {
    width: '100%',
    maxWidth: 380,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.xl,
  },
});
