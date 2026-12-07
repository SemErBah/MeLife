import { Camera, ChevronDown, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, Segmented } from '../../components/ui';
import { useStore } from '../../store/useStore';
import { run, toast, undoToast } from '../../store/useUI';
import { compressImage } from '../../utils/image';
import { useCategories, useFinance, type TxInput } from '../store/useFinance';
import { useMoneySheets } from '../store/useMoneySheets';
import type { Transaction, TxItem } from '../types';
import { CATEGORY_EMOJIS, pickable } from '../utils/categories';
import { txKind } from '../utils/effects';
import { financeToday, fmt, parseAmount } from '../utils/format';
import { AmountBig, Chips, DateField } from './kit';
import { splitRef, useSourceOptions } from './kitHooks';

type Kind = 'expense' | 'income' | 'transfer';
const LAST_SOURCE = 'melife-last-source';
const readLast = () => { try { return localStorage.getItem(LAST_SOURCE) || ''; } catch { return ''; } };
const num = (s: string) => s.replace(/[^\d.,]/g, '');

/** Kayıt editörü: hızlı yol (tutar → kategori → kaydet) + istersen "Detay ekle" */
export default function EntryEditor({ id, preset }: { id?: string; preset?: Partial<Transaction> }) {
  const { transactions, saveTransaction, removeTransaction, saveCategories, savePhoto, getPhoto } = useFinance();
  const cats = useCategories();
  const people = useStore((s) => s.people);
  const close = useMoneySheets((s) => s.close);
  const openSheet = useMoneySheets((s) => s.open);
  const existing = id ? transactions.find((t) => t.id === id) : undefined;
  const base: Partial<Transaction> = existing ?? preset ?? {};
  const baseKind = txKind({ kind: base.kind, isIncome: !!base.isIncome });
  const opts = useSourceOptions();

  const [kind, setKind] = useState<Kind>(baseKind === 'salary' || baseKind === 'income' ? 'income' : baseKind === 'transfer' ? 'transfer' : 'expense');
  const [isSalary, setIsSalary] = useState(baseKind === 'salary');
  const [amount, setAmount] = useState(base.amount ? String(base.amount).replace('.', ',') : '');
  const [category, setCategory] = useState<string>(base.category ?? '');
  const [date, setDate] = useState(base.date ?? financeToday());
  const [desc, setDesc] = useState(base.description ?? '');
  const [from, setFrom] = useState(() => {
    if (base.fromGoalId) return `g:${base.fromGoalId}`;
    if (base.debtId) return `d:${base.debtId}`;
    if (base.assetId) return `a:${base.assetId}`;
    if (existing) return '';
    const last = readLast();
    return [...opts.accounts, ...opts.cards].some((o) => o.value === last) ? last : '';
  });
  const [to, setTo] = useState(() =>
    base.toAssetId ? `a:${base.toAssetId}` : base.toDebtId ? `d:${base.toDebtId}` : base.toGoalId ? `g:${base.toGoalId}` : '');

  // Detaylar
  const hasDetail = !!(base.note || base.personId || base.time || base.items?.length || base.photoId || base.tags?.length);
  const [detail, setDetail] = useState(hasDetail);
  const [note, setNote] = useState(base.note ?? '');
  const [personId, setPersonId] = useState(base.personId ?? '');
  const [time, setTime] = useState(base.time ?? '');
  const [items, setItems] = useState<{ name: string; amount: string }[]>(base.items?.map((i) => ({ name: i.name, amount: i.amount ? String(i.amount) : '' })) ?? []);
  const [photoId, setPhotoId] = useState(base.photoId ?? '');
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [tags, setTags] = useState((base.tags ?? []).join(', '));

  // Yeni kategori
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmoji, setNewEmoji] = useState('🛒');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!base.photoId) return;
    let alive = true;
    getPhoto(base.photoId).then((u) => { if (alive) setPhoto(u); }).catch(() => {});
    return () => { alive = false; };
  }, [base.photoId, getPhoto]);

  const catKind = kind === 'income' ? 'income' : 'expense';
  const list = pickable(cats, catKind, transactions);
  const effectiveCat = category && cats.some((c) => c.name === category && c.kind === catKind) ? category : (list[0]?.name ?? (catKind === 'income' ? 'Gelir' : 'Diğer'));
  const LIMIT = 11;
  const visible = showAll || list.length <= LIMIT + 1 ? list : list.slice(0, LIMIT);
  if (!visible.some((c) => c.name === effectiveCat)) {
    const cur = cats.find((c) => c.name === effectiveCat);
    if (cur) visible.push(cur);
  }

  const value = parseAmount(amount);
  const valid = value > 0 && (kind !== 'transfer' || (from && to && from !== to));
  const itemList: TxItem[] = items.filter((i) => i.name.trim()).map((i) => {
    const a = parseAmount(i.amount || '');
    return a > 0 ? { name: i.name.trim(), amount: a } : { name: i.name.trim() };
  });
  const itemSum = itemList.reduce((s, i) => s + (i.amount ?? 0), 0);

  const details = (): Partial<TxInput> => {
    const tagList = tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
    return {
      note: note.trim() || undefined,
      personId: personId || undefined,
      time: time || undefined,
      items: itemList.length ? itemList : undefined,
      photoId: photoId || undefined,
      tags: tagList.length ? tagList : undefined,
      ...(base.shopTripId ? { shopTripId: base.shopTripId } : {}),
    };
  };

  const build = (): TxInput => {
    const f = splitRef(from);
    const t = splitRef(to);
    if (kind === 'expense') {
      return {
        kind: 'expense', isIncome: false, category: effectiveCat, amount: value, date, description: desc.trim(),
        ...(f.kind === 'd' ? { debtId: f.id } : f.kind === 'a' ? { assetId: f.id } : {}),
        ...(existing?.billId ? { billId: existing.billId } : {}),
        ...details(),
      };
    }
    if (kind === 'income') {
      return {
        kind: isSalary ? 'salary' : 'income', isIncome: true, category: isSalary ? 'Gelir' : effectiveCat, amount: value, date,
        description: desc.trim() || (isSalary ? 'Maaş' : ''),
        ...(f.kind === 'a' ? { assetId: f.id } : {}),
        ...details(),
      };
    }
    return {
      kind: 'transfer', isIncome: false, category: 'Diğer', amount: value, date, description: desc.trim(),
      ...(f.kind === 'g' ? { fromGoalId: f.id } : { assetId: f.id }),
      ...(t.kind === 'a' ? { toAssetId: t.id } : t.kind === 'd' ? { toDebtId: t.id } : { toGoalId: t.id }),
      ...details(),
    };
  };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!valid) return;
    const ok = await run(() => saveTransaction(build(), existing?.id), existing ? 'Güncellendi' : 'Kaydedildi');
    if (ok) {
      if (from && kind !== 'transfer') { try { localStorage.setItem(LAST_SOURCE, from); } catch { /* yok say */ } }
      close();
    }
  };

  const remove = async () => {
    if (!existing) return;
    const { id: _id, userId: _u, ...snapshot } = existing;
    if (await run(() => removeTransaction(existing.id))) {
      close();
      undoToast(`${fmt(existing.amount)} kaydı silindi`, () => saveTransaction(snapshot));
    }
  };

  const addCategory = async () => {
    const name = newName.trim();
    if (!name) return;
    if (cats.some((c) => c.name.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))) {
      setCategory(cats.find((c) => c.name.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))!.name);
    } else if (await run(() => saveCategories([...cats, { name, emoji: newEmoji, kind: catKind }]))) {
      setCategory(name);
    }
    setAdding(false); setNewName('');
  };

  const pickPhoto = async (file?: File) => {
    if (!file) return;
    setPhotoBusy(true);
    try {
      const url = await compressImage(file);
      const pid = await savePhoto(url);
      setPhoto(url); setPhotoId(pid);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Fotoğraf eklenemedi');
    } finally { setPhotoBusy(false); }
  };

  return (
    <form onSubmit={save} className="space-y-5">
      <Segmented<Kind> value={kind} onChange={(k) => { setKind(k); setFrom(''); setTo(''); setCategory(''); }} options={[
        { value: 'expense', label: 'Harcama' },
        { value: 'income', label: 'Gelir' },
        { value: 'transfer', label: 'Transfer' },
      ]} />

      <AmountBig value={amount} onChange={setAmount} autoFocus={!existing} />

      {(kind === 'expense' || (kind === 'income' && !isSalary)) && (
        <div>
          <div className="flex items-center justify-between">
            <p className="field-label">Kategori</p>
            <button type="button" className="widget-link -mt-1.5" onClick={() => openSheet({ t: 'categories' })}>Düzenle</button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {visible.map((c) => (
              <button key={c.name} type="button" onClick={() => setCategory(c.name)} className={`chip-tile py-2.5 ${effectiveCat === c.name ? 'active' : ''}`} aria-pressed={effectiveCat === c.name}>
                <span className="text-[22px] leading-none" aria-hidden>{c.emoji}</span>
                <span className="text-[11px] font-semibold truncate w-full text-center">{c.name}</span>
              </button>
            ))}
            {!showAll && list.length > LIMIT + 1
              ? <button type="button" onClick={() => setShowAll(true)} className="chip-tile py-2.5 text-text-muted"><ChevronDown size={20} /><span className="text-[11px] font-semibold">Tümü</span></button>
              : <button type="button" onClick={() => setAdding(!adding)} className={`chip-tile py-2.5 text-text-muted ${adding ? 'active' : ''}`}><Plus size={20} /><span className="text-[11px] font-semibold">Yeni</span></button>}
          </div>
          {adding && (
            <div className="rounded-2xl bg-surface-el p-3 mt-2 space-y-2">
              <div className="flex gap-2">
                <span className="text-2xl w-10 h-10 grid place-items-center rounded-xl bg-surface">{newEmoji}</span>
                <input className="input flex-1" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ör: Kahve, Araba, Kedi" maxLength={24}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCategory(); } }} autoFocus />
                <button type="button" onClick={addCategory} disabled={!newName.trim()} className="btn btn-primary btn-sm shrink-0">Ekle</button>
              </div>
              <div className="flex flex-wrap gap-1">
                {CATEGORY_EMOJIS.map((em) => (
                  <button key={em} type="button" onClick={() => setNewEmoji(em)} className={`w-8 h-8 rounded-lg text-lg ${newEmoji === em ? 'bg-surface ring-2 ring-[var(--accent-base)]' : ''}`}>{em}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {kind === 'expense' && (
        <div>
          <p className="field-label">Nereden ödedin?</p>
          <Chips options={[...opts.accounts, ...opts.cards]} value={from} onChange={setFrom} allowEmpty="Belirtme" />
          {splitRef(from).kind === 'd' && <p className="text-[11px] text-text-muted mt-2">Kart borcuna eklenir.</p>}
        </div>
      )}

      {kind === 'income' && (
        <>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setIsSalary(false)} className={`pill ${!isSalary ? 'active' : ''}`}>Gelir</button>
            <button type="button" onClick={() => setIsSalary(true)} className={`pill ${isSalary ? 'active' : ''}`}>Maaş (yeni dönem başlar)</button>
          </div>
          <div>
            <p className="field-label">Hangi hesaba?</p>
            <Chips options={opts.accounts} value={from} onChange={setFrom} allowEmpty="Belirtme" />
          </div>
        </>
      )}

      {kind === 'transfer' && (
        <>
          <div>
            <p className="field-label">Nereden?</p>
            <Chips options={[...opts.accounts, ...opts.goals]} value={from} onChange={setFrom} />
          </div>
          <div>
            <p className="field-label">Nereye?</p>
            <Chips options={[...opts.accounts, ...opts.allDebts, ...opts.goals].filter((o) => o.value !== from)} value={to} onChange={setTo} />
            {splitRef(to).kind === 'd' && <p className="text-[11px] text-text-muted mt-2">Borç/kart ödemesi olarak kaydedilir.</p>}
          </div>
          {(opts.accounts.length + opts.goals.length) < 2 && (
            <p className="text-xs text-text-muted">Transfer için en az iki hesap ya da bir hesap + kumbara gerekir.</p>
          )}
        </>
      )}

      <div>
        <p className="field-label">Tarih</p>
        <DateField value={date} onChange={setDate} />
      </div>

      <input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={kind === 'expense' ? 'Açıklama (isteğe bağlı): Migros, kahve…' : 'Açıklama (isteğe bağlı)'} maxLength={80} />

      {!detail ? (
        <button type="button" onClick={() => setDetail(true)} className="btn btn-ghost w-full"><Plus size={15} /> Detay ekle <span className="text-text-muted font-normal">· not, kişi, saat, kalemler, fiş</span></button>
      ) : (
        <div className="rounded-2xl bg-surface-el p-3.5 space-y-4">
          <Field label="Not"><textarea className="input min-h-[64px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Aklında kalsın istediğin her şey" /></Field>

          {people.length > 0 && (
            <div>
              <p className="field-label">Kiminle / kim için?</p>
              <Chips options={people.slice(0, 16).map((p) => ({ value: p.id, label: p.name }))} value={personId} onChange={setPersonId} allowEmpty="Kimse" />
            </div>
          )}

          <Field label="Saat"><input type="time" className="input w-32" value={time} onChange={(e) => setTime(e.target.value)} /></Field>

          <div>
            <p className="field-label">Kalemler</p>
            <ul className="space-y-1.5">
              {items.map((it, i) => (
                <li key={i} className="flex gap-1.5">
                  <input className="input flex-1 py-1.5" value={it.name} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Ör: kulaklık" autoFocus={i === items.length - 1 && !it.name} />
                  <input className="input num w-24 py-1.5" inputMode="decimal" value={it.amount} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, amount: num(e.target.value) } : x)))} placeholder="₺" />
                  <button type="button" onClick={() => setItems(items.filter((_, j) => j !== i))} className="icon-btn text-text-muted" aria-label="Kalemi sil"><X size={15} /></button>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between mt-1.5 gap-2">
              <button type="button" onClick={() => setItems([...items, { name: '', amount: '' }])} className="widget-link"><Plus size={13} className="inline -mt-0.5" /> Kalem ekle</button>
              {itemSum > 0 && (
                Math.abs(itemSum - (value || 0)) < 0.01
                  ? <span className="text-[11px] text-text-muted num">Kalemler {fmt(itemSum)} · tutarla aynı ✓</span>
                  : <button type="button" onClick={() => setAmount(String(itemSum).replace('.', ','))} className="text-[11px] text-text-muted num underline">
                    Kalemler {fmt(itemSum)}{value > 0 ? ` · fark ${fmt(Math.abs(itemSum - value))}` : ''} · tutara yaz
                  </button>
              )}
            </div>
          </div>

          <div>
            <p className="field-label">Fiş / fotoğraf</p>
            {photoId && photo ? (
              <div className="relative inline-block">
                <img src={photo} alt="Fiş" className="max-h-40 rounded-xl" />
                <button type="button" onClick={() => { setPhotoId(''); setPhoto(null); }} className="icon-btn absolute top-1 right-1 bg-surface/80" aria-label="Fotoğrafı kaldır"><X size={15} /></button>
              </div>
            ) : (
              <label className={`btn btn-ghost btn-sm cursor-pointer ${photoBusy ? 'opacity-60' : ''}`}>
                <Camera size={15} /> {photoBusy ? 'Küçültülüyor…' : photoId ? 'Yükleniyor…' : 'Fotoğraf ekle'}
                <input type="file" accept="image/*" className="hidden" disabled={photoBusy} onChange={(e) => pickPhoto(e.target.files?.[0])} />
              </label>
            )}
          </div>

          <Field label="Etiketler" hint="Virgülle ayır: iş, tatil, ortak"><input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="—" /></Field>
        </div>
      )}

      <div className="space-y-2">
        <button type="submit" disabled={!valid} className="btn btn-primary w-full">{existing ? 'Kaydet' : 'Ekle'}</button>
        {existing && <button type="button" onClick={remove} className="btn btn-ghost w-full"><Trash2 size={16} /> Sil</button>}
      </div>
    </form>
  );
}
