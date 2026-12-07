import { describe, expect, it } from 'vitest';
import type { Asset, Debt, SavingsGoal, Transaction } from '../types';
import { categoryList, renameCategory, DEFAULT_CATEGORIES } from './categories';
import { isSpending } from './effects';
import { buildLedger, openingFor } from './ledger';
import { planMigration } from './migrateV3';
import { addMonths, planPayments, planView, replan, splitEven } from './plan';

let n = 0;
const tx = (p: Partial<Transaction>): Transaction => ({
  id: `t${++n}`, amount: 100, category: 'Market', date: '2026-12-03', description: '', isIncome: false, ...p,
});
const asset = (p: Partial<Asset>): Asset => ({ id: 'a', name: 'Banka', type: 'Banka Hesabı', amount: 0, currentValue: 0, dateAdded: '2026-01-01', ...p });
const debt = (p: Partial<Debt>): Debt => ({
  id: 'd', name: 'Ali', type: 'Diğer', totalAmount: 0, paidAmount: 0, interestRate: 0, dueDate: '', isPaidOff: false, createdAt: '2026-11-01', ...p,
});

describe('hesaplanan bakiyeler', () => {
  it('hesap: açılış + harcama/gelir/transfer', () => {
    const txs = [
      tx({ assetId: 'a', amount: 200 }),
      tx({ kind: 'income', isIncome: true, assetId: 'a', amount: 1000 }),
      tx({ kind: 'transfer', assetId: 'a', toAssetId: 'b', amount: 300 }),
      tx({ amount: 50 }), // hesapsız harcama hiçbir bakiyeye dokunmaz
    ];
    const l = buildLedger(txs, []);
    expect(l.asset(asset({ openingBalance: 5000 }))).toBe(5500);
    expect(l.asset(asset({ id: 'b', openingBalance: 0 }))).toBe(300);
  });
  it('kayıt silinince/düzenlenince bakiye kendiliğinden düzelir', () => {
    const t = tx({ assetId: 'a', amount: 200 });
    expect(buildLedger([t], []).asset(asset({ openingBalance: 1000 }))).toBe(800);
    expect(buildLedger([{ ...t, amount: 250 }], []).asset(asset({ openingBalance: 1000 }))).toBe(750);
    expect(buildLedger([], []).asset(asset({ openingBalance: 1000 }))).toBe(1000);
  });
  it('taşınmamış kayıt saklanan değeri gösterir', () => {
    expect(buildLedger([tx({ assetId: 'a' })], []).asset(asset({ currentValue: 777 }))).toBe(777);
  });
  it('bakiye düzelt: açılış farka göre kayar', () => {
    expect(openingFor(900, 800, 1000)).toBe(1100);
  });
});

describe('borç ve alacak', () => {
  const ali = debt({ id: 'd', openingAmount: 10000, direction: 'iOwe', kind: 'person' });
  it('kullanıcının örneği: 300 ₺ eşyayla ödeme borçtan düşer, hesaba dokunmaz', () => {
    const pay = tx({ kind: 'debt', debtAction: 'pay', debtId: 'd', amount: 300, method: 'item', countAsSpending: true, category: 'Hediye' });
    const l = buildLedger([pay], [ali]);
    expect(l.debt(ali)).toEqual({ total: 10000, paid: 300, remaining: 9700, isPaidOff: false });
    expect(isSpending(pay)).toBe(true);
    expect(isSpending({ ...pay, countAsSpending: false })).toBe(false);
  });
  it('hesaptan ödeme bakiyeyi azaltır; borç alınca artar', () => {
    const txs = [
      tx({ kind: 'debt', debtAction: 'pay', debtId: 'd', amount: 1000, assetId: 'a' }),
      tx({ kind: 'debt', debtAction: 'add', debtId: 'd', amount: 2000, assetId: 'a' }),
    ];
    const l = buildLedger(txs, [ali]);
    expect(l.asset(asset({ openingBalance: 5000 }))).toBe(6000);
    expect(l.debt(ali).remaining).toBe(11000);
  });
  it('alacak: tahsilat hesaba girer, alacak azalır', () => {
    const mehmet = debt({ id: 'm', openingAmount: 5000, direction: 'owedToMe' });
    const l = buildLedger([tx({ kind: 'debt', debtAction: 'pay', debtId: 'm', amount: 2000, assetId: 'a' })], [mehmet]);
    expect(l.asset(asset({ openingBalance: 0 }))).toBe(2000);
    expect(l.debt(mehmet).remaining).toBe(3000);
  });
  it('silinen (helalleşme) borcu kapatır', () => {
    const l = buildLedger([tx({ kind: 'debt', debtAction: 'forgive', debtId: 'd', amount: 10000 })], [ali]);
    expect(l.debt(ali).isPaidOff).toBe(true);
  });
  it('kredi kartı: kartla harcama artırır, ödeme azaltır', () => {
    const card = debt({ id: 'k', openingAmount: 0, kind: 'card' });
    const l = buildLedger([tx({ debtId: 'k', amount: 500 }), tx({ kind: 'transfer', assetId: 'a', toDebtId: 'k', amount: 200 })], [card]);
    expect(l.debt(card).remaining).toBe(300);
  });
});

