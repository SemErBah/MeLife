import { ArrowDownLeft, ArrowUpRight, CalendarClock, Check, Gift, HandCoins, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Field, ProgressBar, Segmented, Toggle } from '../../components/ui';
import { useStore } from '../../store/useStore';
import { confirmAction, run, toast } from '../../store/useUI';
import { BANKS } from '../constants';
import { useCategories, useFinance, useLedger } from '../store/useFinance';
import { useMoneySheets } from '../store/useMoneySheets';
import type { Debt, DebtAction, DebtDirection, DebtKind, DebtPlan, DebtType, PayMethod, Transaction } from '../types';
import { pickable } from '../utils/categories';
import { minPayment } from '../utils/finance';
import { daysLeftLabel, daysUntil, financeToday, fmt, parseAmount, parseDate, safePct } from '../utils/format';
import { debtKind } from '../utils/ledger';
import { addMonths, monthLabel, monthOf, planPayments, planView, replan, splitEven, type PlanMonth } from '../utils/plan';
import { AmountBig, Bubble, Chips, DateField } from './kit';
import { splitRef, useSourceOptions } from './kitHooks';

/* Borç & alacak: bir kişiyle ya da bankayla hesaplaşma.
   Açılış tutarı + olaylar (ödeme, artış, silinme). Plan isteğe bağlı bir rehber. */

const num = (s: string) => s.replace(/[^\d.,]/g, '');

const KINDS: { value: DebtKind; label: string; type: DebtType }[] = [
  { value: 'person', label: 'Kişi', type: 'Diğer' },
  { value: 'loan', label: 'Kredi', type: 'Kredi' },
  { value: 'card', label: 'Kredi kartı', type: 'Kredi Kartı' },
  { value: 'overdraft', label: 'Ek hesap', type: 'Ek Hesap' },
  { value: 'other', label: 'Diğer', type: 'Diğer' },
];

const METHOD_LABEL: Record<DebtDirection, Record<PayMethod, string>> = {
  iOwe: { cash: 'Nakit', account: 'Hesaptan', item: 'Eşya / hizmet aldım', offset: 'Mahsup', other: 'Diğer' },
  owedToMe: { cash: 'Nakit', account: 'Hesabıma', item: 'Eşya / hizmet verdi', offset: 'Mahsup', other: 'Diğer' },
};

const ACTION_LABEL: Record<DebtDirection, Record<DebtAction, string>> = {
  iOwe: { pay: 'Ödedim', add: 'Borç arttı', forgive: 'Silindi' },
  owedToMe: { pay: 'Aldım', add: 'Daha verdim', forgive: 'Vazgeçtim' },
};

