const SURROGATE_START = 0xd800;
const SURROGATE_END = 0xdfff;
const PRIVATE_START = 0xe000;
const ASCII = /^[\u0000-\u007f]*$/;

// UTF-16 puts a surrogate (a code point above U+FFFF) before U+E000 to U+FFFF, so a differing unit is shifted back into code point order before it is compared.
function rankUnit(unit: number): number {
  if (unit >= PRIVATE_START) {
    return unit - (SURROGATE_END - SURROGATE_START + 1);
  }
  return unit >= SURROGATE_START ? unit + (0xffff - SURROGATE_END) : unit;
}

export function compareText(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  const length = Math.min(a.length, b.length);
  for (let at = 0; at < length; at++) {
    const left = a.charCodeAt(at);
    const right = b.charCodeAt(at);
    if (left !== right) {
      return rankUnit(left) < rankUnit(right) ? -1 : 1;
    }
  }
  return a.length < b.length ? -1 : 1;
}

// Unicode's simple lowercase mapping, the one pg_c_utf8 applies: one code point at a time, so İ is i and Σ is σ wherever it stands.
export function foldCase(text: string): string {
  if (ASCII.test(text)) {
    return text.toLowerCase();
  }
  let folded = "";
  for (const char of text) {
    folded += char === "İ" ? "i" : char.toLowerCase();
  }
  return folded;
}
