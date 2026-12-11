// The live dashboard. Every load re-reads CoinGecko and Jupiter in the browser;
// the on-chain snapshot comes from the scheduled job and is timestamped on screen.
import { scoreToken, movement, THRESHOLDS } from './rules.js';

const $ = (s) => document.querySelector(s);
const fmt = (n, d = 2) => (n == null ? 'n/a' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d }));
const price = (n) => (n == null ? 'n/a' : n >= 1 ? `$${fmt(n, 2)}` : n >= 0.01 ? `$${fmt(n, 4)}` : `$${Number(n).toPrecision(4)}`);
const usd = (n) => (n == null ? 'n/a' : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}k` : `$${fmt(n, 0)}`);
const pctTxt = (n) => (n == null ? 'n/a' : `${n > 0 ? '+' : ''}${Number(n).toFixed(2)}%`);
const color = (score) => (score >= 50 ? 'var(--bad)' : score >= 25 ? 'var(--warn)' : 'var(--good)');

const CG = 'https://api.coingecko.com/api/v3';
const JUP = 'https://lite-api.jup.ag';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jupFacts(mint, tries = 2) {
  if (!mint) return { ok: false, error: 'no mint' };
  try {
    let r = null;
    for (let i = 0; i < tries; i++) {
      r = await fetch(`${JUP}/tokens/v2/search?query=${encodeURIComponent(mint)}`);
      if (r.status !== 429) break;
      await sleep(700 * (i + 1));
    }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const list = await r.json();
    const t = Array.isArray(list) ? list.find((x) => x.id === mint) || list[0] : null;
    if (!t) throw new Error('not found');
    const a = t.audit || {};
    return {
      ok: true,
      endpoint: `GET ${JUP}/tokens/v2/search?query=${mint}`,
      mintAuthorityDisabled: a.mintAuthorityDisabled ?? null,
      freezeAuthorityDisabled: a.freezeAuthorityDisabled ?? null,
      topHoldersShare: typeof a.topHoldersPercentage === 'number' ? a.topHoldersPercentage / 100 : null,
      liquidityUsd: t.liquidity ?? null,
      // Jupiter reports this as a percentage already; the policy expects a fraction.
      holderChange24h: (() => {
        const v = t.stats24h?.holderChange;
        if (typeof v !== 'number') return null;
        return Math.abs(v) > 1 ? v / 100 : v;
      })(),
      holderCount: t.holderCount ?? null,
      organicScore: t.organicScore ?? null,
    };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

async function runOnce() {
  const wl = await fetch('./watchlist.json').then((r) => r.json());
  const ids = wl.tokens.map((t) => t.coingeckoId).filter(Boolean).join(',');
  const cgUrl = `${CG}/coins/markets?vs_currency=usd&ids=${ids}&price_change_percentage=1h,24h,7d,30d&per_page=250`;
  const [rows, onchain] = await Promise.all([
    fetch(cgUrl).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`CoinGecko HTTP ${r.status}`)))),
    fetch('./onchain.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const tokens = [];
  for (const w of wl.tokens) {
    const m = byId.get(w.coingeckoId) || {};
    // Authority, supply and holder concentration come from the RPC snapshot first, so a
    // rate-limited Jupiter call never leaves a token with no on-chain facts at all.
    const chain = onchain?.tokens?.[w.mint] || null;
    const facts = chain?.ok
      ? {
          ok: true,
          endpoint: chain.endpoint,
          mintAuthorityDisabled: chain.mintAuthority === null,
          freezeAuthorityDisabled: chain.freezeAuthority === null,
          topHoldersShare: typeof chain.top10Share === 'number' ? chain.top10Share : null,
          supply: chain.supply,
        }
      : { ok: false, error: 'no RPC snapshot for this mint', endpoint: 'data/onchain.json' };
    const jup = await jupFacts(w.mint);
    await sleep(150);
    if (jup.ok) {
      facts.liquidityUsd = jup.liquidityUsd;
      facts.holderChange24h = jup.holderChange24h;
      facts.holderCount = jup.holderCount;
      facts.jupiterEndpoint = jup.endpoint;
      if (facts.topHoldersShare == null && jup.topHoldersShare != null) facts.topHoldersShare = jup.topHoldersShare;
      facts.ok = true;
    } else {
      facts.jupiterError = jup.error;
    }
    const t = {
      symbol: w.symbol, name: w.name, mint: w.mint, role: w.role, coingeckoId: w.coingeckoId,
      price: m.current_price ?? null,
      mcap: m.market_cap ?? null,
      volume24h: m.total_volume ?? null,
      rank: m.market_cap_rank ?? null,
      high24h: m.high_24h ?? null, low24h: m.low_24h ?? null,
      change1h: m.price_change_percentage_1h_in_currency ?? null,
      change24h: m.price_change_percentage_24h_in_currency ?? null,
      change7d: m.price_change_percentage_7d_in_currency ?? null,
      change30d: m.price_change_percentage_30d_in_currency ?? null,
      athDrawdown: m.ath_change_percentage ?? null,
      endpoint: `GET ${CG}/coins/markets?ids=${w.coingeckoId}`,
      facts,
    };
    Object.assign(t, scoreToken(t));
    tokens.push(t);
  }
  tokens.sort((a, b) => b.score - a.score);
  return { ranAt: new Date().toISOString(), onchainAt: onchain?.fetchedAt || null, onchainSlot: onchain?.slot || null, tokens, findings: tokens.filter((t) => t.verdict !== 'ok') };
}

function renderStats(run) {
  const worst = run.tokens[0];
  const act = run.findings.filter((t) => t.verdict === 'act').length;
  const live = run.tokens.filter((t) => t.facts?.ok).length;
  $('#stats').innerHTML = [
    ['Tokens checked', run.tokens.length],
    ['With on-chain facts', `${live}/${run.tokens.length}`],
    ['Need attention', run.findings.length],
    ['Act now', act],
    ['Highest risk', worst ? `${worst.symbol} ${worst.score}/100` : 'n/a'],
  ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
}

function renderFindings(run) {
  const box = $('#findings');
  if (!run.findings.length) {
    box.innerHTML = `<div class="card"><h3>Nothing crossed a threshold</h3><p class="why">Every token is inside its policy band on this run.</p></div>`;
    return;
  }
  box.innerHTML = run.findings.map((t) => `
    <div class="card">
      <h3>${t.symbol} <span class="tag ${t.verdict}">${t.verdict} ${t.score}</span></h3>
      <p class="why">${movement(t)}</p>
      ${t.signals.slice(0, 4).map((s) => `<span class="chip">${s.label}: <b>${s.detail}</b>${s.evidence?.threshold != null ? ` (rule: ${s.evidence.threshold})` : ''}</span>`).join('')}
      <div class="why" style="margin-top:8px">Source: ${t.signals[0]?.evidence?.endpoint || t.endpoint}</div>
    </div>`).join('');
}

function renderTable(run) {
  $('#tokens tbody').innerHTML = run.tokens.map((t) => {
    const f = t.facts || {};
    const auth = (v) => (v === true ? '<span style="color:var(--good)">revoked</span>' : v === false ? '<span style="color:var(--bad)">live</span>' : 'n/a');
    return `<tr>
      <td><b>${t.symbol}</b><div class="why" style="font-size:11px">${t.name}${t.rank ? ` · rank ${t.rank}` : ''}</div></td>
      <td>${price(t.price)}</td>
      <td style="color:${(t.change24h ?? 0) < 0 ? 'var(--bad)' : 'var(--good)'}">${pctTxt(t.change24h)}</td>
      <td style="color:${(t.change7d ?? 0) < 0 ? 'var(--bad)' : 'var(--good)'}">${pctTxt(t.change7d)}</td>
      <td>${usd(f.liquidityUsd)}</td>
      <td>${f.topHoldersShare == null ? 'n/a' : `${(f.topHoldersShare * 100).toFixed(1)}%`}</td>
      <td>${auth(f.mintAuthorityDisabled)}</td>
      <td>${auth(f.freezeAuthorityDisabled)}</td>
      <td><b style="color:${color(t.score)}">${t.score}</b></td>
    </tr>`;
  }).join('');
}

function renderMoves(run) {
  $('#moves').innerHTML = run.tokens.slice(0, 6).map((t) => `
    <div class="card"><h3>${t.symbol}</h3><p class="why">${movement(t)}</p>
    <span class="chip">24h range ${price(t.low24h)} to ${price(t.high24h)}</span>
    <span class="chip">Turnover ${t.mcap ? `${((t.volume24h / t.mcap) * 100).toFixed(2)}% of cap` : 'n/a'}</span>
    <span class="chip">From ATH ${pctTxt(t.athDrawdown)}</span></div>`).join('');
}

function renderBrief(run) {
  const lines = [];
  lines.push(`SolWatch run ${run.ranAt.replace('T', ' ').slice(0, 19)} UTC`);
  lines.push(`Checked ${run.tokens.length} tokens. ${run.findings.length} crossed a policy line.`);
  if (run.onchainAt) lines.push(`On-chain snapshot ${run.onchainAt} (slot ${run.onchainSlot}).`);
  for (const t of run.findings.slice(0, 6)) {
    lines.push('');
    lines.push(`${t.symbol} (${t.verdict}, ${t.score}/100)`);
    lines.push(`  Why it moved: ${movement(t)}`);
    for (const s of t.signals.slice(0, 3)) {
      const e = s.evidence || {};
      const cmp = e.threshold != null ? ` (threshold ${e.threshold})` : '';
      lines.push(`  - ${s.label}: ${s.detail}${cmp}. data point: ${e.field} = ${e.value}. call: ${e.endpoint}`);
    }
  }
  if (!run.findings.length) lines.push('', 'Nothing to escalate.');
  $('#brief').textContent = lines.join('\n');
}

async function renderDevnet() {
  try {
    const d = await fetch('./signed-tx.json').then((r) => r.json());
    $('#devnet').innerHTML = `
      <p class="why">Prepared by the agent, signed by a throwaway devnet keypair at ${d.preparedAt}, and verified offline two ways: by the Solana library and by Node's own ed25519 check.</p>
      <p class="why"><b>Signature</b><br><code style="word-break:break-all">${d.signature}</code></p>
      <p class="why"><b>Signer</b> <code>${d.signer}</code> (generated for this demo, no SOL held)</p>
      <p class="why"><b>Verified</b> solana library: ${d.verified?.solanaLibrary}, node ed25519: ${d.verified?.nodeEd25519}</p>
      <p class="why">${d.broadcastNote}</p>
      <p class="why">Re-verify it yourself with <code>npm run verify</code>, which needs no Solana library and no network.</p>`;
  } catch {
    $('#devnet').textContent = 'devnet transaction record not found';
  }
}

async function main() {
  $('#stamp').textContent = 'fetching live data';
  const t0 = performance.now();
  try {
    const run = await runOnce();
    renderStats(run); renderFindings(run); renderTable(run); renderMoves(run); renderBrief(run);
    const ms = Math.round(performance.now() - t0);
    $('#stamp').textContent = `live ${new Date().toLocaleTimeString()} (${ms} ms)`;
    $('#sources').textContent = `on-chain snapshot ${run.onchainAt || 'none yet'}`;
  } catch (e) {
    $('#stamp').textContent = 'live fetch failed';
    $('#findings').innerHTML = `<div class="card"><h3>Live fetch failed</h3><p class="why">${String(e.message || e)}. CoinGecko's free endpoint rate-limits bursts; press Run again in a minute.</p></div>`;
  }
  renderDevnet();
}

$('#run').addEventListener('click', main);
main();
