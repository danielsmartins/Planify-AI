'use server';

import { db } from '@/db';
import { transactions, installments, creditCards, accounts, users, categories } from '@/db/schema';
import { getSession } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { eq, and } from 'drizzle-orm';
import { extractFinancialData } from '@/lib/gemini';
import { transactionSchema, installmentPurchaseSchema, onboardingSchema } from '@/lib/validations';
import type { z } from 'zod';

import { cookies } from 'next/headers';
import {
  calculateCreditCardDate as calcCCDate,
  parseCreditCardDateMode,
  CARD_VIEW_MODE_COOKIE,
  type CreditCardDateMode,
} from '@/lib/credit-card-helpers';

export async function calculateCreditCardDate(baseDate: Date, closingDay: number, dueDay: number): Promise<Date> {
  return calcCCDate(baseDate, closingDay, dueDay);
}


export async function createTransaction(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: 'Not authenticated' };

  // Parse and validate with Zod
  const rawData = Object.fromEntries(formData);
  const validation = transactionSchema.safeParse(rawData);
  if (!validation.success) {
    return { error: validation.error.issues[0].message };
  }
  const { description, amount, category, type, creditCardId, accountId, createdAt } = validation.data;

  // Validações obrigatórias impostas a partir de contas e carteiras
  if (type === 'income') {
    if (!accountId) {
      return { error: 'Uma receita (ganho) deve sempre estar atrelada a uma conta.' };
    }
    if (creditCardId) {
      return { error: 'Uma receita não pode ser lançada em um cartão de crédito.' };
    }
  } else if (type === 'expense') {
    if (!accountId && !creditCardId) {
      return { error: 'Uma despesa (gasto) deve estar atrelada a uma conta ou a um cartão de crédito.' };
    }
  }

  let txDueDate: Date | null = null;
  const parsedAmount = amount;

  // Se for despesa no cartão de crédito, validar obrigatoriamente a posse do cartão
  if (creditCardId) {
    const cardRes = await db.select().from(creditCards).where(
      and(eq(creditCards.id, creditCardId), eq(creditCards.userId, session.user.id))
    );
    if (cardRes.length === 0) {
      return { error: 'Cartão de crédito não encontrado ou não autorizado.' };
    }
    if (!accountId) {
      const card = cardRes[0];
      txDueDate = await calculateCreditCardDate(createdAt, Number(card.closingDay), Number(card.dueDay));
    }
  }

  // Se houver conta associada, validar obrigatoriamente a posse da conta
  if (accountId) {
    const accRes = await db.select().from(accounts).where(
      and(eq(accounts.id, accountId), eq(accounts.userId, session.user.id))
    );
    if (accRes.length === 0) {
      return { error: 'Conta bancária não encontrada ou não autorizada.' };
    }
    const acc = accRes[0];
    const currentBalance = parseFloat(acc.balance);
    const newBalance = type === 'income' ? currentBalance + parsedAmount : currentBalance - parsedAmount;
    
    await db.update(accounts)
      .set({ balance: newBalance.toString() })
      .where(and(eq(accounts.id, acc.id), eq(accounts.userId, session.user.id)));
  }

  await db.insert(transactions).values({
    userId: session.user.id,
    amount: amount.toString(),
    description: description,
    category: category,
    type: type,
    creditCardId: creditCardId || null,
    accountId: accountId || null,
    createdAt: createdAt,
    dueDate: txDueDate
  });

  revalidatePath('/');
  return { success: true };
}

export async function parseTransactionViaAI(text: string) {
  const session = await getSession();
  if (!session) return { error: 'Not authenticated' };

  if (!text || !text.trim()) return { error: 'Texto não pode ser vazio.' };

  try {
    const userCategories = await db.select().from(categories).where(eq(categories.userId, session.user.id));
    const categoryNames = userCategories.map(c => c.name);

    const extractedData = await extractFinancialData(text, categoryNames);
    if (!extractedData) return { error: 'Não consegui entender a transação. Tente ser mais claro, ex: "Uber 25 reais no Nubank".' };
    if (extractedData.amount == null || isNaN(Number(extractedData.amount)) || Number(extractedData.amount) <= 0) {
      return { error: 'Identifiquei a transação, mas não encontrei o valor. Tente incluir o valor, ex: "Uber 25 reais no Nubank".' };
    }

    return { success: true, data: extractedData };
  } catch (e: unknown) {
    if (e instanceof Error && e.message === 'RATE_LIMIT') {
      return { error: 'Limite grátis de Inteligência Artificial atingido. Tente novamente mais tarde.' };
    }
    return { error: 'Erro interno ao processar com IA.' };
  }
}

