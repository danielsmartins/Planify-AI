import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  addSubscription,
  promoteTransactionToSubscription,
  deleteSubscription,
  toggleSubscriptionStatus,
} from './actions';
import { db } from '@/db';
import { getSession } from '@/lib/auth';

vi.mock('@/lib/auth', () => ({
  getSession: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/db', () => ({
  db: {
    insert: vi.fn(),
    select: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('Subscriptions Actions Security', () => {
  const mockUser = { id: 'user-123', name: 'Daniel', email: 'daniel@example.com' };
  const mockSession = { user: mockUser, expires: '2026-12-31' };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('addSubscription', () => {
    it('returns unauthorized error if session is null', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(null);
      const formData = new FormData();
      const res = await addSubscription(formData);
      expect(res).toEqual({ error: 'Não autorizado' });
    });

    it('rejects subscription if accountId belongs to another user', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      const whereAcc = vi.fn().mockResolvedValueOnce([]); // not found or not owned
      const fromAcc = vi.fn().mockReturnValueOnce({ where: whereAcc });
      vi.mocked(db.select).mockReturnValueOnce({ from: fromAcc } as unknown as ReturnType<typeof db.select>);

      const formData = new FormData();
      formData.append('name', 'Netflix');
      formData.append('amount', '55.90');
      formData.append('category', 'Streaming');
      formData.append('billingCycle', 'monthly');
      formData.append('nextBillingDate', '2026-11-10');
      formData.append('accountId', '550e8400-e29b-41d4-a716-446655440000');

      const res = await addSubscription(formData);
      expect(res).toEqual({ error: 'Conta selecionada não encontrada ou não autorizada.' });
    });

    it('rejects subscription if creditCardId belongs to another user', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      const whereCard = vi.fn().mockResolvedValueOnce([]); // not found or not owned
      const fromCard = vi.fn().mockReturnValueOnce({ where: whereCard });
      vi.mocked(db.select).mockReturnValueOnce({ from: fromCard } as unknown as ReturnType<typeof db.select>);

      const formData = new FormData();
      formData.append('name', 'Spotify');
      formData.append('amount', '34.90');
      formData.append('category', 'Streaming');
      formData.append('billingCycle', 'monthly');
      formData.append('nextBillingDate', '2026-11-10');
      formData.append('creditCardId', '550e8400-e29b-41d4-a716-446655440001');

      const res = await addSubscription(formData);
      expect(res).toEqual({ error: 'Cartão de crédito selecionado não encontrado ou não autorizado.' });
    });

    it('persists subscription when resources belong to the user', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);

      const whereAcc = vi.fn().mockResolvedValueOnce([{ id: '550e8400-e29b-41d4-a716-446655440000' }]);
      const fromAcc = vi.fn().mockReturnValueOnce({ where: whereAcc });
      vi.mocked(db.select).mockReturnValueOnce({ from: fromAcc } as unknown as ReturnType<typeof db.select>);

      const valuesMock = vi.fn().mockResolvedValueOnce(undefined);
      vi.mocked(db.insert).mockReturnValueOnce({ values: valuesMock } as unknown as ReturnType<typeof db.insert>);

      const formData = new FormData();
      formData.append('name', 'Netflix');
      formData.append('amount', '55.90');
      formData.append('category', 'Streaming');
      formData.append('billingCycle', 'monthly');
      formData.append('nextBillingDate', '2026-11-10');
      formData.append('accountId', '550e8400-e29b-41d4-a716-446655440000');

      const res = await addSubscription(formData);
      expect(res).toEqual({ success: true });
      expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({
        userId: 'user-123',
        name: 'Netflix',
        amount: '55.9',
      }));
    });

    it('rejects subscription when both accountId and creditCardId are provided', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);

      const formData = new FormData();
      formData.append('name', 'Plano Vivo');
      formData.append('amount', '59.90');
      formData.append('category', 'Assinaturas');
      formData.append('billingCycle', 'monthly');
      formData.append('nextBillingDate', '2027-01-15');
      formData.append('accountId', '550e8400-e29b-41d4-a716-446655440000');
      formData.append('creditCardId', '550e8400-e29b-41d4-a716-446655440001');

      const res = await addSubscription(formData);
      expect(res).toEqual({ error: 'Escolha apenas um cartão de crédito ou uma conta bancária.' });
    });
  });

  describe('promoteTransactionToSubscription', () => {
    const buildFormData = (overrides: Record<string, string> = {}) => {
      const fd = new FormData();
      fd.append('name', overrides.name ?? 'Plano Vivo');
      fd.append('amount', overrides.amount ?? '59.90');
      fd.append('category', overrides.category ?? 'Telefonia');
      fd.append('billingCycle', overrides.billingCycle ?? 'monthly');
      fd.append('nextBillingDate', overrides.nextBillingDate ?? '2027-01-20');
      fd.append('color', overrides.color ?? '#8b5cf6');
      return fd;
    };

    it('returns unauthorized when session is null', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(null);
      const res = await promoteTransactionToSubscription('tx-1', buildFormData());
      expect(res).toEqual({ error: 'Não autorizado' });
    });

    it('rejects when transaction is not found or not owned by user', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      const whereTx = vi.fn().mockResolvedValueOnce([]);
      vi.mocked(db.select).mockReturnValueOnce({ from: vi.fn().mockReturnValueOnce({ where: whereTx }) } as unknown as ReturnType<typeof db.select>);

      const res = await promoteTransactionToSubscription('tx-1', buildFormData());
      expect(res).toEqual({ error: 'Transação não encontrada ou não autorizada.' });
    });

    it('rejects income transactions and invoice payments', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      vi.mocked(db.select).mockReturnValueOnce({
        from: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockResolvedValueOnce([{
            id: 'tx-1',
            type: 'income',
            accountId: 'acc-1',
            creditCardId: null,
          }]),
        }),
      } as unknown as ReturnType<typeof db.select>);

      expect(await promoteTransactionToSubscription('tx-1', buildFormData())).toEqual({
        error: 'Apenas despesas podem ser adicionadas ao gestor de assinaturas.',
      });

      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      vi.mocked(db.select).mockReturnValueOnce({
        from: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockResolvedValueOnce([{
            id: 'tx-2',
            type: 'expense',
            accountId: 'acc-1',
            creditCardId: 'card-1',
          }]),
        }),
      } as unknown as ReturnType<typeof db.select>);

      expect(await promoteTransactionToSubscription('tx-2', buildFormData())).toEqual({
        error: 'Pagamentos de fatura não podem ser transformados em assinatura.',
      });
    });

    it('rejects duplicate active subscription with same name', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      vi.mocked(db.select)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValueOnce({
            where: vi.fn().mockResolvedValueOnce([{
              id: 'tx-1',
              type: 'expense',
              accountId: null,
              creditCardId: 'card-1',
            }]),
          }),
        } as unknown as ReturnType<typeof db.select>)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValueOnce({
            where: vi.fn().mockResolvedValueOnce([{ name: ' plano vivo ' }]),
          }),
        } as unknown as ReturnType<typeof db.select>);

      const res = await promoteTransactionToSubscription('tx-1', buildFormData());
      expect(res).toEqual({ error: 'Já existe uma assinatura ativa com este nome.' });
    });

    it('creates active credit card subscription from existing expense', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      vi.mocked(db.select)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValueOnce({
            where: vi.fn().mockResolvedValueOnce([{
              id: 'tx-1',
              type: 'expense',
              accountId: null,
              creditCardId: 'card-1',
            }]),
          }),
        } as unknown as ReturnType<typeof db.select>)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValueOnce({
            where: vi.fn().mockResolvedValueOnce([]),
          }),
        } as unknown as ReturnType<typeof db.select>);

      const valuesMock = vi.fn().mockResolvedValueOnce(undefined);
      vi.mocked(db.insert).mockReturnValueOnce({ values: valuesMock } as unknown as ReturnType<typeof db.insert>);

      const res = await promoteTransactionToSubscription('tx-1', buildFormData());
      expect(res).toEqual({ success: true });
      expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({
        userId: 'user-123',
        name: 'Plano Vivo',
        amount: '59.9',
        category: 'Telefonia',
        billingCycle: 'monthly',
        creditCardId: 'card-1',
        accountId: null,
        status: 'active',
      }));
    });
  });

  describe('deleteSubscription', () => {
    it('deletes subscription with user ownership filter', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      const whereDel = vi.fn().mockResolvedValueOnce(undefined);
      vi.mocked(db.delete).mockReturnValueOnce({ where: whereDel } as unknown as ReturnType<typeof db.delete>);

      const res = await deleteSubscription('sub-1');
      expect(res).toEqual({ success: true });
      expect(db.delete).toHaveBeenCalled();
    });
  });

  describe('toggleSubscriptionStatus', () => {
    it('toggles subscription status between active and canceled', async () => {
      vi.mocked(getSession).mockResolvedValueOnce(mockSession as unknown as Awaited<ReturnType<typeof getSession>>);
      const whereUpd = vi.fn().mockResolvedValueOnce(undefined);
      const setUpd = vi.fn().mockReturnValueOnce({ where: whereUpd });
      vi.mocked(db.update).mockReturnValueOnce({ set: setUpd } as unknown as ReturnType<typeof db.update>);

      const res = await toggleSubscriptionStatus('sub-1', 'active');
      expect(res).toEqual({ success: true });
      expect(setUpd).toHaveBeenCalledWith({ status: 'canceled' });
    });
  });
});
