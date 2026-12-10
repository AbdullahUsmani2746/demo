// lib/ai/grounding.js — is every figure in an answer backed by this turn's tool
// results (or the question)? Pure functions; lib/ai/chat.js decides what to do
// with an unverified answer (retry, next model, deliver with a warning).
//
// Figures read: 1,234.56 · 12,34,567 (lakh grouping) · -500 · (1,250) · 45% ·
// 12.5 lakh / 1.2 crore / 3.4 million / 25k — also in Urdu script (Urdu /
// Arabic digits ۱۲۳ / ١٢٣, ٬ ٫ separators, لاکھ / کروڑ / ہزار / ارب), turned
// into the same form first so no figure escapes the check. Not figures: dates, years,
// list numbering, small counts (0–10), and numbers inside codes / words.
// A figure is backed when it equals a tool number (within the display
// rounding and the tolerance), or is a simple derivation of two tool numbers
// (sum, difference, ratio as %, share as %).

const SCALE = {
  k: 1e3, thousand: 1e3, hazar: 1e3, hazaar: 1e3,
  lakh: 1e5, lac: 1e5, lakhs: 1e5, lacs: 1e5, l: 1e5,
  crore: 1e7, crores: 1e7, cr: 1e7, karor: 1e7, karod: 1e7,
  m: 1e6, mn: 1e6, million: 1e6, millions: 1e6,
  b: 1e9, bn: 1e9, billion: 1e9, billions: 1e9,
  arab: 1e9,
};

// Dates and times first, so their digits are not read as figures.
const DATE_RX = [
  /\b\d{4}-\d{1,2}-\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?\b/g,
  /\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi,
  /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:,?\s+\d{4})?\b/gi,
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b/gi,
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-\s]\d{2,4}\b/gi,
  /\b(?:q[1-4]|fy)\s*-?\s*\d{2,4}\b/gi,
];

const NUM_RX = /(\(?)(-|−)?(?:rs\.?|pkr|usd|\$)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(\)?)(\s*%)?(?:\s*(k|thousand|hazaa?r|lakhs?|lacs?|crores?|cr|karor|karod|mn|millions?|m|bn|billions?|b|arab)\b)?/gi;

// Urdu-script figures → the plain form NUM_RX reads (an Urdu answer is checked like any other).
const URDU_SCALE = [
  [/لاکھ|لاكھ/g, " lakh"],
  [/کروڑ|كروڑ/g, " crore"],
  [/ہزار|هزار/g, " hazar"],
  [/ارب/g, " arab"],
];
export function westernDigits(text) {
  let t = String(text || "")
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٬/g, ",")
    .replace(/٫/g, ".")
    .replace(/٪/g, "%");
  for (const [rx, word] of URDU_SCALE) t = t.replace(rx, word);
  return t;
}

