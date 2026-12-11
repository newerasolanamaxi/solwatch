const $ = (s) => document.querySelector(s);
const fmt = (n, d = 2) => (n == null ? 'n/a' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d }));
const price = (n) => (n == null ? 'n/a' : n >= 1 ? `$${fmt(n, 2)}` : n >= 0.01 ? `$${fmt(n, 4)}` : `$${Number(n).toPrecision(4)}`);
const usd = (n) => (n == null ? 'n/a' : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${fmt(n, 0)}`);
const pctTxt = (n) => (n == null ? 'n/a' : `${n > 0 ? '+' : ''}${Number(n).toFixed(2)}%`);
const color = (score) => (score >= 50 ? 'var(--bad)' : score >= 25 ? 'var(--warn)' : 'var(--good)');

let state = null;
let wallet = null;

function renderStats(run) {
  const worst = run.tokens[0];
  const act = run.findings.filter((t) => t.verdict === 'act').length;
  $('#stats').innerHTML = [
    ['Tokens checked', run.tokens.length],
    ['Need attention', run.findings.length],
    ['Act now', act],
    ['Highest risk', worst ? `${worst.symbol} ${worst.score}/100` : 'n/a'],
  ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
}

function renderFindings(run) {
  const box = $('#findings');
  if (!run.findings.length) {
    box.innerHTML = `<div class="card"><h3>Nothing crossed a threshold</h3><p class="why">Every token in the watchlist is inside its policy band on this run.</p></div>`;
    return;
  }
  box.innerHTML = run.findings.map((t) => `
    <div class="card">
      <h3>${t.symbol} <span class="tag ${t.verdict}">${t.verdict} ${t.score}</span></h3>
      <p class="why">${t.action ? t.action.why : 'risk score above policy'}</p>
      ${t.signals.slice(0, 4).map((s) => `<span class="chip">${s.label}: <b>${s.detail}</b></span>`).join('')}
      <div class="why" style="margin-top:8px">Source: ${t.signals[0] ? t.signals[0].evidence.endpoint : t.endpoint}</div>
    </div>`).join('');
}

function renderTable(run) {
  const rows = run.tokens.map((t) => {
    const f = t.facts || {};
    return `<tr>
      <td><b>${t.symbol}</b><div class="why" style="margin:0">${t.name || ''}</div></td>
      <td>${price(t.price)}</td>
      <td style="color:${(t.change24h ?? 0) < 0 ? 'var(--bad)' : 'var(--good)'}">${pctTxt(t.change24h)}</td>
      <td style="color:${(t.change7d ?? 0) < 0 ? 'var(--bad)' : 'var(--good)'}">${pctTxt(t.change7d)}</td>
      <td>${usd(f.liquidityUsd)}</td>
      <td>${f.topHoldersShare == null ? 'n/a' : `${(f.topHoldersShare * 100).toFixed(1)}%`}</td>
      <td>${f.mintAuthorityDisabled == null ? '<span class="why" style="margin:0">n/a</span>' : f.mintAuthorityDisabled ? 'revoked' : '<span style="color:var(--bad)">live</span>'}</td>
      <td><div class="bar"><i style="width:${t.score}%;background:${color(t.score)}"></i></div></td>
    </tr>`;
  }).join('');
  $('#tokens tbody').innerHTML = rows;
}

function renderTxOptions(run) {
  const sel = $('#txMint');
  const current = sel.value;
  sel.innerHTML = '<option value="">SOL</option>' + run.tokens.filter((t) => t.mint && t.role !== 'majors')
    .map((t) => `<option value="${t.mint}">${t.symbol}</option>`).join('');
  sel.value = current;
}

function render(run) {
  state = run;
  renderStats(run); renderFindings(run); renderTable(run); renderTxOptions(run);
  $('#brief').textContent = run.brief;
  $('#stamp').textContent = `last run ${new Date(run.finishedAt).toLocaleTimeString()} · ${run.reason || 'manual'}`;
  $('#sources').textContent = run.sources.join(' · ');
}

async function load() {
  // Live server first; the static demo under docs/ ships a real captured run
  // in run.json and has no /api/state route.
  try {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error('no live server');
    render(await res.json());
  } catch {
    const res = await fetch('./run.json');
    render(await res.json());
    $('#stamp').textContent = 'static demo, a real captured run';
    $('#run').disabled = true;
    $('#run').textContent = 'Static demo';
  }
}

$('#run').addEventListener('click', async () => {
  const btn = $('#run');
  btn.disabled = true; btn.textContent = 'Running';
  try {
    const res = await fetch('/api/run', { method: 'POST' });
    render(await res.json());
  } finally { btn.disabled = false; btn.textContent = 'Run agent now'; }
});

$('#connect').addEventListener('click', async () => {
  const provider = window.phantom?.solana || window.solana;
  if (!provider) { $('#txOut').textContent = 'No Solana wallet found in this browser. Install Phantom to sign.'; return; }
  const resp = await provider.connect();
  wallet = resp.publicKey.toString();
  $('#connect').textContent = wallet.slice(0, 4) + '...' + wallet.slice(-4);
});

$('#prepare').addEventListener('click', async () => {
  if (!wallet) { $('#txOut').textContent = 'Connect a wallet first.'; return; }
  const body = { from: wallet, to: $('#txTo').value.trim(), mint: $('#txMint').value || null, amount: $('#txAmount').value };
  if (!body.to || !body.amount) { $('#txOut').textContent = 'Destination and amount are required.'; return; }
  const res = await fetch('/api/prepare-tx', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (data.error) { $('#txOut').textContent = data.error; return; }
  const provider = window.phantom?.solana || window.solana;
  const bytes = Uint8Array.from(atob(data.tx), (c) => c.charCodeAt(0));
  const signed = await provider.signTransaction(window.solanaWeb3.Transaction.from(bytes));
  $('#txOut').innerHTML = `Unsigned transaction built. Signed in your wallet, not sent: <code>${btoa(String.fromCharCode(...signed.serialize()))}</code>. ${data.note}`;
});

load().catch((e) => { $('#stamp').textContent = 'failed to load: ' + e.message; });
