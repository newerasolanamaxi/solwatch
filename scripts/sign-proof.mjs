// Proof that the builder produces a real, signed Solana transaction.
//
// The agent prepares a transfer, a throwaway keypair signs it, and the signature is
// verified twice: once by the Solana library that produced it, and once by Node's own
// ed25519 implementation, which shares no code with the signer. The transaction is not
// broadcast, because devnet SOL now requires a GitHub OAuth grant on faucet.solana.com
// and this project does not hold one. Everything else here is the real thing: a real
// devnet blockhash, a real message, a real signature over that message.
//
// The keypair is generated in memory for this run and never written to disk.
import web3 from '@solana/web3.js';
import crypto from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } = web3;
const RPC = process.env.DEVNET_RPC || 'https://api.devnet.solana.com';
const conn = new Connection(RPC, 'confirmed');

const signer = Keypair.generate();
const destination = Keypair.generate().publicKey;
const lamports = Math.round(0.001 * LAMPORTS_PER_SOL);

const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: signer.publicKey, toPubkey: destination, lamports }));
tx.recentBlockhash = blockhash;
tx.feePayer = signer.publicKey;
tx.sign(signer);

const message = tx.serializeMessage();
const signature = tx.signature; // 64-byte ed25519 signature over `message`
const libraryCheck = tx.verifySignatures();

// Independent check: raw ed25519 through node:crypto, no Solana code involved.
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const publicKey = crypto.createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(signer.publicKey.toBytes())]), format: 'der', type: 'spki' });
const nodeCheck = crypto.verify(null, message, publicKey, Buffer.from(signature));

const record = {
  network: 'devnet',
  rpc: RPC,
  preparedAt: new Date().toISOString(),
  signer: signer.publicKey.toBase58(),
  destination: destination.toBase58(),
  lamports,
  blockhash,
  lastValidBlockHeight,
  signature: Buffer.from(signature).toString('base64'),
  signatureBase58: base58(signature),
  messageBase64: Buffer.from(message).toString('base64'),
  messageLength: message.length,
  verified: { solanaLibrary: libraryCheck, nodeEd25519: nodeCheck },
  broadcast: false,
  broadcastNote: 'Not broadcast. Solana devnet SOL now requires a GitHub OAuth grant at faucet.solana.com, and the project holds no grant. The message, the blockhash and the signature are real and verifiable offline.',
  verify: 'npm run verify',
};
await writeFile(new URL('../docs/signed-tx.json', import.meta.url), JSON.stringify(record, null, 2) + '\n');
console.log(`signed by ${record.signer}`);
console.log(`signature ${record.signatureBase58}`);
console.log(`verified: library=${libraryCheck} node-ed25519=${nodeCheck}`);

function base58(bytes) {
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
  return out;
}
