import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitMath } from '../lib/math';

test('recognizes inline and display formulas with both delimiter styles', () => {
  assert.deepEqual(splitMath(String.raw`Use $x^2$ or \(y^2\), then $$\frac{a}{b}$$ and \[z=0\].`), [
    { text: 'Use ' }, { text: 'x^2', display: false }, { text: ' or ' }, { text: 'y^2', display: false },
    { text: ', then ' }, { text: String.raw`\frac{a}{b}`, display: true }, { text: ' and ' }, { text: 'z=0', display: true }, { text: '.' },
  ]);
});

test('preserves currency, escaped markers, code and unfinished formulas as text', () => {
  for (const text of ['From $10 to $20', String.raw`\$x\$`, '`$x^2$`', '```\n$x^2$\n```', 'unfinished $x']) {
    assert.deepEqual(splitMath(text), [{ text }]);
  }
});
