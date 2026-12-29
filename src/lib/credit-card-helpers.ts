/**
 * Utilitários e helpers para cálculo, agrupamento e navegação de faturas de cartão de crédito
 */

export type CreditCardDateMode = 'closing' | 'due' | 'purchase';

export const DEFAULT_CARD_DATE_MODE: CreditCardDateMode = 'closing';
export const CARD_VIEW_MODE_COOKIE = 'card_view_mode';

export function parseCreditCardDateMode(
  value: string | string[] | null | undefined
): CreditCardDateMode | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'closing' || raw === 'due' || raw === 'purchase') {
    return raw;
  }
  return null;
}

export function calculateCreditCardDate(baseDate: Date, closingDay: number, dueDay: number): Date {
  const resultDate = new Date(baseDate);
  const day = resultDate.getDate();
  
  let closingMonth = resultDate.getMonth();
  let closingYear = resultDate.getFullYear();

  if (day >= closingDay) {
    closingMonth += 1;
    if (closingMonth > 11) {
      closingMonth = 0;
      closingYear += 1;
    }
  }

  let dueMonth = closingMonth;
  let dueYear = closingYear;

  if (dueDay <= closingDay) {
    dueMonth += 1;
    if (dueMonth > 11) {
      dueMonth = 0;
      dueYear += 1;
    }
  }

  const daysInDueMonth = new Date(dueYear, dueMonth + 1, 0).getDate();
  const actualDueDay = Math.min(dueDay, daysInDueMonth);

  return new Date(dueYear, dueMonth, actualDueDay, 12, 0, 0, 0);
}

export function getInvoiceDueDateForDate(now: Date, closingDay: number, dueDay: number): Date {
  const year = now.getFullYear();
  const month = now.getMonth();
  
  const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
  const actualDueDay = Math.min(dueDay, daysInCurrentMonth);
  const dueThisMonth = new Date(year, month, actualDueDay, 23, 59, 59, 999);

  if (now <= dueThisMonth) {
    return new Date(year, month, actualDueDay, 12, 0, 0, 0);
  } else {
    let nextMonth = month + 1;
    let nextYear = year;
    if (nextMonth > 11) {
      nextMonth = 0;
      nextYear += 1;
    }
    const daysInNextMonth = new Date(nextYear, nextMonth + 1, 0).getDate();
    const actualNextDueDay = Math.min(dueDay, daysInNextMonth);
    return new Date(nextYear, nextMonth, actualNextDueDay, 12, 0, 0, 0);
  }
}

export function getInvoiceKey(date: Date): string {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = (d.getMonth() + 1).toString().padStart(2, '0');
  return `${year}-${month}`;
}

export function getInvoiceDueDateFromKey(invoiceKey: string, dueDay: number): Date {
  const [yearStr, monthStr] = invoiceKey.split('-');
  const year = parseInt(yearStr);
  const month = parseInt(monthStr) - 1;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const actualDueDay = Math.min(dueDay, daysInMonth);
  return new Date(year, month, actualDueDay, 12, 0, 0, 0);
}

export function formatInvoiceMonthYear(invoiceKey: string): string {
  const [yearStr, monthStr] = invoiceKey.split('-');
  const year = parseInt(yearStr);
  const month = parseInt(monthStr) - 1;
  const d = new Date(year, month, 1);
  const monthName = d.toLocaleDateString('pt-BR', { month: 'long' });
  return `${monthName.charAt(0).toUpperCase() + monthName.slice(1)} de ${year}`;
}

export function getTxDueDate(
  t: { dueDate?: string | Date | null; createdAt: string | Date },
  closingDay: number,
  dueDay: number
): Date {
  if (t.dueDate) {
    return new Date(t.dueDate);
  }
  return calculateCreditCardDate(new Date(t.createdAt), closingDay, dueDay);
}

/**
 * Dada a data de vencimento da fatura, retorna a data de fechamento correspondente.
 * Quando `dueDay <= closingDay`, o fechamento ocorreu no mês anterior ao vencimento.
 */
export function getCardClosingDateFromDueDate(
  dueDate: Date,
  closingDay: number,
  dueDay: number
): Date {
  let closingYear = dueDate.getFullYear();
  let closingMonth = dueDate.getMonth();

  if (dueDay <= closingDay) {
    closingMonth -= 1;
    if (closingMonth < 0) {
      closingMonth = 11;
      closingYear -= 1;
    }
  }

  const daysInClosingMonth = new Date(closingYear, closingMonth + 1, 0).getDate();
  const actualClosingDay = Math.min(closingDay, daysInClosingMonth);

  return new Date(closingYear, closingMonth, actualClosingDay, 12, 0, 0, 0);
}

/**
 * Retorna a data efetiva usada para posicionar uma transação no mês do dashboard.
 * Compras no cartão (sem débito em conta) seguem o modo escolhido (`closing`, `due` ou `purchase`);
 * demais transações (conta corrente, receitas e pagamentos de fatura) permanecem em `createdAt`.
 */
export function getTransactionAccountingDate(
  tx: {
    dueDate?: string | Date | null;
    createdAt: string | Date;
    creditCardId?: string | null;
    accountId?: string | null;
  },
  closingDay: number,
  dueDay: number,
  mode: CreditCardDateMode = DEFAULT_CARD_DATE_MODE
): Date {
  if (!tx.creditCardId || tx.accountId || mode === 'purchase') {
    return new Date(tx.createdAt);
  }

  const txDueDate = getTxDueDate(tx, closingDay, dueDay);
  if (mode === 'due') {
    return txDueDate;
  }

  return getCardClosingDateFromDueDate(txDueDate, closingDay, dueDay);
}

