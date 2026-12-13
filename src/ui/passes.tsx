import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Item } from '../types';
import { docKind, expiryStatus, ticketEmoji, ticketStatus } from '../wallet/tickets';
import { radius, space, useTheme } from '../theme';
import { Txt } from './primitives';

/** Ticks every 30 seconds so countdowns stay right while the screen is open. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const TICKET_TINTS: Record<string, [string, string]> = {
  movie: ['#7C3AED', '#F3EEFF'],
  train: ['#1D4ED8', '#EAF1FF'],
  bus: ['#B45309', '#FFF4E5'],
  flight: ['#0E7490', '#E6F7FA'],
  event: ['#BE185D', '#FDEBF3'],
  other: ['#C2410C', '#FFF1EB'],
};

/**
 * A ticket the way Google Wallet shows one: what, when, a big countdown and the
 * details you need at the gate (seat, coach, PNR).
 */
export function TicketCard({ item, now, onPress }: { item: Item; now: number; onPress: () => void }) {
  const { c, dark } = useTheme();
  const t = item.meta.ticket!;
  const st = ticketStatus(t, now);
  const [ink, soft] = TICKET_TINTS[t.kind] ?? TICKET_TINTS.other;
  const bg = dark ? c.surface : soft;
  const details = [
    t.place ? { k: t.kind === 'movie' ? 'Screen' : t.kind === 'train' ? 'Coach' : t.kind === 'flight' ? 'Gate' : 'Place', v: t.place } : null,
    t.seats ? { k: t.kind === 'train' ? 'Berth' : 'Seats', v: t.seats } : null,
    t.bookingRef ? { k: t.kind === 'train' || t.kind === 'flight' ? 'PNR' : 'Booking', v: t.bookingRef } : null,
  ].filter(Boolean) as { k: string; v: string }[];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}. ${st.phase === 'past' ? 'Done' : `Starts in ${st.big}`}. ${st.when}`}
      style={({ pressed }) => [styles.ticket, { backgroundColor: bg, borderColor: dark ? c.border : 'transparent', opacity: pressed ? 0.9 : 1 }]}
    >
      <View style={styles.ticketTop}>
        <Text style={{ fontSize: 26 }}>{ticketEmoji(t.kind)}</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="h3" numberOfLines={1}>
            {item.title || 'Ticket'}
          </Txt>
          <Txt variant="caption" color={c.textSecondary} numberOfLines={1}>
            {t.from && t.to ? `${t.from} → ${t.to} · ${st.when}` : st.when}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt variant="small" color={c.textMuted}>
            {st.phase === 'past' ? '' : st.phase === 'now' ? '' : 'starts in'}
          </Txt>
          <Txt variant="title" color={st.phase === 'past' ? c.textMuted : ink} style={{ fontSize: 22 }}>
            {st.big}
          </Txt>
        </View>
      </View>
      {st.phase === 'soon' || st.phase === 'today' || st.phase === 'now' ? (
        <View style={[styles.track, { backgroundColor: dark ? c.surfaceAlt : '#FFFFFF' }]}>
          <View style={[styles.fill, { width: `${Math.round(st.progress * 100)}%`, backgroundColor: ink }]} />
        </View>
      ) : null}
      {details.length ? (
        <View style={[styles.details, { borderTopColor: dark ? c.border : 'rgba(0,0,0,0.08)' }]}>
          {details.map(d => (
            <View key={d.k} style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="small" color={c.textMuted}>
                {d.k}
              </Txt>
              <Txt variant="bodyStrong" numberOfLines={1}>
                {d.v}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

/** An important document: certificate, ID, passport, insurance, warranty, with its expiry. */
export function DocRow({ item, now, onPress, last }: { item: Item; now: number; onPress: () => void; last?: boolean }) {
  const { c } = useTheme();
  const d = item.meta.doc!;
  const def = docKind(d.kind);
  const exp = expiryStatus(d, now);
  const tone = exp?.tone === 'danger' ? c.danger : exp?.tone === 'warning' ? c.warning : c.textSecondary;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.doc, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={[styles.docIcon, { backgroundColor: c.surfaceAlt }]}>
        <Text style={{ fontSize: 18 }}>{def.emoji}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="body" numberOfLines={1}>
          {item.title || def.label}
        </Txt>
        <Txt variant="small" color={exp ? tone : c.textMuted} numberOfLines={1}>
          {[d.holder, exp?.text ?? def.label].filter(Boolean).join(' · ')}
        </Txt>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  ticket: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.md },
  ticketTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  track: { height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
  details: { flexDirection: 'row', gap: space.md, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.md },
  doc: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 58, paddingHorizontal: space.md, paddingVertical: 8 },
  docIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
