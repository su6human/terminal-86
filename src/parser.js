// Разбор строки ввода. Ничего не выполняет — только превращает текст в токены.
//
// parse('echo "hello world" > out.txt')
//   → { cmd: 'echo', args: ['hello world'], redirect: { mode: '>', path: 'out.txt' } }

export class ParseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ParseError';
  }
}

const WHITESPACE = /\s/;

/**
 * Посимвольный автомат: normal / single ('...') / double ("...").
 * Возвращает токены { type: 'word', value } и { type: 'op', value: '>' | '>>' }.
 */
export function tokenize(line) {
  const tokens = [];
  let current = '';
  let started = false; // нужно, чтобы "" давало пустой аргумент, а не ничего
  let state = 'normal';

  const finishWord = () => {
    if (started) tokens.push({ type: 'word', value: current });
    current = '';
    started = false;
  };

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (state === 'single') {
      if (ch === "'") state = 'normal';
      else current += ch;
      continue;
    }

    if (state === 'double') {
      if (ch === '"') {
        state = 'normal';
      } else if (ch === '\\' && (line[i + 1] === '"' || line[i + 1] === '\\')) {
        current += line[i + 1];
        i++;
      } else {
        current += ch;
      }
      continue;
    }

    // state === 'normal'
    if (WHITESPACE.test(ch)) {
      finishWord();
    } else if (ch === "'") {
      state = 'single';
      started = true;
    } else if (ch === '"') {
      state = 'double';
      started = true;
    } else if (ch === '\\') {
      if (i + 1 < line.length) {
        current += line[i + 1];
        i++;
      } else {
        current += '\\';
      }
      started = true;
    } else if (ch === '>' && !started) {
      // Оператор только в начале слова: «echo hi > f», «echo hi >f».
      // Внутри слова (<script>, a>b) это обычный символ — иначе
      // echo <script>alert(1)</script> превратился бы в перенаправление.
      if (line[i + 1] === '>') {
        tokens.push({ type: 'op', value: '>>' });
        i++;
      } else {
        tokens.push({ type: 'op', value: '>' });
      }
    } else {
      current += ch;
      started = true;
    }
  }

  if (state === 'single') throw new ParseError("незакрытая кавычка '");
  if (state === 'double') throw new ParseError('незакрытая кавычка "');
  finishWord();
  return tokens;
}

/**
 * Возвращает null для пустого ввода, иначе { cmd, args, redirect }.
 * Бросает ParseError при синтаксической ошибке.
 */
export function parse(line) {
  if (typeof line !== 'string') return null;
  const tokens = tokenize(line);
  if (tokens.length === 0) return null;

  if (tokens[0].type === 'op') {
    throw new ParseError(`синтаксическая ошибка рядом с «${tokens[0].value}»`);
  }

  const args = [];
  let redirect = null;

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'word') {
      args.push(t.value);
      continue;
    }
    const target = tokens[i + 1];
    if (!target || target.type !== 'word' || target.value === '') {
      throw new ParseError(`после «${t.value}» нужно имя файла`);
    }
    if (redirect) throw new ParseError('можно только одно перенаправление');
    redirect = { mode: t.value, path: target.value };
    i++;
  }

  return { cmd: tokens[0].value, args, redirect };
}
