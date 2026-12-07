import { describe, expect, it } from 'vitest';
import type { Settings, Task, Tracker } from '../src/types';
import type { Debt, Transaction } from '../src/finance/types';
import { doneValue, inWindow, installmentsDue, isQuiet, istanbulClock, parseAction, planUserMessages, type UserInput } from './core';

const S = (p: Partial<Settings> = {}): Settings => ({ onboarded: true, dayStartHour: 4, theme: 'dark', startDate: '2026-10-01', showStreak: false, ...p });
const tr = (p: Partial<Tracker>): Tracker => ({ id: 'dis', name: 'Diş fırçala', icon: 'brush', category: 'order', type: 'check', order: 0, active: true, reminders: [{ time: '07:15', on: true }], ...p });

// 2026-10-14 Çarşamba, İstanbul 07:17 (UTC+3 → 04:17Z)
const clock = istanbulClock(new Date('2026-10-14T04:17:00Z'));
const base = (p: Partial<UserInput> = {}): UserInput => ({
  settings: S(), trackers: [tr({})], tasks: [], cashflows: [], transactions: [], snoozes: [],
  clock, fromMin: 7 * 60 + 12, appUrl: 'https://melife-app.web.app', ...p,
});

describe('İstanbul saati', () => {
  it('mantıksal gün 04:00 sınırı', () => {
    expect(clock).toMatchObject({ date: '2026-10-14', minutes: 437, weekday: 3 });
    const night = istanbulClock(new Date('2026-10-14T22:30:00Z')); // 01:30 İst
    expect(night).toMatchObject({ realDate: '2026-10-15', date: '2026-10-14', minutes: 90 });
  });
  it('pencere ve sessiz saat gece yarısını geçer', () => {
    expect(inWindow(5, 1430, 10)).toBe(true);
    expect(inWindow(1435, 1430, 10)).toBe(true);
    expect(inWindow(20, 1430, 10)).toBe(false);
    expect(isQuiet({ quietStart: '00:30', quietEnd: '07:00' }, 60)).toBe(true);
    expect(isQuiet({ quietStart: '00:30', quietEnd: '07:00' }, 7 * 60)).toBe(false);
  });
});

describe('anımsatıcı planı', () => {
  it('zamanı gelmiş ve yapılmamış rutini sorar', () => {
    const m = planUserMessages(base());
    expect(m).toHaveLength(1);
    expect(m[0].text).toBe('Diş fırçala yaptın mı?');
    expect(m[0].buttons?.[0][0].data).toBe('d|dis|2026-10-14');
  });
  it('kendi mesajını kullanır', () => {
    const m = planUserMessages(base({ trackers: [tr({ reminders: [{ time: '07:15', on: true, message: 'Dişlerini fırçaladın mı? 🙂' }] })] }));
    expect(m[0].text).toBe('Dişlerini fırçaladın mı? 🙂');
  });
  it('yapıldıysa, kapalıysa, pencere dışıysa sormaz', () => {
    expect(planUserMessages(base({ day: { id: 'd', date: '2026-10-14', entries: { dis: 1 } } }))).toHaveLength(0);
    expect(planUserMessages(base({ trackers: [tr({ reminders: [{ time: '07:15', on: false }] })] }))).toHaveLength(0);
    expect(planUserMessages(base({ fromMin: 7 * 60 + 15 }))).toHaveLength(0);
    expect(planUserMessages(base({ trackers: [tr({ paused: true })] }))).toHaveLength(0);
    expect(planUserMessages(base({ skipped: ['dis'] }))).toHaveLength(0);
  });
  it('bugün dokunma, sessiz saat ve odak modu', () => {
    expect(planUserMessages(base({ settings: S({ pauseDate: '2026-10-14' }) }))).toHaveLength(0);
    expect(planUserMessages(base({ settings: S({ quietStart: '00:30', quietEnd: '07:30' }) }))).toHaveLength(0);
    expect(planUserMessages(base({ settings: S({ focusUntil: '2026-10-20' }) }))).toHaveLength(0);
    expect(planUserMessages(base({ settings: S({ focusUntil: '2026-10-20' }), trackers: [tr({ focus: true })] }))).toHaveLength(1);
  });
  it('saatli görev X dk önce', () => {
    const task: Task = { id: 'g', text: 'Saha: Kemalpaşa', forDate: '2026-10-14', time: '07:30', remindBefore: 15, done: false, order: 0, createdAt: 0 };
    const m = planUserMessages(base({ trackers: [], tasks: [task] }));
    expect(m[0].text).toContain('Saha: Kemalpaşa');
    expect(m[0].buttons?.[0][0].data).toBe('t|g');
  });
  it('planlama ve para soruları', () => {
    const m = planUserMessages(base({
      trackers: [], settings: S({ planning: { morning: '07:15' } }),
      clock: istanbulClock(new Date('2026-10-14T07:02:00Z')), fromMin: 9 * 60 + 57, // 10:02
      cashflows: [{ id: 'c', name: 'İnternet', amount: 450, type: 'expense', expectedDate: '12', isRecurring: true, createdAt: '' }],
    }));
    expect(m.map((x) => x.key)).toEqual(['b_c_2026-10_2026-10-14']);
  });
});

