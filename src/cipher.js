// Шифр Виженера для кириллицы и латиницы. Ключ — латинские буквы.
// Не криптография, а игровая механика квеста.

const RANGES = [
  [0x0410, 32], // А–Я
  [0x0430, 32], // а–я
  [0x41, 26], // A–Z
  [0x61, 26], // a–z
];

function shiftChar(ch, shift) {
  const code = ch.codePointAt(0);
  for (const [start, size] of RANGES) {
    if (code >= start && code < start + size) {
      const idx = (((code - start + shift) % size) + size) % size;
      return String.fromCodePoint(start + idx);
    }
  }
  return null; // не буква — не шифруем
}

function keyShifts(key) {
  const shifts = [...String(key).toUpperCase()]
    .map((c) => c.charCodeAt(0) - 65)
    .filter((n) => n >= 0 && n < 26);
  return shifts.length ? shifts : [0];
}

function apply(text, key, dirSign) {
  const shifts = keyShifts(key);
  let k = 0;
  let out = '';
  for (const ch of text) {
    const shifted = shiftChar(ch, dirSign * shifts[k % shifts.length]);
    if (shifted === null) {
      out += ch;
    } else {
      out += shifted;
      k++;
    }
  }
  return out;
}

export const encrypt = (text, key) => apply(text, key, +1);
export const decrypt = (text, key) => apply(text, key, -1);