export async function addTransactionViaAI(text: string) {
  const session = await getSession();
  if (!session) return { error: 'Not authenticated' };

  if (!text) return { error: 'Texto não pode ser vazio.' };

  try {
    const extractedData = await extractFinancialData(text);
    if (!extractedData) return { error: 'Não consegui entender a transação. Tente ser mais claro, ex: "Uber 25 reais".' };
    if (extractedData.amount == null || isNaN(Number(extractedData.amount)) || Number(extractedData.amount) <= 0) {
      return { error: 'Identifiquei a transação, mas não encontrei o valor. Tente incluir o valor, ex: "Uber 25 reais".' };
    }

    // Buscar contas e cartões para associação automática
    const userAccounts = await db.select().from(accounts).where(eq(accounts.userId, session.user.id));
    const userCards = await db.select().from(creditCards).where(eq(creditCards.userId, session.user.id));

    let accountId: string | null = null;
    let creditCardId: string | null = null;
    const parsedAmount = Number(extractedData.amount);

    if (extractedData.type === 'income') {
      if (userAccounts.length === 0) {
        return { error: 'Você precisa ter pelo menos uma conta cadastrada para registrar receitas.' };
      }
      accountId = userAccounts[0].id;
    } else {
      // É despesa
      const isCredit = text.toLowerCase().includes('crédito') || text.toLowerCase().includes('cartão') || extractedData.isInstallment;
      if (isCredit && userCards.length > 0) {
        creditCardId = userCards[0].id;
      } else if (userAccounts.length > 0) {
        accountId = userAccounts[0].id;
      } else if (userCards.length > 0) {
        creditCardId = userCards[0].id;
      } else {
        return { error: 'Você precisa cadastrar pelo menos uma conta ou cartão de crédito para registrar despesas.' };
      }
    }

    // Se associou a uma conta, atualiza o saldo
    if (accountId) {
      const acc = userAccounts.find(a => a.id === accountId);
      if (acc) {
        const currentBalance = parseFloat(acc.balance);
        const newBalance = extractedData.type === 'income' ? currentBalance + parsedAmount : currentBalance - parsedAmount;
        await db.update(accounts).set({ balance: newBalance.toString() }).where(
          and(eq(accounts.id, accountId), eq(accounts.userId, session.user.id))
        );
      }
    }

    const txDate = new Date();
    let txDueDate: Date | null = null;
    if (creditCardId && !accountId) {
      const card = userCards.find(c => c.id === creditCardId);
      if (card) {
        txDueDate = await calculateCreditCardDate(txDate, Number(card.closingDay), Number(card.dueDay));
      }
    }

    await db.insert(transactions).values({
      userId: session.user.id,
      amount: parsedAmount.toString(),
      description: extractedData.description,
      category: extractedData.category,
      type: extractedData.type as "income" | "expense",
      accountId,
      creditCardId,
      createdAt: txDate,
      dueDate: txDueDate
    });

    revalidatePath('/');
    return { success: true, data: extractedData };
  } catch (e: unknown) {
    if (e instanceof Error && e.message === 'RATE_LIMIT') {
      return { error: 'Limite grátis de Inteligência Artificial atingido. Tente novamente mais tarde.' };
    }
    return { error: 'Erro interno ao processar com IA.' };
  }
}

export async function deleteTransaction(id: string) {
  const session = await getSession();
  if (!session) return { error: 'Not authenticated' };

  const txRes = await db.select().from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, session.user.id)));
  
  if (txRes.length > 0) {
    const tx = txRes[0];
    
    // Se tinha uma conta atrelada, desfazer a operação no saldo
    if (tx.accountId) {
      const accRes = await db.select().from(accounts).where(
        and(eq(accounts.id, tx.accountId), eq(accounts.userId, session.user.id))
      );
      if (accRes.length > 0) {
        const acc = accRes[0];
        const currentBalance = parseFloat(acc.balance);
        const parsedAmount = parseFloat(tx.amount);
        // Desfazer: se era despesa, soma de volta. Se era receita, subtrai de volta.
        const newBalance = tx.type === 'expense' ? currentBalance + parsedAmount : currentBalance - parsedAmount;
        
        await db.update(accounts).set({ balance: newBalance.toString() }).where(
          and(eq(accounts.id, tx.accountId), eq(accounts.userId, session.user.id))
        );
      }
    }

    await db.delete(transactions).where(
      and(
        eq(transactions.id, id),
        eq(transactions.userId, session.user.id)
      )
    );
  }

  revalidatePath('/');
  return { success: true };
}