describe('taksit planı', () => {
  const plan = { startMonth: '2026-12', day: 5, installments: Array(10).fill(1000), since: '2026-12-01' };
  it('kullanıcının örneği: Aralık 300/1000, 700 kaldı, plana göre 700 geride', () => {
    const v = planView(plan, [{ amount: 300, date: '2026-12-07' }], '2026-12-07');
    expect(v.current).toMatchObject({ month: '2026-12', due: 1000, paid: 300, left: 700, status: 'partial' });
    expect(v.diff).toBe(-700);
    expect(v.months[1].status).toBe('upcoming');
  });
  it('taksit günü gelmeden geride sayılmaz', () => {
    expect(planView(plan, [], '2026-12-03').diff).toBe(0);
  });
  it('fazla ödeme sonraki aya geçer', () => {
    const v = planView(plan, [{ amount: 1500, date: '2026-12-06' }], '2026-12-10');
    expect(v.months[0].status).toBe('paid');
    expect(v.months[1]).toMatchObject({ paid: 500, left: 500 });
    expect(v.diff).toBe(500);
  });
  it('plan gelecek aydan başlasa da bu ayki ödeme ilk taksitten düşer, fazlası sonrakine geçer', () => {
    const jan = { startMonth: '2027-01', installments: Array(10).fill(1000), since: '2026-12-02', exact: true };
    const v = planView(jan, [{ amount: 2000, date: '2026-12-20' }], '2026-12-21');
    expect(v.months[0]).toMatchObject({ month: '2027-01', paid: 1000, status: 'paid' });
    expect(v.months[1]).toMatchObject({ month: '2027-02', paid: 1000, status: 'paid' });
    expect(v.next?.month).toBe('2027-03');
    expect(v.diff).toBe(2000);
  });
  it('sonraki ay yapılan ödeme önce geride kalan taksiti kapatır', () => {
    const v = planView(plan, [{ amount: 300, date: '2026-12-07' }, { amount: 1000, date: '2027-01-06' }], '2027-01-07');
    expect(v.months[0]).toMatchObject({ paid: 1000, status: 'paid' });
    expect(v.months[1]).toMatchObject({ paid: 300, left: 700, status: 'partial' });
    expect(v.next?.month).toBe('2027-01');
  });
  it('eski plan: ilk ayın birinden önce ama borç açıldıktan sonra yapılan ödeme sayılır', () => {
    const old = { startMonth: '2027-01', installments: [1000, 1000], since: '2027-01-01' };
    const txs = [tx({ kind: 'debt', debtAction: 'pay', debtId: 'd', amount: 300, date: '2026-12-10' })];
    expect(planPayments(old, txs, 'd', { createdAt: '2026-12-05T10:00:00Z' })).toHaveLength(1);
    expect(planPayments(old, txs, 'd', { createdAt: '2026-12-05T10:00:00Z', planHistory: [old] })).toHaveLength(0);
  });
  it('eşit olmayan taksitler ve bitiş', () => {
    const p = { startMonth: '2026-12', installments: [500, 1500], since: '2026-12-01' };
    const v = planView(p, [{ amount: 500, date: '2026-12-02' }, { amount: 1500, date: '2027-03-01' }], '2027-03-02');
    expect(v.done).toBe(true);
  });
  it('plan öncesi ödemeler plana sayılmaz', () => {
    const pays = planPayments(plan, [
      tx({ kind: 'debt', debtAction: 'pay', debtId: 'd', amount: 400, date: '2026-11-20' }),
      tx({ kind: 'debt', debtAction: 'pay', debtId: 'd', amount: 300, date: '2026-12-07' }),
      tx({ kind: 'debt', debtAction: 'add', debtId: 'd', amount: 999, date: '2026-12-07' }),
    ], 'd');
    expect(pays.map((p) => p.amount)).toEqual([300]);
  });
  it('yeniden planlama ve bölme', () => {
    expect(splitEven(9700, 10)).toEqual([970, 970, 970, 970, 970, 970, 970, 970, 970, 970]);
    expect(splitEven(1000, 3)).toEqual([333, 333, 334]);
    expect(replan(9700, 9, '2027-01', '2026-12-07', 5)).toMatchObject({ startMonth: '2027-01', since: '2026-12-07', day: 5 });
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });
});

