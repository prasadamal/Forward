import React, { memo } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { isWalletType, Item } from '../types';
import { SOURCE_ICON, SOURCE_INFO, TYPE_INFO } from '../constants/palette';
import { radius, space, useTheme } from '../theme';
import { useImageUri } from '../store/thumbs';
import { formatRelativeDate } from '../utils/dateUtils';
import { displayHost } from '../ingest/urls';
import { firstLine } from '../organizer/text';
import { IconName, Txt } from './primitives';
import { BRAND_LABEL } from '../wallet/cards';

/**
 * Where it came from: a coloured dot plus the app's name in readable text (the
 * brand colour alone on a tinted background failed contrast in dark mode).
 */
export function SourceBadge({ item, compact }: { item: Item; compact?: boolean }) {
  const { c } = useTheme();
  if (item.source === 'manual') return null;
  const info = SOURCE_INFO[item.source] ?? SOURCE_INFO.web;
  return (
    <View style={[styles.badge, { backgroundColor: c.surfaceAlt }]}>
      <View style={[styles.dot, { backgroundColor: info.color }]} />
      <Text style={[styles.badgeText, { color: c.textSecondary }]} numberOfLines={1}>
        {compact ? info.label : item.source === 'web' && item.url ? displayHost(item.url) : info.label}
      </Text>
    </View>
  );
}

export function TypeIcon({ item, size = 52 }: { item: Item; size?: number }) {
  const { c } = useTheme();
  const info = TYPE_INFO[item.type];
  const isLink = item.type === 'link';
  const color = isLink ? SOURCE_INFO[item.source]?.color ?? c.accent : c.accent;
  // Links show their app's logo (Instagram, YouTube…) rather than a generic chain.
  const icon = item.sensitive && !isWalletType(item.type) ? 'lock-closed' : isLink ? SOURCE_ICON[item.source] ?? info.icon : info.icon;
  return (
    <View style={[styles.thumb, { width: size, height: size, borderRadius: Math.round(size * 0.27), backgroundColor: color + '1F' }]}>
      <Ionicons name={icon as IconName} size={size * 0.46} color={color} />
    </View>
  );
}

/** Thumbnail if the item has one (decrypted in memory), otherwise a type icon. */
export function Thumb({ item, size = 52 }: { item: Item; size?: number }) {
  const showImage = item.hasThumb && !item.sensitive;
  const uri = useImageUri(item.id, 'thumb', showImage);
  if (!showImage || !uri) return <TypeIcon item={item} size={size} />;
  return (
    <View>
      <Image source={{ uri }} style={[styles.thumb, { width: size, height: size, borderRadius: Math.round(size * 0.27) }]} accessibilityIgnoresInvertColors />
      {item.type === 'video' ? (
        <View style={styles.playBadge}>
          <Ionicons name="play" size={12} color="#FFF" />
        </View>
      ) : null}
    </View>
  );
}

function subtitleFor(item: Item): string {
  if (item.sensitive && item.type !== 'card' && item.type !== 'login') return 'Hidden';
  switch (item.type) {
    case 'card': {
      const card = item.meta.card;
      return card ? `${BRAND_LABEL[card.brand]} •••• ${card.last4}` : 'Card';
    }
    case 'login':
      return item.meta.login?.username || displayHost(item.meta.login?.website) || 'Login';
    case 'link': {
      // Say something new: who posted it, or what it says. The app's name is already on the badge.
      const link = item.meta.link;
      const author = link?.author ? (item.source === 'instagram' || item.source === 'x' || item.source === 'threads' ? `@${link.author.replace(/^@/, '')}` : link.author) : '';
      const words = firstLine(item.text) || firstLine(link?.description);
      if (author && words) return `${author} · ${words}`;
      if (author || words) return author || words;
      if (item.source === 'instagram' || item.source === 'facebook') return link?.previewAt ? '' : 'Add a note so it’s easy to find';
      return item.source === 'web' ? '' : displayHost(item.url);
    }
    case 'image':
    case 'video':
    case 'file':
      return item.text || item.meta.media?.fileName || TYPE_INFO[item.type].label;
    default:
      return item.text;
  }
}