function ToggleRow({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-[11px] text-text-muted">{hint}</span>}
      </span>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

const dirOf = (d: Debt): DebtDirection => d.direction ?? 'iOwe';

/** Kişi adı mı, kurum mu — başlığın altında ne yazacağı */
function subtitle(d: Debt) {
  const k = debtKind(d);
  const owe = dirOf(d) === 'iOwe';
  if (k === 'person') return owe ? 'Borcum' : 'Alacağım';
  return [d.bankName && d.bankName !== 'Diğer' ? d.bankName : null, KINDS.find((x) => x.value === k)?.label].filter(Boolean).join(' · ');
}

/* ═══ Kök ═══════════════════════════════════════════════ */

type Screen = { s: 'view' } | { s: 'event'; action: DebtAction; txId?: string } | { s: 'plan' } | { s: 'edit' };

export function DebtSheet({ id, eventId, direction }: { id?: string; eventId?: string; direction?: DebtDirection }) {
  const { debts, transactions } = useFinance();
  const d = id ? debts.find((x) => x.id === id) : undefined;
  const ev = eventId ? transactions.find((t) => t.id === eventId) : undefined;
  const [screen, setScreen] = useState<Screen>(ev?.debtAction ? { s: 'event', action: ev.debtAction, txId: ev.id } : { s: 'view' });
  const back = () => setScreen({ s: 'view' });

  if (!d) return <DebtForm direction={direction} />;
  if (screen.s === 'edit') return <DebtForm id={d.id} onDone={back} />;
  if (screen.s === 'plan') return <PlanEditor debt={d} onDone={back} />;
  if (screen.s === 'event') return <DebtEventForm key={screen.txId ?? screen.action} debt={d} action={screen.action} txId={screen.txId} onDone={eventId ? undefined : back} />;
  return <DebtView debt={d} go={setScreen} />;
}

/* ═══ Görünüm ═══════════════════════════════════════════ */

function DebtView({ debt: d, go }: { debt: Debt; go: (s: Screen) => void }) {
  const { transactions, deleteDebt, removeTransaction } = useFinance();
  const ledger = useLedger();
  const close = useMoneySheets((s) => s.close);
  const st = ledger.debt(d);
  const owe = dirOf(d) === 'iOwe';
  const isCard = debtKind(d) === 'card';
  const today = financeToday();
  const history = useMemo(() => transactions
    .filter((t) => t.debtId === d.id || t.toDebtId === d.id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '')), [transactions, d.id]);
  const view = d.plan ? planView(d.plan, planPayments(d.plan, transactions, d.id, d), today) : null;
  const days = d.dueDate ? daysUntil(d.dueDate) : null;
  const labels = ACTION_LABEL[dirOf(d)];

  const remove = async () => {
    const own = history.filter((t) => t.kind === 'debt');
    const msg = own.length
      ? `Bununla ilgili ${own.length} kayıt da silinir; seçtiğin hesapların bakiyeleri buna göre geri döner. Sadece kapatmak istiyorsan silmene gerek yok, kapanınca kendiliğinden "Kapananlar"a geçer.`
      : 'Kayıt silinir.';
    if (!await confirmAction({ title: `"${d.name}" silinsin mi?`, message: msg, confirmLabel: 'Sil', danger: true })) return;
    if (await run(async () => {
      await Promise.all(own.map((t) => removeTransaction(t.id)));
      await deleteDebt(d.id);
    }, 'Silindi')) close();
  };

  return (
    <div className="space-y-5">
      <div className="text-center">
        <p className="text-xs text-text-muted">{subtitle(d)}</p>
        <p className="text-4xl font-extrabold num mt-1">{st.remaining > 0 ? fmt(st.remaining) : 'Kapandı'}</p>
        {st.remaining > 0 && (
          <p className="text-xs text-text-muted mt-1">
            {owe ? 'kalan borcun' : 'sana borcu'}
            {d.dueDate && days !== null ? ` · son ödeme ${parseDate(d.dueDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} (${daysLeftLabel(days).toLowerCase()})` : ''}
          </p>
        )}
        {st.total > 0 && <div className="mt-4"><ProgressBar pct={safePct(st.paid, st.total)} color="var(--accent-base)" height={6} /></div>}
        <p className="text-[11px] text-text-muted mt-1.5">
          {fmt(st.paid)} {owe ? 'ödendi' : 'geri geldi'} · toplam {fmt(st.total)}
          {d.interestRate ? ` · aylık faiz %${d.interestRate}` : ''}
          {isCard && st.remaining > 0 ? ` · asgari ≈ ${fmt(Math.ceil(minPayment({ ...d, totalAmount: st.total, paidAmount: st.paid })))}` : ''}
        </p>
        {d.note && <p className="text-xs text-text-muted mt-2 italic">“{d.note}”</p>}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button onClick={() => go({ s: 'event', action: 'pay' })} className="btn btn-primary col-span-3">
          <HandCoins size={16} /> {owe ? 'Ödeme ekle' : 'Geri aldım'}
        </button>
        <button onClick={() => go({ s: 'event', action: 'add' })} className="btn btn-ghost btn-sm"><Plus size={14} /> {labels.add}</button>
        <button onClick={() => go({ s: 'event', action: 'forgive' })} className="btn btn-ghost btn-sm"><Undo2 size={14} /> {labels.forgive}</button>
        <button onClick={() => go({ s: 'plan' })} className="btn btn-ghost btn-sm"><CalendarClock size={14} /> {d.plan ? 'Plan' : 'Taksit'}</button>
      </div>

      {d.plan && view && <PlanBlock plan={d.plan} view={view} owe={owe} onReplan={() => go({ s: 'plan' })} />}

      <div>
        <p className="field-label">Geçmiş</p>
        {history.length === 0
          ? <p className="text-sm text-text-muted">Henüz bir hareket yok.</p>
          : <ul className="-mx-3">{history.map((t) => <EventRow key={t.id} t={t} debt={d} onOpen={() => t.kind === 'debt' && t.debtAction ? go({ s: 'event', action: t.debtAction, txId: t.id }) : useMoneySheets.getState().open({ t: 'editor', id: t.id })} />)}</ul>}
        <p className="text-[11px] text-text-muted mt-2 px-1">Başlangıç: {fmt(d.openingAmount ?? st.total)}{d.createdAt ? ` · ${new Date(d.createdAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => go({ s: 'edit' })} className="btn btn-ghost"><Pencil size={15} /> Düzenle</button>
        <button type="button" onClick={remove} className="btn btn-ghost"><Trash2 size={15} /> Sil</button>
      </div>
    </div>
  );
}

function EventRow({ t, debt, onOpen }: { t: Transaction; debt: Debt; onOpen: () => void }) {
  const { assets } = useFinance();
  const dir = dirOf(debt);
  const acc = assets.find((a) => a.id === (t.assetId ?? t.toAssetId))?.name;
  let title: string; let icon: React.ReactNode; let sign: '+' | '−';
  if (t.kind === 'debt') {
    title = ACTION_LABEL[dir][t.debtAction ?? 'pay'];
    if (t.debtAction === 'pay' && t.method) title += ` · ${METHOD_LABEL[dir][t.method].toLocaleLowerCase('tr-TR')}`;
    icon = t.method === 'item' ? <Gift size={15} /> : t.debtAction === 'add' ? <ArrowUpRight size={15} /> : t.debtAction === 'forgive' ? <Undo2 size={15} /> : <ArrowDownLeft size={15} />;
    sign = t.debtAction === 'add' ? '+' : '−';
  } else if (t.toDebtId) {
    title = 'Ödeme'; icon = <ArrowDownLeft size={15} />; sign = '−';
  } else {
    title = t.description || t.category; icon = <ArrowUpRight size={15} />; sign = '+'; // kartla harcama
  }
  const sub = [parseDate(t.date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }), t.note, acc, t.countAsSpending ? 'harcamalarda' : null].filter(Boolean).join(' · ');
  return (
    <li>
      <button onClick={onOpen} className="row-item w-full text-left min-h-0">
        <Bubble icon={icon} color={sign === '−' ? 'var(--accent-base)' : undefined} />
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-medium truncate">{title}</span>
          <span className="block text-xs text-text-muted truncate">{sub}</span>
        </span>
        <span className="text-[15px] font-semibold num shrink-0">{sign}{fmt(t.amount)}</span>
      </button>
    </li>
  );
}

/* ═══ Plan ay ay ════════════════════════════════════════ */

function PlanBlock({ plan, view, owe, onReplan }: { plan: DebtPlan; view: ReturnType<typeof planView>; owe: boolean; onReplan: () => void }) {
  const [all, setAll] = useState(false);
  const now = monthOf(financeToday());
  const idx = Math.max(view.months.findIndex((m) => m.month >= now), 0);
  const firstOpen = view.months.findIndex((m) => m.status === 'partial' || m.status === 'open');
  const from = Math.max(Math.min(firstOpen === -1 ? idx : firstOpen, idx) , 0);
  const shown = all ? view.months : view.months.slice(from, from + 3);
  const n = plan.installments.length;
  const even = plan.installments.every((x) => x === plan.installments[0]);
  const diffText = view.done ? 'Plan tamamlandı 🎉'
    : Math.abs(view.diff) < 1 ? 'Plana göre tam yerindesin'
      : view.diff > 0 ? `Plana göre ${fmt(view.diff)} öndesin` : `Plana göre ${fmt(-view.diff)} geride`;

  return (
    <div className="rounded-2xl bg-surface-el p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">{n} ay{even ? ` × ${fmt(plan.installments[0])}` : ''}</p>
          <p className="text-xs text-text-muted">{monthLabel(plan.startMonth)} – {monthLabel(addMonths(plan.startMonth, n - 1))}{plan.day ? ` · her ayın ${plan.day}'i` : ''}</p>
        </div>
        <button onClick={onReplan} className="widget-link shrink-0">Yeniden planla</button>
      </div>
      <p className="text-sm">{diffText}</p>
      <ul className="space-y-1.5">
        {shown.map((m) => <PlanRow key={m.month} m={m} owe={owe} current={m.month === now} />)}
      </ul>
      {n > 3 && (
        <button onClick={() => setAll(!all)} className="text-xs font-semibold text-text-muted" style={{ minHeight: 28 }}>
          {all ? 'Daha az göster' : `Tüm aylar (${n})`}
        </button>
      )}
    </div>
  );
}

function PlanRow({ m, owe, current }: { m: PlanMonth; owe: boolean; current: boolean }) {
  const label = m.status === 'paid' ? (owe ? 'ödendi' : 'geldi')
    : m.status === 'upcoming' ? (m.paid > 0 ? `${fmt(m.left)} kaldı` : 'bekliyor')
      : m.status === 'partial' ? `${fmt(m.left)} kaldı` : current ? 'bu ay' : 'ödenmedi';
  return (
    <li className={`flex items-center gap-2 text-sm ${current ? 'font-semibold' : ''}`}>
      <span className="w-20 capitalize truncate">{monthLabel(m.month, false)}</span>
      <span className="flex-1 h-1.5 rounded-full bg-surface overflow-hidden">
        <span className="block h-full rounded-full" style={{ width: `${safePct(m.paid, m.due)}%`, background: 'var(--accent-base)' }} />
      </span>
      <span className="num text-xs w-28 text-right">{fmt(m.paid)} / {fmt(m.due)}</span>
      <span className="text-[11px] text-text-muted w-16 text-right flex items-center justify-end gap-0.5">
        {m.status === 'paid' && <Check size={11} />}{label}
      </span>
    </li>
  );
}

function PlanEditor({ debt: d, onDone }: { debt: Debt; onDone: () => void }) {
  const { setPlan } = useFinance();
  const ledger = useLedger();
  const remaining = ledger.debt(d).remaining;
  const today = financeToday();
  const [months, setMonths] = useState(d.plan ? String(d.plan.installments.length) : '10');
  const [start, setStart] = useState(d.plan ? monthOf(today) : addMonths(monthOf(today), 1));
  const [day, setDay] = useState(d.plan?.day ? String(d.plan.day) : '');
  const [total, setTotal] = useState(String(remaining));
  const n = Math.min(Math.max(Number(months) || 0, 0), 120);
  const t = parseAmount(total || '0');
  const [custom, setCustom] = useState<string[] | null>(null);
  const installments = custom ? custom.map((x) => parseAmount(x || '0') || 0) : splitEven(t, n);
  const sum = installments.reduce((a, b) => a + b, 0);

  const save = async () => {
    if (!installments.length) return;
    const dd = Number(day);
    // Toplam = bugünkü kalan; bugünden sonraki her ödeme sıradaki taksitten düşer (ilk ay gelecekte olsa bile)
    const plan = { ...replan(t, n, start, today, dd >= 1 && dd <= 31 ? dd : undefined), installments };
    if (await run(() => setPlan(d, plan), 'Plan kaydedildi')) onDone();
  };
  const clear = async () => {
    if (await confirmAction({ title: 'Plan kaldırılsın mı?', message: 'Ödemeler olduğu gibi kalır, sadece ay ay görünüm gider.', confirmLabel: 'Kaldır' })
      && await run(() => setPlan(d, null), 'Plan kaldırıldı')) onDone();
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-text-muted">
        {d.plan ? 'Kalanı yeniden böl. Eski ödemeler olduğu gibi kalır; yeni plan bugünden itibaren sayar.' : 'Taksit planı bir rehber. Ne zaman ödersen öde, ödeme sıradaki taksitten düşer; fazlası bir sonrakine geçer.'}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Toplam"><input className="input num text-lg font-bold" inputMode="decimal" value={total} onChange={(e) => { setTotal(num(e.target.value)); setCustom(null); }} /></Field>
        <Field label="Kaç ay?"><input className="input num text-lg font-bold" inputMode="numeric" value={months} onChange={(e) => { setMonths(e.target.value.replace(/\D/g, '').slice(0, 3)); setCustom(null); }} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="İlk ay"><input type="month" className="input" value={start} onChange={(e) => setStart(e.target.value || monthOf(today))} /></Field>
        <Field label="Ayın kaçı? (isteğe bağlı)"><input className="input num" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="—" /></Field>
      </div>

      {n > 0 && t > 0 && (
        <div className="rounded-2xl bg-surface-el p-3.5 space-y-2">
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold">{custom ? 'Taksitler' : `${n} × ${fmt(installments[0])}${installments[n - 1] !== installments[0] ? ` (son ay ${fmt(installments[n - 1])})` : ''}`}</p>
            <button type="button" className="widget-link" onClick={() => setCustom(custom ? null : installments.map(String))}>{custom ? 'Eşit böl' : 'Tek tek değiştir'}</button>
          </div>
          {custom && (
            <ul className="space-y-1.5 max-h-64 overflow-y-auto">
              {custom.map((v, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="flex-1 text-sm capitalize">{monthLabel(addMonths(start, i))}</span>
                  <input className="input num w-28 py-1.5" inputMode="decimal" value={v} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? num(e.target.value) : x)))} />
                </li>
              ))}
            </ul>
          )}
          {custom && Math.abs(sum - t) >= 1 && <p className="text-xs text-text-muted">Taksitlerin toplamı {fmt(sum)}; toplamdan {fmt(Math.abs(sum - t))} {sum > t ? 'fazla' : 'az'}. Böyle de kaydedebilirsin.</p>}
        </div>
      )}

      <div className="grid grid-cols-[auto_1fr] gap-2">
        <button type="button" onClick={onDone} className="btn btn-ghost">Vazgeç</button>
        <button type="button" onClick={save} disabled={!(n > 0 && sum > 0)} className="btn btn-primary">Planı kaydet</button>
      </div>
      {d.plan && <button type="button" onClick={clear} className="btn btn-ghost w-full">Planı kaldır</button>}
    </div>
  );
}