describe('düğmeler', () => {
  it('ayrıştırma', () => {
    expect(parseAction('d|dis|2026-10-14')).toEqual({ kind: 'done', trackerId: 'dis', date: '2026-10-14' });
    expect(parseAction('t|g')).toEqual({ kind: 'task', taskId: 'g' });
    expect(parseAction('x')).toBeNull();
  });
  it('"Evet" değeri türe göre', () => {
    expect(doneValue(tr({}), 0)).toBe(1);
    expect(doneValue(tr({ type: 'counter', step: 250 }), 500)).toBe(750);
    expect(doneValue(tr({ type: 'duration', doneAt: 10 }), 3)).toBe(10);
  });
});

describe('kişi düğmesi', () => {
  it('kişi düğmesi ayrışır', () => {
    expect(parseAction('p|abc|2026-10-14')).toEqual({ kind: 'contact', personId: 'abc', date: '2026-10-14' });
  });
});

describe('insan hatırlatmaları', () => {
  const at1030 = { clock: istanbulClock(new Date('2026-10-14T07:31:00Z')), fromMin: 10 * 60 + 25 };
  const person = (p: object) => ({ id: 'ali', name: 'Ali Yılmaz', relation: 'friend' as const, createdAt: 0, ...p });
  it('doğum günü 3 gün önce ve günü', () => {
    const before = planUserMessages(base({ ...at1030, people: [person({ birthday: '1990-10-17' })] }));
    expect(before.map((m) => m.key)).toContain('bd3_ali_2026-10-17');
    const on = planUserMessages(base({ ...at1030, people: [person({ birthday: '1990-10-14' })] }));
    expect(on[0].text).toContain('Bugün');
  });
  it('sıklık dolunca haftada bir sorar; kapatılabilir', () => {
    const p = person({ everyDays: 14, lastContact: '2026-09-20' });
    const m = planUserMessages(base({ ...at1030, people: [p] }));
    expect(m.some((x) => x.key.startsWith('pc_ali_'))).toBe(true);
    const off = planUserMessages(base({ ...at1030, settings: S({ planning: { people: false } }), people: [p] }));
    expect(off.some((x) => x.key.startsWith('pc_'))).toBe(false);
  });
});

describe('borç taksiti', () => {
  // 2026-12-07 Pazartesi, İstanbul 10:01
  const dec = istanbulClock(new Date('2026-12-07T07:01:00Z'));
  const ali: Debt = {
    id: 'ali', name: 'Ali', direction: 'iOwe', kind: 'person', type: 'Diğer', totalAmount: 10000, paidAmount: 0,
    openingAmount: 10000, openingPaid: 0, interestRate: 0, dueDate: '', isPaidOff: false, createdAt: '2026-12-01',
    plan: { startMonth: '2026-12', day: 5, installments: Array(10).fill(1000), since: '2026-12-01' },
  };
  const pay300: Transaction = { id: 'p1', kind: 'debt', debtAction: 'pay', debtId: 'ali', amount: 300, date: '2026-12-03', description: '', category: 'Hediye', isIncome: false, method: 'item', countAsSpending: true };
  const at10 = (p: Partial<UserInput> = {}) => base({ trackers: [], clock: dec, fromMin: 9 * 60 + 59, debts: [ali], transactions: [pay300], ...p });

  it('taksit günü geçince kalan tutarla bir kez sorar', () => {
    const m = planUserMessages(at10()).filter((x) => x.key.startsWith('inst_'));
    expect(m).toHaveLength(1);
    expect(m[0].key).toBe('inst_ali_2026-12');
    expect(m[0].text).toContain('1.000 ₺');
    expect(m[0].text).toContain('300 ₺ ödendi, 700 ₺ kaldı');
    expect(m[0].buttons?.[0][0].data).toBe('i|ali|2026-12');
  });
  it('taksit günü gelmediyse, kapatıldıysa ya da ödendiyse sormaz', () => {
    expect(planUserMessages(at10({ debts: [{ ...ali, plan: { ...ali.plan!, day: 20 } }] })).some((x) => x.key.startsWith('inst_'))).toBe(false);
    expect(planUserMessages(at10({ settings: S({ planning: { debts: false } }) })).some((x) => x.key.startsWith('inst_'))).toBe(false);
    const full = { ...pay300, id: 'p2', amount: 700, method: 'cash' as const };
    expect(planUserMessages(at10({ transactions: [pay300, full] })).some((x) => x.key.startsWith('inst_'))).toBe(false);
  });
  it('önden ödenmiş taksit için sormaz', () => {
    const big = { ...pay300, id: 'p3', amount: 2000 };
    expect(planUserMessages(at10({ transactions: [big] })).some((x) => x.key.startsWith('inst_'))).toBe(false);
  });
  it('"Sonra" ertelemesi zamanı gelince bir daha sorar', () => {
    const z = { id: 'z1', debtId: 'ali', month: '2026-12', fireAt: dec.ms - 1 };
    expect(planUserMessages(at10({ fromMin: 11 * 60, snoozes: [z] })).map((x) => x.key)).toContain('z_z1');
    expect(installmentsDue([ali], [pay300], '2026-12-07')[0]).toMatchObject({ left: 700, ready: true });
  });
  it('düğme verisi çözülür', () => {
    expect(parseAction('i|ali|2026-12')).toEqual({ kind: 'inst', debtId: 'ali', month: '2026-12' });
    expect(parseAction('il|ali|2026-12')?.kind).toBe('instLater');
    expect(parseAction('is|ali|2026-12')?.kind).toBe('instSkip');
  });
});
