import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findWinner, majorityThreshold, runoffCandidates, tallyRound } from '../lib/voting';

const voterIds = ['p1', 'p2', 'p3', 'p4', 'p5'];
const options = ['a', 'b', 'c'];
const vote = (choice: string | null, i: number) => ({ personaId: voterIds[i], choice, reason: 'Reason' });
const round = (choices: (string | null)[], candidateIds = options, number = 1) =>
  tallyRound(number, candidateIds, voterIds, choices.map(vote));

test('counts a 3-2 majority of a full five-member council', () => {
  const closed = round(['a', 'a', 'a', 'b', 'b']);
  assert.equal(majorityThreshold(voterIds.length), 3);
  assert.deepEqual(closed.totals, { a: 3, b: 2, c: 0 });
  assert.equal(findWinner(closed, 3), 'a');
  assert.deepEqual(runoffCandidates(closed, 3), []);
});

test('a 2-2-1 first round narrows to the two leaders', () => {
  const closed = round(['a', 'a', 'b', 'b', 'c']);
  assert.equal(findWinner(closed, 3), null);
  assert.deepEqual(runoffCandidates(closed, 3), ['a', 'b']);
});

test('keeps everyone tied at the second-place cutoff only if the ballot narrows', () => {
  const closed = round(['a', 'a', 'b', 'c', null], [...options, 'd']);
  assert.deepEqual(runoffCandidates(closed, 3), ['a', 'b', 'c']);
  assert.deepEqual(runoffCandidates(round(['a', 'a', 'b', 'c', null]), 3), []);
});

test('abstentions do not lower the threshold and an inconclusive runoff is final', () => {
  const closed = round(['a', 'a', null, null, null]);
  assert.equal(findWinner(closed, 3), null);
  assert.deepEqual(runoffCandidates(closed, 3), []);
  const runoff = round(['a', 'a', 'b', 'b', null], ['a', 'b'], 2);
  assert.equal(findWinner(runoff, 3), null);
  assert.deepEqual(runoffCandidates(runoff, 3), []);
});

test('rejects unknown candidate IDs, missing votes, and duplicate or ineligible voters', () => {
  assert.throws(() => round(['a', 'a', 'b', 'b', 'not-a-candidate']), /not for a candidate/);
  assert.throws(() => round(['a', 'b', null]), /one vote per council member/);
  assert.throws(() => tallyRound(1, options, voterIds, ['a', 'a', 'a', 'a', 'a'].map((id) => vote(id, 0))), /Duplicate/);
  assert.throws(() => tallyRound(1, options, voterIds, [vote('a', 0), vote('a', 1), vote('b', 2), vote(null, 3),
    { personaId: 'arbiter', choice: 'a', reason: 'Not eligible' }]), /ineligible/);
});
