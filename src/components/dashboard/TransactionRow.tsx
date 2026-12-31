'use client';

import React, { useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ArrowDownLeft, Coffee, ShoppingBag, Car, DollarSign, Edit2, Trash2, X, Calendar, Repeat, CheckCircle2 } from 'lucide-react';
import { deleteTransaction, updateTransaction, setCardViewMode } from '@/app/actions';
import { promoteTransactionToSubscription } from '@/app/subscriptions/actions';
import { DEFAULT_CARD_DATE_MODE, type CreditCardDateMode } from '@/lib/credit-card-helpers';
import { getNextBillingDate, formatDateInputValue, type BillingCycle } from '@/lib/subscription-helpers';
import { useRouter, useSearchParams } from 'next/navigation';

export type TransactionType = 'income' | 'expense';

interface TransactionProps {
  id: string;
  description: string;
  amount: number;
  type: TransactionType;
  category: string;
  date: string;
  accountId?: string | null;
  creditCardId?: string | null;
  accountName?: string | null;
  creditCardName?: string | null;
  categoriesList?: { id: string, name: string }[];
  isProjected?: boolean;
  isPendingPayment?: boolean;
  dueDateLabel?: string | null;
  createdAt: string;
  layout?: 'table' | 'card';
}

const CategoryIcon = ({ category, type }: { category: string, type: TransactionType }) => {
  if (type === 'income') return <DollarSign size={18} className="text-emerald-400" />;
  
  switch (category.toLowerCase()) {
    case 'alimentação': return <Coffee size={18} className="text-amber-400" />;
    case 'compras': return <ShoppingBag size={18} className="text-purple-400" />;
    case 'transporte': return <Car size={18} className="text-blue-400" />;
    default: return <ArrowDownLeft size={18} className="text-rose-400" />;
  }
};

