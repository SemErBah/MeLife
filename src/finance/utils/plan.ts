import type { Debt, DebtPlan, Transaction } from '../types';

/* Taksit planı: rehberdir. Ödeme ne zaman yapılırsa yapılsın sıradaki ödenmemiş taksitten düşer;
   fazlası bir sonrakine geçer (Aralık'ta 2.000 ödersen Ocak ve Şubat kapanır). Eksik kalan ay
   sessizce "kısmi" görünür, toplam fark tek satırda söylenir: "plana göre 700 geride". */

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
  next?: PlanMonth;       // sıradaki ödenmemiş taksit
  done: boolean;          // planın tamamı ödendi
}

/** Plana sayılan ödemeler: planın kurulduğu günden sonra, bu borca 'pay' kayıtları.
    Eski planlarda since ilk ayın 1'iydi; ilk plansa borcun açıldığı günden sayılır. */
export function planPayments(plan: DebtPlan, txs: Transaction[], debtId: string, debt?: Pick<Debt, 'createdAt' | 'planHistory'>) {
  const created = debt?.createdAt?.slice(0, 10);
  const legacyFirst = !plan.exact && !debt?.planHistory?.length;
  const since = legacyFirst && created && created < plan.since ? created : plan.since;
  return txs.filter((t) => t.debtId === debtId && t.kind === 'debt' && t.debtAction === 'pay' && t.date >= since);
}

export function planView(plan: DebtPlan, payments: Pick<Transaction, 'amount' | 'date'>[], today: string): PlanView {
  const now = monthOf(today);
  const paidSoFar = round(payments.reduce((a, p) => a + p.amount, 0));
  // Sıradan doldur: her ödeme ilk açık taksite, fazlası sonrakine
  let pool = paidSoFar;
  const months: PlanMonth[] = plan.installments.map((due, i) => {
    const month = addMonths(plan.startMonth, i);
    const paid = round(Math.min(pool, due));
    pool = round(pool - paid);
    const left = Math.max(round(due - paid), 0);
    const status: MonthStatus = left <= 0 ? 'paid' : month > now ? 'upcoming' : paid > 0 ? 'partial' : 'open';
    return { month, due, paid, left, status };
  });

  const dayPassed = (m: PlanMonth) => m.month < now || (m.month === now && (!plan.day || Number(today.slice(8)) >= plan.day));
  const expectedSoFar = round(months.filter(dayPassed).reduce((a, m) => a + m.due, 0));
  return {
    months,
    expectedSoFar,
    paidSoFar,
    diff: round(paidSoFar - expectedSoFar),
    current: months.find((m) => m.month === now),
    next: months.find((m) => m.left > 0),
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
  return { startMonth, installments: splitEven(remaining, months), since: today, exact: true, ...(day ? { day } : {}) };
}

/** "Aralık 2026" */
export const monthLabel = (month: string, withYear = true) =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1)
    .toLocaleDateString('tr-TR', withYear ? { month: 'long', year: 'numeric' } : { month: 'long' });

const round = (n: number) => Math.round(n * 100) / 100;
