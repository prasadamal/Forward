import { useCallback } from 'react';
import { Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { Bill } from '../types';
import type { RootStackParamList } from '../navigation/types';
import { useVault } from '../store/vault';
import { toast } from '../ui/Toast';
import { daysUntil, formatDay } from './plan';

/**
 * One tap on ✓: a bill is marked paid and moves to its next due date (with
 * Undo); a free trial asks whether it was cancelled or is being kept.
 */
export function useBillDone(): (bill: Bill) => void {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const markBillPaid = useVault(s => s.markBillPaid);
  const undoBillPayment = useVault(s => s.undoBillPayment);
  const updateBill = useVault(s => s.updateBill);

  return useCallback(
    (bill: Bill) => {
      if (bill.kind === 'trial') {
        Alert.alert(`${bill.name} free trial`, 'Did you cancel it, or are you keeping it?', [
          { text: 'Not yet', style: 'cancel' },
          {
            text: 'I cancelled it',
            onPress: async () => {
              await updateBill(bill.id, { ended: true });
              toast('Trial marked as cancelled');
            },
          },
          {
            text: 'Keeping it',
            onPress: async () => {
              await updateBill(bill.id, { kind: 'subscription', cycle: 'monthly', remindDays: 2 });
              nav.navigate('BillEdit', { billId: bill.id });
            },
          },
        ]);
        return;
      }
      // A credit card bill is often paid in parts (or the minimum): ask how much.
      if (bill.kind === 'card' && bill.amount) {
        nav.navigate('BillPay', { billId: bill.id });
        return;
      }
      void (async () => {
        const now = Date.now();
        // Paying well ahead is fine, but confirm so a stray tap doesn't skip a month.
        if (daysUntil(bill.dueAt, now) > 10) {
          const go = await new Promise<boolean>(resolve =>
            Alert.alert(`Mark ${bill.name} paid?`, `It isn’t due until ${formatDay(bill.dueAt, now)}.`, [
              { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Mark paid', onPress: () => resolve(true) },
            ]),
          );
          if (!go) return;
        }
        const after = await markBillPaid(bill.id);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        const message = after?.ended ? `${bill.name} paid. All done.` : `${bill.name} paid · next ${after ? formatDay(after.dueAt, Date.now()) : ''}`;
        toast(message, 'checkmark-circle', {
          label: 'Undo',
          run: () => {
            void undoBillPayment(bill.id).then(() => toast('Payment undone', 'arrow-undo'));
          },
        });
      })();
    },
    [markBillPaid, undoBillPayment, updateBill, nav],
  );
}