/* ═══ Olay: ödeme / artış / silinme ═════════════════════ */

function DebtEventForm({ debt: d, action: initial, txId, onDone }: { debt: Debt; action: DebtAction; txId?: string; onDone?: () => void }) {
  const { transactions, assets, debtEvent, removeTransaction } = useFinance();
  const ledger = useLedger();
  const cats = useCategories();
  const close = useMoneySheets((s) => s.close);
  const opts = useSourceOptions();
  const tx = txId ? transactions.find((t) => t.id === txId) : undefined;
  const dir = dirOf(d);
  const owe = dir === 'iOwe';
  const st = ledger.debt(d);
  const today = financeToday();
  const cashAcc = assets.find((a) => a.type === 'Nakit');

  const [action, setAction] = useState<DebtAction>(tx?.debtAction ?? initial);
  const [amount, setAmount] = useState(tx ? String(tx.amount).replace('.', ',') : '');
  const [method, setMethod] = useState<PayMethod>(tx?.method ?? (debtKind(d) === 'person' ? 'cash' : 'account'));
  const [acc, setAcc] = useState(tx?.assetId ? `a:${tx.assetId}` : tx ? '' : method === 'cash' ? (cashAcc ? `a:${cashAcc.id}` : '') : (opts.accounts[0]?.value ?? ''));
  const [spend, setSpend] = useState(tx ? !!tx.countAsSpending : method === 'item');
  const [category, setCategory] = useState(tx?.category && tx.category !== 'Diğer' ? tx.category : 'Hediye');
  const [date, setDate] = useState(tx?.date ?? today);
  const [note, setNote] = useState(tx?.note ?? '');
  const value = parseAmount(amount);
  const doneFn = onDone ?? close;

  const view = d.plan ? planView(d.plan, planPayments(d.plan, transactions.filter((t) => t.id !== txId), d.id, d), today) : null;
  const next = view?.next;
  const monthLeft = next && next.left > 0 ? next.left : 0;
  const remainingNow = tx ? st.remaining + (tx.debtAction === 'add' ? -tx.amount : tx.amount) : st.remaining;

  const pickMethod = (m: PayMethod) => {
    setMethod(m);
    if (!tx) {
      if (m === 'item') { setSpend(true); setAcc(''); }
      else setSpend(false);
      if (m === 'cash') setAcc(cashAcc ? `a:${cashAcc.id}` : '');
      if (m === 'account') setAcc(opts.accounts.find((o) => o.value !== (cashAcc ? `a:${cashAcc.id}` : ''))?.value ?? opts.accounts[0]?.value ?? '');
      if (m === 'offset') setAcc('');
    }
  };

  const usesAccount = action === 'add' || (action === 'pay' && (method === 'cash' || method === 'account' || method === 'other'));
  const accLabel = action === 'add'
    ? owe ? 'Para hangi hesaba girdi?' : 'Hangi hesaptan verdin?'
    : owe ? 'Hangi hesaptan çıktı?' : 'Hangi hesaba girdi?';

  const save = async () => {
    if (!(value > 0)) return;
    const a = splitRef(acc).id || undefined;
    const ok = await run(() => debtEvent(d, {
      action, amount: value, date, note: note.trim() || undefined,
      method: action === 'pay' ? method : undefined,
      assetId: usesAccount ? a : undefined,
      countAsSpending: action === 'pay' && owe && spend,
      category: action === 'pay' && owe && spend ? category : undefined,
    }, txId));
    if (!ok) return;
    if (action !== 'add' && value >= remainingNow && remainingNow > 0) toast(owe ? `"${d.name}" borcu kapandı 🎉` : `"${d.name}" alacağı kapandı 🎉`);
    else toast(txId ? 'Güncellendi' : 'Kaydedildi');
    doneFn();
  };

  const remove = async () => {
    if (!tx) return;
    if (await confirmAction({ title: 'Bu kayıt silinsin mi?', message: 'Borç ve (seçildiyse) hesap bakiyesi buna göre geri döner.', confirmLabel: 'Sil', danger: true })
      && await run(() => removeTransaction(tx.id), 'Silindi')) doneFn();
  };

  const labels = ACTION_LABEL[dir];
  const spendCats = pickable(cats, 'expense', transactions).slice(0, 12);
  if (!spendCats.some((c) => c.name === category)) spendCats.unshift(cats.find((c) => c.name === category) ?? { name: category, emoji: '•', kind: 'expense' });

  return (
    <div className="space-y-5">
      <Segmented value={action} onChange={(v) => setAction(v as DebtAction)}
        options={[{ value: 'pay', label: labels.pay }, { value: 'add', label: labels.add }, { value: 'forgive', label: labels.forgive }]} />

      <p className="text-xs text-text-muted text-center -mb-2">
        {action === 'pay' ? (owe ? `${d.name} borcundan düşer` : `${d.name} alacağından düşer`)
          : action === 'add' ? (owe ? `${d.name}'den yeni borç aldın` : `${d.name}'e yeniden borç verdin`)
            : (owe ? 'Kalanın ne kadarını sildi? (helal etti)' : 'Ne kadarından vazgeçtin?')}
      </p>
      <AmountBig value={amount} onChange={setAmount} autoFocus={!tx} />
      <div className="flex gap-1.5 justify-center flex-wrap -mt-3">
        {action === 'pay' && monthLeft > 0 && monthLeft < remainingNow && (
          <button type="button" onClick={() => setAmount(String(monthLeft))} className="pill">{monthLabel(next!.month, false)} taksiti · {fmt(monthLeft)}</button>
        )}
        {action === 'pay' && debtKind(d) === 'card' && remainingNow > 0 && (
          <button type="button" onClick={() => setAmount(String(Math.ceil(minPayment({ ...d, totalAmount: st.total, paidAmount: st.paid }))))} className="pill">Asgari</button>
        )}
        {action !== 'add' && remainingNow > 0 && (
          <button type="button" onClick={() => setAmount(String(remainingNow))} className="pill">Tamamı · {fmt(remainingNow)}</button>
        )}
      </div>

      {action === 'pay' && (
        <div>
          <p className="field-label">Nasıl?</p>
          <Chips options={(['cash', 'account', 'item', 'offset', 'other'] as PayMethod[]).map((m) => ({ value: m, label: METHOD_LABEL[dir][m] }))}
            value={method} onChange={(v) => pickMethod(v as PayMethod)} />
          {method === 'item' && (
            <input className="input mt-2" value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={owe ? 'Ne aldın? Ör: doğum gününe kulaklık' : 'Ne verdi? Ör: yemek ısmarladı'} />
          )}
          {method === 'offset' && <p className="text-[11px] text-text-muted mt-1.5">Karşılıklı borçlar birbirinden düşüldü; hesaptan para çıkmaz.</p>}
        </div>
      )}

      {action === 'pay' && owe && (
        <div className="space-y-2">
          <ToggleRow checked={spend} onChange={setSpend} label="Harcamalarıma da ekle" hint={spend ? 'Bu ayın harcamalarında da görünür.' : 'Sadece borçtan düşer.'} />
          {spend && <Chips options={spendCats.map((c) => ({ value: c.name, label: `${c.emoji} ${c.name}` }))} value={category} onChange={setCategory} />}
        </div>
      )}

      {usesAccount && (
        <div>
          <p className="field-label">{accLabel}</p>
          <Chips options={opts.accounts} value={acc} onChange={setAcc} allowEmpty="Hiçbiri" />
          {!acc && <p className="text-[11px] text-text-muted mt-1.5">Hesap seçmezsen hiçbir bakiyeye dokunmaz.</p>}
        </div>
      )}

      <div><p className="field-label">Tarih</p><DateField value={date} onChange={setDate} /></div>
      {!(action === 'pay' && method === 'item') && (
        <Field label="Not (isteğe bağlı)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="—" /></Field>
      )}

      <div className={`grid gap-2 ${onDone ? 'grid-cols-[auto_1fr]' : ''}`}>
        {onDone && <button type="button" onClick={onDone} className="btn btn-ghost">Geri</button>}
        <button type="button" onClick={save} disabled={!(value > 0)} className="btn btn-primary">{tx ? 'Kaydet' : labels[action]}</button>
      </div>
      {tx && <button type="button" onClick={remove} className="btn btn-ghost w-full"><Trash2 size={15} /> Kaydı sil</button>}
    </div>
  );
}

