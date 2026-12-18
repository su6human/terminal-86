import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Shell, lineText } from '../src/commands.js';
import { History } from '../src/history.js';
import { Quest } from '../src/quest.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

function makeShell(storage = memoryStorage()) {
  return new Shell({ storage, history: new History(storage), quest: new Quest(storage) });
}
const run = (sh, cmd) => sh.execute(cmd).lines.map(lineText).join('\n');
const errors = (sh, cmd) => sh.execute(cmd).lines.filter((l) => l.cls === 'err').map(lineText);

test('базовые команды уровня 1', () => {
  const sh = makeShell();
  assert.equal(run(sh, 'pwd'), '/home/operator');
  assert.match(run(sh, 'ls'), /journal\.txt/);
  assert.doesNotMatch(run(sh, 'ls'), /chai_stash/);
  assert.match(run(sh, 'ls -a'), /\.chai_stash/);
  run(sh, 'mkdir work');
  run(sh, 'cd work');
  run(sh, 'touch a.txt');
  run(sh, 'echo "hello   world" > a.txt');
  assert.equal(run(sh, 'cat a.txt'), 'hello   world');
  run(sh, 'echo again >> a.txt');
  assert.equal(run(sh, 'cat a.txt'), 'hello   world\nagain');
  assert.match(run(sh, 'help'), /ls/);
  assert.equal(sh.execute('clear').effect, 'clear');
  assert.match(run(sh, 'history'), /mkdir work/);
});

test('XSS: echo <script> возвращает текст как есть, без перенаправления', () => {
  const sh = makeShell();
  const r = sh.execute('echo <script>alert(1)</script>');
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].text, '<script>alert(1)</script>');
  assert.equal(sh.vfs.exists('alert(1)</script'), false);
});

test('XSS: в исходниках нет способов вставить HTML', () => {
  const dir = new URL('../src/', import.meta.url);
  for (const name of readdirSync(dir)) {
    const code = readFileSync(new URL(name, dir), 'utf8');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      assert.ok(!code.includes(banned), `${name} содержит ${banned}`);
    }
  }
});

test('ловушки путей через команды', () => {
  const sh = makeShell();
  run(sh, 'cd ../../../../..');
  assert.equal(run(sh, 'pwd'), '/');
  assert.deepEqual(errors(sh, 'cd /home/operator/readme.txt'), ['cd: /home/operator/readme.txt: не каталог']);
  assert.deepEqual(errors(sh, 'cat nope.txt'), ['cat: nope.txt: нет такого файла или каталога']);
  assert.deepEqual(errors(sh, 'cat /etc'), ['cat: /etc: это каталог']);
  assert.equal(run(sh, 'pwd'), '/');
});

test('ошибки парсинга и неизвестные команды не роняют терминал', () => {
  const sh = makeShell();
  assert.match(run(sh, 'echo "oops'), /незакрытая кавычка/);
  assert.match(run(sh, 'lss'), /команда не найдена[\s\S]*ls/);
  assert.match(run(sh, 'toString'), /команда не найдена/);
  assert.match(run(sh, 'constructor'), /команда не найдена/);
  assert.deepEqual(sh.execute('   ').lines, []);
});

test('rm -rf / — пасхалка, корень на месте', () => {
  const sh = makeShell();
  assert.match(run(sh, 'rm -rf /'), /ну уж нет/);
  assert.ok(sh.vfs.exists('/home/operator/journal.txt'));
});

test('ФС сохраняется между «перезагрузками»', () => {
  const storage = memoryStorage();
  const a = makeShell(storage);
  run(a, 'mkdir /tmp/keep');
  run(a, 'cd /tmp/keep');
  const b = makeShell(storage);
  assert.equal(b.history.entries.at(-1), 'cd /tmp/keep');
  assert.equal(run(b, 'pwd'), '/tmp/keep');
});

test('квест проходится от начала до конца', () => {
  const sh = makeShell();
  assert.match(run(sh, 'cd /observatory/archive'), /доступ запрещён/);
  run(sh, 'cat journal.txt');
  assert.match(run(sh, 'cat .chai_stash'), /42/);
  run(sh, 'cd /observatory/logs');
  assert.match(run(sh, 'cat 1986-12-17.log'), /№07/);
  assert.match(run(sh, 'unlock 1111'), /неверный код/);
  assert.match(run(sh, 'unlock 4207'), /OK/);
  run(sh, 'cd ../archive');
  assert.match(run(sh, 'cat director.txt'), /ALATOO/);
  assert.match(run(sh, 'decode ../radio/signal.dat WRONG'), /ключ неверный/);
  assert.match(run(sh, 'decode ../radio/signal.dat ALATOO'), /ГОВОРИТ АСАН/);
  assert.match(run(sh, 'transmit'), /КВЕСТ ПРОЙДЕН/);
  assert.ok(sh.quest.progress().every((s) => s.done));
  run(sh, 'reset');
  assert.equal(sh.quest.state.done, false);
  assert.match(run(sh, 'cd /observatory/archive'), /доступ запрещён/);
});

test('автодополнение команд и путей', () => {
  const sh = makeShell();
  assert.deepEqual(sh.complete('hi').options.map((o) => o.value), ['hint', 'history']);
  assert.deepEqual(sh.complete('cat jo').options.map((o) => o.value), ['journal.txt']);
  assert.deepEqual(sh.complete('cd /obs').options, [{ value: '/observatory', suffix: '/' }]);
  assert.deepEqual(sh.complete('cat .ch').options.map((o) => o.value), ['.chai_stash']);
});

test('свои команды уровня 2 работают', () => {
  const sh = makeShell();
  for (const c of ['fortune', 'chai', 'hack', 'yaksay салам', 'scan', 'quest', 'hint', 'theme amber', 'date', 'tree /observatory']) {
    const r = sh.execute(c);
    assert.ok(r.lines.length > 0, c);
    assert.ok(!r.lines.some((l) => l.cls === 'err'), `${c}: ${r.lines.map(lineText).join(' / ')}`);
  }
  run(sh, 'echo "Свой совет" > /etc/fortunes');
  assert.equal(run(sh, 'fortune'), 'Свой совет');
});
