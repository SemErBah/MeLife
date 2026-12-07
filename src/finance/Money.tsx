import { Banknote, CalendarClock, ChevronRight, CreditCard, HandCoins, Landmark, Minus, PiggyBank, Plus, Repeat, Settings2, Wallet, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import ProfileButton from '../components/ProfileButton';
import { ProgressBar, Segmented } from '../components/ui';
import { DebtRow, useDebtGroups } from './components/DebtList';
import { Bubble, CatIcon, Row, Section, TxRow } from './components/kit';
import { useFinance, useLedger } from './store/useFinance';
import { useMoneySheets } from './store/useMoneySheets';
import { isSpending } from './utils/effects';
import { minPayment } from './utils/finance';
import { daysLeftLabel, daysUntil, financeToday, fmt, parseDate, safePct } from './utils/format';
import { debtKind } from './utils/ledger';
import { monthLabel, planPayments, planView } from './utils/plan';
import { byCategory, currentPeriods, diffDays, dueBills, expectedSalary, nextBillDate, periodDays, shouldAskSalary, spentIn, type Period } from './utils/period';

const fmtDay = (d: string) => parseDate(d).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = (d: string) => parseDate(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });

type Tab = 'flow' | 'debts' | 'accounts' | 'bills';
const TAB_KEY = 'melife-money-tab';

/** Para: sade ana ekran. Bir rakam, üç düğme, gerekirse soru; ayrıntı sekmelerde. Bilgi verir, yargılamaz. */
export default function Money() {
  const { transactions, assets, debts, cashflows, savingsGoals, userConfig, isLoading } = useFinance();
  const ledger = useLedger();
  const open = useMoneySheets((s) => s.open);
  const today = financeToday();
  const mode = userConfig?.period ?? 'salary';
  const [tab, setTabState] = useState<Tab>(() => { try { return (localStorage.getItem(TAB_KEY) as Tab) || 'flow'; } catch { return 'flow'; } });
  const setTab = (t: Tab) => { setTabState(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* yok say */ } };

  const { current, previous } = useMemo(() => currentPeriods(transactions, today, mode), [transactions, today, mode]);
  const spent = spentIn(transactions, current);
  const budget = userConfig?.monthlyLimit || 0;
  const expected = mode === 'salary' ? expectedSalary(transactions, today, userConfig?.salaryDayHint) : null;
  const daysToSalary = expected ? diffDays(today, expected) : null;
  const totalAssets = assets.filter((a) => !a.archived).reduce((s, a) => s + ledger.asset(a), 0);
  const owe = debts.filter((d) => (d.direction ?? 'iOwe') === 'iOwe').reduce((s, d) => s + ledger.debt(d).remaining, 0);
  const owed = debts.filter((d) => d.direction === 'owedToMe').reduce((s, d) => s + ledger.debt(d).remaining, 0);

  if (isLoading) {
    return (
      <div className="page max-w-3xl" aria-busy="true">
        <div className="skeleton h-10 w-40" />
        <div className="skeleton h-40 rounded-3xl" />
        <div className="skeleton h-64 rounded-3xl" />
      </div>
    );
  }

  const empty = !assets.length && !transactions.length && !debts.length && !cashflows.length && !savingsGoals.length;
  const periodLabel = current.bySalary
    ? `Maaştan beri ${periodDays(current)} gün`
    : `${parseDate(current.start).toLocaleDateString('tr-TR', { month: 'long' })} başından beri`;

  return (
    <div className="page max-w-3xl">
      <header className="space-y-1">
        <div className="flex items-center justify-between">
          <p className="text-sm text-text-muted">
            {periodLabel}
            {daysToSalary !== null && daysToSalary > 0 && ` · maaşa ~${daysToSalary} gün`}
          </p>
          <div className="flex items-center gap-1">
            <button onClick={() => open({ t: 'settings' })} className="icon-btn text-text-muted" aria-label="Para ayarları"><Settings2 size={18} /></button>
            <ProfileButton />
          </div>
        </div>
        <h1 className="page-title">Para</h1>
      </header>

      <section className="now-card space-y-4">
        <div>
          <p className="eyebrow">{current.bySalary ? 'Maaştan beri harcadın' : 'Bu ay harcadın'}</p>
          <p className="text-5xl font-extrabold num tracking-tight mt-2">{fmt(spent)}</p>
          {budget > 0 && <BudgetLine spent={spent} budget={budget} daysLeft={daysToSalary} />}
        </div>
        {(assets.length > 0 || owe > 0 || owed > 0) && (
          <p className="text-sm text-text-muted">
            {assets.length > 0 && <>Hesaplarda <b className="text-text-main num">{fmt(totalAssets)}</b></>}
            {owe > 0 && <>{assets.length > 0 ? ' · ' : ''}borcun <b className="text-text-main num">{fmt(owe)}</b></>}
            {owed > 0 && <>{assets.length > 0 || owe > 0 ? ' · ' : ''}alacağın <b className="text-text-main num">{fmt(owed)}</b></>}
          </p>
        )}
        <div className="grid grid-cols-3 gap-2">
          <button onClick={() => open({ t: 'editor', preset: { kind: 'expense' } })} className="btn btn-primary px-2"><Minus size={16} /> Harcama</button>
          <button onClick={() => open({ t: 'editor', preset: { kind: 'income', isIncome: true } })} className="btn btn-ghost px-2"><Plus size={16} /> Gelir</button>
          <button onClick={() => open({ t: 'debts' })} className="btn btn-ghost px-2"><HandCoins size={16} /> Borç<span className="hidden sm:inline"> / alacak</span></button>
        </div>
      </section>

      <Nudges today={today} salaryMode={mode === 'salary'} />

      {empty ? (
        <section className="widget p-6 text-center space-y-3">
          <p className="font-display text-xl font-semibold">Buradan başla</p>
          <p className="text-sm text-text-muted">Bir hesap ekle (banka ya da nakit cüzdan). İstersen hiç hesap eklemeden de harcamalarını yazabilirsin.</p>
          <div className="flex gap-2 justify-center flex-wrap">
            <button onClick={() => open({ t: 'account' })} className="btn btn-primary btn-sm"><Wallet size={15} /> Hesap ekle</button>
            <button onClick={() => open({ t: 'debt' })} className="btn btn-ghost btn-sm"><HandCoins size={15} /> Borç / alacak</button>
          </div>
        </section>
      ) : (
        <>
          <Segmented value={tab} onChange={setTab} options={[
            { value: 'flow', label: 'Akış' },
            { value: 'debts', label: 'Borçlar' },
            { value: 'accounts', label: 'Hesaplar' },
            { value: 'bills', label: 'Düzenli' },
          ]} />
          {tab === 'flow' && <><Recent /><Categories current={current} previous={previous} /></>}
          {tab === 'debts' && <DebtLists />}
          {tab === 'accounts' && <><Accounts /><Goals /></>}
          {tab === 'bills' && <Bills today={today} />}
        </>
      )}
    </div>
  );
}