/* ═══ Yeni / düzenle ════════════════════════════════════ */

function DebtForm({ id, direction, onDone }: { id?: string; direction?: DebtDirection; onDone?: () => void }) {
  const { debts, addDebt, updateDebt, setPlan } = useFinance();
  const ledger = useLedger();
  const people = useStore((s) => s.people);
  const close = useMoneySheets((s) => s.close);
  const open = useMoneySheets((s) => s.open);
  const d = id ? debts.find((x) => x.id === id) : undefined;
  const st = d ? ledger.debt(d) : null;
  const today = financeToday();

  const [dir, setDir] = useState<DebtDirection>(d ? dirOf(d) : direction ?? 'iOwe');
  const [kind, setKind] = useState<DebtKind>(d ? debtKind(d) : 'person');
  const [name, setName] = useState(d?.name ?? '');
  const [personId, setPersonId] = useState(d?.personId ?? '');
  const [amount, setAmount] = useState(st ? String(st.remaining).replace('.', ',') : '');
  const [bank, setBank] = useState(d?.bankName ?? 'Diğer');
  const [due, setDue] = useState(d?.dueDate ?? '');
  const [interest, setInterest] = useState(d?.interestRate ? String(d.interestRate) : '');
  const [limit, setLimit] = useState(d?.cardLimit ? String(d.cardLimit) : '');
  const [note, setNote] = useState(d?.note ?? '');
  const [withPlan, setWithPlan] = useState(false);
  const [months, setMonths] = useState('10');
  const [day, setDay] = useState('');
  const [firstNext, setFirstNext] = useState(true);
  const firstMonth = firstNext ? addMonths(monthOf(today), 1) : monthOf(today);
  const value = parseAmount(amount || '0');
  const isPerson = kind === 'person';
  const isCard = kind === 'card';
  const owe = dir === 'iOwe';
  const n = Math.min(Number(months) || 0, 120);

  const pickPerson = (pid: string) => {
    setPersonId(pid);
    const p = people.find((x) => x.id === pid);
    if (p) setName(p.name);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || Number.isNaN(value)) return;
    const base = {
      name: name.trim(), direction: dir, kind, type: KINDS.find((k) => k.value === kind)!.type,
      bankName: isPerson ? 'Diğer' : bank, dueDate: due, note: note.trim(),
      interestRate: parseAmount(interest || '0') || 0,
      ...(isPerson && personId ? { personId } : {}),
      ...(isCard && limit ? { cardLimit: parseAmount(limit) } : {}),
    };
    if (d && st) {
      const ok = await run(async () => {
        await updateDebt(d.id, {
          ...base,
          ...(Math.abs(value - st.remaining) >= 0.01 ? { paidAmount: Math.round((st.total - value) * 100) / 100 } : {}),
        });
      }, 'Güncellendi');
      if (ok) (onDone ?? close)();
      return;
    }
    let newId = '';
    const ok = await run(async () => {
      newId = await addDebt({ ...base, totalAmount: value, paidAmount: 0, openingAmount: value, openingPaid: 0, isPaidOff: false, createdAt: new Date().toISOString() });
      if (withPlan && n > 0 && value > 0) {
        const dd = Number(day);
        await setPlan({ ...base, id: newId, totalAmount: value, paidAmount: 0, isPaidOff: false, createdAt: '' },
          { startMonth: firstMonth, installments: splitEven(value, n), since: today, exact: true, ...(dd >= 1 && dd <= 31 ? { day: dd } : {}) });
      }
    }, 'Eklendi');
    if (ok) open({ t: 'debt', id: newId });
  };

  const namePh = isPerson ? (owe ? 'Kime borçlusun? Ör: Ali' : 'Kim sana borçlu? Ör: Mehmet') : isCard ? 'Ör: Bonus kart' : 'Ör: İhtiyaç kredisi';

  return (
    <form onSubmit={save} className="space-y-5">
      <Segmented value={dir} onChange={setDir} options={[{ value: 'iOwe', label: 'Borcum' }, { value: 'owedToMe', label: 'Alacağım' }]} />
      <Chips options={KINDS.filter((k) => owe || k.value === 'person' || k.value === 'other').map((k) => ({ value: k.value, label: k.label }))}
        value={kind} onChange={(v) => setKind(v as DebtKind)} />

      <Field label={isPerson ? 'Kişi' : 'Adı'}>
        <input className="input" value={name} onChange={(e) => { setName(e.target.value); setPersonId(people.find((p) => p.name === e.target.value.trim())?.id ?? ''); }} placeholder={namePh} autoFocus={!d} />
      </Field>
      {isPerson && people.length > 0 && (
        <div className="-mt-3">
          <Chips options={people.slice(0, 12).map((p) => ({ value: p.id, label: p.name }))} value={personId} onChange={pickPerson} />
        </div>
      )}

      <div className={`grid gap-3 ${isPerson ? '' : 'grid-cols-2'}`}>
        <Field label={d ? (owe ? 'Şu an kalan borç' : 'Şu an kalan alacak') : isCard ? 'Güncel kart borcu' : owe ? 'Ne kadar borçlusun?' : 'Ne kadar alacaklısın?'}
          hint={d ? 'Değiştirirsen sadece kalan düzeltilir; geçmiş kayıtlar olduğu gibi kalır.' : undefined}>
          <input className="input num text-lg font-bold" inputMode="decimal" value={amount} onChange={(e) => setAmount(num(e.target.value))} placeholder="0" />
        </Field>
        {!isPerson && (
          <Field label="Kurum"><select className="input" value={bank} onChange={(e) => setBank(e.target.value)}>{BANKS.filter((b) => b !== 'Cüzdan (Nakit)').map((b) => <option key={b}>{b}</option>)}</select></Field>
        )}
      </div>

      {!d && value > 0 && (
        <div className="space-y-3">
          <ToggleRow checked={withPlan} onChange={setWithPlan} label="Taksitlendirdim" hint="Ay ay ne kadar ödediğini gösteririm; plan bir rehber." />
          {withPlan && (
            <div>
              <p className="field-label">İlk taksit</p>
              <Chips options={[{ value: 'now', label: `Bu ay (${monthLabel(monthOf(today), false)})` }, { value: 'next', label: `Gelecek ay (${monthLabel(addMonths(monthOf(today), 1), false)})` }]}
                value={firstNext ? 'next' : 'now'} onChange={(v) => setFirstNext(v === 'next')} />
            </div>
          )}
          {withPlan && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Kaç ay?" hint={n > 0 ? `${n} × ${fmt(splitEven(value, n)[0] ?? 0)}` : undefined}>
                <input className="input num" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, '').slice(0, 3))} />
              </Field>
              <Field label="Ayın kaçı? (isteğe bağlı)"><input className="input num" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="—" /></Field>
            </div>
          )}
        </div>
      )}

      {!isPerson && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Son ödeme tarihi"><input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          <Field label="Aylık faiz %"><input className="input num" inputMode="decimal" value={interest} onChange={(e) => setInterest(num(e.target.value))} placeholder="—" /></Field>
        </div>
      )}
      {isCard && <Field label="Kart limiti (asgari ödeme için)"><input className="input num" inputMode="decimal" value={limit} onChange={(e) => setLimit(num(e.target.value))} placeholder="—" /></Field>}
      <Field label="Not (isteğe bağlı)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={isPerson ? 'Ör: araba tamiri için' : '—'} /></Field>

      <div className={`grid gap-2 ${onDone ? 'grid-cols-[auto_1fr]' : ''}`}>
        {onDone && <button type="button" onClick={onDone} className="btn btn-ghost">Vazgeç</button>}
        <button type="submit" disabled={!name.trim()} className="btn btn-primary">{d ? 'Kaydet' : 'Ekle'}</button>
      </div>
    </form>
  );
}
