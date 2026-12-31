import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { expect, test, describe, vi, beforeEach, afterEach } from 'vitest';
import { TransactionRow, DashboardFilters } from './TransactionRow';
import { setCardViewMode } from '@/app/actions';
import { promoteTransactionToSubscription } from '@/app/subscriptions/actions';

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => new URLSearchParams('month=2027-01&planned=true'),
}));

vi.mock('@/app/actions', () => ({
  deleteTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  setCardViewMode: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/app/subscriptions/actions', () => ({
  promoteTransactionToSubscription: vi.fn().mockResolvedValue({ success: true }),
}));

describe('TransactionRow component', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  test('renders income transaction correctly with positive sign and RECEBIDO badge', () => {
    render(
      <table>
        <tbody>
          <TransactionRow
            id="tx-1"
            date="20/07/2026"
            description="Salário Quinzena"
            category="Salário"
            amount="850.71"
            type="income"
            layout="table"
          />
        </tbody>
      </table>
    );

    expect(screen.getByText('Salário Quinzena')).toBeInTheDocument();
    expect(screen.getByText(/\+R\$\s*850,71/)).toBeInTheDocument();
    expect(screen.getByText('RECEBIDO')).toBeInTheDocument();
  });

  test('renders expense transaction correctly with minus sign and PAGO badge', () => {
    render(
      <table>
        <tbody>
          <TransactionRow
            id="tx-2"
            date="18/07/2026"
            description="Lanche"
            category="Alimentação"
            amount="14.75"
            type="expense"
            layout="table"
          />
        </tbody>
      </table>
    );

    expect(screen.getByText('Lanche')).toBeInTheDocument();
    expect(screen.getByText(/-R\$\s*14,75/)).toBeInTheDocument();
    expect(screen.getByText('PAGO')).toBeInTheDocument();
  });

  test('renders credit card invoice payment neutrally without minus sign and with LIQUIDADO badge', () => {
    render(
      <table>
        <tbody>
          <TransactionRow
            id="tx-3"
            date="07/08/2026"
            description="Pagamento de Fatura - Nubank"
            category="Pagamento de Fatura"
            amount="1100.88"
            type="expense"
            accountId="acc-1"
            creditCardId="card-1"
            layout="table"
          />
        </tbody>
      </table>
    );

    expect(screen.getByText('Pagamento de Fatura - Nubank')).toBeInTheDocument();
    expect(screen.getByText(/R\$\s*1\.100,88/)).toBeInTheDocument();
    expect(screen.queryByText(/-R\$\s*1\.100,88/)).not.toBeInTheDocument();
    expect(screen.getByText('LIQUIDADO')).toBeInTheDocument();
  });

  test('renders projected transaction with PREVISTO badge', () => {
    render(
      <table>
        <tbody>
          <TransactionRow
            id="tx-4"
            date="25/08/2026"
            description="Academia"
            category="Saúde"
            amount="89.90"
            type="expense"
            isProjected={true}
            layout="table"
          />
        </tbody>
      </table>
    );

    expect(screen.getByText('Academia')).toBeInTheDocument();
    expect(screen.getByText('PREVISTO')).toBeInTheDocument();
  });

  test('renders optional dueDateLabel below date on table layout', () => {
    render(
      <table>
        <tbody>
          <TransactionRow
            id="tx-5"
            date="28 de dez."
            createdAt="2026-12-28T12:00:00.000Z"
            dueDateLabel="Venc. 05/02"
            description="Aliança (1/12)"
            category="Compras"
            amount={42}
            type="expense"
            isPendingPayment={true}
            layout="table"
          />
        </tbody>
      </table>
    );

    expect(screen.getByText('28 de dez.')).toBeInTheDocument();
    expect(screen.getByText('Venc. 05/02')).toBeInTheDocument();
  });

  test('allows promoting a credit card expense to a subscription', async () => {
    render(
      <table>
        <tbody>
          <TransactionRow
            id="tx-vivo"
            date="20 de dez."
            createdAt="2026-12-20T12:00:00.000Z"
            description="Plano Vivo"
            category="Telefonia"
            amount={59.9}
            type="expense"
            creditCardId="card-1"
            creditCardName="Nubank"
            layout="table"
          />
        </tbody>
      </table>
    );

    const promoteBtn = screen.getByRole('button', { name: 'Adicionar às assinaturas' });
    fireEvent.click(promoteBtn);

    expect(screen.getByText('Adicionar às Assinaturas')).toBeInTheDocument();
    expect(screen.getAllByText('Crédito: Nubank')).toHaveLength(2);
    expect(screen.getByDisplayValue('Plano Vivo')).toBeInTheDocument();
    expect(screen.getByText(/Mantenha o nome igual à descrição/i)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    const dateInput = screen.getByDisplayValue(/^\d{4}-\d{2}-\d{2}$/);
    fireEvent.change(dateInput, { target: { value: '2026-12-20' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/pode duplicar esta despesa/i);

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Assinatura' }));

    await waitFor(() => {
      expect(promoteTransactionToSubscription).toHaveBeenCalledWith('tx-vivo', expect.any(FormData));
    });
    expect(await screen.findByText('Assinatura adicionada!')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver no Gestor' })).toHaveAttribute('href', '/subscriptions');
  });

  test('does not show promote button for income or invoice payments', () => {
    const { rerender } = render(
      <table>
        <tbody>
          <TransactionRow
            id="tx-inc"
            date="20 de dez."
            createdAt="2026-12-20T12:00:00.000Z"
            description="Salário"
            category="Salário"
            amount={3000}
            type="income"
            accountId="acc-1"
            layout="table"
          />
        </tbody>
      </table>
    );
    expect(screen.queryByRole('button', { name: 'Adicionar às assinaturas' })).not.toBeInTheDocument();

    rerender(
      <table>
        <tbody>
          <TransactionRow
            id="tx-pay"
            date="20 de dez."
            createdAt="2026-12-20T12:00:00.000Z"
            description="Pagamento de Fatura"
            category="Pagamento de Fatura"
            amount={1000}
            type="expense"
            accountId="acc-1"
            creditCardId="card-1"
            layout="table"
          />
        </tbody>
      </table>
    );
    expect(screen.queryByRole('button', { name: 'Adicionar às assinaturas' })).not.toBeInTheDocument();
  });
});

describe('DashboardFilters component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('renders card view mode selector with active option and persists selection', () => {
    render(<DashboardFilters currentMonth="2027-01" planned={true} cardViewMode="competence" />);

    const competenceBtn = screen.getByRole('button', { name: 'Competência' });
    const dueBtn = screen.getByRole('button', { name: 'Vencimento' });
    const purchaseBtn = screen.getByRole('button', { name: 'Compra' });

    expect(competenceBtn).toHaveAttribute('aria-pressed', 'true');
    expect(dueBtn).toHaveAttribute('aria-pressed', 'false');
    expect(purchaseBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(dueBtn);

    expect(setCardViewMode).toHaveBeenCalledWith('due');
    expect(mockPush).toHaveBeenCalledWith('/?month=2027-01&planned=true&cardMode=due');
  });
});
