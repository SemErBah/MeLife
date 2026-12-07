import type { DebtPlan, Transaction } from '../types';

/* Taksit planı: rehberdir. Her ay o ay yapılan ödemeler o ayın taksitine sayılır;
   fazlası sonraki aylara geçer (önden ödeme). Eksik kalan ay sessizce "kısmi" görünür,
   toplam fark tek satırda söylenir: "plana göre 700 geride". */

export const monthOf = (date: string) => date.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

export type MonthStatus = 'paid' | 'partial' | 'open' | 'upcoming';

export interface PlanMonth {
  month: string;      // "2026-12"
  due: number;
  paid: number;       // bu aya sayılan (o ay ödenen + önceki fazlalar)
  left: number;
  status: MonthStatus;
}

export interface PlanView {
  months: PlanMonth[];
  expectedSoFar: number;  // bu aya kadar plana göre ödenmesi gereken
  paidSoFar: number;      // plan kurulduğundan beri ödenen
  diff: number;           // + önde, − geride
  current?: PlanMonth;    // bu ayın satırı
  done: boolean;          // planın tamamı ödendi
}

/** Plana sayılan ödemeler: planın kurulduğu günden sonra, bu borca 'pay' kayıtları */
export function planPayments(plan: DebtPlan, txs: Transaction[], debtId: string) {
  return txs.filter((t) => t.debtId === debtId && t.kind === 'debt' && t.debtAction === 'pay' && t.date >= plan.since);
}

export function planView(plan: DebtPlan, payments: Pick<Transaction, 'amount' | 'date'>[], today: string): PlanView {
  const byMonth = new Map<string, number>();
  let early = 0; // plan başlamadan önce yapılan ödemeler ilk aya geçer
  for (const p of payments) {
    const m = monthOf(p.date);
    if (m < plan.startMonth) early += p.amount;
    else byMonth.set(m, (byMonth.get(m) ?? 0) + p.amount);
  }
  const last = addMonths(plan.startMonth, plan.installments.length - 1);
  // Plan bittikten sonraki ödemeler son aya sayılır
  for (const [m, v] of [...byMonth]) if (m > last) { byMonth.set(last, (byMonth.get(last) ?? 0) + v); byMonth.delete(m); }

  const now = monthOf(today);
  let carry = early;
  const months: PlanMonth[] = plan.installments.map((due, i) => {
    const month = addMonths(plan.startMonth, i);
    const available = carry + (byMonth.get(month) ?? 0);
    const paid = Math.min(available, due);
    carry = available - paid;
    const left = round(due - paid);
    const status: MonthStatus = left <= 0 ? 'paid' : month > now ? 'upcoming' : paid > 0 ? 'partial' : 'open';
    return { month, due, paid: round(paid), left: Math.max(left, 0), status };
  });

  const dayPassed = (m: PlanMonth) => m.month < now || (m.month === now && (!plan.day || Number(today.slice(8)) >= plan.day));
  const expectedSoFar = round(months.filter(dayPassed).reduce((a, m) => a + m.due, 0));
  const paidSoFar = round(payments.reduce((a, p) => a + p.amount, 0));
  return {
    months,
    expectedSoFar,
    paidSoFar,
    diff: round(paidSoFar - expectedSoFar),
    current: months.find((m) => m.month === now),
    done: months.every((m) => m.status === 'paid'),
  };
}

/** Toplamı n eşit taksite böl (tam lira; artan son taksite) */
export function splitEven(total: number, n: number): number[] {
  if (n <= 0 || total <= 0) return [];
  const base = Math.floor(total / n);
  const out = Array.from({ length: n }, () => base);
  out[n - 1] = round(total - base * (n - 1));
  return out;
}

/** Kalanı yeniden planla: eski plan geçmişe, ödemeler olduğu gibi kalır */
export function replan(remaining: number, months: number, startMonth: string, today: string, day?: number): DebtPlan {
  return { startMonth, installments: splitEven(remaining, months), since: today, ...(day ? { day } : {}) };
}

/** "Aralık 2026" */
export const monthLabel = (month: string, withYear = true) =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1)
    .toLocaleDateString('tr-TR', withYear ? { month: 'long', year: 'numeric' } : { month: 'long' });

const round = (n: number) => Math.round(n * 100) / 100;
