import { Eye, EyeOff, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Segmented } from '../../components/ui';
import { confirmAction, run } from '../../store/useUI';
import { useCategories, useFinance } from '../store/useFinance';
import type { MoneyCategory } from '../types';
import { CATEGORY_EMOJIS } from '../utils/categories';

/** Kendi kategorilerin: ekle, emojisini seç, adını değiştir (eski kayıtlar da güncellenir), gizle, birleştir */
export default function CategoryManager() {
  const { transactions, saveCategories, renameCategory } = useFinance();
  const cats = useCategories();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [editing, setEditing] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newEmoji, setNewEmoji] = useState('•');
  const uses = useMemo(() => {
    const m: Record<string, number> = {};
    for (const t of transactions) m[t.category] = (m[t.category] ?? 0) + 1;
    return m;
  }, [transactions]);
  const list = cats.filter((c) => c.kind === kind);

  const toggleHidden = (c: MoneyCategory) =>
    run(() => saveCategories(cats.map((x) => (x.name === c.name ? { ...x, hidden: !x.hidden } : x))));

  const add = async () => {
    const name = newName.trim();
    if (!name || cats.some((c) => c.name === name)) return;
    if (await run(() => saveCategories([...cats, { name, emoji: newEmoji, kind }]), 'Eklendi')) { setNewName(''); setNewEmoji('•'); }
  };

  return (
    <div className="space-y-4">
      <Segmented value={kind} onChange={(k) => { setKind(k); setEditing(null); }} options={[{ value: 'expense', label: 'Gider' }, { value: 'income', label: 'Gelir' }]} />
      <ul className="space-y-1">
        {list.map((c) => editing === c.name
          ? <CategoryEdit key={c.name} c={c} all={cats} uses={uses[c.name] ?? 0} onDone={() => setEditing(null)} rename={renameCategory} />
          : (
            <li key={c.name} className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${c.hidden ? 'opacity-50' : ''}`}>
              <button type="button" onClick={() => setEditing(c.name)} className="flex items-center gap-3 flex-1 min-w-0 text-left" style={{ minHeight: 40 }}>
                <span className="text-xl w-8 text-center">{c.emoji}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-medium truncate">{c.name}</span>
                  <span className="block text-[11px] text-text-muted">{uses[c.name] ? `${uses[c.name]} kayıt` : 'kullanılmamış'}{c.hidden ? ' · gizli' : ''}</span>
                </span>
              </button>
              <button type="button" onClick={() => toggleHidden(c)} className="icon-btn text-text-muted" aria-label={c.hidden ? 'Göster' : 'Gizle'}>
                {c.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </li>
          ))}
      </ul>
      <p className="text-[11px] text-text-muted">Gizlenen kategori seçimde çıkmaz; eski kayıtlar olduğu gibi kalır. Bir kategoriyi başka bir kategorinin adıyla yeniden adlandırırsan ikisi birleşir.</p>

      <div className="rounded-2xl bg-surface-el p-3 space-y-2">
        <p className="text-sm font-semibold">Yeni {kind === 'expense' ? 'gider' : 'gelir'} kategorisi</p>
        <div className="flex gap-2">
          <span className="text-2xl w-10 h-10 grid place-items-center rounded-xl bg-surface">{newEmoji}</span>
          <input className="input flex-1" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={kind === 'expense' ? 'Ör: Kahve' : 'Ör: Burs'} maxLength={24} />
          <button type="button" onClick={add} disabled={!newName.trim()} className="btn btn-primary btn-sm shrink-0"><Plus size={14} /> Ekle</button>
        </div>
        <EmojiRow value={newEmoji} onChange={setNewEmoji} />
      </div>
    </div>
  );
}

function EmojiRow({ value, onChange }: { value: string; onChange: (e: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {CATEGORY_EMOJIS.map((em) => (
        <button key={em} type="button" onClick={() => onChange(em)} className={`w-8 h-8 rounded-lg text-lg ${value === em ? 'bg-surface ring-2 ring-[var(--accent-base)]' : ''}`}>{em}</button>
      ))}
    </div>
  );
}

function CategoryEdit({ c, all, uses, onDone, rename }: {
  c: MoneyCategory; all: MoneyCategory[]; uses: number; onDone: () => void; rename: (from: string, to: MoneyCategory) => Promise<void>;
}) {
  const [name, setName] = useState(c.name);
  const [emoji, setEmoji] = useState(c.emoji);
  const target = name.trim();
  const merging = target !== c.name && all.some((x) => x.name === target);

  const save = async () => {
    if (!target) return;
    if (merging && !await confirmAction({
      title: `"${c.name}" → "${target}" birleşsin mi?`,
      message: `${uses} kayıt "${target}" kategorisine geçer ve "${c.name}" listeden kalkar.`,
      confirmLabel: 'Birleştir',
    })) return;
    const to = merging ? all.find((x) => x.name === target)! : { ...c, name: target, emoji };
    if (await run(() => rename(c.name, to), merging ? 'Birleştirildi' : 'Kaydedildi')) onDone();
  };

  return (
    <li className="rounded-2xl bg-surface-el p-3 space-y-2">
      <div className="flex gap-2">
        <span className="text-2xl w-10 h-10 grid place-items-center rounded-xl bg-surface">{emoji}</span>
        <input className="input flex-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus />
      </div>
      <EmojiRow value={emoji} onChange={setEmoji} />
      {target !== c.name && uses > 0 && <p className="text-[11px] text-text-muted">{uses} eski kayıt da {merging ? 'birleşir' : 'yeni adla güncellenir'}.</p>}
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <button type="button" onClick={onDone} className="btn btn-ghost btn-sm">Vazgeç</button>
        <button type="button" onClick={save} disabled={!target} className="btn btn-primary btn-sm">{merging ? 'Birleştir' : 'Kaydet'}</button>
      </div>
    </li>
  );
}
