export type BillingCycle = 'monthly' | 'yearly';

/**
 * Converte uma string YYYY-MM-DD para Date ao meio-dia local,
 * evitando deslocamento de um dia por causa do fuso horário (UTC-3).
 */
export function parseCalendarDateToNoon(value: string | Date): Date {
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (match) {
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10) - 1;
      const day = parseInt(match[3], 10);
      return new Date(year, month, day, 12, 0, 0, 0);
    }
  }
  return new Date(value);
}

/**
 * Formata uma Date como YYYY-MM-DD usando o calendário local.
 */
export function formatDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Calcula a próxima data de cobrança (YYYY-MM-DD) a partir da data de uma transação existente,
 * avançando ciclo a ciclo até ficar estritamente após `referenceDate` e preservando o dia original
 * (limitado ao último dia de meses mais curtos).
 */
export function getNextBillingDate(
  baseDate: string | Date,
  billingCycle: BillingCycle = 'monthly',
  referenceDate: Date = new Date()
): string {
  const base = parseCalendarDateToNoon(baseDate);
  const startYear = base.getFullYear();
  const startMonth = base.getMonth();
  const originalDay = base.getDate();

  const refEndOfDay = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    23,
    59,
    59,
    999
  );

  let step = 1;
  while (step <= 240) {
    const totalMonths = billingCycle === 'yearly'
      ? startMonth + step * 12
      : startMonth + step;
    const targetYear = startYear + Math.floor(totalMonths / 12);
    const targetMonth = totalMonths % 12;
    const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    const clampedDay = Math.min(originalDay, daysInMonth);
    const candidate = new Date(targetYear, targetMonth, clampedDay, 12, 0, 0, 0);

    if (candidate > refEndOfDay) {
      return formatDateInputValue(candidate);
    }
    step += 1;
  }

  return formatDateInputValue(base);
}
