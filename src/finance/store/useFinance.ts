import { create } from 'zustand';
import { useMemo } from 'react';
import type { Asset, BudgetLimit, Cashflow, Debt, DebtAction, DebtPlan, MoneyCategory, PayMethod, SavingsGoal, Transaction, UserConfig } from '../types';
import { api } from '../services/financeApi';
import { addDaysStr } from '../utils/period';
import { financeToday } from '../utils/format';
import { buildLedger, openingFor, type Ledger } from '../utils/ledger';
import { planMigration } from '../utils/migrateV3';
import { categoryList, renameCategory as renameIn } from '../utils/categories';

/* Para verisi — eski MeDebit koleksiyonlarında kalır (assets, debts, …).
   v3: bakiyeler saklanmaz, kayıtlardan hesaplanır (utils/ledger.ts). Saklanan currentValue/totalAmount/
   paidAmount/currentAmount yalnızca önbellektir; eski sürümler okuyabilsin diye arka planda güncellenir.
   Düzenli ödemeler sessizce işlenmez: "ödendi mi?" diye sorulur. */

export type TxInput = Omit<Transaction, 'id' | 'userId'>;

export interface DebtEventInput {
  action: DebtAction;
  amount: number;
  date: string;
  time?: string;
  method?: PayMethod;
  assetId?: string;
  countAsSpending?: boolean;
  category?: string;
  note?: string;
}

interface FinanceState {
  userConfig: UserConfig | null;
  assets: Asset[];
  debts: Debt[];
  transactions: Transaction[];
  savingsGoals: SavingsGoal[];
  cashflows: Cashflow[];
  budgetLimits: BudgetLimit[];
  isLoading: boolean;

  connect: () => () => void;
  setUserConfig: (patch: Partial<UserConfig>) => Promise<void>;

  // Kayıtlar (bakiyeler kendiliğinden hesaplanır)
  saveTransaction: (data: TxInput, id?: string) => Promise<void>;
  removeTransaction: (id: string) => Promise<void>;
  paySalary: (amount: number, assetId: string | undefined, date: string) => Promise<void>;

  // Abonelik & faturalar
  saveCashflow: (data: Omit<Cashflow, 'id'>, id?: string) => Promise<void>;
  deleteCashflow: (id: string) => Promise<void>;
  payBill: (cf: Cashflow, amount: number, source: { assetId?: string; debtId?: string }, date: string) => Promise<void>;
  skipBill: (cf: Cashflow, how: 'later' | 'month') => Promise<void>;

  // Hesaplar, borçlar, kumbaralar
  addAsset: (data: Omit<Asset, 'id'>) => Promise<void>;
  updateAsset: (id: string, data: Partial<Asset>) => Promise<void>;
  deleteAsset: (id: string) => Promise<void>;
  addDebt: (data: Omit<Debt, 'id'>) => Promise<string>;
  updateDebt: (id: string, data: Partial<Debt>) => Promise<void>;
  deleteDebt: (id: string) => Promise<void>;
  debtEvent: (debt: Debt, e: DebtEventInput, id?: string) => Promise<void>;
  setPlan: (debt: Debt, plan: DebtPlan | null) => Promise<void>;
  addSavingsGoal: (data: Omit<SavingsGoal, 'id'>) => Promise<void>;
  editSavingsGoal: (id: string, data: Partial<SavingsGoal>) => Promise<void>;
  deleteSavingsGoal: (id: string) => Promise<void>;

  // Kategoriler
  saveCategories: (list: MoneyCategory[]) => Promise<void>;
  renameCategory: (from: string, to: MoneyCategory) => Promise<void>;

  // Fiş fotoğrafı
  savePhoto: (dataUrl: string) => Promise<string>;
  getPhoto: (id: string) => Promise<string | null>;

  resetAllData: () => Promise<void>;
}

const EMPTY_DATA = {
  userConfig: null,
  assets: [],
  debts: [],
  transactions: [],
  savingsGoals: [],
  cashflows: [],
  budgetLimits: [],
};