/* ── Bütçe satırı: düz bilgi, uyarı yok ─────────────────── */

function BudgetLine({ spent, budget, daysLeft }: { spent: number; budget: number; daysLeft: number | null }) {
  const left = budget - spent;
  return (
    <div className="mt-3 space-y-2">
      <ProgressBar pct={safePct(spent, budget)} color="var(--accent-base)" height={6} />
      <p className="text-sm text-text-muted">
        {left >= 0
          ? <>Bütçeden <b className="text-text-main num">{fmt(left)}</b> kaldı{daysLeft && daysLeft > 0 ? <> · günde ~<span className="num">{fmt(Math.floor(left / daysLeft))}</span></> : ''}</>
          : <>Bütçenin <b className="text-text-main num">{fmt(-left)}</b> üstündesin</>}
      </p>
    </div>
  );
}

/* ── Sorular ──────────────────────────────────────────── */

function useDismissed(key: string): [boolean, () => void] {
  const full = `melife-money-${key}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(full) === '1'; } catch { return false; } });
  return [hidden, () => { setHidden(true); try { localStorage.setItem(full, '1'); } catch { /* yok say */ } }];
}

function Nudges({ today, salaryMode }: { today: string; salaryMode: boolean }) {
  const { transactions, cashflows, debts, userConfig } = useFinance();
  const ledger = useLedger();
  const open = useMoneySheets((s) => s.open);
  const [salaryHidden, hideSalary] = useDismissed(`salary-${today}`);
  const [hiddenPlans, setHiddenPlans] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('melife-money-plans-hidden') || '[]'); } catch { return []; } });
  const hidePlan = (k: string) => {
    const next = [...hiddenPlans, k].slice(-50);
    setHiddenPlans(next);
    try { localStorage.setItem('melife-money-plans-hidden', JSON.stringify(next)); } catch { /* yok say */ }
  };
  const askSalary = salaryMode && !salaryHidden && shouldAskSalary(transactions, today, userConfig?.salaryDayHint);
  const bills = dueBills(cashflows, today);
  const paidRecently = (id: string) => transactions.some((t) => (t.toDebtId === id || (t.debtId === id && t.kind === 'debt')) && diffDays(t.date, today) <= 20);
  const soonDebts = debts.filter((d) => !d.plan && d.dueDate && daysUntil(d.dueDate) <= 3 && ledger.debt(d).remaining > 0 && !paidRecently(d.id));
  const todayDay = Number(today.slice(8));
  const installments = debts.flatMap((d) => {
    if (!d.plan || ledger.debt(d).remaining <= 0) return [];
    const v = planView(d.plan, planPayments(d.plan, transactions, d.id, d), today);
    // Sıradaki açık taksit bu ayın ya da geçmiş bir ayın taksitiyse sor (önden ödendiyse sorma)
    const m = v.next;
    const nowMonth = today.slice(0, 7);
    if (!m || m.month > nowMonth) return [];
    if (m.month === nowMonth && d.plan.day && d.plan.day - todayDay > 3) return [];
    const key = `${d.id}-${m.month}`;
    if (hiddenPlans.includes(key)) return [];
    return [{ d, m, key }];
  });

  if (!askSalary && !bills.length && !soonDebts.length && !installments.length) return null;

  return (
    <div className="space-y-2">
      {askSalary && (
        <Nudge icon={<Banknote size={18} />} title="Maaş yattı mı?" sub="Yattıysa ekle, yeni dönem başlasın."
          actions={<><button onClick={() => open({ t: 'salary' })} className="btn btn-soft-accent btn-sm">Yattı</button>
            <button onClick={hideSalary} className="icon-btn text-text-muted" aria-label="Henüz değil"><X size={16} /></button></>} />
      )}
      {installments.map(({ d, m, key }) => {
        const owe = (d.direction ?? 'iOwe') === 'iOwe';
        return (
          <Nudge key={key} icon={<CalendarClock size={18} />}
            title={`${d.name} · ${monthLabel(m.month, false)} taksiti`}
            sub={`${fmt(m.paid)} / ${fmt(m.due)} ${owe ? 'ödendi' : 'geldi'} · ${fmt(m.left)} kaldı`}
            actions={<><button onClick={() => open({ t: 'debt', id: d.id })} className="btn btn-soft-accent btn-sm">Bak</button>
              <button onClick={() => hidePlan(key)} className="icon-btn text-text-muted" aria-label="Bu ay sorma"><X size={16} /></button></>} />
        );
      })}
      {bills.map((b) => (
        <Nudge key={b.id} icon={<Repeat size={18} />}
          title={`${b.name} · ${fmt(b.amount)}`}
          sub={b.late === 0 ? (b.type === 'income' ? 'Bugün · geldi mi?' : 'Bugün · ödendi mi?') : `${b.late} gün önceydi · ${b.type === 'income' ? 'geldi mi?' : 'ödendi mi?'}`}
          actions={<button onClick={() => open({ t: 'billPay', id: b.id })} className="btn btn-soft-accent btn-sm">Bak</button>} />
      ))}
      {soonDebts.map((d) => {
        const st = ledger.debt(d);
        const isCard = debtKind(d) === 'card';
        return (
          <Nudge key={d.id} icon={<CreditCard size={18} />}
            title={`${d.name} · ${fmt(isCard ? Math.ceil(minPayment({ ...d, totalAmount: st.total, paidAmount: st.paid })) : st.remaining)}`}
            sub={`${daysLeftLabel(daysUntil(d.dueDate))}${isCard ? ' · asgari' : ''}`}
            actions={<button onClick={() => open({ t: 'debt', id: d.id })} className="btn btn-soft-accent btn-sm">Bak</button>} />
        );
      })}
    </div>
  );
}

function Nudge({ icon, title, sub, actions }: { icon: React.ReactNode; title: string; sub: string; actions: React.ReactNode }) {
  return (
    <div className="card p-3.5 flex items-center gap-3">
      <Bubble icon={icon} color="var(--accent-base)" />
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-[15px] truncate">{title}</p>
        <p className="text-xs text-text-muted">{sub}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">{actions}</div>
    </div>
  );
}

/* ── Akış ─────────────────────────────────────────────── */

function Recent() {
  const { transactions } = useFinance();
  const open = useMoneySheets((s) => s.open);
  const recent = [...transactions].sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '')).slice(0, 15);
  const groups = recent.reduce<{ date: string; items: typeof recent }[]>((acc, t) => {
    const last = acc[acc.length - 1];
    if (last?.date === t.date) last.items.push(t); else acc.push({ date: t.date, items: [t] });
    return acc;
  }, []);

  return (
    <Section title="Son kayıtlar" action={<button className="widget-link" onClick={() => open({ t: 'allTx' })}>Tümü · ara <ChevronRight size={13} className="inline -mt-0.5" /></button>}>
      {groups.length === 0 ? (
        <p className="text-sm text-text-muted px-3 pb-2">Henüz kayıt yok. Yukarıdaki "Harcama" ile başlayabilirsin.</p>
      ) : groups.map((g) => {
        const daySpent = g.items.filter(isSpending).reduce((s, t) => s + t.amount, 0);
        return (
          <div key={g.date} className="mb-1">
            <div className="flex justify-between px-3 pt-1">
              <p className="slot-label px-0 capitalize">{fmtDay(g.date)}</p>
              {daySpent > 0 && <p className="text-[11px] text-text-muted num">−{fmt(daySpent)}</p>}
            </div>
            {g.items.map((t) => <TxRow key={t.id} tx={t} />)}
          </div>
        );
      })}
    </Section>
  );
}

function Categories({ current, previous }: { current: Period; previous: Period }) {
  const { transactions } = useFinance();
  const [all, setAll] = useState(false);
  const cur = byCategory(transactions, current);
  const prev = byCategory(transactions, previous);
  const rows = Object.entries(cur).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return null;
  const max = rows[0][1];
  const shown = all ? rows : rows.slice(0, 5);

  return (
    <Section title="Nereye gitti">
      <ul className="px-3 pb-1 space-y-3">
        {shown.map(([cat, v]) => {
          const p = prev[cat];
          const change = p ? Math.round(((v - p) / p) * 100) : null;
          return (
            <li key={cat} className="flex items-center gap-3">
              <CatIcon category={cat} size={30} />
              <div className="flex-1 min-w-0">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="font-medium truncate">{cat}</span>
                  <span className="num font-semibold">{fmt(v)}</span>
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <div className="flex-1 h-1.5 rounded-full bg-surface-el overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${(v / max) * 100}%`, background: 'var(--text-muted)', opacity: 0.55 }} />
                  </div>
                  {change !== null && Math.abs(change) >= 5 && (
                    <span className="text-[10px] text-text-muted num w-16 text-right">{change > 0 ? '+' : '−'}%{Math.abs(change)} önceki</span>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > 5 && (
        <button onClick={() => setAll(!all)} className="text-xs font-semibold text-text-muted px-3" style={{ minHeight: 32 }}>
          {all ? 'Daha az' : `Tümü (${rows.length})`}
        </button>
      )}
    </Section>
  );
}

