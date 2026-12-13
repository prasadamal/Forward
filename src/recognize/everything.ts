import { recognize } from './rules';
import type { Recognition } from './rules';
import { recognizeTicket } from '../wallet/tickets';
import type { TicketGuess } from '../wallet/tickets';
import { readMessage } from '../money/messages';
import type { SpendGuess } from '../money/messages';

/**
 * Everything a shared screenshot can be: a two-factor QR, a login, a card or
 * utility bill (src/recognize/rules.ts), a ticket, or a UPI / bank payment
 * receipt. Each is only ever offered; nothing is filed until the person says so.
 */
export type AnyRecognition = Recognition | { kind: 'ticket'; ticket: TicketGuess } | { kind: 'payment'; payment: SpendGuess };

const RECEIPT = /\bupi\b|transaction id|txn id|ref(erence)? no|paid to|sent to|payment successful|money sent|received from/i;

export function recognizeAnything(text: string, codes: readonly string[], now: number): AnyRecognition | null {
  const first = recognize(text, codes, now);
  if (first && first.kind !== 'bill') return first;
  const ticket = recognizeTicket(text, now);
  if (ticket?.startsAt) return { kind: 'ticket', ticket };
  if (first) return first;
  if (RECEIPT.test(text)) {
    const g = readMessage(text, now);
    if (g && g.kind !== 'statement') return { kind: 'payment', payment: g };
  }
  return null;
}