describe('v3 geçişi', () => {
  // Eski MeDebit tarzı veri: bakiyeler artımlı tutulmuş
  const assets = [asset({ id: 'a', currentValue: 4300 }), asset({ id: 'b', currentValue: 150 })];
  const debts = [debt({ id: 'k', type: 'Kredi Kartı', totalAmount: 2500, paidAmount: 1000 }), debt({ id: 'l', type: 'Kredi', totalAmount: 20000, paidAmount: 5000 })];
  const goals: SavingsGoal[] = [{ id: 'g', name: 'Tatil', targetAmount: 10000, currentAmount: 1200, createdAt: '' }];
  const transactions = [
    tx({ assetId: 'a', amount: 700 }),
    tx({ kind: 'salary', isIncome: true, assetId: 'a', amount: 30000, category: 'Gelir' }),
    tx({ debtId: 'k', amount: 500 }),
    tx({ kind: 'transfer', assetId: 'a', toDebtId: 'k', amount: 1000 }),
    tx({ kind: 'transfer', assetId: 'a', toGoalId: 'g', amount: 200 }),
    tx({ amount: 80, category: 'Kahve' }),
  ];

  it('taşıma sonrası tüm rakamlar birebir aynı', () => {
    const p = planMigration({ assets, debts, goals, transactions, config: null });
    const apply = <T extends { id: string }>(xs: T[], patches: { id: string; data: Partial<T> }[]) =>
      xs.map((x) => ({ ...x, ...patches.find((q) => q.id === x.id)?.data }));
    const A = apply(assets, p.assets), D = apply(debts, p.debts), G = apply(goals, p.goals);
    const l = buildLedger(transactions, D);
    expect(A.map((a) => l.asset(a))).toEqual([4300, 150]);
    expect(D.map((d) => l.debt(d).remaining)).toEqual([1500, 15000]);
    expect(l.goal(G[0])).toBe(1200);
    expect(D[0].kind).toBe('card');
    // Sonradan eklenen kayıt artık doğru etkiler
    expect(buildLedger([...transactions, tx({ assetId: 'a', amount: 100 })], D).asset(A[0])).toBe(4200);
  });
  it('ikinci kez çalışınca hiçbir şey değişmez', () => {
    const p = planMigration({ assets, debts, goals, transactions, config: null });
    const A = assets.map((a) => ({ ...a, ...p.assets.find((q) => q.id === a.id)?.data }));
    const D = debts.map((d) => ({ ...d, ...p.debts.find((q) => q.id === d.id)?.data }));
    const G = goals.map((g) => ({ ...g, ...p.goals.find((q) => q.id === g.id)?.data }));
    const again = planMigration({ assets: A, debts: D, goals: G, transactions, config: { ...p.config } });
    expect([again.assets, again.debts, again.goals]).toEqual([[], [], []]);
  });
  it('maaş kaydı varsa dönem maaştan maaşa; kayıtlardaki yabancı kategori korunur', () => {
    const p = planMigration({ assets, debts, goals, transactions, config: null });
    expect(p.config.period).toBe('salary');
    expect(p.config.categories?.some((c) => c.name === 'Kahve')).toBe(true);
  });
});

describe('kategoriler', () => {
  it('yeniden adlandırma kayıtları da günceller; var olana verilirse birleştirir', () => {
    const txs = [tx({ category: 'Market' }), tx({ category: 'Yemek' })];
    const r = renameCategory(DEFAULT_CATEGORIES, 'Market', { name: 'Bakkal', emoji: '🛒', kind: 'expense' }, txs);
    expect(r.list.some((c) => c.name === 'Bakkal')).toBe(true);
    expect(r.changed).toHaveLength(1);
    const m = renameCategory(DEFAULT_CATEGORIES, 'Market', { name: 'Yemek', emoji: '🍽️', kind: 'expense' }, txs);
    expect(m.merged).toBe(true);
    expect(m.list.filter((c) => c.name === 'Yemek')).toHaveLength(1);
  });
  it('hiçbir kategori kaybolmaz', () => {
    expect(categoryList(null, [tx({ category: 'Sigara' })]).some((c) => c.name === 'Sigara')).toBe(true);
  });
});
