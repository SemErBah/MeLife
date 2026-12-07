/* ── Types ─────────────────────────────────────────── */

export interface UserConfig {
  userId?: string;
  monthlyLimit?: number;      // isteğe bağlı dönem bütçesi (0/boş = bütçe yok)
  salaryDay?: number;         // eski MeDebit alanı
  salaryDayHint?: number;     // maaşın yaklaşık günü (ilk tahmin için)
  salaryAssetId?: string;     // maaşın yattığı hesap
  theme?: 'light' | 'dark' | 'system';
  categories?: MoneyCategory[]; // kullanıcının kendi kategorileri (v3)
  period?: 'month' | 'salary';  // "bu dönem": takvim ayı ya da maaştan maaşa
  migratedV3?: boolean;
}

export interface MoneyCategory {
  name: string;               // işlemlerde category alanı bu adı taşır
  emoji: string;
  kind: 'expense' | 'income';
  hidden?: boolean;
}

export type AssetType = 'Banka Hesabı' | 'Altın' | 'Döviz' | 'Nakit' | 'Kripto' | 'Hisse' | 'Diğer';

export type BankName = 
  | 'Cüzdan (Nakit)'
  | 'Garanti BBVA' 
  | 'Akbank' 
  | 'İş Bankası' 
  | 'Yapı Kredi' 
  | 'Ziraat Bankası' 
  | 'VakıfBank' 
  | 'Halkbank' 
  | 'QNB' 
  | 'Enpara' 
  | 'Kuveyt Türk' 
  | 'DenizBank'
  | 'TEB'
  | 'ING'
  | 'Diğer';

export interface Asset {
  id: string;
  userId?: string;
  name: string;
  bankName?: BankName | string;
  type: AssetType;
  amount: number;
  currentValue: number;       // önbellek: hesaplanan bakiye (eski sürümler okur)
  openingBalance?: number;    // v3: bakiye = açılış + kayıtların etkisi
  archived?: boolean;
  dateAdded: string;
}

export type DebtType = 'Ek Hesap' | 'Kredi Kartı' | 'Kredi' | 'Diğer';

export type DebtDirection = 'iOwe' | 'owedToMe';
export type DebtKind = 'person' | 'loan' | 'card' | 'overdraft' | 'other';

/** Taksit planı: startMonth'tan itibaren her ay bir taksit. Rehberdir, zorunluluk değil. */
export interface DebtPlan {
  startMonth: string;         // "2026-12"
  day?: number;               // ayın kaçı (hatırlatma için)
  installments: number[];     // ay ay tutarlar (eşit olmak zorunda değil)
  since: string;              // planın kurulduğu gün: bu tarihten sonraki ödemeler plana sayılır
  exact?: boolean;            // since gerçekten kuruluş günü (eski planlarda ilk ayın 1'iydi)
}

export interface Debt {
  id: string;
  userId?: string;
  name: string;
  direction?: DebtDirection;  // yoksa 'iOwe' (eski kayıtlar)
  kind?: DebtKind;            // yoksa type'tan türetilir
  personId?: string;          // İnsanlar'dan kişi
  note?: string;
  openingAmount?: number;     // v3: başlangıç borcu (kayıtlardan önceki)
  openingPaid?: number;       // v3: taşınan eski ödenmiş tutar
  plan?: DebtPlan;
  planHistory?: DebtPlan[];
  bankName?: BankName | string;
  type: DebtType;
  cardLimit?: number;
  totalAmount: number;        // önbellek (eski sürümler okur)
  paidAmount: number;         // önbellek
  interestRate: number; // aylık %
  dueDate: string;
  paidOffAt?: string;
  isPaidOff: boolean;
  createdAt: string;
}

export type TransactionCategory =
  | 'Market'
  | 'Fatura'
  | 'Eğlence'
  | 'Ulaşım'
  | 'Giyim'
  | 'Sağlık'
  | 'Yemek'
  | 'Kira'
  | 'Eğitim'
  | 'Abonelik'
  | 'Gelir'
  | 'Diğer'
  | (string & {});            // v3: kullanıcının kendi kategorileri

export interface BudgetLimit {
  id: string;
  userId?: string;
  category: TransactionCategory;
  limit: number;
}

/** İşlem türü. Eski kayıtlarda yok: isIncome'dan türetilir. */
export type TxKind = 'expense' | 'income' | 'salary' | 'transfer' | 'debt';

/** Borç olayları: ödeme/tahsilat, borcun artması, silinmesi (helalleşme) */
export type DebtAction = 'pay' | 'add' | 'forgive';
/** Ödemenin şekli */
export type PayMethod = 'cash' | 'account' | 'item' | 'offset' | 'other';

export interface TxItem { name: string; amount?: number }

export interface Transaction {
  id: string;
  userId?: string;
  amount: number;
  category: TransactionCategory;
  date: string;
  description: string;
  isIncome: boolean;
  kind?: TxKind;
  assetId?: string;      // harcama/gelir hesabı ya da transferin kaynağı
  debtId?: string;       // kredi kartıyla harcama → kart borcu artar
  fromGoalId?: string;   // kumbaradan çekme (transfer kaynağı)
  toAssetId?: string;    // transfer hedefi: hesap
  toDebtId?: string;     // transfer hedefi: borç/kart ödemesi
  toGoalId?: string;     // transfer hedefi: kumbara
  billId?: string;       // hangi abonelik/faturadan geldiği
  // v3 — hepsi isteğe bağlı
  debtAction?: DebtAction;     // kind: 'debt' ise
  method?: PayMethod;
  countAsSpending?: boolean;   // borç ödemesi harcamalarda da görünsün
  note?: string;
  personId?: string;
  items?: TxItem[];
  photoId?: string;            // fiş fotoğrafı: users/{uid}/moneyPhotos/{id} (listeyi şişirmesin)
  tags?: string[];
  time?: string;               // "14:32"
  shopTripId?: string;
}

export interface SavingsGoal {
  id: string;
  userId?: string;
  name: string;
  targetAmount: number;
  currentAmount: number;      // önbellek
  openingAmount?: number;     // v3
  deadline?: string;
  createdAt: string;
}

export type CashflowType = 'income' | 'expense';

export interface Cashflow {
  id: string;
  userId?: string;
  name: string;
  amount: number;
  type: CashflowType;
  category?: TransactionCategory; // gider ise işlemin kategorisi (varsayılan: Abonelik)
  expectedDate: string; // The day (1-31) or full date it is expected
  isRecurring: boolean; // Does it repeat monthly?
  sourceAssetId?: string; // Optional: The ID of the asset/bank account to deduct from or add to
  sourceDebtId?: string;  // ya da kredi kartından çekilir
  lastProcessedDate?: string; // eski otomatik işleme alanı
  lastPaidPeriod?: string;    // "2026-10": o ayki ödeme yapıldı / atlandı
  skippedUntil?: string;      // "Ertele": bu tarihe kadar sorma
  createdAt: string;
}

