import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { cautiousTone, isSelfHandover, matchesCurrentState } from './currentState.ts';

describe('matchesCurrentState', () => {
  test('says what a later run does, while the proposal can still be executed', () => {
    for (const status of [undefined, 'Draft', 'Active', 'Approved']) {
      assert.equal(
        matchesCurrentState('unpause the bridge', status),
        'Matches the current state. If it is executed later, it will unpause the bridge, whatever the state is then'
      );
    }
    assert.match(
      matchesCurrentState('set this address', 'Approved', 'whoever the beneficiary is then') ?? '',
      /it will set this address, whoever the beneficiary is then$/
    );
  });

  test('says nothing once the proposal is closed, so the plain effect is shown', () => {
    for (const status of ['Executed', 'Executing', 'Rejected', 'Cancelled']) {
      assert.equal(matchesCurrentState('unpause the bridge', status), null);
    }
  });
});

describe('cautiousTone', () => {
  test('keeps the tone of the effect once the current state is known', () => {
    assert.equal(cautiousTone('green', { paused: true }, false), 'green');
    assert.equal(cautiousTone('purple', {}, false), 'purple');
  });

  test('is never reassuring while loading, or when the state is missing or unreadable', () => {
    assert.equal(cautiousTone('green', undefined, true), 'amber');
    assert.equal(cautiousTone('green', undefined, false), 'amber');
    assert.equal(cautiousTone('gray', null, false), 'amber');
    assert.equal(cautiousTone('red', undefined, false), 'red');
  });
});

describe('isSelfHandover', () => {
  test('only when the signer hands the role to itself', () => {
    assert.equal(isSelfHandover('A', 'A'), true);
    assert.equal(isSelfHandover('A', 'B'), false);
    assert.equal(isSelfHandover(undefined, undefined), false);
  });
});
