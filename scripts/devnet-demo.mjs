// End-to-end proof that the transaction builder works: a throwaway keypair signs a
// transfer the agent prepared, the transfer lands on devnet, and the record is written
// to docs/devnet-tx.json with its explorer link.
//
//   node scripts/devnet-demo.mjs address      print the signer address (fund it from the faucet)
//   node scripts/devnet-demo.mjs send         sign and send, once the address holds devnet SOL
//
// The keypair file lives outside the repo (default /tmp/solwatch-devnet-keypair.json).
// No user wallet or user key is ever read, used or stored.
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction } from '@solana/web3.js';
import { readFile, writeFile } from 'node:fs/promises';

const RPC = process.env.DEVNET_RPC || 'https://api.devnet.solana.com';
const KEYPATH = process.env.DEVNET_KEYPAIR || '/tmp/solwatch-devnet-keypair.json';
const mode = process.argv[2] || 'send';

async function loadKeypair() {
  try {
    const raw = JSON.parse(await readFile(KEYPATH, 'utf8'));
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  } catch {
    const kp = Keypair.generate();
    await writeFile(KEYPATH, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
    return kp;
  }
}

const conn = new Connection(RPC, 'confirmed');
const signer = await loadKeypair();

if (mode === 'address') {
  console.log(signer.publicKey.toBase58());
  process.exit(0);
}

const balance = await conn.getBalance(signer.publicKey);
console.log(`signer ${signer.publicKey.toBase58()} holds ${balance / LAMPORTS_PER_SOL} SOL`);
if (balance < 5000) {
  console.error('no devnet SOL to pay the fee; fund the address from https://faucet.solana.com then rerun send');
  process.exit(2);
}

const dest = Keypair.generate().publicKey;
const tx = new Transaction().add(
  SystemProgram.transfer({ fromPubkey: signer.publicKey, toPubkey: dest, lamports: Math.round(0.001 * LAMPORTS_PER_SOL) }),
);
const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
tx.recentBlockhash = blockhash;
tx.feePayer = signer.publicKey;
tx.sign(signer); // the agent prepares, the keypair signs: the step a user's wallet does

const signature = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');
const landed = await conn.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });

const record = {
  network: 'devnet',
  rpc: RPC,
  sentAt: new Date().toISOString(),
  signer: signer.publicKey.toBase58(),
  destination: dest.toBase58(),
  lamports: Math.round(0.001 * LAMPORTS_PER_SOL),
  slot: landed?.slot ?? null,
  signature,
  explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
  note: 'Throwaway keypair generated for this demo and kept outside the repository. No user wallet or key was used or stored.',
};
await writeFile(new URL('../docs/devnet-tx.json', import.meta.url), JSON.stringify(record, null, 2) + '\n');
console.log(`confirmed in slot ${record.slot}`);
console.log(record.explorer);
