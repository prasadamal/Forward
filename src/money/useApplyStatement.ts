import { useCallback } from 'react';
import type { Bill, Item } from '../types';
import { useVault } from '../store/vault';
import { dayNoon, daysUntil, formatDay, formatMoney } from '../bills/plan';

export interface StatementInput {
  issuer?: string;
  last4?: string;
  amount: number;
  minimum?: number;
  currency: string;
  dueAt?: number;
}

/** The credit card bill this statement belongs to: same Wallet card, or the same bank's name. */
export function matchCardBill(bills: readonly Bill[], items: readonly Item[], s: StatementInput): Bill | undefined {
  const cards = s.last4 ? items.filter(i => i.type === 'card' && !i.trashedAt && i.meta.card?.last4 === s.last4).map(i => i.id) : [];
  const cardBills = bills.filter(b => b.kind === 'card' && !b.ended);
  return (
    cardBills.find(b => b.cardItemId && cards.includes(b.cardItemId)) ??
    (s.last4 ? cardBills.find(b => b.name.includes(s.last4!)) : undefined) ??
    (s.issuer ? cardBills.find(b => b.name.toLowerCase().includes(s.issuer!.toLowerCase().split(' ')[0])) : undefined)
  );
}

/**
 * A card statement (from a pasted message or a screenshot) updates that card's bill
 * every month instead of adding a new one. Returns what happened, for a toast.
 */
export function useApplyStatement(): (s: StatementInput) => Promise<string> {
  const createBill = useVault(st => st.createBill);
  const updateBill = useVault(st => st.updateBill);
  return useCallback(
    async (s: StatementInput) => {
      const { bills, items } = useVault.getState();
      const now = Date.now();
      const existing = matchCardBill(bills, items, s);
      const due = s.dueAt ? dayNoon(s.dueAt) : undefined;
      if (existing) {
        // Its next due date is already after this statement's: this one was paid.
        if (due && daysUntil(existing.dueAt, due) > 10) return `${existing.name}: that bill is already paid`;
        await updateBill(existing.id, {
          amount: s.amount,
          minDue: s.minimum,
          currency: s.currency,
          ...(due ? { dueAt: due, anchorDay: new Date(due).getDate() } : {}),
        });
        return `${existing.name} updated · ${formatMoney(s.amount, s.currency)}${due ? ` due ${formatDay(due, now)}` : ''}`;
      }
      const card = s.last4 ? items.find(i => i.type === 'card' && !i.trashedAt && i.meta.card?.last4 === s.last4) : undefined;
      const name = s.issuer ? `${s.issuer} card` : s.last4 ? `Card ending ${s.last4}` : 'Credit card bill';
      const dueAt = due ?? dayNoon(now + 15 * 24 * 3600 * 1000);
      await createBill({
        kind: 'card',
        name,
        service: 'credit-card',
        emoji: '💳',
        amount: s.amount,
        minDue: s.minimum,
        currency: s.currency,
        cycle: 'monthly',
        dueAt,
        anchorDay: new Date(dueAt).getDate(),
        remindDays: 3,
        autopay: false,
        cardItemId: card?.id,
        note: '',
      });
      return `${name} added to Bills`;
    },
    [createBill, updateBill],
  );
}
