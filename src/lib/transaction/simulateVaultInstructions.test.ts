import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, SystemProgram } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import { testVaultInstructions } from './simulateVaultInstructions.ts';
import type { SkippedTestAnswer } from './simulateVaultInstructions.ts';

const member = Keypair.generate().publicKey;
const instructions = [
  SystemProgram.transfer({ fromPubkey: member, toPubkey: member, lamports: 1 }),
];

/** A connection whose simulations end in the given ways, in order. */
function connectionWith(...outcomes: Array<'passes' | 'fails' | 'cannot run'>) {
  let simulations = 0;
  const connection = {
    getLatestBlockhash: async () => ({ blockhash: Keypair.generate().publicKey.toBase58() }),
    simulateTransaction: async () => {
      const outcome = outcomes[simulations++];
      if (outcome === 'cannot run') throw new Error('503');
      return { value: { err: outcome === 'fails' ? 'Reverted' : null, logs: ['log'] } };
    },
  } as unknown as Connection;
  return { connection, simulated: () => simulations };
}

/** Runs the test with a member who gives these answers, in order. */
async function run(connection: Connection, ...answers: SkippedTestAnswer[]) {
  let asked = 0;
  let error: string | undefined;
  await testVaultInstructions(connection, member, instructions, {
    describeError: (result) => `described: ${result.error} ${result.logs}`,
    onSkipped: async () => answers[asked++],
  }).catch((e) => (error = e.message));
  return { asked, error };
}

const realWarn = console.warn;
beforeEach(() => (console.warn = () => {}));
afterEach(() => (console.warn = realWarn));

describe('testVaultInstructions', () => {
  test('does not ask when the test passes', async () => {
    const { connection } = connectionWith('passes');
    assert.deepEqual(await run(connection), { asked: 0, error: undefined });
  });

  test('a failed test stops the proposal without a question', async () => {
    const { connection } = connectionWith('fails');
    assert.deepEqual(await run(connection), { asked: 0, error: 'described: Reverted log' });
  });

  test('goes on without the test only when the member says so', async () => {
    const { connection, simulated } = connectionWith('cannot run');
    assert.deepEqual(await run(connection, 'continue'), { asked: 1, error: undefined });
    assert.equal(simulated(), 1);
  });

  test('stops when the member cancels', async () => {
    const { connection } = connectionWith('cannot run');
    const { error } = await run(connection, 'cancel');
    assert.equal(error, 'Canceled. Nothing was submitted.');
  });

  test('runs the test again until it works', async () => {
    const works = connectionWith('cannot run', 'cannot run', 'passes');
    assert.deepEqual(await run(works.connection, 'retry', 'retry'), { asked: 2, error: undefined });
    assert.equal(works.simulated(), 3);
    const fails = connectionWith('cannot run', 'fails');
    const { error } = await run(fails.connection, 'retry');
    assert.equal(error, 'described: Reverted log');
  });
});