/* ── Borçlar & alacaklar ───────────────────────────────── */

const addBtn = (onClick: () => void, label = 'Ekle') => (
  <button className="widget-link" onClick={onClick}><Plus size={13} className="inline -mt-0.5" /> {label}</button>
);

function DebtLists() {
  const open = useMoneySheets((s) => s.open);
  const { mine, theirs, closed } = useDebtGroups();
  const [showClosed, setShowClosed] = useState(false);
  return (
    <>
      <Section title="Borçlarım" action={addBtn(() => open({ t: 'debt', direction: 'iOwe' }))}>
        {mine.length === 0
          ? <p className="text-sm text-text-muted px-3 pb-2">Borcun yok. Arkadaşa borç, kredi, kart… buradan eklenir.</p>
          : mine.map((d) => <DebtRow key={d.id} d={d} />)}
      </Section>
      <Section title="Alacaklarım" action={addBtn(() => open({ t: 'debt', direction: 'owedToMe' }))}>
        {theirs.length === 0
          ? <p className="text-sm text-text-muted px-3 pb-2">Birine borç verdiysen buraya yaz; geri geldikçe düşersin.</p>
          : theirs.map((d) => <DebtRow key={d.id} d={d} />)}
      </Section>
      {closed.length > 0 && (
        <div>
          <button onClick={() => setShowClosed(!showClosed)} className="text-xs font-semibold text-text-muted px-3" style={{ minHeight: 32 }}>
            {showClosed ? 'Kapananları gizle' : `Kapananlar (${closed.length})`}
          </button>
          {showClosed && <div className="widget px-2 py-1">{closed.map((d) => <DebtRow key={d.id} d={d} />)}</div>}
        </div>
      )}
    </>
  );
}

