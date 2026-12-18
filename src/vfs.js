// Виртуальная файловая система: обычный объект в памяти.
// Никаких обращений к настоящему диску или серверу.

export class VfsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'VfsError';
  }
}

const MAX_NAME = 64;
const MAX_FILE = 100_000;

export const dir = (children = {}, extra = {}) => ({ type: 'dir', children, ...extra });

/** Только собственные дети: 'constructor', 'toString' и т.п. не должны «находиться». */
const child = (node, name) => (Object.hasOwn(node.children, name) ? node.children[name] : undefined);
export const file = (content = '') => ({ type: 'file', content });

export class Vfs {
  constructor(root, { home = '/home/operator', cwd = home } = {}) {
    this.root = root;
    this.home = home;
    this.cwd = cwd;
    this.prevCwd = null;
  }

  /** Превращает любой путь в массив сегментов от корня. Выше корня не уходит. */
  segments(path = '') {
    let p = String(path);
    if (p === '~' || p.startsWith('~/')) p = this.home + p.slice(1);
    const base = p.startsWith('/') ? [] : this.cwd.split('/').filter(Boolean);
    const out = [...base];
    for (const part of p.split('/')) {
      if (part === '' || part === '.') continue;
      if (part === '..') {
        out.pop(); // pop() у пустого массива ничего не делает → корень остаётся корнем
      } else {
        out.push(part);
      }
    }
    return out;
  }

  resolve(path) {
    return '/' + this.segments(path).join('/');
  }

  /**
   * Находит узел. Проход ВНУТРЬ закрытой папки запрещён.
   * Возвращает null, если узла нет; бросает VfsError для «не каталог» и «доступ запрещён».
   */
  lookup(segs) {
    let node = this.root;
    for (let i = 0; i < segs.length; i++) {
      if (node.type !== 'dir') throw new VfsError('не каталог');
      if (node.locked) throw new VfsError('доступ запрещён');
      const next = child(node, segs[i]);
      if (!next) return null;
      node = next;
    }
    return node;
  }

  get(path) {
    return this.lookup(this.segments(path));
  }

  exists(path) {
    try {
      return this.get(path) !== null;
    } catch {
      return false;
    }
  }

  cd(path) {
    const target = path === undefined || path === '' ? this.home : path === '-' ? this.prevCwd ?? this.cwd : path;
    const segs = this.segments(target);
    const node = this.lookup(segs);
    if (!node) throw new VfsError('нет такого файла или каталога');
    if (node.type !== 'dir') throw new VfsError('не каталог');
    if (node.locked) throw new VfsError('доступ запрещён');
    this.prevCwd = this.cwd;
    this.cwd = '/' + segs.join('/');
    return this.cwd;
  }

  /** Список содержимого каталога (или сам файл, если путь указывает на файл). */
  list(path = '.', { all = false } = {}) {
    const node = this.get(path);
    if (!node) throw new VfsError('нет такого файла или каталога');
    if (node.type === 'file') return [{ name: this.segments(path).at(-1), type: 'file', node }];
    if (node.locked) throw new VfsError('доступ запрещён');
    return Object.keys(node.children)
      .filter((name) => all || !name.startsWith('.'))
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ name, type: node.children[name].type, node: node.children[name] }));
  }

  read(path) {
    const node = this.get(path);
    if (!node) throw new VfsError('нет такого файла или каталога');
    if (node.type === 'dir') throw new VfsError('это каталог');
    return node.content;
  }

  /** Родительский каталог + имя нового узла. Проверяет имя и существование родителя. */
  parentOf(path) {
    const segs = this.segments(path);
    if (segs.length === 0) throw new VfsError('это корневой каталог');
    const name = segs.at(-1);
    validateName(name);
    const parent = this.lookup(segs.slice(0, -1));
    if (!parent) throw new VfsError('нет такого файла или каталога');
    if (parent.type !== 'dir') throw new VfsError('не каталог');
    if (parent.locked) throw new VfsError('доступ запрещён');
    return { parent, name };
  }

  write(path, content, { append = false } = {}) {
    const text = String(content);
    const { parent, name } = this.parentOf(path);
    const existing = child(parent, name);
    if (existing && existing.type === 'dir') throw new VfsError('это каталог');
    const next = append && existing ? existing.content + text : text;
    if (next.length > MAX_FILE) throw new VfsError('файл слишком большой');
    parent.children[name] = file(next);
  }

  touch(path) {
    const { parent, name } = this.parentOf(path);
    if (!child(parent, name)) parent.children[name] = file('');
  }

  mkdir(path, { parents = false } = {}) {
    if (parents) {
      const segs = this.segments(path);
      let node = this.root;
      for (const seg of segs) {
        validateName(seg);
        if (node.locked) throw new VfsError('доступ запрещён');
        let next = child(node, seg);
        if (!next) {
          next = dir();
          node.children[seg] = next;
        } else if (next.type !== 'dir') {
          throw new VfsError('не каталог');
        }
        node = next;
      }
      return;
    }
    const { parent, name } = this.parentOf(path);
    if (child(parent, name)) throw new VfsError('уже существует');
    parent.children[name] = dir();
  }

  rm(path, { recursive = false } = {}) {
    const segs = this.segments(path);
    if (segs.length === 0) throw new VfsError('корень удалять нельзя');
    const { parent, name } = this.parentOf(path);
    const node = child(parent, name);
    if (!node) throw new VfsError('нет такого файла или каталога');
    if (node.type === 'dir' && !recursive) throw new VfsError('это каталог (используйте rm -r)');
    const abs = '/' + segs.join('/');
    if (this.cwd === abs || this.cwd.startsWith(abs + '/')) {
      throw new VfsError('нельзя удалить текущий каталог');
    }
    delete parent.children[name];
  }

  /** Имена в каталоге — для автодополнения. Ошибки глотаем. */
  names(dirPath) {
    try {
      const node = this.get(dirPath);
      if (!node || node.type !== 'dir' || node.locked) return [];
      return Object.entries(node.children).map(([name, n]) => ({ name, type: n.type }));
    } catch {
      return [];
    }
  }

  toJSON() {
    return { root: this.root, cwd: this.cwd };
  }
}

export function validateName(name) {
  if (name === '' || name === '.' || name === '..' || name === '__proto__') {
    throw new VfsError('недопустимое имя');
  }
  if (name.length > MAX_NAME) throw new VfsError('слишком длинное имя');
  if (/[\u0000-\u001f]/.test(name)) throw new VfsError('недопустимые символы в имени');
}
