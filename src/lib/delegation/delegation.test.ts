import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import { applyPriorConfigUpdates, applyPriorValidatorEffects } from './priorEffects.ts';
import type { ValidatorFacts } from './priorEffects.ts';
import { describeScoreChange } from './removalScore.ts';
import { enumVariantName, toBigInt } from './values.ts';
import type { DecodedInstruction } from '../transaction/simpleDecoder.ts';

const PROGRAM = 'x1Dp8D2X1nkHXZbEUQrh58mrUUSwEynYoVdXG5tE268';
const RECORD = Keypair.generate().publicKey.toBase58();
const VOTE = Keypair.generate().publicKey;

const ix = (
  instructionName: string,
  args: Record<string, unknown> = {},
  validator = RECORD,
  programId = PROGRAM
) =>
  ({
    programId,
    programName: 'Delegation',
    instructionName,
    args,
    accounts: [{ name: 'validator', pubkey: validator, isSigner: false, isWritable: true }],
  }) as unknown as DecodedInstruction;

const record = (overrides: Partial<ValidatorFacts> = {}): ValidatorFacts => ({
  voteAccount: VOTE.toBase58(),
  status: { pending: {} },
  stakeMultiplierBps: 5000,
  removalScore: 4,
  lastStakeChangeEpoch: 10,
  ...overrides,
});

describe('validator state left by earlier instructions', () => {
  const apply = (before: ValidatorFacts | null | undefined, ...prior: DecodedInstruction[]) =>
    applyPriorValidatorEffects(before, prior, PROGRAM, RECORD);

  test('a record created earlier in the proposal names the validator and has no penalty', () => {
    const created = apply(null, ix('CreateValidator', { vote_account: VOTE, status: 'Approved' }));
    assert.equal(created?.voteAccount, VOTE.toBase58());
    assert.equal(created?.removalScore, 0);
    assert.equal(created?.stakeMultiplierBps, 0);
    assert.equal(enumVariantName(created?.status), 'Approved');
    const applied = apply(null, ix('ApplyValidator', { vote_account: VOTE }));
    assert.equal(enumVariantName(applied?.status), 'Pending');
  });

  test('missing and unreadable records stay what they are', () => {
    assert.equal(apply(null), null);
    assert.equal(apply(undefined), undefined);
    assert.equal(apply(null, ix('ApproveValidator')), null);
    assert.equal(apply(undefined, ix('ApproveValidator')), undefined);
    // Without a vote account the new record cannot be named.
    assert.equal(apply(null, ix('CreateValidator', {})), undefined);
  });

  test('status, multiplier and score changes carry over', () => {
    const after = apply(
      record(),
      ix('UpdateValidatorStatus', { new_status: { rejected: {} } }),
      ix('UpdateValidatorMultiplier', { stake_multiplier_bps: 10000 }),
      ix('UpdateValidatorRemovalScore', { removal_score: 8 })
    );
    assert.equal(enumVariantName(after?.status), 'Rejected');
    assert.equal(after?.stakeMultiplierBps, 10000);
    assert.equal(after?.removalScore, 8);
    assert.equal(apply(record(), ix('RemoveValidator')), null);
  });

  test('ignores other records and other deployments', () => {
    const other = Keypair.generate().publicKey.toBase58();
    assert.deepEqual(
      apply(
        record(),
        ix('ApproveValidator', {}, other),
        ix('RemoveValidator', {}, RECORD, Keypair.generate().publicKey.toBase58())
      ),
      record()
    );
  });
});

describe('config left by earlier instructions', () => {
  const config = { emergency_pause: false, max_validators: 100, bot_authority: 'old' };

  test('submitted parameters replace the current ones, omitted ones do not', () => {
    const after = applyPriorConfigUpdates(
      config,
      [
        ix('UpdateConfig', { params: { emergency_pause: true, max_validators: null } }),
        ix('UpdateBotAuthority', { new_bot_authority: VOTE }),
      ],
      PROGRAM
    );
    assert.equal(after?.emergency_pause, true);
    assert.equal(toBigInt(after?.max_validators), BigInt(100));
    assert.equal(String(after?.bot_authority), VOTE.toBase58());
    assert.equal(config.emergency_pause, false);
  });

  test('an unreadable config stays unreadable', () => {
    const prior = [ix('UpdateConfig', { params: { emergency_pause: true } })];
    assert.equal(applyPriorConfigUpdates(undefined, prior, PROGRAM), undefined);
    assert.equal(applyPriorConfigUpdates(null, prior, PROGRAM), null);
  });
});

describe('removal score headline', () => {
  test('claims that a penalty is worked off only when the score really drops', () => {
    assert.equal(describeScoreChange(8, 5, false).kind, 'lowered');
    assert.match(describeScoreChange(8, 5, false).text, /Works off part/);
    for (const [current, next] of [
      [undefined, 5],
      [null, 5],
      [5, 5],
      [4, 5],
    ] as const) {
      assert.doesNotMatch(describeScoreChange(current, next, false).text, /[Ww]orks off/);
    }
    assert.doesNotMatch(describeScoreChange(undefined, 5, true).text, /[Ww]orks off/);
  });

  test('tells raised, same, cleared, unknown and loading apart', () => {
    assert.equal(describeScoreChange(4, 5, false).kind, 'raised');
    assert.equal(describeScoreChange(0, 5, false).kind, 'raised');
    assert.equal(describeScoreChange(5, 5, false).kind, 'same');
    assert.equal(describeScoreChange(0, 0, false).kind, 'same');
    assert.equal(describeScoreChange(5, 0, false).kind, 'lowered');
    assert.match(describeScoreChange(5, 0, false).text, /^Clears/);
    assert.equal(describeScoreChange(undefined, 0, false).kind, 'unknown');
    assert.match(describeScoreChange(undefined, 5, false).text, /current score is not known/);
    assert.match(describeScoreChange(undefined, 5, true).text, /[Cc]hecking the current score/);
    assert.equal(describeScoreChange(5, null, false).kind, 'unknown');
  });
});
