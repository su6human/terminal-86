import { test } from 'node:test';
import assert from 'node:assert/strict';
import { History } from '../src/history.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

test('пустые команды и пробелы не попадают в историю', () => {
  const h = new History(memoryStorage());
  h.push('');
  h.push('    ');
  assert.deepEqual(h.entries, []);
});

test('подряд идущие дубли схлопываются, непоследовательные — остаются', () => {
  const h = new History(memoryStorage());
  ['ls', 'ls', ' ls ', 'pwd', 'ls'].forEach((c) => h.push(c));
  assert.deepEqual(h.entries, ['ls', 'pwd', 'ls']);
});

test('стрелки: вверх по истории, вниз возвращает черновик', () => {
  const h = new History(memoryStorage());
  ['a', 'b', 'c'].forEach((c) => h.push(c));
  assert.equal(h.prev('черновик'), 'c');
  assert.equal(h.prev(), 'b');
  assert.equal(h.prev(), 'a');
  assert.equal(h.prev(), 'a'); // упёрлись в начало
  assert.equal(h.next(), 'b');
  assert.equal(h.next(), 'c');
  assert.equal(h.next(), 'черновик');
});

test('история переживает «перезагрузку» (новый объект с тем же storage)', () => {
  const storage = memoryStorage();
  const h1 = new History(storage);
  h1.push('cd /tmp');
  h1.push('ls');
  const h2 = new History(storage);
  assert.deepEqual(h2.entries, ['cd /tmp', 'ls']);
  assert.equal(h2.prev(), 'ls');
});

test('битый storage и отсутствие storage не ломают историю', () => {
  const broken = { getItem: () => '{не json', setItem: () => { throw new Error('quota'); } };
  const h = new History(broken);
  assert.deepEqual(h.entries, []);
  assert.equal(h.push('ls'), true);
  const none = new History(null);
  none.push('pwd');
  assert.deepEqual(none.entries, ['pwd']);
});

test('лимит длины истории', () => {
  const h = new History(memoryStorage(), { limit: 3 });
  ['1', '2', '3', '4', '5'].forEach((c) => h.push(c));
  assert.deepEqual(h.entries, ['3', '4', '5']);
});