/* ── Hesaplar & kumbaralar ─────────────────────────────── */

function Accounts() {
  const { assets } = useFinance();
  const ledger = useLedger();
  const open = useMoneySheets((s) => s.open);
  const list = assets.filter((a) => !a.archived).map((a) => ({ a, v: ledger.asset(a) })).sort((x, y) => y.v - x.v);
  return (
    <Section title="Hesaplar" action={addBtn(() => open({ t: 'account' }))}>
      {list.length === 0
        ? <p className="text-sm text-text-muted px-3 pb-2">Banka hesabı, nakit cüzdan, altın…</p>
        : list.map(({ a, v }) => (
          <Row key={a.id} onClick={() => open({ t: 'account', id: a.id })}
            icon={<Bubble icon={a.type === 'Nakit' ? <Banknote size={16} /> : <Landmark size={16} />} />}
            title={a.name} sub={a.bankName && a.bankName !== 'Diğer' ? a.bankName : a.type}
            right={<span className="text-[15px] font-semibold num">{fmt(v)}</span>} />
        ))}
    </Section>
  );
}

function Goals() {
  const { savingsGoals } = useFinance();
  const ledger = useLedger();
  const open = useMoneySheets((s) => s.open);
  return (
    <Section title="Kumbaralar" action={addBtn(() => open({ t: 'goal' }))}>
      {savingsGoals.length === 0
        ? <p className="text-sm text-text-muted px-3 pb-2">Acil durum, tatil, laptop… Hesaptan aktarınca bakiyen de güncellenir.</p>
        : savingsGoals.map((g) => {
          const cur = ledger.goal(g);
          return (
            <Row key={g.id} onClick={() => open({ t: 'goal', id: g.id })}
              icon={<Bubble icon={<PiggyBank size={16} />} color="var(--accent-base)" />}
              title={g.name}
              sub={<span className="block h-1 rounded-full bg-surface-el mt-1 overflow-hidden max-w-[180px]">
                <span className="block h-full rounded-full" style={{ width: `${safePct(cur, g.targetAmount)}%`, background: 'var(--accent-base)' }} />
              </span>}
              right={<span className="text-sm num"><b>{fmt(cur)}</b> <span className="text-text-muted">/ {fmt(g.targetAmount)}</span></span>} />
          );
        })}
    </Section>
  );
}