export async function updateTransaction(id: string, formData: FormData) {
  const session = await getSession();
  if (!session) return { error: 'Not authenticated' };

  // Parse and validate with Zod
  const rawData = Object.fromEntries(formData);
  const validation = transactionSchema.pick({
    amount: true,
    description: true,
    category: true,
    createdAt: true,
  }).safeParse(rawData);
  if (!validation.success) {
    return { error: validation.error.issues[0].message };
  }
  const { description, amount, category, createdAt } = validation.data;

  // Buscar a transação existente para saber se é cartão de crédito
  const existingTx = await db.select().from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, session.user.id)));
  let txDueDate = createdAt;

  if (existingTx.length > 0) {
    const tx = existingTx[0];
    if (tx.creditCardId && !tx.accountId) {
      const cardRes = await db.select().from(creditCards).where(
        and(eq(creditCards.id, tx.creditCardId), eq(creditCards.userId, session.user.id))
      );
      if (cardRes.length > 0) {
        const card = cardRes[0];
        txDueDate = await calculateCreditCardDate(createdAt, Number(card.closingDay), Number(card.dueDay));
      }
    }
  }

  await db.update(transactions).set({
    amount: amount.toString(),
    description: description,
    category: category,
    createdAt: createdAt,
    dueDate: txDueDate,
  }).where(
    and(
      eq(transactions.id, id),
      eq(transactions.userId, session.user.id)
    )
  );

  revalidatePath('/');
  revalidatePath('/transactions');
  return { success: true };
}

export async function createInstallmentPurchase(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: 'Not authenticated' };

  // Parse and validate with Zod
  const rawData = Object.fromEntries(formData);
  const validation = installmentPurchaseSchema.safeParse(rawData);
  if (!validation.success) {
    return { error: validation.error.issues[0].message };
  }
  const { description, amount, category, installmentsCount, currentInstallment, creditCardId, createdAt } = validation.data;

  const accountId = formData.get('accountId') as string | null;

  if (currentInstallment > installmentsCount) {
    return { error: 'A parcela atual não pode ser maior que o total de parcelas.' };
  }

  // 1. Validar posse obrigatória do cartão de crédito
  const cardRes = await db.select().from(creditCards).where(
    and(eq(creditCards.id, creditCardId), eq(creditCards.userId, session.user.id))
  );
  if (cardRes.length === 0) {
    return { error: 'Cartão de crédito não encontrado ou não autorizado.' };
  }
  const cardClosingDay = Number(cardRes[0].closingDay);
  const cardDueDay = Number(cardRes[0].dueDay);

  // 2. Se houver conta associada, validar posse antes de criar
  let accToUpdate: typeof accounts.$inferSelect | null = null;
  if (accountId) {
    const accRes = await db.select().from(accounts).where(
      and(eq(accounts.id, accountId), eq(accounts.userId, session.user.id))
    );
    if (accRes.length === 0) {
      return { error: 'Conta associada não encontrada ou não autorizada.' };
    }
    accToUpdate = accRes[0];
  }

  const totalAmount = amount * installmentsCount;

  // Insert master installment record
  const [installment] = await db.insert(installments).values({
    userId: session.user.id,
    description,
    category,
    totalAmount: totalAmount.toString(),
    installmentsCount: installmentsCount.toString(),
    creditCardId: creditCardId || null,
    createdAt: createdAt,
  }).returning({ id: installments.id });

  // Desconta o valor da parcela atual do saldo da conta vinculada
  if (accToUpdate) {
    const currentBalance = parseFloat(accToUpdate.balance);
    const newBalance = currentBalance - amount;
    await db.update(accounts).set({ balance: newBalance.toString() }).where(
      and(eq(accounts.id, accToUpdate.id), eq(accounts.userId, session.user.id))
    );
  }

  // Generate transactions for the remaining installments
  const txValues = [];
  const now = new Date(createdAt);
  const paidCount = currentInstallment - 1;
  now.setMonth(now.getMonth() - paidCount);
  
  let firstTxDate = new Date(now);
  if (cardClosingDay > 0 && cardDueDay > 0) {
    firstTxDate = await calculateCreditCardDate(now, cardClosingDay, cardDueDay);
  }
  
  for (let i = currentInstallment; i <= installmentsCount; i++) {
    const createdAtDate = new Date(now);
    createdAtDate.setMonth(now.getMonth() + (i - 1));
    
    const dueDateDate = new Date(firstTxDate);
    dueDateDate.setMonth(firstTxDate.getMonth() + (i - 1));
    
    txValues.push({
      userId: session.user.id,
      amount: amount.toString(),
      description: `${description} (${i}/${installmentsCount})`,
      category: category,
      type: 'expense' as const,
      installmentId: installment.id,
      creditCardId: creditCardId || null,
      accountId: accountId || null,
      createdAt: createdAtDate,
      dueDate: dueDateDate,
    });
  }

  if (txValues.length > 0) {
    await db.insert(transactions).values(txValues);
  }

  revalidatePath('/');
  revalidatePath('/installments');
  return { success: true };
}

