// CoinGecko client. Uses the free demo API when no key is set, the Pro API
// (which also unlocks the on-chain endpoints) when CG_API_KEY is present.
const DEMO = 'https://api.coingecko.com/api/v3';
const PRO = 'https://pro-api.coingecko.com/api/v3';
const KEY = process.env.CG_API_KEY || '';
const BASE = KEY ? PRO : DEMO;
const TTL_MS = Number(process.env.CG_CACHE_MS || 60000);

const cache = new Map();

export const attribution = 'Data by CoinGecko';

async function get(path, params = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const key = url.toString();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const res = await fetch(url, {
    headers: KEY ? { 'x-cg-pro-api-key': KEY, accept: 'application/json' } : { accept: 'application/json' },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`CoinGecko ${res.status} on ${path}: ${body.slice(0, 180)}`);
  }
  const value = await res.json();
  cache.set(key, { at: Date.now(), value });
  return value;
}

// Market rows for a set of CoinGecko coin ids: price, mcap, volume, multi-window changes.
export async function markets(ids) {
  if (!ids.length) return [];
  const rows = await get('/coins/markets', {
    vs_currency: 'usd',
    ids: ids.join(','),
    price_change_percentage: '1h,24h,7d,30d',
    per_page: String(Math.min(ids.length, 250)),
    page: '1',
  });
  return rows.map((r) => ({
    id: r.id,
    symbol: (r.symbol || '').toUpperCase(),
    price: r.current_price,
    mcap: r.market_cap,
    volume24h: r.total_volume,
    change1h: r.price_change_percentage_1h_in_currency,
    change24h: r.price_change_percentage_24h_in_currency ?? r.price_change_percentage_24h,
    change7d: r.price_change_percentage_7d_in_currency,
    change30d: r.price_change_percentage_30d_in_currency,
    high24h: r.high_24h,
    low24h: r.low_24h,
    at: new Date().toISOString(),
    endpoint: `${BASE}/coins/markets`,
  }));
}

// On-chain pool price per mint. Pro keys only; returns {} without a key.
export async function onchainPrices(mints) {
  if (!KEY || !mints.length) return {};
  try {
    const data = await get(`/onchain/simple/networks/solana/token_price/${mints.join(',')}`, {
      include_24hr_price_change: 'true',
    });
    return data?.data?.attributes?.token_prices || {};
  } catch (e) {
    return { error: String(e.message || e) };
  }
}