/** One quiet line under the title: where it came from, its folder, and when. */
function metaLine(item: Item, sub: string, folderLabel?: string): string {
  const wallet = isWalletType(item.type);
  const from = wallet ? sub : item.source !== 'manual' ? SOURCE_INFO[item.source]?.label : undefined;
  const where = folderLabel || (!wallet && !from ? sub : undefined);
  return [from, where, formatRelativeDate(item.createdAt)].filter(Boolean).join(' · ');
}

/** A slim 60 px row (December 2026 "simpler" look): small icon, one-line title, one-line details. */
function ItemRowBase({
  item,
  folderLabel,
  onPress,
  onLongPress,
  selected,
}: {
  item: Item;
  folderLabel?: string;
  onPress: () => void;
  onLongPress?: () => void;
  selected?: boolean;
}) {
  const { c } = useTheme();
  const meta = metaLine(item, subtitleFor(item), folderLabel);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={`${TYPE_INFO[item.type].label}: ${item.title || 'Untitled'}. ${meta}`}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: selected ? c.accentSoft : pressed ? c.surfaceAlt : 'transparent',
          borderBottomColor: c.border,
        },
      ]}
    >
      <Thumb item={item} size={40} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt variant="body" numberOfLines={1} style={{ fontWeight: '500' }}>
          {item.title || 'Untitled'}
        </Txt>
        {meta ? (
          <Txt variant="caption" color={c.textMuted} numberOfLines={1} style={{ fontWeight: '400' }}>
            {meta}
          </Txt>
        ) : null}
      </View>
      {item.pinned ? <Ionicons name="pin" size={15} color={c.accent} accessibilityLabel="Pinned" /> : null}
      {selected ? <Ionicons name="checkmark-circle" size={22} color={c.accent} /> : null}
    </Pressable>
  );
}

export const ItemRow = memo(ItemRowBase);

/**
 * A 2-column tile for folders (Amal, December 2026: "forwards inside a folder in 2×2 tiles").
 * Picture on top (or the app's colour and logo when there is none), then the title and where it came from.
 */
function ItemTileBase({
  item,
  width,
  onPress,
  onLongPress,
  selected,
}: {
  item: Item;
  width: number;
  onPress: () => void;
  onLongPress?: () => void;
  selected?: boolean;
}) {
  const { c } = useTheme();
  const showImage = item.hasThumb && !item.sensitive;
  const uri = useImageUri(item.id, 'thumb', showImage);
  const info = TYPE_INFO[item.type];
  const isLink = item.type === 'link';
  const color = isLink ? SOURCE_INFO[item.source]?.color ?? c.accent : c.accent;
  const icon = item.sensitive && !isWalletType(item.type) ? 'lock-closed' : isLink ? SOURCE_ICON[item.source] ?? info.icon : info.icon;
  const sub = subtitleFor(item);
  const from = isWalletType(item.type) ? sub : item.source !== 'manual' ? SOURCE_INFO[item.source]?.label : sub;
  const meta = [from, formatRelativeDate(item.createdAt)].filter(Boolean).join(' · ');
  // A note with no picture shows its first words, so a tile of notes is still readable.
  const preview = !uri && item.type === 'note' && !item.sensitive ? firstLine(item.text) : '';
  const imageHeight = Math.round(width * 0.75);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={`${info.label}: ${item.title || 'Untitled'}. ${meta}`}
      style={({ pressed }) => [
        styles.card,
        {
          width,
          backgroundColor: selected ? c.accentSoft : c.surface,
          borderColor: selected ? c.accent : c.border,
          opacity: pressed ? 0.88 : 1,
        },
      ]}
    >
      <View style={{ width: '100%', height: imageHeight, backgroundColor: color + '1F', alignItems: 'center', justifyContent: 'center' }}>
        {uri ? (
          <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
        ) : preview ? (
          <Text style={[styles.notePreview, { color: c.textSecondary }]} numberOfLines={4}>
            {preview}
          </Text>
        ) : (
          <Ionicons name={icon as IconName} size={30} color={color} />
        )}
        {item.type === 'video' && uri ? (
          <View style={styles.playBadge}>
            <Ionicons name="play" size={12} color="#FFF" />
          </View>
        ) : null}
        {item.pinned ? (
          <View style={[styles.cornerBadge, { backgroundColor: c.surface }]}>
            <Ionicons name="pin" size={12} color={c.accent} accessibilityLabel="Pinned" />
          </View>
        ) : null}
        {selected ? (
          <View style={[styles.cornerBadge, { left: 6, right: undefined, backgroundColor: c.surface }]}>
            <Ionicons name="checkmark-circle" size={18} color={c.accent} />
          </View>
        ) : null}
      </View>
      <View style={{ padding: 10, gap: 2 }}>
        <Txt variant="body" numberOfLines={2} style={{ fontWeight: '500', fontSize: 14, lineHeight: 19 }}>
          {item.title || 'Untitled'}
        </Txt>
        {meta ? (
          <Txt variant="caption" color={c.textMuted} numberOfLines={1} style={{ fontWeight: '400' }}>
            {meta}
          </Txt>
        ) : null}
      </View>
    </Pressable>
  );
}