/* ── Düzenli ──────────────────────────────────────────── */

function Bills({ today }: { today: string }) {
  const { cashflows } = useFinance();
  const open = useMoneySheets((s) => s.open);
  const rows = cashflows
    .map((c) => ({ c, next: nextBillDate(c, today) }))
    .filter((x) => x.next || x.c.isRecurring)
    .sort((a, b) => (a.next || '9').localeCompare(b.next || '9'));
  const monthly = cashflows.filter((c) => c.isRecurring && c.type === 'expense').reduce((s, c) => s + c.amount, 0);

  return (
    <Section title="Abonelik & faturalar" action={addBtn(() => open({ t: 'bill' }))}>
      {rows.length === 0
        ? <p className="text-sm text-text-muted px-3 pb-2">Kira, internet, Netflix… Günü gelince "ödendi mi?" diye sorarım.</p>
        : <>
          {monthly > 0 && <p className="text-xs text-text-muted px-3 pb-1">Aylık toplam <span className="num">{fmt(monthly)}</span></p>}
          {rows.map(({ c, next }) => (
            <Row key={c.id} onClick={() => open({ t: 'bill', id: c.id })}
              icon={c.type === 'income' ? <Bubble icon={<Plus size={16} />} color="var(--accent-base)" /> : <CatIcon category={c.category || 'Abonelik'} />}
              title={c.name}
              sub={next ? `Sıradaki ${fmtShort(next)}` : 'Bitti'}
              right={<span className={`text-[15px] font-semibold num ${c.type === 'income' ? 'text-accent' : ''}`}>{c.type === 'income' ? '+' : ''}{fmt(c.amount)}</span>} />
          ))}
        </>}
    </Section>
  );
}