export function TransactionRow({ 
  id, 
  description, 
  amount, 
  type, 
  category, 
  date, 
  accountId,
  creditCardId,
  accountName,
  creditCardName,
  categoriesList = [],
  isProjected = false,
  isPendingPayment = false,
  dueDateLabel = null,
  createdAt,
  layout = 'table'
}: TransactionProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isAddingSub, setIsAddingSub] = useState(false);
  const [subCycle, setSubCycle] = useState<BillingCycle>('monthly');
  const [subNextDate, setSubNextDate] = useState('');
  const [subError, setSubError] = useState<string | null>(null);
  const [subSuccess, setSubSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  const formattedAmount = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(amount);

  const handleDelete = () => {
    if (confirm('Tem certeza que deseja excluir esta transação?')) {
      startTransition(() => {
        deleteTransaction(id);
      });
    }
  };

  const handleEdit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(() => {
      updateTransaction(id, formData).then(() => {
        setIsEditing(false);
      });
    });
  };

  // Calcular label de pagamento
  let paymentLabel = '';
  if (accountId && creditCardId) {
    paymentLabel = `Fatura: ${creditCardName} via ${accountName}`;
  } else if (creditCardId) {
    paymentLabel = `Crédito: ${creditCardName}`;
  } else if (accountName) {
    paymentLabel = accountName;
  }

  const isCardInvoicePayment = Boolean(accountId && creditCardId);
  const canPromoteToSubscription =
    !isProjected &&
    type === 'expense' &&
    !isCardInvoicePayment &&
    Boolean(creditCardId || accountId);

  const openSubscriptionModal = () => {
    setSubCycle('monthly');
    setSubNextDate(getNextBillingDate(createdAt, 'monthly'));
    setSubError(null);
    setSubSuccess(false);
    setIsAddingSub(true);
  };

  const handleCycleChange = (nextCycle: BillingCycle) => {
    setSubCycle(nextCycle);
    setSubNextDate(getNextBillingDate(createdAt, nextCycle));
  };

  const handlePromoteToSubscription = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setSubError(null);
    startTransition(async () => {
      const res = await promoteTransactionToSubscription(id, formData);
      if (res?.error) {
        setSubError(res.error);
      } else {
        setSubSuccess(true);
      }
    });
  };

  const todayInputStr = formatDateInputValue(new Date());
  const isNextDateTodayOrPast = Boolean(subNextDate) && subNextDate <= todayInputStr;

  const renderSubscriptionModal = () => (
    isAddingSub && typeof document !== 'undefined' && createPortal(
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="glass-panel p-6 rounded-2xl w-full max-w-md relative border border-neutral-800 bg-[#0a0a0a] animate-in fade-in zoom-in duration-200">
          <button
            type="button"
            onClick={() => setIsAddingSub(false)}
            className="absolute top-4 right-4 text-slate-400 hover:text-white cursor-pointer"
            aria-label="Fechar"
          >
            <X size={20} />
          </button>

          {subSuccess ? (
            <div className="flex flex-col items-center text-center py-4 gap-3">
              <div className="p-3 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                <CheckCircle2 size={28} />
              </div>
              <h2 className="text-lg font-bold text-white">Assinatura adicionada!</h2>
              <p className="text-xs text-neutral-400 max-w-xs">
                <strong className="text-neutral-200">{description}</strong> agora está no Gestor de Assinaturas e será projetada a partir da próxima cobrança.
              </p>
              <div className="flex items-center gap-2 mt-3 w-full">
                <button
                  type="button"
                  onClick={() => setIsAddingSub(false)}
                  className="flex-1 bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-200 text-sm font-medium py-2.5 rounded-xl transition-colors cursor-pointer"
                >
                  Fechar
                </button>
                <Link
                  href="/subscriptions"
                  className="flex-1 bg-white hover:bg-neutral-200 text-black text-sm font-semibold py-2.5 rounded-xl text-center transition-colors"
                >
                  Ver no Gestor
                </Link>
              </div>
            </div>
          ) : (
            <>
              <h2 className="text-lg font-bold text-white mb-1 flex items-center gap-2">
                <Repeat size={18} className="text-violet-400" />
                Adicionar às Assinaturas
              </h2>
              <p className="text-xs text-neutral-400 mb-5">
                Transforme esta despesa em um gasto fixo recorrente no Gestor de Assinaturas.
              </p>

              {paymentLabel && (
                <div className="mb-4 flex items-center justify-between rounded-xl bg-neutral-900 border border-neutral-800 px-3 py-2 text-xs">
                  <span className="text-neutral-400">Origem vinculada</span>
                  <span className="font-medium text-neutral-200">{paymentLabel}</span>
                </div>
              )}

              {subError && (
                <div className="mb-4 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-400">
                  {subError}
                </div>
              )}

              <form onSubmit={handlePromoteToSubscription} className="flex flex-col gap-3.5">
                <div>
                  <label className="block text-xs text-neutral-300 mb-1">Nome do Serviço</label>
                  <input
                    required
                    name="name"
                    defaultValue={description}
                    type="text"
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-neutral-600 transition-colors"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">Valor (R$)</label>
                    <input
                      required
                      name="amount"
                      defaultValue={amount}
                      type="number"
                      step="0.01"
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-neutral-600 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">Frequência</label>
                    <select
                      name="billingCycle"
                      value={subCycle}
                      onChange={(e) => handleCycleChange(e.target.value as BillingCycle)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-neutral-600 transition-colors"
                    >
                      <option value="monthly">Mensal</option>
                      <option value="yearly">Anual</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">Categoria</label>
                    {categoriesList.length > 0 ? (
                      <select
                        required
                        name="category"
                        defaultValue={category}
                        className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-neutral-600 transition-colors"
                      >
                        <option value={category}>{category}</option>
                        {categoriesList.filter(c => c.name !== category).map(c => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required
                        name="category"
                        defaultValue={category}
                        type="text"
                        className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-neutral-600 transition-colors"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-300 mb-1">Próxima Cobrança</label>
                    <input
                      required
                      name="nextBillingDate"
                      value={subNextDate}
                      onChange={(e) => setSubNextDate(e.target.value)}
                      type="date"
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-neutral-600 transition-colors"
                    />
                  </div>
                </div>

                {isNextDateTodayOrPast && (
                  <div
                    role="alert"
                    className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px] text-amber-300 leading-relaxed"
                  >
                    <strong className="font-semibold">Atenção:</strong> você escolheu hoje ou uma data passada. O sistema vai gerar uma cobrança imediata ao recarregar o app, o que pode duplicar esta despesa no mês atual.
                  </div>
                )}

                <p className="text-[11px] text-neutral-500 leading-relaxed">
                  Mantenha o nome igual à descrição usada em lançamentos futuros ou faturas importadas para evitar projeções duplicadas.
                </p>

                <div className="flex items-center gap-2.5 pt-1">
                  <input
                    type="color"
                    name="color"
                    defaultValue="#8b5cf6"
                    className="w-9 h-9 rounded cursor-pointer bg-transparent border-0 p-0"
                  />
                  <span className="text-[11px] text-neutral-500">
                    Cor de destaque no Gestor de Assinaturas
                  </span>
                </div>

                <button
                  disabled={isPending}
                  type="submit"
                  className="w-full bg-white hover:bg-neutral-200 text-black font-semibold py-2.5 rounded-xl mt-2 cursor-pointer disabled:opacity-50 text-sm transition-colors"
                >
                  {isPending ? 'Adicionando...' : 'Confirmar Assinatura'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>,
      document.body
    )
  );

  const renderEditModal = () => (
    isEditing && (
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="glass-panel p-6 rounded-2xl w-full max-w-md relative animate-in fade-in zoom-in duration-200">
          <button onClick={() => setIsEditing(false)} className="absolute top-4 right-4 text-slate-400 hover:text-white cursor-pointer"><X size={20}/></button>
          <h2 className="text-xl font-bold mb-6">Editar Transação</h2>

          <form onSubmit={handleEdit} className="flex flex-col gap-4">
            <div>
              <label className="block text-sm text-slate-300 mb-1">Descrição</label>
              <input required name="description" defaultValue={description} type="text" className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white outline-none focus:border-brand transition-colors" />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-1">Data da Transação</label>
              <input required name="createdAt" defaultValue={createdAt.split('T')[0]} type="date" className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white outline-none focus:border-brand transition-colors text-sm" />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-1">Valor (R$)</label>
              <input required name="amount" defaultValue={amount} type="number" step="0.01" className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white outline-none focus:border-brand transition-colors" />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-1">Categoria</label>
              {categoriesList.length > 0 ? (
                <select required name="category" defaultValue={category} className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white outline-none focus:border-brand transition-colors">
                  <option value={category}>{category}</option>
                  {categoriesList.filter(c => c.name !== category).map(c => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              ) : (
                <input required name="category" defaultValue={category} type="text" className="w-full bg-slate-900/50 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white outline-none focus:border-brand transition-colors" />
              )}
            </div>
            <button disabled={isPending} type="submit" className="w-full bg-brand hover:bg-brand-light text-black font-semibold py-3 rounded-xl mt-4 cursor-pointer disabled:opacity-50">
              {isPending ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </form>
        </div>
      </div>
    )
  );

  if (layout === 'card') {
    return (
      <>
        <div className={`bg-neutral-950 border border-neutral-850/90 rounded-2xl p-4 flex flex-col gap-3 transition-colors ${isProjected ? 'opacity-60 border-dashed' : ''}`}>
          {/* Top Row: Icon, Description, Category & Amount */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800 shrink-0 text-slate-300">
                <CategoryIcon category={category} type={type} />
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-slate-100 text-sm leading-snug truncate">{description}</p>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  {category} • {date}{dueDateLabel ? ` • ${dueDateLabel}` : ''}
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className={`font-bold text-sm sm:text-base ${isCardInvoicePayment ? 'text-slate-300' : type === 'income' ? 'text-emerald-400' : 'text-slate-100'}`}>
                {isCardInvoicePayment ? '' : type === 'income' ? '+' : '-'}{formattedAmount}
              </span>
            </div>
          </div>

          {/* Bottom Row: Badges & Action Buttons */}
          <div className="flex items-center justify-between border-t border-neutral-900/80 pt-2.5 mt-0.5 gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {paymentLabel ? (
                <span className="bg-neutral-900 border border-neutral-800/80 text-slate-300 px-2.5 py-0.5 rounded-lg text-[10px] font-medium tracking-wide">
                  {paymentLabel}
                </span>
              ) : null}

              {isCardInvoicePayment ? (
                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                  LIQUIDADO
                </span>
              ) : (isProjected || isPendingPayment) ? (
                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20 border-dashed">
                  PREVISTO
                </span>
              ) : (
                <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${type === 'income' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-neutral-900 text-neutral-400 border border-neutral-800'}`}>
                  {type === 'income' ? 'RECEBIDO' : 'PAGO'}
                </span>
              )}
            </div>

            {/* Touch Action Buttons */}
            {!isProjected && (
              <div className="flex items-center gap-1.5 shrink-0">
                {canPromoteToSubscription && (
                  <button
                    type="button"
                    onClick={openSubscriptionModal}
                    disabled={isPending}
                    className="p-1.5 text-neutral-400 hover:text-violet-400 bg-neutral-900 hover:bg-violet-950/30 border border-neutral-800 rounded-lg transition-colors cursor-pointer"
                    title="Adicionar ao Gestor de Assinaturas"
                    aria-label="Adicionar às assinaturas"
                  >
                    <Repeat size={13} />
                  </button>
                )}
                <button 
                  onClick={() => setIsEditing(true)}
                  disabled={isPending}
                  className="p-1.5 text-neutral-400 hover:text-white bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 rounded-lg transition-colors cursor-pointer"
                  title="Editar"
                >
                  <Edit2 size={13} />
                </button>
                <button 
                  onClick={handleDelete}
                  disabled={isPending}
                  className="p-1.5 text-neutral-400 hover:text-rose-400 bg-neutral-900 hover:bg-rose-950/30 border border-neutral-800 rounded-lg transition-colors cursor-pointer"
                  title="Excluir"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )}
          </div>
        </div>

        {renderEditModal()}
        {renderSubscriptionModal()}
      </>
    );
  }

  return (
    <>
      <tr className={`border-b border-neutral-900/60 hover:bg-neutral-900/20 transition-colors group text-xs text-neutral-300 ${isProjected ? 'opacity-60 border-dashed' : ''}`}>
        <td className="py-3 px-4 font-medium text-neutral-500 whitespace-nowrap">
          <span className="block">{date}</span>
          {dueDateLabel && (
            <span className="block text-[9px] text-neutral-600 mt-0.5">{dueDateLabel}</span>
          )}
        </td>
        <td className="py-3 px-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-neutral-900 border border-neutral-850 shrink-0 text-slate-400">
              <CategoryIcon category={category} type={type} />
            </div>
            <div>
              <p className="font-semibold text-slate-200 group-hover:text-white transition-colors">{description}</p>
              <p className="text-[10px] text-neutral-500 mt-0.5">{category}</p>
            </div>
          </div>
        </td>
        <td className="py-3 px-4">
          {paymentLabel ? (
            <span className="bg-neutral-900 border border-neutral-800/60 text-slate-300 px-2.5 py-1 rounded-xl text-[10px] font-medium tracking-wide">
              {paymentLabel}
            </span>
          ) : (
            <span className="text-neutral-600 text-[10px] italic">-</span>
          )}
        </td>
        <td className="py-3 px-4">
          {isCardInvoicePayment ? (
            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
              LIQUIDADO
            </span>
          ) : (isProjected || isPendingPayment) ? (
            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20 border-dashed">
              PREVISTO
            </span>
          ) : (
            <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${type === 'income' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-neutral-800 text-neutral-400 border border-neutral-700/50'}`}>
              {type === 'income' ? 'RECEBIDO' : 'PAGO'}
            </span>
          )}
        </td>
        <td className="py-3 px-4 text-right font-semibold text-sm">
          <div className="flex items-center justify-end gap-3">
            {!isProjected && (
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {canPromoteToSubscription && (
                  <button
                    type="button"
                    onClick={openSubscriptionModal}
                    disabled={isPending}
                    className="p-1.5 text-slate-500 hover:text-violet-400 transition-colors disabled:opacity-50 cursor-pointer"
                    title="Adicionar ao Gestor de Assinaturas"
                    aria-label="Adicionar às assinaturas"
                  >
                    <Repeat size={13} />
                  </button>
                )}
                <button 
                  onClick={() => setIsEditing(true)}
                  disabled={isPending}
                  className="p-1.5 text-slate-500 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                  title="Editar"
                >
                  <Edit2 size={13} />
                </button>
                <button 
                  onClick={handleDelete}
                  disabled={isPending}
                  className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors disabled:opacity-50 cursor-pointer"
                  title="Excluir"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )}
            <span className={isCardInvoicePayment ? 'text-slate-300' : type === 'income' ? 'text-emerald-400' : 'text-slate-100'}>
              {isCardInvoicePayment ? '' : type === 'income' ? '+' : '-'}{formattedAmount}
            </span>
          </div>
        </td>
      </tr>

      {renderEditModal()}
      {renderSubscriptionModal()}
    </>
  );
}

interface DashboardFiltersProps {
  currentMonth: string;
  planned: boolean;
  cardViewMode?: CreditCardDateMode;
}

const CARD_VIEW_MODE_OPTIONS: { value: CreditCardDateMode; label: string; title: string }[] = [
  {
    value: 'competence',
    label: 'Competência',
    title: 'Agrupa compras do cartão no mês anterior ao vencimento (ideal para quem paga as faturas do início do mês com o salário do mês anterior).',
  },
  {
    value: 'due',
    label: 'Vencimento',
    title: 'Agrupa compras do cartão pelo mês de vencimento da fatura (quando o dinheiro sai da conta).',
  },
  {
    value: 'purchase',
    label: 'Compra',
    title: 'Agrupa compras do cartão pela data em que a compra foi realizada.',
  },
];

export function DashboardFilters({
  currentMonth,
  planned,
  cardViewMode = DEFAULT_CARD_DATE_MODE,
}: DashboardFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  // Gerar lista de meses de -3 a +12 a partir do mês atual
  const months = React.useMemo(() => {
    const now = new Date();
    const list = [];
    for (let i = -3; i <= 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      
      // Formatar rótulo como "Julho de 2026"
      const label = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      const capitalizedLabel = label.charAt(0).toUpperCase() + label.slice(1);
      list.push({ value, label: capitalizedLabel });
    }
    return list;
  }, []);

  const updateParams = (newMonth: string, newPlanned: boolean, newCardMode: CreditCardDateMode) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('month', newMonth);
    params.set('planned', newPlanned ? 'true' : 'false');
    params.set('cardMode', newCardMode);
    router.push(`/?${params.toString()}`);
  };

  const handleCardModeChange = (newMode: CreditCardDateMode) => {
    if (newMode === cardViewMode) return;
    startTransition(() => {
      void setCardViewMode(newMode);
    });
    updateParams(currentMonth, planned, newMode);
  };

  return (
    <div className="flex flex-col gap-4 p-4 mb-8 bg-[#0a0a0a] border border-neutral-800 rounded-2xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Month Selector */}
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-850 shrink-0 text-slate-400">
            <Calendar size={16} />
          </div>
          <div className="relative w-full sm:w-64">
            <select
              value={currentMonth}
              onChange={(e) => updateParams(e.target.value, planned, cardViewMode)}
              className="w-full bg-neutral-900 border border-neutral-850 hover:border-neutral-800 rounded-xl px-4 py-2.5 text-xs text-white outline-none focus:border-neutral-700 transition-colors appearance-none cursor-pointer pr-10"
            >
              {months.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-neutral-500 text-[9px]">
              ▼
            </div>
          </div>
        </div>

        {/* Planned Expenses Toggle */}
        <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto border-t border-neutral-900 sm:border-0 pt-3 sm:pt-0">
          <span className="text-xs font-medium text-neutral-400">
            Incluir gastos previstos (projeções)
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={planned}
            onClick={() => updateParams(currentMonth, !planned, cardViewMode)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              planned ? 'bg-violet-600' : 'bg-neutral-850'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                planned ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Credit Card Accounting Basis Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-neutral-900 pt-3">
        <span className="text-xs font-medium text-neutral-400">
          Compras no cartão contabilizadas por
        </span>
        <div
          role="group"
          aria-label="Critério de contabilização do cartão de crédito"
          className="inline-flex w-full sm:w-auto items-center gap-1 rounded-xl bg-neutral-900 border border-neutral-800 p-1"
        >
          {CARD_VIEW_MODE_OPTIONS.map((option) => {
            const isActive = cardViewMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                title={option.title}
                aria-pressed={isActive}
                onClick={() => handleCardModeChange(option.value)}
                className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-white text-black font-semibold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
