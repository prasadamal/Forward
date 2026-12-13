import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { Occasion, OccasionKind } from '../types';
import { noonOf } from '../bills/plan';
import { dateLabel, nextOccurrence, OCCASION_EMOJI, parseVcf, sortByNext, whenLabel, yearsOn } from '../occasions/plan';
import { pickDocuments } from '../actions/files';
import { deleteImportedCopy, readFileBytes } from '../ingest/media';
import { utf8Decode } from '../utils/encoding';
import { space, useTheme } from '../theme';
import { Button, Chip, EmptyState, Header, IconButton, ListRow, Screen, Section, TextField, Txt } from '../ui/primitives';
import { MonthCalendar } from '../ui/bills';
import { Sheet } from '../ui/Sheet';
import { toast } from '../ui/Toast';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const KINDS: { key: OccasionKind; label: string }[] = [
  { key: 'birthday', label: 'Birthday' },
  { key: 'anniversary', label: 'Anniversary' },
  { key: 'other', label: 'Other' },
];
const REMIND = [
  { days: 0, label: 'On the day' },
  { days: 1, label: '1 day before' },
  { days: 3, label: '3 days before' },
  { days: 7, label: '1 week before' },
];

/** Birthdays and anniversaries of the people who matter, with a reminder before each. */
export default function OccasionsScreen() {
  const { c } = useTheme();
  const nav = useNavigation<Nav>();
  const occasions = useVault(s => s.occasions);
  const addOccasions = useVault(s => s.addOccasions);
  const updateOccasion = useVault(s => s.updateOccasion);
  const deleteOccasion = useVault(s => s.deleteOccasion);
  const now = Date.now();
  const sorted = useMemo(() => sortByNext(occasions, now), [occasions, now]);

  const [editing, setEditing] = useState<Occasion | 'new' | null>(null);
  const [kind, setKind] = useState<OccasionKind>('birthday');
  const [name, setName] = useState('');
  const [date, setDate] = useState(now);
  const [yearText, setYearText] = useState('');
  const [remindDays, setRemindDays] = useState(1);
  const [note, setNote] = useState('');

  const open = (o: Occasion | 'new') => {
    setEditing(o);
    const thisYear = new Date(now).getFullYear();
    if (o === 'new') {
      setKind('birthday');
      setName('');
      setDate(noonOf(thisYear, new Date(now).getMonth(), new Date(now).getDate()));
      setYearText('');
      setRemindDays(1);
      setNote('');
    } else {
      setKind(o.kind);
      setName(o.name);
      setDate(nextOccurrence(o, now));
      setYearText(o.year ? String(o.year) : '');
      setRemindDays(o.remindDays);
      setNote(o.note);
    }
  };

  const save = async () => {
    if (!name.trim()) {
      Alert.alert('Whose is it?', 'Type a name, like “Amma” or “Rahul”.');
      return;
    }
    const year = /^\d{4}$/.test(yearText.trim()) ? Number(yearText.trim()) : undefined;
    const d = new Date(date);
    const fields = { kind, name: name.trim(), month: d.getMonth(), day: d.getDate(), year, remindDays, note: note.trim() };
    if (editing === 'new') {
      const n = await addOccasions([fields]);
      toast(n ? `${fields.name} added` : 'Already on your list');
    } else if (editing) {
      await updateOccasion(editing.id, fields);
      toast('Saved');
    }
    setEditing(null);
  };

  const importContacts = async () => {
    try {
      const files = await pickDocuments();
      const file = files[0];
      if (!file) return;
      try {
        const text = utf8Decode(await readFileBytes(file.uri));
        const found = parseVcf(text);
        if (!found.length) {
          Alert.alert('No birthdays found', 'That file has no birthdays or anniversaries. Export contacts as a .vcf file (Google Contacts › Export › vCard).');
          return;
        }
        const n = await addOccasions(found.map(f => ({ ...f, remindDays: 1, note: '' })));
        toast(n ? `Added ${n} ${n === 1 ? 'date' : 'dates'} from your contacts` : 'They’re all on your list already', 'checkmark-circle');
      } finally {
        deleteImportedCopy(file.uri);
      }
    } catch {
      toast('Couldn’t read that file', 'alert-circle');
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 80 }}>
        <Header
          onBack={() => nav.goBack()}
          title="Birthdays"
          subtitle="Birthdays and anniversaries, with a nudge before each"
          right={<IconButton name="add" filled label="Add a birthday or anniversary" onPress={() => open('new')} />}
        />
        <View style={{ paddingHorizontal: space.lg }}>
          {!sorted.length ? (
            <EmptyState
              emoji="🎂"
              title="Never miss a birthday"
              body="Add the people who matter, or bring birthdays in from a contacts file. Forward reminds you the day before. Nothing leaves this phone."
              action={{ label: 'Add a birthday', icon: 'add', onPress: () => open('new') }}
            />
          ) : (
            sorted.map(o => {
              const when = whenLabel(o, now);
              const years = yearsOn(o, now);
              return (
                <Pressable
                  key={o.id}
                  onPress={() => open(o)}
                  accessibilityRole="button"
                  accessibilityLabel={`${o.name}, ${o.kind}, ${when.text}`}
                  style={({ pressed }) => [styles.row, { borderBottomColor: c.border, opacity: pressed ? 0.7 : 1 }]}
                >
                  <View style={[styles.emoji, { backgroundColor: when.days <= 1 ? c.accentSoft : c.surfaceAlt }]}>
                    <Text style={{ fontSize: 20 }}>{OCCASION_EMOJI[o.kind]}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt variant="bodyStrong" numberOfLines={1}>
                      {o.name}
                    </Txt>
                    <Txt variant="small" color={c.textSecondary} numberOfLines={1}>
                      {[o.kind === 'other' ? null : KINDS.find(k => k.key === o.kind)?.label, dateLabel(o), years].filter(Boolean).join(' · ')}
                    </Txt>
                  </View>
                  <Txt variant="caption" color={when.days <= 1 ? c.accent : c.textSecondary}>
                    {when.text}
                  </Txt>
                </Pressable>
              );
            })
          )}
          <Section footer="From Google Contacts (Export › vCard) or your phone’s Contacts app. Forward never asks for access to your contacts.">
            <ListRow title="Bring in from a contacts file" subtitle=".vcf file" icon="people-outline" chevron last onPress={() => void importContacts()} />
          </Section>
        </View>
      </ScrollView>

      <Sheet visible={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add a date' : 'Edit'} fullHeight>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl }}>
          <View style={styles.chips}>
            {KINDS.map(k => (
              <Chip key={k.key} icon={OCCASION_EMOJI[k.key]} label={k.label} selected={kind === k.key} onPress={() => setKind(k.key)} />
            ))}
          </View>
          <TextField label="Whose" value={name} onChangeText={setName} placeholder={kind === 'anniversary' ? 'Rahul & Priya' : 'Amma'} maxLength={60} />
          <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
            Date · {dateLabel({ month: new Date(date).getMonth(), day: new Date(date).getDate() })}
          </Txt>
          <MonthCalendar value={date} onChange={setDate} now={now} />
          <TextField
            label={kind === 'birthday' ? 'Year born (optional)' : 'Since (year, optional)'}
            value={yearText}
            onChangeText={setYearText}
            keyboardType="number-pad"
            placeholder="1994"
            maxLength={4}
            style={{ marginTop: space.lg }}
          />
          <Txt variant="label" color={c.textMuted} style={{ marginBottom: space.sm }}>
            Remind me
          </Txt>
          <View style={styles.chips}>
            {REMIND.map(r => (
              <Chip key={r.days} label={r.label} selected={remindDays === r.days} onPress={() => setRemindDays(r.days)} />
            ))}
          </View>
          <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="Gift ideas, how to wish…" multiline maxLength={400} />
          <Button title="Save" onPress={() => void save()} />
          {editing && editing !== 'new' ? (
            <Button
              title="Delete"
              variant="danger"
              style={{ marginTop: space.sm }}
              onPress={async () => {
                await deleteOccasion(editing.id);
                setEditing(null);
                toast('Deleted');
              }}
            />
          ) : null}
        </ScrollView>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 62, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  emoji: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
});
