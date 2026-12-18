import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vfs, VfsError, dir, file } from '../src/vfs.js';

function makeFs() {
  return new Vfs(
    dir({
      home: dir({ operator: dir({ 'notes.txt': file('привет'), '.secret': file('тсс') }) }),
      vault: dir({ 'gold.txt': file('$$$') }, { locked: true }),
      etc: dir({ motd: file('hi') }),
    }),
  );
}

test('cd ../../.. не уходит выше корня', () => {
  const fs = makeFs();
  fs.cd('/home');
  fs.cd('../../..');
  assert.equal(fs.cwd, '/');
  fs.cd('../../../../etc');
  assert.equal(fs.cwd, '/etc');
  assert.equal(fs.resolve('/../../..'), '/');
});

test('cd в файл — ошибка «не каталог», cwd не меняется', () => {
  const fs = makeFs();
  assert.throws(() => fs.cd('notes.txt'), /не каталог/);
  assert.equal(fs.cwd, '/home/operator');
});

test('cd несуществующего и путь сквозь файл', () => {
  const fs = makeFs();
  assert.throws(() => fs.cd('nope'), /нет такого/);
  assert.throws(() => fs.read('notes.txt/x'), /не каталог/);
});

test('cat несуществующего файла и cat каталога', () => {
  const fs = makeFs();
  assert.throws(() => fs.read('missing.txt'), VfsError);
  assert.throws(() => fs.read('/etc'), /это каталог/);
});

test('~, -, . и пустой cd', () => {
  const fs = makeFs();
  fs.cd('/etc');
  fs.cd('-');
  assert.equal(fs.cwd, '/home/operator');
  fs.cd('/');
  fs.cd();
  assert.equal(fs.cwd, '/home/operator');
  assert.equal(fs.resolve('~/./a/../b'), '/home/operator/b');
});

test('ls скрывает файлы с точкой без -a', () => {
  const fs = makeFs();
  assert.deepEqual(fs.list().map((e) => e.name), ['notes.txt']);
  assert.deepEqual(fs.list('.', { all: true }).map((e) => e.name), ['.secret', 'notes.txt']);
});

test('закрытая папка: видна в ls, но внутрь нельзя', () => {
  const fs = makeFs();
  assert.ok(fs.list('/').some((e) => e.name === 'vault'));
  assert.throws(() => fs.cd('/vault'), /доступ запрещён/);
  assert.throws(() => fs.read('/vault/gold.txt'), /доступ запрещён/);
  assert.throws(() => fs.list('/vault'), /доступ запрещён/);
});

test('mkdir, touch, write, append', () => {
  const fs = makeFs();
  fs.mkdir('projects');
  assert.throws(() => fs.mkdir('projects'), /уже существует/);
  assert.throws(() => fs.mkdir('a/b/c'), /нет такого/);
  fs.mkdir('a/b/c', { parents: true });
  assert.equal(fs.get('a/b/c').type, 'dir');
  fs.touch('projects/x.txt');
  assert.equal(fs.read('projects/x.txt'), '');
  fs.write('projects/x.txt', 'one\n');
  fs.write('projects/x.txt', 'two\n', { append: true });
  assert.equal(fs.read('projects/x.txt'), 'one\ntwo\n');
  assert.throws(() => fs.write('projects', 'x'), /это каталог/);
});

test('недопустимые имена', () => {
  const fs = makeFs();
  assert.throws(() => fs.mkdir('..'), VfsError);
  assert.throws(() => fs.touch('/'), VfsError);
});

test('rm: файл, каталог без -r, текущий каталог', () => {
  const fs = makeFs();
  fs.rm('notes.txt');
  assert.equal(fs.exists('notes.txt'), false);
  assert.throws(() => fs.rm('/etc'), /rm -r/);
  fs.rm('/etc', { recursive: true });
  assert.equal(fs.exists('/etc'), false);
  assert.throws(() => fs.rm('/home', { recursive: true }), /текущий/);
  assert.throws(() => fs.rm('/'), VfsError);
});

test('имя __proto__ не ломает объект детей', () => {
  const fs = makeFs();
  assert.equal(fs.get('__proto__'), null);
  assert.throws(() => fs.cd('constructor'), /нет такого/);
});

test('имена как у свойств Object (constructor, toString) работают как обычные', () => {
  const fs = makeFs();
  fs.touch('constructor');
  assert.equal(fs.read('constructor'), '');
  fs.mkdir('toString');
  assert.equal(fs.get('toString').type, 'dir');
  assert.throws(() => fs.touch('__proto__'), /недопустимое имя/);
});
