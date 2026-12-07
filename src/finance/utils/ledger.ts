import type { Asset, Debt, DebtKind, SavingsGoal, Transaction } from '../types';
import { effectOf, emptyEffect, mergeEffects, type DirOf, type Effect } from './effects';

/* Bakiyeler saklanmaz, hesaplanır: açılış değeri + kayıtların etkisi.
   Eski bir kaydı düzenlemek ya da silmek hiçbir rakamı kaydırmaz. */

export const dirOfDebts = (debts: Pick<Debt, 'id' | 'direction'>[]): DirOf => {
  const map = new Map(debts.map((d) => [d.id, d.direction ?? 'iOwe']));
  return (id) => map.get(id);
};

/** Tüm kayıtların toplam etkisi */
export function totalEffect(txs: Transaction[], debts: Pick<Debt, 'id' | 'direction'>[]): Effect {
  const dirOf = dirOfDebts(debts);
  return txs.reduce((acc, t) => mergeEffects(acc, effectOf(t, 1, dirOf)), emptyEffect());
}

export interface DebtState {
  total: number;      // açılış + artışlar (+ kart harcamaları)
  paid: number;       // ödemeler + silinen
  remaining: number;
  isPaidOff: boolean;
}

export interface Ledger {
  asset: (a: Asset) => number;
  debt: (d: Debt) => DebtState;
  goal: (g: SavingsGoal) => number;
}

/** Açılış değeri yoksa (henüz taşınmamış eski kayıt) saklanan önbellek kullanılır */
export function buildLedger(txs: Transaction[], debts: Debt[]): Ledger {
  const e = totalEffect(txs, debts);
  return {
    asset: (a) => (a.openingBalance === undefined ? a.currentValue : round(a.openingBalance + (e.assets[a.id] ?? 0))),
    debt: (d) => {
      const total = d.openingAmount === undefined ? d.totalAmount : round(d.openingAmount + (e.debtTotal[d.id] ?? 0));
      const paid = d.openingAmount === undefined ? d.paidAmount : round((d.openingPaid ?? 0) + (e.debtPaid[d.id] ?? 0));
      const remaining = Math.max(round(total - paid), 0);
      return { total, paid, remaining, isPaidOff: total > 0 && remaining <= 0 };
    },
    goal: (g) => (g.openingAmount === undefined ? g.currentAmount : round(g.openingAmount + (e.goals[g.id] ?? 0))),
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Eski kayıtlarda kind yok: type'tan türet */
export const debtKind = (d: Pick<Debt, 'kind' | 'type'>): DebtKind =>
  d.kind ?? (d.type === 'Kredi Kartı' ? 'card' : d.type === 'Ek Hesap' ? 'overdraft' : d.type === 'Kredi' ? 'loan' : 'other');

/** "Bakiye düzelt": gerçek bakiye girilince açılış değeri farka göre kayar, kayıtlar dokunulmaz */
export const openingFor = (actual: number, current: number, opening: number) => round(opening + (actual - current));