/** Every figure in a text: [{ raw, value, decimals, scale, percent }]. */
export function extractFigures(text) {
  let t = westernDigits(text);
  // Markdown links / URLs carry ids, not figures.
  t = t.replace(/\]\([^)]*\)/g, "]").replace(/https?:\/\/\S+/g, " ").replace(/\/[a-z][\w/-]*\?[^\s)]*/gi, " ");
  for (const rx of DATE_RX) t = t.replace(rx, " ");
  // List numbering at the start of a line ("1." / "2)").
  t = t.replace(/^(\s*)\d{1,3}[.)]\s/gm, "$1 ");
  const out = [];
  for (const m of t.matchAll(NUM_RX)) {
    const [raw, open, minus, digits, close, pct, unit] = m;
    // The match may start with the spaces between a currency word and the digits.
    const idx = (m.index ?? 0) + (raw.length - raw.trimStart().length);
    // Part of a word or code (INV-1234, A12, 3rd)?
    const before = t[idx - 1] || " ";
    const after = t[(m.index ?? 0) + raw.length] || " ";
    if (/[A-Za-z0-9_#/.]/.test(before) && !open) continue;
    if (/[A-Za-z_]/.test(after) && !unit) continue;
    const plain = digits.replace(/,/g, "");
    let value = Number(plain);
    if (!Number.isFinite(value)) continue;
    const decimals = plain.includes(".") ? plain.split(".")[1].length : 0;
    const scale = unit ? SCALE[unit.toLowerCase()] || 1 : 1;
    const percent = Boolean(pct);
    const negative = Boolean(minus) || (open === "(" && close === ")");
    // Years and small counts are not checked.
    if (!percent && scale === 1 && decimals === 0 && !digits.includes(",")) {
      if (value <= 10) continue;
      if (value >= 1900 && value <= 2100) continue;
    }
    value *= scale;
    if (negative) value = -value;
    out.push({ raw: raw.trim(), value, decimals, scale, percent });
  }
  return out;
}

/** Every number found in tool results / the question (deep; numeric strings too). */
export function collectNumbers(values, into = new Set()) {
  const visit = (v, depth) => {
    if (depth > 12 || v == null) return;
    if (typeof v === "number") {
      if (Number.isFinite(v)) into.add(v);
    } else if (typeof v === "string") {
      for (const f of extractFigures(v)) into.add(f.value);
      // Plain numeric strings ("1234.5000") too, including small ones.
      const s = v.trim().replace(/,/g, "");
      if (/^-?\d+(\.\d+)?$/.test(s)) into.add(Number(s));
    } else if (Array.isArray(v)) {
      for (const x of v) visit(x, depth + 1);
    } else if (typeof v === "object") {
      for (const x of Object.values(v)) visit(x, depth + 1);
    }
  };
  for (const v of values) visit(v, 0);
  return into;
}

function close(a, b, slack, tol) {
  return Math.abs(a - b) <= Math.max(slack, Math.abs(b) * tol, 1e-9);
}

/**
 * @param {string} answer
 * @param {object} opts { toolData: any[] (parsed tool results), question, tolerance, hadTools }
 * @returns {{ verified: boolean, figures: number, unverified: string[] }}
 */
export function verifyAnswer(answer, { toolData = [], question = "", tolerance = 0.005, hadTools = false } = {}) {
  const figures = extractFigures(answer);
  if (!figures.length) return { verified: true, figures: 0, unverified: [] };

  const questionNums = collectNumbers([question]);
  const known = [...collectNumbers(toolData)];
  const knownAbs = known.map(Math.abs);
  // Pairs for derived figures — bounded so a long report cannot make this slow.
  const pairBase = knownAbs.filter((x) => x !== 0).slice(0, 400);

  const unverified = [];
  for (const f of figures) {
    const v = Math.abs(f.value);
    // The display rounding: "12.5 lakh" stands for anything that rounds to it.
    const slack = (0.5 * Math.pow(10, -f.decimals)) * (f.scale || 1);
    if ([...questionNums].some((q) => close(v, Math.abs(q), slack, tolerance))) continue;
    if (!hadTools) {
      unverified.push(f.raw);
      continue;
    }
    if (knownAbs.some((k) => close(v, k, slack, tolerance))) continue;
    let derived = false;
    if (pairBase.length > 1) {
      outer: for (let i = 0; i < pairBase.length; i++) {
        for (let j = 0; j < pairBase.length; j++) {
          if (i === j) continue;
          const a = pairBase[i];
          const b = pairBase[j];
          const candidates = f.percent ? [(a / b) * 100, ((a - b) / b) * 100] : [a + b, a - b];
          if (candidates.some((c) => close(v, Math.abs(c), slack, tolerance))) {
            derived = true;
            break outer;
          }
        }
      }
    }
    if (!derived) unverified.push(f.raw);
  }
  return { verified: unverified.length === 0, figures: figures.length, unverified: [...new Set(unverified)] };
}
