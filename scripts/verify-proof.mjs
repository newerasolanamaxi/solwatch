// Re-verify docs/signed-tx.json with node:crypto only. No Solana library, no network.
// Prints the message, the signature, and whether the signature is valid for the signer.
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';

const rec = JSON.parse(await readFile(new URL('../docs/signed-tx.json', import.meta.url), 'utf8'));
const raw = base58Decode(rec.signer);
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const key = crypto.createPublicKey({ key: Buffer.concat([SPKI, raw]), format: 'der', type: 'spki' });
const message = Buffer.from(rec.messageBase64, 'base64');
const signature = Buffer.from(rec.signature, 'base64');
const ok = crypto.verify(null, message, key, signature);

console.log(`network      ${rec.network}`);
console.log(`signer       ${rec.signer}`);
console.log(`destination  ${rec.destination}`);
console.log(`lamports     ${rec.lamports}`);
console.log(`message      ${rec.messageLength} bytes, ${message.length} decoded`);
console.log(`signature    ${rec.signatureBase58}`);
console.log(`broadcast    ${rec.broadcast} (${rec.broadcastNote})`);
console.log(`verdict      ${ok ? 'SIGNATURE VALID for this signer and this message' : 'SIGNATURE INVALID'}`);
process.exit(ok ? 0 : 1);

function base58Decode(str) {
  const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n = 0n;
  for (const c of str) { const i = A.indexOf(c); if (i < 0) throw new Error('bad base58'); n = n * 58n + BigInt(i); }
  const bytes = [];
  while (n > 0n) { bytes.unshift(Number(n % 256n)); n /= 256n; }
  for (const c of str) { if (c === '1') bytes.unshift(0); else break; }
  return Buffer.from(bytes);
}
