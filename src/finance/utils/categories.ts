import type { MoneyCategory, Transaction, UserConfig } from '../types';
import { isIncomeLike, isSpending } from './effects';

/* Kullanıcının kendi kategorileri. İşlemler kategoriyi adıyla taşır;
   yeniden adlandırınca eski kayıtlar da güncellenir. */

export const DEFAULT_CATEGORIES: MoneyCategory[] = [
  { name: 'Market', emoji: '🛒', kind: 'expense' },
  { name: 'Yemek', emoji: '🍽️', kind: 'expense' },
  { name: 'Fatura', emoji: '⚡', kind: 'expense' },
  { name: 'Kira', emoji: '🏠', kind: 'expense' },
  { name: 'Ulaşım', emoji: '🚌', kind: 'expense' },
  { name: 'Sağlık', emoji: '💊', kind: 'expense' },
  { name: 'Giyim', emoji: '👕', kind: 'expense' },
  { name: 'Eğlence', emoji: '🎮', kind: 'expense' },
  { name: 'Eğitim', emoji: '🎓', kind: 'expense' },
  { name: 'Abonelik', emoji: '🔁', kind: 'expense' },
  { name: 'Hediye', emoji: '🎁', kind: 'expense' },
  { name: 'Diğer', emoji: '•', kind: 'expense' },
  { name: 'Gelir', emoji: '💰', kind: 'income' },
  { name: 'Ek iş', emoji: '🛠️', kind: 'income' },
];

export const CATEGORY_EMOJIS = ['🛒', '🍽️', '☕', '⚡', '🏠', '🚌', '⛽', '🚗', '💊', '👕', '🎮', '🎓', '🔁', '🎁', '📱', '💻', '🐾', '👶', '💇', '🏋️', '✈️', '🍺', '🚬', '📚', '🧾', '🛠️', '☀️', '💼', '💰', '•'];

/** Ayarlardaki liste + kayıtlarda geçip listede olmayanlar (hiçbir kategori kaybolmaz) */
export function categoryList(config: UserConfig | null | undefined, txs: Pick<Transaction, 'category' | 'kind' | 'isIncome'>[] = []): MoneyCategory[] {
  const list = [...(config?.categories?.length ? config.categories : DEFAULT_CATEGORIES)];
  const known = new Set(list.map((c) => c.name));
  for (const t of txs) {
    if (!t.category || known.has(t.category)) continue;
    if (!isSpending(t) && !isIncomeLike(t)) continue;
    known.add(t.category);
    list.push({ name: t.category, emoji: '•', kind: isIncomeLike(t) ? 'income' : 'expense' });
  }
  return list;
}

export const categoryEmoji = (list: MoneyCategory[], name: string) => list.find((c) => c.name === name)?.emoji ?? '•';

/** Sık kullanılan önde; gizlenenler seçimde çıkmaz */
export function pickable(list: MoneyCategory[], kind: 'expense' | 'income', txs: Transaction[]): MoneyCategory[] {
  const freq: Record<string, number> = {};
  for (const t of txs.slice(-300)) freq[t.category] = (freq[t.category] ?? 0) + 1;
  return list.filter((c) => c.kind === kind && !c.hidden).sort((a, b) => (freq[b.name] ?? 0) - (freq[a.name] ?? 0));
}

/** Yeniden adlandırma / birleştirme: listeyi ve etkilenen kayıtları döner */
export function renameCategory(list: MoneyCategory[], from: string, to: MoneyCategory, txs: Transaction[]) {
  const exists = list.some((c) => c.name === to.name && to.name !== from);
  const next = exists
    ? list.filter((c) => c.name !== from) // birleştir: hedef zaten var
    : list.map((c) => (c.name === from ? to : c));
  const changed = from === to.name ? [] : txs.filter((t) => t.category === from).map((t) => t.id);
  return { list: next, changed, merged: exists };
}
