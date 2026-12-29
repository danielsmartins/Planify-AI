'use server';

import { db } from '@/db';
import { subscriptions, accounts, creditCards, transactions } from '@/db/schema';
import { getSession } from '@/lib/auth';
import { eq, and } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { subscriptionSchema } from '@/lib/validations';
import { parseCalendarDateToNoon } from '@/lib/subscription-helpers';

export async function addSubscription(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: 'Não autorizado' };

  // Parse and validate with Zod
  const rawData = Object.fromEntries(formData);
  const validation = subscriptionSchema.safeParse(rawData);
  if (!validation.success) {
    return { error: validation.error.issues[0].message };
  }
  const { name, amount, category, billingCycle, nextBillingDate, accountId, creditCardId, color } = validation.data;

  if (accountId && creditCardId) {
    return { error: 'Escolha apenas um cartão de crédito ou uma conta bancária.' };
  }

  // Validar se a conta informada pertence ao usuário autenticado
  if (accountId) {
    const accRes = await db.select().from(accounts).where(
      and(eq(accounts.id, accountId), eq(accounts.userId, session.user.id))
    );
    if (accRes.length === 0) {
      return { error: 'Conta selecionada não encontrada ou não autorizada.' };
    }
  }

  // Validar se o cartão de crédito informado pertence ao usuário autenticado
  if (creditCardId) {
    const cardRes = await db.select().from(creditCards).where(
      and(eq(creditCards.id, creditCardId), eq(creditCards.userId, session.user.id))
    );
    if (cardRes.length === 0) {
      return { error: 'Cartão de crédito selecionado não encontrado ou não autorizado.' };
    }
  }

  await db.insert(subscriptions).values({
    userId: session.user.id,
    name,
    amount: amount.toString(),
    category,
    billingCycle,
    nextBillingDate,
    accountId: accountId || null,
    creditCardId: creditCardId || null,
    color,
    status: 'active'
  });

  revalidatePath('/subscriptions');
  revalidatePath('/');
  return { success: true };
}

export async function promoteTransactionToSubscription(transactionId: string, formData: FormData) {
  const session = await getSession();
  if (!session) return { error: 'Não autorizado' };

  const rawData = Object.fromEntries(formData);
  const rawNextDate = rawData.nextBillingDate;
  const validation = subscriptionSchema
    .omit({ accountId: true, creditCardId: true })
    .safeParse(rawData);

  if (!validation.success) {
    return { error: validation.error.issues[0].message };
  }

  const { name, amount, category, billingCycle, color } = validation.data;
  const parsedNextBillingDate = parseCalendarDateToNoon(
    typeof rawNextDate === 'string' ? rawNextDate : validation.data.nextBillingDate
  );

  if (isNaN(parsedNextBillingDate.getTime())) {
    return { error: 'Data da próxima cobrança inválida.' };
  }

  const txRes = await db.select()
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), eq(transactions.userId, session.user.id)));

  if (txRes.length === 0) {
    return { error: 'Transação não encontrada ou não autorizada.' };
  }

  const tx = txRes[0];
  if (tx.type !== 'expense') {
    return { error: 'Apenas despesas podem ser adicionadas ao gestor de assinaturas.' };
  }

  if (tx.accountId && tx.creditCardId) {
    return { error: 'Pagamentos de fatura não podem ser transformados em assinatura.' };
  }

  if (!tx.accountId && !tx.creditCardId) {
    return { error: 'A transação precisa estar vinculada a um cartão ou conta.' };
  }

  const activeSubs = await db.select()
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, session.user.id), eq(subscriptions.status, 'active')));

  const normalizedName = name.trim().toLowerCase();
  if (activeSubs.some((s) => s.name.trim().toLowerCase() === normalizedName)) {
    return { error: 'Já existe uma assinatura ativa com este nome.' };
  }

  await db.insert(subscriptions).values({
    userId: session.user.id,
    name: name.trim(),
    amount: amount.toString(),
    category,
    billingCycle,
    nextBillingDate: parsedNextBillingDate,
    creditCardId: tx.creditCardId || null,
    accountId: tx.creditCardId ? null : (tx.accountId || null),
    color,
    status: 'active',
  });

  revalidatePath('/subscriptions');
  revalidatePath('/');
  revalidatePath('/transactions');
  return { success: true };
}

export async function deleteSubscription(id: string) {
  const session = await getSession();
  if (!session) return { error: 'Não autorizado' };

  await db.delete(subscriptions)
    .where(and(eq(subscriptions.id, id), eq(subscriptions.userId, session.user.id)));

  revalidatePath('/subscriptions');
  revalidatePath('/');
  return { success: true };
}

export async function toggleSubscriptionStatus(id: string, currentStatus: string) {
  const session = await getSession();
  if (!session) return { error: 'Não autorizado' };

  const newStatus = currentStatus === 'active' ? 'canceled' : 'active';

  await db.update(subscriptions)
    .set({ status: newStatus })
    .where(and(eq(subscriptions.id, id), eq(subscriptions.userId, session.user.id)));

  revalidatePath('/subscriptions');
  revalidatePath('/');
  return { success: true };
}