const clean = <T extends object>(data: T) =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== '')) as T;

export const useFinance = create<FinanceState>((set, get) => {
  const ledger = () => buildLedger(get().transactions, get().debts);

  /* v3'e geçiş: önce tüm verinin güvenlik kopyası, sonra açılış değerleri. Yarıda kalırsa
     bir sonraki açılışta yeniden çalışır (planMigration yalnızca eksik olanları döner). */
  let migrating = false;
  async function migrate() {
    const s = get();
    if (migrating || s.isLoading || s.userConfig?.migratedV3) return;
    migrating = true;
    try {
      const hasData = s.assets.length || s.debts.length || s.transactions.length || s.savingsGoals.length;
      if (hasData) {
        await api.saveBackup('financeBackupV2', {
          assets: s.assets, debts: s.debts, transactions: s.transactions,
          savingsGoals: s.savingsGoals, cashflows: s.cashflows, budgetLimits: s.budgetLimits, config: [s.userConfig ?? {}],
        });
      }
      const p = planMigration({ assets: s.assets, debts: s.debts, goals: s.savingsGoals, transactions: s.transactions, config: s.userConfig });
      await Promise.all([
        ...p.assets.map((x) => api.updateAsset(x.id, x.data)),
        ...p.debts.map((x) => api.updateDebt(x.id, x.data)),
        ...p.goals.map((x) => api.updateGoal(x.id, x.data)),
      ]);
      await get().setUserConfig(p.config);
    } catch (e) {
      console.error('Para v3 geçişi', e);
    } finally {
      migrating = false;
    }
  }

  /* Önbellek: hesaplanan değerler saklananlardan farklıysa yaz (eski sürümler doğru görsün) */
  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleSync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      const s = get();
      if (s.isLoading || !s.userConfig?.migratedV3) return;
      const l = ledger();
      for (const a of s.assets) {
        const v = l.asset(a);
        if (a.openingBalance !== undefined && v !== a.currentValue) api.updateAsset(a.id, { currentValue: v }).catch(() => undefined);
      }
      for (const d of s.debts) {
        if (d.openingAmount === undefined) continue;
        const st = l.debt(d);
        if (st.total !== d.totalAmount || st.paid !== d.paidAmount || st.isPaidOff !== d.isPaidOff) {
          api.updateDebt(d.id, {
            totalAmount: st.total, paidAmount: st.paid, isPaidOff: st.isPaidOff,
            paidOffAt: st.isPaidOff ? d.paidOffAt || new Date().toISOString() : '',
          }).catch(() => undefined);
        }
      }
      for (const g of s.savingsGoals) {
        const v = l.goal(g);
        if (g.openingAmount !== undefined && v !== g.currentAmount) api.updateGoal(g.id, { currentAmount: v }).catch(() => undefined);
      }
    }, 1500);
  }

  return {
    ...EMPTY_DATA,
    isLoading: true,

    connect: () => {
      set({ ...EMPTY_DATA, isLoading: true });
      let closed = false;
      let pending = 7;
      const markReady = () => {
        if (--pending === 0 && !closed) {
          set({ isLoading: false });
          migrate().then(scheduleSync);
        }
      };
      const once = <T,>(apply: (v: T) => void) => {
        let first = true;
        return (v: T) => { apply(v); scheduleSync(); if (first) { first = false; markReady(); } };
      };

      api.getConfig()
        .then((config) => { if (config && !closed) set({ userConfig: config }); })
        .catch((err) => console.error('Para ayarları yüklenemedi:', err))
        .finally(markReady);

      const unsubs = [
        api.onAssetsChange(once((assets) => set({ assets }))),
        api.onDebtsChange(once((debts) => set({ debts }))),
        api.onTransactionsChange(once((transactions) => set({ transactions }))),
        api.onGoalsChange(once((savingsGoals) => set({ savingsGoals }))),
        api.onCashflowsChange(once((cashflows) => set({ cashflows }))),
        api.onBudgetLimitsChange(once((budgetLimits) => set({ budgetLimits }))),
      ];

      return () => {
        closed = true;
        clearTimeout(syncTimer);
        unsubs.forEach((u) => u());
        set({ ...EMPTY_DATA, isLoading: true });
      };
    },

    setUserConfig: async (patch) => {
      const next = { ...(get().userConfig ?? {}), ...patch } as UserConfig;
      set({ userConfig: next });
      await api.saveConfig(next);
    },

    /* ── Kayıtlar ── */
    saveTransaction: async (data, id) => {
      const c = clean(data);
      if (id) await api.updateTransaction(id, c);
      else await api.addTransaction(c);
    },

    removeTransaction: async (id) => {
      const tx = get().transactions.find((t) => t.id === id);
      await api.deleteTransaction(id);
      if (tx?.photoId) api.deletePhoto(tx.photoId).catch(() => undefined);
    },

    paySalary: async (amount, assetId, date) => {
      await get().saveTransaction({
        kind: 'salary', isIncome: true, category: 'Gelir', description: 'Maaş', amount, date, assetId,
      });
      if (assetId && assetId !== get().userConfig?.salaryAssetId) await get().setUserConfig({ salaryAssetId: assetId });
    },

    /* ── Abonelik & faturalar ── */
    saveCashflow: async (data, id) => {
      if (id) await api.updateCashflow(id, data);
      else await api.addCashflow(data);
    },
    deleteCashflow: (id) => api.deleteCashflow(id),

    payBill: async (cf, amount, source, date) => {
      const isIncome = cf.type === 'income';
      await get().saveTransaction({
        kind: isIncome ? 'income' : 'expense',
        isIncome,
        category: isIncome ? 'Gelir' : cf.category || 'Abonelik',
        description: cf.name,
        amount,
        date,
        billId: cf.id,
        ...(source.debtId && !isIncome ? { debtId: source.debtId } : { assetId: source.assetId }),
      });
      await api.updateCashflow(cf.id, { lastPaidPeriod: date.slice(0, 7), skippedUntil: '' });
    },

    skipBill: async (cf, how) => {
      const today = financeToday();
      await api.updateCashflow(cf.id, how === 'later'
        ? { skippedUntil: addDaysStr(today, 1) }
        : { lastPaidPeriod: today.slice(0, 7), skippedUntil: '' });
    },

    /* ── Hesaplar ── */
    addAsset: async (data) => { await api.addAsset({ ...data, openingBalance: data.openingBalance ?? data.currentValue }); },
    updateAsset: async (id, data) => {
      // "Bakiye düzelt": yeni bakiye girildiyse kayıtlara dokunmadan açılış değeri kayar
      const a = get().assets.find((x) => x.id === id);
      if (a && data.currentValue !== undefined && a.openingBalance !== undefined) {
        data = { ...data, openingBalance: openingFor(data.currentValue, ledger().asset(a), a.openingBalance) };
      }
      await api.updateAsset(id, data);
    },
    deleteAsset: (id) => api.deleteAsset(id),

    /* ── Borç & alacak ── */
    addDebt: async (data) => api.addDebt(clean({
      ...data,
      openingAmount: data.openingAmount ?? data.totalAmount,
      openingPaid: data.openingPaid ?? data.paidAmount ?? 0,
      direction: data.direction ?? 'iOwe',
    })) as Promise<string>,
    updateDebt: async (id, data) => {
      const d = get().debts.find((x) => x.id === id);
      if (d && d.openingAmount !== undefined && (data.totalAmount !== undefined || data.paidAmount !== undefined)) {
        const st = ledger().debt(d);
        data = {
          ...data,
          ...(data.totalAmount !== undefined ? { openingAmount: openingFor(data.totalAmount, st.total, d.openingAmount) } : {}),
          ...(data.paidAmount !== undefined ? { openingPaid: openingFor(data.paidAmount, st.paid, d.openingPaid ?? 0) } : {}),
        };
      }
      await api.updateDebt(id, data);
    },
    deleteDebt: (id) => api.deleteDebt(id),

    debtEvent: async (debt, e, id) => {
      const owe = (debt.direction ?? 'iOwe') === 'iOwe';
      const who = debt.name;
      const description = e.action === 'pay'
        ? owe ? `${who} · ödeme` : `${who} · tahsilat`
        : e.action === 'add' ? owe ? `${who} · borç aldım` : `${who} · borç verdim`
        : owe ? `${who} · borç silindi` : `${who} · alacak silindi`;
      await get().saveTransaction({
        kind: 'debt', isIncome: false, debtId: debt.id, debtAction: e.action,
        amount: e.amount, date: e.date, time: e.time, method: e.method, note: e.note,
        assetId: e.action === 'forgive' ? undefined : e.assetId,
        countAsSpending: e.action === 'pay' && owe ? !!e.countAsSpending : undefined,
        category: e.category || (e.method === 'item' ? 'Hediye' : 'Diğer'),
        description, personId: debt.personId,
      }, id);
    },

    setPlan: async (debt, plan) => {
      const history = debt.plan ? [...(debt.planHistory ?? []), debt.plan].slice(-10) : debt.planHistory;
      await api.updateDebt(debt.id, plan
        ? { plan, ...(history ? { planHistory: history } : {}) }
        : { plan: null as unknown as undefined, ...(history ? { planHistory: history } : {}) });
    },

    /* ── Kumbaralar ── */
    addSavingsGoal: async (data) => { await api.addGoal({ ...data, openingAmount: data.openingAmount ?? data.currentAmount }); },
    editSavingsGoal: async (id, data) => {
      const g = get().savingsGoals.find((x) => x.id === id);
      if (g && data.currentAmount !== undefined && g.openingAmount !== undefined) {
        data = { ...data, openingAmount: openingFor(data.currentAmount, ledger().goal(g), g.openingAmount) };
      }
      await api.updateGoal(id, data);
    },
    deleteSavingsGoal: (id) => api.deleteGoal(id),

    /* ── Kategoriler ── */
    saveCategories: (list) => get().setUserConfig({ categories: list }),
    renameCategory: async (from, to) => {
      const { transactions, userConfig } = get();
      const r = renameIn(categoryList(userConfig, transactions), from, to, transactions);
      await get().setUserConfig({ categories: r.list });
      await Promise.all(r.changed.map((tid) => {
        const t = transactions.find((x) => x.id === tid)!;
        const { id: _id, ...rest } = t;
        return api.updateTransaction(tid, { ...rest, category: to.name });
      }));
    },

    savePhoto: (dataUrl) => api.savePhoto(dataUrl) as Promise<string>,
    getPhoto: (id) => api.getPhoto(id),

    resetAllData: async () => {
      const { assets, debts, transactions, savingsGoals, cashflows, budgetLimits } = get();
      await Promise.all([
        ...assets.map((a) => api.deleteAsset(a.id)),
        ...debts.map((d) => api.deleteDebt(d.id)),
        ...transactions.map((t) => api.deleteTransaction(t.id)),
        ...savingsGoals.map((g) => api.deleteGoal(g.id)),
        ...cashflows.map((c) => api.deleteCashflow(c.id)),
        ...budgetLimits.map((b) => api.deleteBudgetLimit(b.id)),
      ]);
    },
  };
});

/** Hesaplanan bakiyeler (kayıtlar ya da borçlar değişince yeniden kurulur) */
export function useLedger(): Ledger {
  const transactions = useFinance((s) => s.transactions);
  const debts = useFinance((s) => s.debts);
  return useMemo(() => buildLedger(transactions, debts), [transactions, debts]);
}

/** Kullanıcının kategorileri (ayarlar + kayıtlarda geçenler) */
export function useCategories(): MoneyCategory[] {
  const config = useFinance((s) => s.userConfig);
  const transactions = useFinance((s) => s.transactions);
  return useMemo(() => categoryList(config, transactions), [config, transactions]);
}
