const assert = require('node:assert/strict');
const {test} = require('node:test');
const engine = require('../assets/research-lineup-engine.js');
const {checkQuote, onePickComparison, standardReference} = require('../assets/payout-quote-check.js');

const reference = (platform, format, count) => standardReference({platform, format, count, stake: '10'}, engine);

test('PrizePicks reference uses the published 2-pick Flex schedule', () => {
  const result = reference('PrizePicks', 'Flex', 2);
  assert.deepEqual(result.outcomes.map(({gross, net}) => [gross, net]), [[2000, 1000], [500, -500]]);
  assert.ok(Math.abs(result.breakEven - (Math.sqrt(1.25) - 0.5)) < 1e-12);
  assert.equal(reference('PrizePicks', 'Power', 8), null);
});

test('Underdog uses its own Standard and Flex schedules', () => {
  assert.equal(reference('Underdog', 'Power', 8).outcomes[0].gross, 120000);
  assert.deepEqual(reference('Underdog', 'Flex', 4).outcomes.map(({multiplier}) => multiplier), [6, 1.4]);
  assert.equal(reference('Underdog', 'Flex', 2), null);
  assert.ok(Math.abs(reference('Underdog', 'Power', 2).breakEven - Math.sqrt(1 / 3.5)) < 1e-12);
});

test('saved quote comparisons require a single replacement, matching terms and shared quoted outcomes', () => {
  const input = {platform: 'PrizePicks', format: 'Flex', date: '2026-12-14', stake: '10'};
  const before = checkQuote({...input, legs: 'First pick\nSecond pick\nPlayer A 0.5 Shots More', outcomes: '3 1.2 12\n2 0.5 5'});
  const after = checkQuote({...input, legs: 'Player A 0.5 Points More\nsecond pick\nFirst pick', outcomes: '3 1.7 17'});
  assert.deepEqual(onePickComparison(before, after), {
    oldLeg: 'Player A 0.5 Shots More',
    newLeg: 'Player A 0.5 Points More',
    outcomes: [{hits: 3, before: 1.2, after: 1.7}]
  });
  assert.equal(onePickComparison(before, before), null);
  assert.equal(onePickComparison(before, {...after, stake: 2000}), null);
  assert.equal(onePickComparison(before, {...after, date: '2026-12-15'}), null);
  assert.equal(onePickComparison(before, {...after, legs: ['New pick', ...after.legs.slice(1, 2), 'Another pick']}), null);
});
