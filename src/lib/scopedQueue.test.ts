import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { enqueue, onePerTransaction, scopeKey } from './scopedQueue.ts';
import type { Queued } from './scopedQueue.ts';

type Item = Queued & { transactionIndex: number };

const RPC = 'https://rpc.example';
const squadA = scopeKey(RPC, 'program', 'squadA');
const squadB = scopeKey(RPC, 'program', 'squadB');
const item = (scope: string, transactionIndex: number) => ({ scope, transactionIndex });
const add = (queue: Item[], ...incoming: Omit<Item, 'id'>[]) =>
  enqueue(queue, incoming, onePerTransaction(3));

describe('scopeKey', () => {
  test('differs by network, program and squad', () => {
    const keys = [
      squadA,
      squadB,
      scopeKey('https://other.example', 'program', 'squadA'),
      scopeKey(RPC, 'other program', 'squadA'),
    ];
    assert.equal(new Set(keys).size, keys.length);
  });
});

describe('enqueue', () => {
  test('keeps the same transaction number of two squads apart', () => {
    const queue = add([], item(squadA, 7), item(squadB, 7));
    assert.deepEqual(
      queue.map((i) => [i.scope, i.transactionIndex]),
      [
        [squadA, 7],
        [squadB, 7],
      ]
    );
    assert.notEqual(queue[0].id, queue[1].id);
  });

  test('skips a transaction that the squad already queued', () => {
    const queue = add([], item(squadA, 7));
    assert.equal(add(queue, item(squadA, 7)).length, 1);
    assert.equal(add([], item(squadA, 8), item(squadA, 8)).length, 1);
  });

  test('counts the limit for each squad, across several adds', () => {
    let queue: Item[] = [];
    for (let index = 1; index <= 5; index++) queue = add(queue, item(squadA, index));
    assert.deepEqual(
      queue.map((i) => i.transactionIndex),
      [1, 2, 3]
    );
    assert.equal(add(queue, item(squadB, 1)).length, 4);
  });

  test('leaves the queue it was given alone', () => {
    const queue = add([], item(squadA, 1));
    add(queue, item(squadA, 2));
    assert.equal(queue.length, 1);
  });
});
