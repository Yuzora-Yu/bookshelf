// Derive the short, vertical extract from the same edition as the reading link.
// Never add manuscript text beyond this excerpt to the home page data.
const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
const chars = (text) => Array.from(segmenter.segment(text), (part) => part.segment);

export function featuredOpening({ title, body }) {
  const first = body.split("\n").map(line => line.replace(/^>\s?/, "").replaceAll("**", "").trim())
    .find(line => line && line !== "＊" && line !== "了");
  if (!first) return { opening: "", credit: "" };
  const sentence = first.match(/^.*?[。！？][」』）】]*/u)?.[0] ?? first;
  const letters = chars(sentence);
  const limit = 16;
  if (letters.length > limit * 2) letters.splice(2 * limit - 1, Infinity, "…");
  // Prefer a clause boundary near the middle. Keep punctuation with its text.
  if (letters.length > 14) {
    let split = Math.floor(letters.length / 2), best = -Infinity;
    for (let i = Math.max(5, letters.length - limit); i <= Math.min(limit, letters.length - 5); i++) {
      const before = letters[i - 1], after = letters[i];
      if (/[「『（【]/u.test(before) || /[、。！？」』）】]/u.test(after)) continue;
      const weight = /[、，,]/u.test(before) ? 7 : /[にはをがとへで]/u.test(before) ? 4 : 0;
      const score = weight - Math.abs(letters.length / 2 - i);
      if (score > best) { best = score; split = i; }
    }
    letters.splice(split, 0, "\n");
  }
  return {
    opening: letters.join(""),
    credit: chars(title).length <= 12 ? title + " より" : "冒頭より",
  };
}
