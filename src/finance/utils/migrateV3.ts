import type { Asset, Debt, MoneyCategory, SavingsGoal, Transaction, UserConfig } from '../types';
import { categoryList } from './categories';
import { debtKind, totalEffect } from './ledger';

/* v3'e geçiş: bakiyeler artık hesaplanıyor. Bugünkü saklanan rakamlar değişmesin diye
   her hesabın/borcun/kumbaranın açılış değeri "saklanan − kayıtların etkisi" olarak bulunur.
   Saf fonksiyon: ne yazılacağını döner; yazmayı mağaza yapar (önce güvenlik kopyası). */

export interface MigrationPatch {
  assets: { id: string; data: Partial<Asset> }[];
  debts: { id: string; data: Partial<Debt> }[];
  goals: { id: string; data: Partial<SavingsGoal> }[];
  config: Partial<UserConfig>;
}

const round = (n: number) => Math.round(n * 100) / 100;

export function planMigration(input: { assets: Asset[]; debts: Debt[]; goals: SavingsGoal[]; transactions: Transaction[]; config: UserConfig | null }): MigrationPatch {
  const { assets, debts, goals, transactions, config } = input;
  const e = totalEffect(transactions, debts);
  const categories: MoneyCategory[] = categoryList(config, transactions);
  return {
    assets: assets.filter((a) => a.openingBalance === undefined)
      .map((a) => ({ id: a.id, data: { openingBalance: round(a.currentValue - (e.assets[a.id] ?? 0)) } })),
    debts: debts.filter((d) => d.openingAmount === undefined).map((d) => ({
      id: d.id,
      data: {
        openingAmount: round(d.totalAmount - (e.debtTotal[d.id] ?? 0)),
        openingPaid: round(d.paidAmount - (e.debtPaid[d.id] ?? 0)),
        direction: d.direction ?? 'iOwe',
        kind: debtKind(d),
      },
    })),
    goals: goals.filter((g) => g.openingAmount === undefined)
      .map((g) => ({ id: g.id, data: { openingAmount: round(g.currentAmount - (e.goals[g.id] ?? 0)) } })),
    config: { categories, period: config?.period ?? (transactions.some((t) => t.kind === 'salary') ? 'salary' : 'month'), migratedV3: true },
  };
}
