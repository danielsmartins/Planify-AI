import { describe, it, expect } from 'vitest';
import {
  calculateCreditCardDate,
  getInvoiceDueDateForDate,
  getInvoiceKey,
  formatInvoiceMonthYear,
  getTxDueDate,
  getInvoiceDueDateFromKey,
  parseCreditCardDateMode,
  getCardCompetenceDateFromDueDate,
  getTransactionAccountingDate,
} from './credit-card-helpers';

describe('credit-card-helpers', () => {
  it('calculates transaction due date correctly when dueDay < closingDay', () => {
    // Nubank: fecha dia 25, vence dia 05 do mês seguinte
    const txJuly10 = new Date(2026, 6, 10); // 10 de Julho
    const dueJuly10 = calculateCreditCardDate(txJuly10, 25, 5);
    expect(dueJuly10.getFullYear()).toBe(2026);
    expect(dueJuly10.getMonth()).toBe(7); // Agosto (index 7)
    expect(dueJuly10.getDate()).toBe(5);

    const txJuly28 = new Date(2026, 6, 28); // 28 de Julho
    const dueJuly28 = calculateCreditCardDate(txJuly28, 25, 5);
    expect(dueJuly28.getFullYear()).toBe(2026);
    expect(dueJuly28.getMonth()).toBe(8); // Setembro (index 8)
    expect(dueJuly28.getDate()).toBe(5);
  });

  it('calculates current active invoice due date on today date', () => {
    // Se hoje é 04/08, fechamento 25, vencimento 05:
    // A fatura que vence dia 05/08 ainda não venceu, então a fatura atual é 05/08.
    const todayAug4 = new Date(2026, 7, 4);
    const activeInvoiceDue = getInvoiceDueDateForDate(todayAug4, 25, 5);
    expect(activeInvoiceDue.getFullYear()).toBe(2026);
    expect(activeInvoiceDue.getMonth()).toBe(7); // Agosto
    expect(activeInvoiceDue.getDate()).toBe(5);
    expect(getInvoiceKey(activeInvoiceDue)).toBe('2026-08');

    // Se hoje é 06/08 (> 05/08), a fatura de 05/08 já venceu ontem, então a fatura atual a vencer passa a ser 05/09.
    const todayAug6 = new Date(2026, 7, 6);
    const activeInvoiceDueAug6 = getInvoiceDueDateForDate(todayAug6, 25, 5);
    expect(activeInvoiceDueAug6.getFullYear()).toBe(2026);
    expect(activeInvoiceDueAug6.getMonth()).toBe(8); // Setembro
    expect(activeInvoiceDueAug6.getDate()).toBe(5);
    expect(getInvoiceKey(activeInvoiceDueAug6)).toBe('2026-09');
  });

  it('calculates due date when dueDay > closingDay', () => {
    // Fechamento 10, vencimento 20 (mesmo mês)
    const txJuly5 = new Date(2026, 6, 5);
    const dueJuly5 = calculateCreditCardDate(txJuly5, 10, 20);
    expect(dueJuly5.getFullYear()).toBe(2026);
    expect(dueJuly5.getMonth()).toBe(6); // Julho
    expect(dueJuly5.getDate()).toBe(20);

    const txJuly15 = new Date(2026, 6, 15);
    const dueJuly15 = calculateCreditCardDate(txJuly15, 10, 20);
    expect(dueJuly15.getFullYear()).toBe(2026);
    expect(dueJuly15.getMonth()).toBe(7); // Agosto
    expect(dueJuly15.getDate()).toBe(20);
  });

  it('formats invoice key correctly', () => {
    expect(formatInvoiceMonthYear('2026-08')).toBe('Agosto de 2026');
    expect(formatInvoiceMonthYear('2026-12')).toBe('Dezembro de 2026');
  });

  it('calculates due date from invoice key YYYY-MM', () => {
    const dueDateAug = getInvoiceDueDateFromKey('2026-08', 12);
    expect(dueDateAug.getFullYear()).toBe(2026);
    expect(dueDateAug.getMonth()).toBe(7); // Agosto
    expect(dueDateAug.getDate()).toBe(12);

    const dueDateFebShort = getInvoiceDueDateFromKey('2026-02', 31);
    expect(dueDateFebShort.getFullYear()).toBe(2026);
    expect(dueDateFebShort.getMonth()).toBe(1); // Fevereiro
    expect(dueDateFebShort.getDate()).toBe(28); // Clamped to 28
  });

  it('assigns purchase after closing day to the next invoice (e.g. July 18 purchase on Nubank closes Aug 5, due Aug 12)', () => {
    // Nubank: Fechamento dia 05, Vencimento dia 12
    // Compra em 18 de Julho (após 05/07) pertence à fatura que fecha em 05/08 e vence em 12/08 (Fatura de Agosto)
    const tx = { createdAt: '2026-07-18T12:00:00.000Z', dueDate: null };
    const dueDate = getTxDueDate(tx, 5, 12);
    expect(dueDate.getFullYear()).toBe(2026);
    expect(dueDate.getMonth()).toBe(7); // Agosto (index 7)
    expect(dueDate.getDate()).toBe(12);
    expect(getInvoiceKey(dueDate)).toBe('2026-08');

    // Quando a transação já tem dueDate explícito
    const txWithDueDate = { createdAt: '2026-07-18T12:00:00.000Z', dueDate: '2026-08-12T12:00:00.000Z' };
    const explicitDueDate = getTxDueDate(txWithDueDate, 5, 12);
    expect(explicitDueDate.getFullYear()).toBe(2026);
    expect(explicitDueDate.getMonth()).toBe(7);
    expect(explicitDueDate.getDate()).toBe(12);
  });

  describe('parseCreditCardDateMode', () => {
    it('accepts valid modes, maps legacy closing to competence, and rejects invalid values', () => {
      expect(parseCreditCardDateMode('competence')).toBe('competence');
      expect(parseCreditCardDateMode('closing')).toBe('competence');
      expect(parseCreditCardDateMode('due')).toBe('due');
      expect(parseCreditCardDateMode('purchase')).toBe('purchase');
      expect(parseCreditCardDateMode(['due', 'purchase'])).toBe('due');
      expect(parseCreditCardDateMode('invalid')).toBeNull();
      expect(parseCreditCardDateMode(null)).toBeNull();
      expect(parseCreditCardDateMode(undefined)).toBeNull();
    });
  });

  describe('getCardCompetenceDateFromDueDate', () => {
    it('always subtracts one calendar month from dueDate, handling year rollover', () => {
      const febDue = new Date(2027, 1, 10, 12, 0, 0); // 10/02/2027
      const janCompetence = getCardCompetenceDateFromDueDate(febDue);
      expect(janCompetence.getFullYear()).toBe(2027);
      expect(janCompetence.getMonth()).toBe(0); // Janeiro
      expect(janCompetence.getDate()).toBe(10);

      const janDue = new Date(2027, 0, 12, 12, 0, 0); // 12/01/2027
      const decCompetence = getCardCompetenceDateFromDueDate(janDue);
      expect(decCompetence.getFullYear()).toBe(2026);
      expect(decCompetence.getMonth()).toBe(11); // Dezembro
      expect(decCompetence.getDate()).toBe(12);
    });

    it('clamps day to the last day of shorter months', () => {
      const marDue = new Date(2026, 2, 31, 12, 0, 0); // 31/03/2026
      const febCompetence = getCardCompetenceDateFromDueDate(marDue);
      expect(febCompetence.getFullYear()).toBe(2026);
      expect(febCompetence.getMonth()).toBe(1); // Fevereiro
      expect(febCompetence.getDate()).toBe(28);
    });
  });

  describe('getTransactionAccountingDate', () => {
    it('routes a purchase made after closing day to Dec (purchase), Jan (competence), or Feb (due)', () => {
      // Cartão Amazon fecha dia 26, vence dia 10 -> compra em 28/12 vence em 10/02/2027
      const tx = {
        createdAt: new Date(2026, 11, 28, 12, 0, 0),
        dueDate: null,
        creditCardId: 'card-amazon',
        accountId: null,
      };

      const competenceDate = getTransactionAccountingDate(tx, 26, 10, 'competence');
      expect(getInvoiceKey(competenceDate)).toBe('2027-01');

      const dueDate = getTransactionAccountingDate(tx, 26, 10, 'due');
      expect(getInvoiceKey(dueDate)).toBe('2027-02');

      const purchaseDate = getTransactionAccountingDate(tx, 26, 10, 'purchase');
      expect(getInvoiceKey(purchaseDate)).toBe('2026-12');
    });

    it('places cards due in Jan into Dec (competence) regardless of closingDay vs dueDay', () => {
      // Amazon (fecha 26, vence 10)
      const amazonTx = {
        createdAt: new Date(2026, 11, 2, 12, 0, 0),
        dueDate: new Date(2027, 0, 10, 12, 0, 0),
        creditCardId: 'card-amazon',
        accountId: null,
      };
      // Nubank (fecha 5, vence 12 -> dueDay > closingDay)
      const nubankTx = {
        createdAt: new Date(2026, 11, 12, 12, 0, 0),
        dueDate: new Date(2027, 0, 12, 12, 0, 0),
        creditCardId: 'card-nubank',
        accountId: null,
      };
      // Mercado Pago (fecha 2, vence 7 -> dueDay > closingDay)
      const mpTx = {
        createdAt: new Date(2026, 11, 4, 12, 0, 0),
        dueDate: new Date(2027, 0, 7, 12, 0, 0),
        creditCardId: 'card-mp',
        accountId: null,
      };

      expect(getInvoiceKey(getTransactionAccountingDate(amazonTx, 26, 10, 'competence'))).toBe('2026-12');
      expect(getInvoiceKey(getTransactionAccountingDate(nubankTx, 5, 12, 'competence'))).toBe('2026-12');
      expect(getInvoiceKey(getTransactionAccountingDate(mpTx, 2, 7, 'competence'))).toBe('2026-12');

      expect(getInvoiceKey(getTransactionAccountingDate(amazonTx, 26, 10, 'due'))).toBe('2027-01');
      expect(getInvoiceKey(getTransactionAccountingDate(nubankTx, 5, 12, 'due'))).toBe('2027-01');
      expect(getInvoiceKey(getTransactionAccountingDate(mpTx, 2, 7, 'due'))).toBe('2027-01');
    });

    it('always keeps non-card transactions and invoice payments on createdAt', () => {
      const accountTx = {
        createdAt: new Date(2026, 11, 28, 12, 0, 0),
        dueDate: new Date(2027, 1, 5, 12, 0, 0),
        creditCardId: null,
        accountId: 'acc-1',
      };
      const invoicePaymentTx = {
        createdAt: new Date(2026, 11, 28, 12, 0, 0),
        dueDate: new Date(2027, 1, 5, 12, 0, 0),
        creditCardId: 'card-amazon',
        accountId: 'acc-1',
      };

      for (const mode of ['competence', 'due', 'purchase'] as const) {
        expect(getInvoiceKey(getTransactionAccountingDate(accountTx, 25, 5, mode))).toBe('2026-12');
        expect(getInvoiceKey(getTransactionAccountingDate(invoicePaymentTx, 25, 5, mode))).toBe('2026-12');
      }
    });
  });
});

