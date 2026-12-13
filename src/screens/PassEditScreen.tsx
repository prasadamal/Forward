import React, { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { DocMeta, ItemMeta, TicketKind, TicketMeta } from '../types';
import { dayNoon, formatDay } from '../bills/plan';
import {
  clock,
  DOC_KINDS,
  docReminderAt,
  recognizeTicket,
  TICKET_KINDS,
  ticketReminderAt,
  timeIn,
} from '../wallet/tickets';
import { localShare, pickDocuments, pickMedia } from '../actions/files';
import { canReadPictures, recognizePicture } from '../recognize/reader';
import { space, useTheme } from '../theme';
import { Button, Chip, Header, ListRow, Screen, Section, TextField, Txt } from '../ui/primitives';
import { MonthCalendar } from '../ui/bills';
import { toast } from '../ui/Toast';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Route = RouteProp<RootStackParamList, 'PassEdit'>;

const DAY = 24 * 60 * 60 * 1000;

/**
 * A ticket (movie, train, bus, flight, event) or an important document
 * (degree certificate, passport, insurance) in the Wallet. The file itself is a
 * normal encrypted save; this adds the date, countdown and reminder.
 */
export default function PassEditScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const { mode, itemId: paramId } = useRoute<Route>().params;
  const [itemId, setItemId] = useState(paramId);
  const item = useVault(s => (itemId ? s.items.find(i => i.id === itemId) : undefined));
  const createItem = useVault(s => s.createItem);
  const updateItem = useVault(s => s.updateItem);
  const processShare = useVault(s => s.processShare);
  const ensureSmartFolder = useVault(s => s.ensureSmartFolder);
  const setItemFolders = useVault(s => s.setItemFolders);
  const getBlob = useVault(s => s.getBlob);
  const now = Date.now();
  const isTicket = mode === 'ticket';
  const t0 = item?.meta.ticket;
  const d0 = item?.meta.doc;

  const [title, setTitle] = useState(item?.title ?? '');
  const [kind, setKind] = useState<TicketKind>(t0?.kind ?? 'movie');
  const [day, setDay] = useState(t0 ? dayNoon(t0.startsAt) : dayNoon(now));
  const [timeText, setTimeText] = useState(t0 ? clock(t0.startsAt) : '');
  const [from, setFrom] = useState(t0?.from ?? '');
  const [to, setTo] = useState(t0?.to ?? '');
  const [place, setPlace] = useState(t0?.place ?? '');
  const [seats, setSeats] = useState(t0?.seats ?? '');
  const [bookingRef, setBookingRef] = useState(t0?.bookingRef ?? '');
  const [docKind, setDocKind] = useState<DocMeta['kind']>(d0?.kind ?? 'certificate');
  const [holder, setHolder] = useState(d0?.holder ?? '');
  const [expires, setExpires] = useState<number | undefined>(d0?.expiresAt);
  const [busy, setBusy] = useState(false);

  const journey = kind === 'train' || kind === 'bus' || kind === 'flight';
  const docDef = useMemo(() => DOC_KINDS.find(k => k.key === docKind), [docKind]);

  // A ticket screenshot picked here is read on the phone to fill the form.
  useEffect(() => {
    if (!isTicket || !paramId || !item || t0 || item.type !== 'image' || !canReadPictures) return;
    void prefillFromPicture(item.id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function prefillFromPicture(id: string) {
    const blob = await getBlob(id, 'original').catch(() => null);
    if (!blob) return;
    const r = await recognizePicture(blob.data).catch(() => null);
    if (r?.kind !== 'ticket') return;
    applyGuess(r.ticket);
  }

  function applyGuess(g: ReturnType<typeof recognizeTicket>) {
    if (!g) return;
    setKind(g.kind);
    if (g.title) setTitle(g.title);
    if (g.startsAt) {
      setDay(dayNoon(g.startsAt));
      setTimeText(clock(g.startsAt));
    }
    if (g.from) setFrom(g.from);
    if (g.to) setTo(g.to);
    if (g.place) setPlace(g.place);
    if (g.seats) setSeats(g.seats);
    if (g.bookingRef) setBookingRef(g.bookingRef);
    toast('Filled in from the ticket. Check it’s right.', 'sparkles-outline');
  }

  const attach = async (pick: typeof pickMedia) => {
    try {
      const files = (await pick()).slice(0, 1);
      if (!files.length) return;
      setBusy(true);
      const folderId = isTicket
        ? await ensureSmartFolder('wallet:tickets', 'Tickets', '🎫')
        : await ensureSmartFolder('wallet:documents', 'Documents', '🗂️');
      const outcomes = await processShare(localShare(files, folderId));
      const saved = outcomes.find(o => o.status === 'saved' || o.status === 'duplicate');
      if (!saved) {
        const failed = outcomes.find(o => o.status === 'failed');
        Alert.alert('Couldn’t add the file', failed?.status === 'failed' ? failed.reason : 'Try another file.');
        return;
      }
      setItemId(saved.itemId);
      if (!title) setTitle(files[0].name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_-]+/g, ' ').slice(0, 60));
      if (isTicket && saved.type === 'image' && canReadPictures) await prefillFromPicture(saved.itemId);
    } catch {
      toast('Couldn’t open the picker', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      let meta: ItemMeta;
      let name = title.trim();
      if (isTicket) {
        const minutes = timeIn(timeText);
        if (timeText.trim() && minutes === undefined) {
          Alert.alert('What time?', 'Type the time like 7:30 PM or 19:30.');
          return;
        }
        const d = new Date(day);
        const startsAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime() + (minutes ?? 9 * 60) * 60000;
        const ticket: TicketMeta = {
          kind,
          startsAt,
          from: from.trim() || undefined,
          to: to.trim() || undefined,
          place: place.trim() || undefined,
          seats: seats.trim() || undefined,
          bookingRef: bookingRef.trim() || undefined,
        };
        const remindAt = ticketReminderAt(ticket, Date.now());
        meta = { ...(item?.meta ?? {}), ticket, ...(remindAt ? { reminder: { at: remindAt } } : {}) };
        name = name || (journey && ticket.from && ticket.to ? `${ticket.from} → ${ticket.to}` : `${TICKET_KINDS.find(k => k.key === kind)?.label} ticket`);
      } else {
        const doc: DocMeta = { kind: docKind, holder: holder.trim() || undefined, expiresAt: expires };
        const remindAt = docReminderAt(doc, Date.now());
        meta = { ...(item?.meta ?? {}), doc, ...(remindAt ? { reminder: { at: remindAt } } : {}) };
        name = name || docDef?.label || 'Document';
      }
      const folderId = isTicket
        ? await ensureSmartFolder('wallet:tickets', 'Tickets', '🎫')
        : await ensureSmartFolder('wallet:documents', 'Documents', '🗂️');
      if (item) {
        await updateItem(item.id, { title: name, meta, ...(isTicket ? {} : { sensitive: true }) });
        if (!item.folderIds.includes(folderId)) await setItemFolders(item.id, [...item.folderIds, folderId]);
      } else {
        await createItem(
          { type: 'note', title: name, text: '', source: 'manual', folderIds: [folderId], filing: 'manual', meta, sensitive: !isTicket },
          { autoFile: false },
        );
      }
      toast(isTicket ? 'Ticket saved in your Wallet' : 'Document saved in your Wallet', 'checkmark-circle');
      nav.goBack();
    } catch (e) {
      Alert.alert('Couldn’t save', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    Alert.alert(isTicket ? 'Not a ticket?' : 'Not a document?', 'The saved file stays in Forward; it just leaves this part of the Wallet.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const { ticket: _t, doc: _d, ...rest } = item!.meta;
          await updateItem(item!.id, { meta: rest });
          nav.goBack();
        },
      },
    ]);

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Header onBack={() => nav.goBack()} backLabel="Cancel" right={<Button title="Save" compact onPress={() => void save()} loading={busy} />} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 60 }}>
          <Txt variant="title" style={{ marginBottom: space.lg }}>
            {isTicket ? (t0 ? 'Ticket' : 'New ticket') : d0 ? 'Document' : 'New document'}
          </Txt>

          {!item ? (
            <Section footer={isTicket ? 'A screenshot of the ticket is read on the phone to fill this in.' : 'Kept encrypted and hidden until you open it.'}>
              <ListRow title={isTicket ? 'Choose the ticket screenshot' : 'Choose a photo or scan'} icon="image-outline" chevron onPress={() => void attach(pickMedia)} />
              <ListRow title="Choose a PDF or file" icon="document-attach-outline" chevron last onPress={() => void attach(pickDocuments)} />
            </Section>
          ) : (
            <Section>
              <ListRow
                title={item.title || 'Saved file'}
                subtitle={item.hasBlob ? 'Attached · opens from the Wallet' : 'No file attached'}
                icon="attach-outline"
                chevron
                last
                onPress={() => nav.navigate('Item', { itemId: item.id })}
              />
            </Section>
          )}

          {isTicket ? (
            <>
              <View style={styles.chips}>
                {TICKET_KINDS.map(k => (
                  <Chip key={k.key} icon={k.emoji} label={k.label} selected={kind === k.key} onPress={() => setKind(k.key)} />
                ))}
              </View>
              <TextField
                label={kind === 'movie' ? 'Movie' : kind === 'event' ? 'Event' : 'Name (optional)'}
                value={title}
                onChangeText={setTitle}
                placeholder={kind === 'movie' ? 'Movie name' : journey ? 'Kochi trip' : 'Concert, match…'}
                maxLength={80}
              />
              {journey ? (
                <View style={styles.pair}>
                  <TextField label="From" value={from} onChangeText={setFrom} placeholder="Bengaluru" style={{ flex: 1 }} maxLength={40} />
                  <TextField label="To" value={to} onChangeText={setTo} placeholder="Kochi" style={{ flex: 1 }} maxLength={40} />
                </View>
              ) : null}
              <Txt variant="label" color={c.textMuted} style={styles.label}>
                {journey ? 'Departs' : 'Starts'} · {formatDay(day, now)}
              </Txt>
              <View style={[styles.chips, { marginBottom: space.sm }]}>
                {[0, 1, 2].map(n => (
                  <Chip key={n} label={n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : formatDay(dayNoon(now + n * DAY), now)} selected={day === dayNoon(now + n * DAY)} onPress={() => setDay(dayNoon(now + n * DAY))} />
                ))}
              </View>
              <MonthCalendar value={day} onChange={setDay} now={now} />
              <TextField label="Time" value={timeText} onChangeText={setTimeText} placeholder="7:30 PM" style={{ marginTop: space.lg }} maxLength={12} />
              <View style={styles.pair}>
                <TextField
                  label={kind === 'movie' ? 'Screen' : kind === 'train' ? 'Coach' : kind === 'flight' ? 'Gate' : 'Venue / platform'}
                  value={place}
                  onChangeText={setPlace}
                  style={{ flex: 1 }}
                  maxLength={40}
                />
                <TextField label={kind === 'train' ? 'Berth' : 'Seats'} value={seats} onChangeText={setSeats} style={{ flex: 1 }} maxLength={40} />
              </View>
              <TextField label={kind === 'train' || kind === 'flight' ? 'PNR' : 'Booking ID'} value={bookingRef} onChangeText={setBookingRef} autoCapitalize="characters" maxLength={30} />
            </>
          ) : (
            <>
              <View style={styles.chips}>
                {DOC_KINDS.map(k => (
                  <Chip key={k.key} icon={k.emoji} label={k.label} selected={docKind === k.key} onPress={() => setDocKind(k.key)} />
                ))}
              </View>
              <TextField label="Name" value={title} onChangeText={setTitle} placeholder={docDef?.label ?? 'B.Tech degree certificate'} maxLength={80} style={{ marginTop: space.md }} />
              <TextField label="Whose (optional)" value={holder} onChangeText={setHolder} placeholder="Me, Amma…" maxLength={40} />
              {docDef?.expires || expires ? (
                <>
                  <Txt variant="label" color={c.textMuted} style={styles.label}>
                    {expires ? `Runs out on ${formatDay(expires, now)}` : 'Runs out on (optional)'}
                  </Txt>
                  <View style={[styles.chips, { marginBottom: space.sm }]}>
                    <Chip label="No end date" selected={!expires} onPress={() => setExpires(undefined)} />
                    {[1, 5, 10].map(y => (
                      <Chip
                        key={y}
                        label={`In ${y} ${y === 1 ? 'year' : 'years'}`}
                        onPress={() => {
                          const d = new Date(now);
                          setExpires(dayNoon(new Date(d.getFullYear() + y, d.getMonth(), d.getDate()).getTime()));
                        }}
                      />
                    ))}
                  </View>
                  <MonthCalendar value={expires ?? dayNoon(now + 365 * DAY)} onChange={setExpires} now={now} />
                  <Txt variant="small" color={c.textMuted} style={{ marginTop: space.xs }}>
                    Forward reminds you a month before it runs out.
                  </Txt>
                </>
              ) : null}
            </>
          )}

          {item && (t0 || d0) ? (
            <Section>
              <ListRow title={isTicket ? 'Not a ticket' : 'Not a document'} icon="remove-circle-outline" destructive last onPress={remove} />
            </Section>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  pair: { flexDirection: 'row', gap: space.sm },
  label: { marginBottom: space.sm, marginTop: space.sm },
});
