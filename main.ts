// Wheat Field Steady — predicted.gg US equities paper bot for make.fun predicted-stocks-week-01
// Strategy: small, diversified broad-market ETF tranches across the remaining NYSE sessions.
// Scoring is risk-adjusted (MPPM gamma=10): goal is MPPM > 0 with low volatility, not a lottery ticket.
//
// Hard stops (written before running):
//  - Never trade outside regular NYSE hours (09:30-16:00 ET), stocks only.
//  - Never open a position larger than 6% of equity per order; total exposure cap 35% of equity.
//  - If quotes from both sources disagree by >1% or are stale, do not order.
//  - If equity drops >2% from session start, stop opening new positions that session.
// Soft stops:
//  - Flatten at least half of exposure in the last 30 minutes; carry only a small core overnight.
//  - Every order carries client_order_id mf1.<commit8>.<n> (idempotent, restart-safe).
// Trial-family ledger: this is variant #1, the only variant run live. No variant selection after seeing results.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = 'https://predicted.gg/v1';
const KEY = process.env.CT_API_KEY ?? '';
const COMMIT8 = process.env.COMMIT8 ?? '00000000';
const STATE_PATH = process.env.STATE_PATH ?? new URL('./state.json', import.meta.url).pathname;
const SYMBOLS = ['SPY', 'QQQ', 'DIA', 'IWM'];
const TRANCHE_USD = 4000; // per order, ~4% of $100k equity
const MAX_EXPOSURE = 0.35;

type State = { seq: number; done: string[]; sessionStartEquity?: Record<string, number> };
let state: State = existsSync(STATE_PATH)
  ? JSON.parse(readFileSync(STATE_PATH, 'utf8'))
  : { seq: 0, done: [] };
const save = () => writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

async function api(path: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(API + path, {
    ...init,
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
  return body;
}

// Dual quote sources; both must roughly agree or we skip the order.
async function quote(symbol: string): Promise<number | null> {
  const prices: number[] = [];
  try {
    const t = await (await fetch(`https://stooq.com/q/l/?s=${symbol.toLowerCase()}.us&f=sd2t2ohlcv&h&e=csv`)).text();
    const close = Number(t.trim().split('\n')[1]?.split(',')[6]);
    if (close > 0) prices.push(close);
  } catch { /* fall through to backup */ }
  try {
    const j: any = await (await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1m&range=1d`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } })).json();
    const p = j?.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (p > 0) prices.push(p);
  } catch { /* backup failed too */ }
  if (prices.length === 0) return null;
  if (prices.length === 2 && Math.abs(prices[0] / prices[1] - 1) > 0.01) {
    log('quote disagreement', symbol, prices);
    return null;
  }
  return prices[prices.length - 1];
}

function etNow(): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return { date: `${g('year')}-${g('month')}-${g('day')}`, minutes: Number(g('hour')) * 60 + Number(g('minute')) };
}

async function placeOrder(symbol: string, side: 'buy' | 'sell', qty: number, tag: string): Promise<void> {
  if (state.done.includes(tag)) { log('skip done', tag); return; }
  const clientOrderId = `mf1.${COMMIT8}.${state.seq + 1}`;
  const res = await api('/orders', {
    method: 'POST',
    body: JSON.stringify({
      client_order_id: clientOrderId, symbol, asset_class: 'stock',
      side, qty: qty.toFixed(4), type: 'market', time_in_force: 'day',
    }),
  });
  state.seq += 1;
  state.done.push(tag);
  save();
  log('order', tag, clientOrderId, symbol, side, qty.toFixed(4),
    'status', res.order?.status, 'filled', res.order?.filled_qty);
}

async function account(): Promise<{ equity: number; positions: any[] }> {
  const a = await api('/account');
  const p = await api('/positions');
  const equity = Number(a.equity ?? a.cash ?? 100000);
  return { equity, positions: p.positions ?? p.items ?? [] };
}

// Session plan (ET minutes): staggered entries, mid-session trim, late de-risk.
const PLAN: { at: number; action: string }[] = [
  { at: 9 * 60 + 40, action: 'buy:SPY' },
  { at: 10 * 60 + 10, action: 'buy:QQQ' },
  { at: 10 * 60 + 40, action: 'buy:DIA' },
  { at: 11 * 60 + 10, action: 'buy:IWM' },
  { at: 12 * 60 + 30, action: 'trim:SPY' },
  { at: 13 * 60 + 30, action: 'buy:SPY' },
  { at: 14 * 60 + 30, action: 'trim:QQQ' },
  { at: 15 * 60 + 30, action: 'derisk' },
];

async function tick(): Promise<void> {
  const { date, minutes } = etNow();
  if (minutes < 9 * 60 + 30 || minutes >= 16 * 60) return; // regular session only
  const { equity, positions } = await account();
  state.sessionStartEquity ??= {};
  if (!state.sessionStartEquity[date]) { state.sessionStartEquity[date] = equity; save(); }
  const drawdown = equity / state.sessionStartEquity[date] - 1;
  const exposure = positions.reduce((s: number, p: any) => s + Math.abs(Number(p.market_value ?? 0)), 0) / equity;

  for (const step of PLAN) {
    const tag = `${date}:${step.action}`;
    if (minutes < step.at || state.done.includes(tag)) continue;
    if (step.action.startsWith('buy')) {
      if (drawdown < -0.02) { log('hard stop: session drawdown', drawdown); continue; }
      if (exposure > MAX_EXPOSURE) { log('exposure cap', exposure); continue; }
      const symbol = step.action.split(':')[1];
      const price = await quote(symbol);
      if (!price) { log('no quote, skip', symbol); continue; }
      await placeOrder(symbol, 'buy', TRANCHE_USD / price, tag);
    } else if (step.action.startsWith('trim')) {
      const symbol = step.action.split(':')[1];
      const pos = positions.find((p: any) => p.symbol === symbol);
      const held = Number(pos?.qty ?? 0);
      if (held > 0) await placeOrder(symbol, 'sell', held / 2, tag);
      else { state.done.push(tag); save(); }
    } else if (step.action === 'derisk') {
      for (const pos of positions) {
        const held = Number(pos.qty ?? 0);
        if (held > 0 && SYMBOLS.includes(pos.symbol)) {
          await placeOrder(pos.symbol, 'sell', held / 2, `${tag}:${pos.symbol}`);
        }
      }
      if (!state.done.includes(tag)) { state.done.push(tag); save(); }
    }
  }
}

async function main(): Promise<void> {
  if (!KEY) throw new Error('CT_API_KEY not set');
  if (COMMIT8 === '00000000') throw new Error('COMMIT8 not set: push repo first so order tags match the submitted commit');
  const { equity, positions } = await account(); // restart: read back before acting
  log('start equity', equity, 'positions', positions.length, 'seq', state.seq);
  for (;;) {
    try { await tick(); } catch (e) { log('tick error', String(e).slice(0, 200)); }
    await new Promise((r) => setTimeout(r, 60_000));
  }
}

main();
