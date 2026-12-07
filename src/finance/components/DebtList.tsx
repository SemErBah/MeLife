import { CreditCard, Landmark, Plus, User } from 'lucide-react';
import { useFinance, useLedger } from '../store/useFinance';
import { useMoneySheets } from '../store/useMoneySheets';
import type { Debt } from '../types';
import { daysLeftLabel, daysUntil, financeToday, fmt, parseDate, safePct } from '../utils/format';
import { debtKind } from '../utils/ledger';
import { monthLabel, planPayments, planView } from '../utils/plan';
import { Bubble, Row } from './kit';

const fmtShort = (d: string) => parseDate(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });

/** Borç satırı: plan varsa bu ayın durumu, yoksa son tarih */
export function DebtRow({ d }: { d: Debt }) {
  const { transactions } = useFinance();
  const ledger = useLedger();
  const open = useMoneySheets((s) => s.open);
  const st = ledger.debt(d);
  const k = debtKind(d);
  const today = financeToday();
  const v = d.plan && st.remaining > 0 ? planView(d.plan, planPayments(d.plan, transactions, d.id, d), today) : null;
  const nx = v?.next;
  const sub = nx
    ? `${nx.month > today.slice(0, 7) ? 'Sıradaki · ' : ''}${monthLabel(nx.month, false)}: ${fmt(nx.paid)} / ${fmt(nx.due)}`
    : d.dueDate && st.remaining > 0 ? `${fmtShort(d.dueDate)} · ${daysLeftLabel(daysUntil(d.dueDate)).toLowerCase()}`
      : k === 'person' ? (d.note || 'Kişi') : (d.bankName && d.bankName !== 'Diğer' ? d.bankName : d.type);
  return (
    <Row onClick={() => open({ t: 'debt', id: d.id })}
      icon={<Bubble icon={k === 'person' ? <User size={16} /> : k === 'card' ? <CreditCard size={16} /> : <Landmark size={16} />} color={d.direction === 'owedToMe' ? 'var(--accent-base)' : undefined} />}
      title={d.name}
      sub={<>
        {sub}
        {st.total > 0 && st.remaining > 0 && (
          <span className="block h-1 rounded-full bg-surface-el mt-1.5 overflow-hidden max-w-[180px]">
            <span className="block h-full rounded-full" style={{ width: `${safePct(st.paid, st.total)}%`, background: 'var(--accent-base)' }} />
          </span>
        )}
      </>}
      right={<span className="text-[15px] font-semibold num">{st.remaining > 0 ? fmt(st.remaining) : 'Kapandı'}</span>} />
  );
}

export function useDebtGroups() {
  const { debts } = useFinance();
  const ledger = useLedger();
  const isActive = (d: Debt) => ledger.debt(d).remaining > 0 || debtKind(d) === 'card';
  const sort = (a: Debt, b: Debt) => ledger.debt(b).remaining - ledger.debt(a).remaining;
  return {
    mine: debts.filter((d) => (d.direction ?? 'iOwe') === 'iOwe' && isActive(d)).sort(sort),
    theirs: debts.filter((d) => d.direction === 'owedToMe' && isActive(d)).sort(sort),
    closed: debts.filter((d) => !isActive(d)),
  };
}

/** "Borç / alacak" düğmesi: var olanlardan birini seç ya da yenisini ekle */
export function DebtPicker() {
  const open = useMoneySheets((s) => s.open);
  const { mine, theirs } = useDebtGroups();
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => open({ t: 'debt', direction: 'iOwe' })} className="btn btn-primary"><Plus size={15} /> Yeni borcum</button>
        <button onClick={() => open({ t: 'debt', direction: 'owedToMe' })} className="btn btn-ghost"><Plus size={15} /> Yeni alacağım</button>
      </div>
      {mine.length > 0 && <div><p className="field-label">Borçlarım</p><div className="-mx-3">{mine.map((d) => <DebtRow key={d.id} d={d} />)}</div></div>}
      {theirs.length > 0 && <div><p className="field-label">Alacaklarım</p><div className="-mx-3">{theirs.map((d) => <DebtRow key={d.id} d={d} />)}</div></div>}
      {mine.length + theirs.length > 0 && <p className="text-[11px] text-text-muted text-center">Birine dokun: ödeme, eşyayla ödeme, artış ya da plan.</p>}
    </div>
  );
}

