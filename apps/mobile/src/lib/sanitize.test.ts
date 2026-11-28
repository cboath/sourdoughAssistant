import { cleanName, cleanNotes } from './sanitize';

describe('sanitize', () => {
  it('cleans names', () => {
    expect(cleanName('  Bread‮  flour\u0000 ', 60)).toBe('Bread flour');
    expect(cleanName('x'.repeat(300), 200)).toHaveLength(200);
  });
  it('keeps line breaks in notes but drops other control characters', () => {
    expect(cleanNotes('a\nb\u0000c‮d', 100)).toBe('a\nbcd');
    expect(cleanNotes('x'.repeat(50), 10)).toHaveLength(10);
  });

  it('removes the invisible and bidi characters import could smuggle in (SEC-M45-05)', () => {
    const hidden = '\u061c\u180e\u2060\u2061\u2062\u2063\u2064\ufeff\u2066\u2069';
    const gone = /[\u061c\u180e\u2060-\u2064\ufeff\u2066\u2069]/;
    expect(cleanName(`Co${hidden}untry`, 80)).not.toMatch(gone);
    expect(cleanName(`Co${hidden}untry`, 80)).toMatch(/^Co ?untry$/);
    expect(cleanNotes(`No${hidden}te`, 100)).not.toMatch(gone);
  });

  it('keeps emoji ZWJ sequences and Persian ZWNJ words whole (QA06-01)', () => {
    expect(cleanName('Baker 👩\u200d🍳 loaf', 80)).toBe('Baker 👩\u200d🍳 loaf');
    expect(cleanName('نان می\u200cخواهم', 80)).toBe('نان می\u200cخواهم');
    expect(cleanNotes('نان می\u200cخواهم\n👩\u200d🍳', 80)).toBe('نان می\u200cخواهم\n👩\u200d🍳');
  });

  it('removes what an allowlist excludes (SEC-RN09-08)', () => {
    const tag = String.fromCodePoint(0xe0067, 0xe0062, 0xe007f);
    const gone = `a${tag}\u00adb\ufff9\ufffa\ufffbc\ue000d\u{f0000}e\u200bf\u2060g\ufeffh`;
    expect(cleanName(gone, 80)).toBe('abcdefgh');
    expect(cleanNotes(gone, 80)).toBe('abcdefgh');
    // Lone surrogates, high and low.
    expect(cleanName('a\ud800b\udc00c', 80)).toBe('abc');
    expect(cleanNotes('a\ud800b\udc00c', 80)).toBe('abc');
  });

  it('turns bidi controls, controls and separators into one space, and keeps combining marks', () => {
    expect(cleanName('a\u202eb\u2066c\u0007d\u2028e', 80)).toBe('a b c d e');
    expect(cleanName('Crème brûlée ❤\ufe0f Köln', 80)).toBe('Crème brûlée ❤\ufe0f Köln');
  });
});
