import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, ParseError } from '../src/parser.js';

test('пустой ввод и только пробелы → null', () => {
  assert.equal(parse(''), null);
  assert.equal(parse('     '), null);
  assert.equal(parse('\t  \t'), null);
});

test('лишние пробелы между и вокруг аргументов игнорируются', () => {
  assert.deepEqual(parse('   ls    -a     /home   '), {
    cmd: 'ls',
    args: ['-a', '/home'],
    redirect: null,
  });
});

test('двойные кавычки сохраняют пробелы (echo "hello world" — один аргумент)', () => {
  assert.deepEqual(parse('echo "hello world"').args, ['hello world']);
  assert.deepEqual(parse('echo "a    b"').args, ['a    b']);
});

test('одинарные кавычки — всё буквально, даже \\ и "', () => {
  assert.deepEqual(parse(`echo 'a "b" \\c'`).args, ['a "b" \\c']);
});

test('экранирование кавычки внутри двойных кавычек', () => {
  assert.deepEqual(parse('echo "say \\"hi\\""').args, ['say "hi"']);
});

test('обратный слэш экранирует пробел вне кавычек', () => {
  assert.deepEqual(parse('cat my\\ file.txt').args, ['my file.txt']);
});

test('соседние куски склеиваются в одно слово', () => {
  assert.deepEqual(parse(`echo "a"b'c'`).args, ['abc']);
});

test('пустые кавычки дают пустой аргумент', () => {
  assert.deepEqual(parse('echo "" x').args, ['', 'x']);
});

test('незакрытая кавычка — понятная ошибка, а не падение', () => {
  assert.throws(() => parse('echo "hello'), ParseError);
  assert.throws(() => parse("echo 'hello"), /незакрытая кавычка/);
});

test('перенаправление > и >>', () => {
  assert.deepEqual(parse('echo hi > out.txt'), {
    cmd: 'echo',
    args: ['hi'],
    redirect: { mode: '>', path: 'out.txt' },
  });
  assert.deepEqual(parse('echo hi >>log').redirect, { mode: '>>', path: 'log' });
});

test('> внутри слова — не оператор (a>b остаётся текстом)', () => {
  const r = parse('echo a>b');
  assert.deepEqual(r.args, ['a>b']);
  assert.equal(r.redirect, null);
});

test('> внутри кавычек — обычный текст', () => {
  const r = parse('echo "a > b"');
  assert.deepEqual(r.args, ['a > b']);
  assert.equal(r.redirect, null);
});

test('> без имени файла и > в начале строки — ошибки', () => {
  assert.throws(() => parse('echo hi >'), ParseError);
  assert.throws(() => parse('> file'), ParseError);
});

test('HTML в аргументах не трогается парсером (экранирует вывод, а не ввод)', () => {
  assert.deepEqual(parse('echo <script>alert(1)</script>').args, ['<script>alert(1)</script>']);
});