export const ItemTile = memo(ItemTileBase);

/** One line per item: a small icon, the title and when. For long folders. */
function ItemCompactRowBase({
  item,
  onPress,
  onLongPress,
  selected,
}: {
  item: Item;
  onPress: () => void;
  onLongPress?: () => void;
  selected?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={`${TYPE_INFO[item.type].label}: ${item.title || 'Untitled'}`}
      style={({ pressed }) => [
        styles.compact,
        { backgroundColor: selected ? c.accentSoft : pressed ? c.surfaceAlt : 'transparent', borderBottomColor: c.border },
      ]}
    >
      <TypeIcon item={item} size={26} />
      <Txt variant="body" numberOfLines={1} style={{ flex: 1, fontSize: 14 }}>
        {item.title || 'Untitled'}
      </Txt>
      {item.pinned ? <Ionicons name="pin" size={13} color={c.accent} accessibilityLabel="Pinned" /> : null}
      {selected ? (
        <Ionicons name="checkmark-circle" size={18} color={c.accent} />
      ) : (
        <Txt variant="caption" color={c.textMuted} style={{ fontWeight: '400' }}>
          {formatRelativeDate(item.createdAt)}
        </Txt>
      )}
    </Pressable>
  );
}

export const ItemCompactRow = memo(ItemCompactRowBase);

function ImageTileBase({ item, size, onPress }: { item: Item; size: number; onPress: () => void }) {
  const { c } = useTheme();
  const uri = useImageUri(item.id, 'thumb', item.hasThumb && !item.sensitive);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={item.title}
      style={({ pressed }) => [{ width: size, height: size, opacity: pressed ? 0.85 : 1 }]}
    >
      {uri ? (
        <Image source={{ uri }} style={[styles.tile, { width: size, height: size }]} />
      ) : (
        <View style={[styles.tile, { width: size, height: size, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }]}>
          <Ionicons name={(item.sensitive ? 'lock-closed' : TYPE_INFO[item.type].icon) as IconName} size={26} color={c.textMuted} />
        </View>
      )}
      {item.type === 'video' ? (
        <View style={styles.playBadge}>
          <Ionicons name="play" size={12} color="#FFF" />
        </View>
      ) : null}
    </Pressable>
  );
}

export const ImageTile = memo(ImageTileBase);

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    maxWidth: 150,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  thumb: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 60,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  tile: { borderRadius: radius.sm },
  card: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  notePreview: { fontSize: 13, lineHeight: 18, paddingHorizontal: 12, alignSelf: 'stretch' },
  cornerBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  playBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