export async function completeOnboarding(rawData: z.infer<typeof onboardingSchema>) {
  const session = await getSession();
  if (!session) return { error: 'Não autorizado' };

  // Parse and validate with Zod
  const validation = onboardingSchema.safeParse(rawData);
  if (!validation.success) {
    return { error: validation.error.issues[0].message };
  }
  const data = validation.data;

  try {
    // 1. Criar a conta bancária inicial com o saldo informado
    const [newAccount] = await db.insert(accounts).values({
      userId: session.user.id,
      name: data.account.name,
      type: data.account.type,
      color: data.account.color,
      balance: data.account.balance.toString(),
    }).returning();

    // 2. Criar os cartões de crédito (se houver) e mapear os IDs gerados
    const insertedCards: Record<string, string> = {};
    if (data.creditCards && data.creditCards.length > 0) {
      for (const card of data.creditCards) {
        const [newCard] = await db.insert(creditCards).values({
          userId: session.user.id,
          name: card.name,
          color: card.color,
          closingDay: card.closingDay.toString(),
          dueDay: card.dueDay.toString(),
          limitAmount: card.limitAmount.toString(),
          brand: card.brand || 'mastercard',
        }).returning();
        insertedCards[card.name] = newCard.id;
      }
    }

    // 3. Atualizar as categorias do usuário
    // Primeiro, deletar as categorias padrão associadas a esse usuário para evitar duplicados
    await db.delete(categories).where(eq(categories.userId, session.user.id));
    
    // Inserir as novas categorias com limites definidos
    if (data.categories && data.categories.length > 0) {
      const categoryValues = data.categories.map(cat => ({
        userId: session.user.id,
        name: cat.name,
        color: cat.color,
        monthlyLimit: cat.monthlyLimit.toString(),
      }));
      await db.insert(categories).values(categoryValues);
    }

    // 4. Criar os gastos listados (se houver)
    if (data.expenses && data.expenses.length > 0) {
      const txValues = [];
      for (const exp of data.expenses) {
        const dateObj = exp.date ? new Date(exp.date) : new Date();
        const finalDate = isNaN(dateObj.getTime()) ? new Date() : dateObj;
        
        let targetAccountId: string | null = null;
        let targetCreditCardId: string | null = null;

        if (exp.paymentType === 'card' && exp.paymentTargetName) {
          targetCreditCardId = insertedCards[exp.paymentTargetName] || null;
        } else {
          targetAccountId = newAccount.id;
        }

        txValues.push({
          userId: session.user.id,
          amount: exp.amount.toString(),
          description: exp.description,
          category: exp.category || 'Outros',
          type: 'expense' as const,
          accountId: targetAccountId,
          creditCardId: targetCreditCardId,
          createdAt: finalDate,
        });
      }
      if (txValues.length > 0) {
        await db.insert(transactions).values(txValues);
      }
    }

    // 5. Atualizar o status de onboardingCompleted do usuário
    await db.update(users)
      .set({ onboardingCompleted: true })
      .where(eq(users.id, session.user.id));

    revalidatePath('/');
    revalidatePath('/accounts');
    revalidatePath('/cards');
    revalidatePath('/categories');
    revalidatePath('/transactions');
    return { success: true };
  } catch (e) {
    console.error('Erro no onboarding:', e);
    return { error: 'Erro ao salvar os dados iniciais. Tente novamente.' };
  }
}

export async function skipOnboarding() {
  const session = await getSession();
  if (!session) return { error: 'Não autorizado' };

  try {
    await db.update(users)
      .set({ onboardingCompleted: true })
      .where(eq(users.id, session.user.id));

    revalidatePath('/');
    return { success: true };
  } catch (e) {
    console.error('Erro ao pular o onboarding:', e);
    return { error: 'Erro ao pular o passo a passo.' };
  }
}

export async function setCardViewMode(mode: CreditCardDateMode) {
  const session = await getSession();
  if (!session) return { error: 'Not authenticated' };

  const validMode = parseCreditCardDateMode(mode);
  if (!validMode) {
    return { error: 'Modo de visualização inválido.' };
  }

  const cookieStore = await cookies();
  cookieStore.set(CARD_VIEW_MODE_COOKIE, validMode, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });

  revalidatePath('/');
  return { success: true, mode: validMode };
}
