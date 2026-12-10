"use client";
// components/ai/Markdown.jsx — the small Markdown the AI assistant writes:
// headings, paragraphs, bullet / numbered lists, tables, code, **bold**,
// *italic*, `code` and links. Built as React elements (never raw HTML), and a
// link opens only inside the app ("/…") or on https.
import Link from "next/link";
import { Fragment } from "react";

function inline(text, keyBase) {
  const out = [];
  const rx = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let i = 0;
  for (const m of String(text).matchAll(rx)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) out.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={k} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("[")) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      const href = lm?.[2] || "";
      if (href.startsWith("/") && !href.startsWith("//")) {
        out.push(<Link key={k} href={href} className="font-medium text-primary underline underline-offset-2">{lm[1]}</Link>);
      } else if (/^https:\/\//i.test(href)) {
        out.push(<a key={k} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{lm[1]}</a>);
      } else out.push(lm?.[1] || tok);
    } else out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// Urdu letters (Arabic-script block): the answer is set right-to-left in the Urdu font.
export const hasUrdu = (text) => /[؀-ۿ]/.test(String(text || ""));

const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const isSep = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const numeric = (s) => /^[-(]?[\d,]+(\.\d+)?\)?%?$/.test(String(s).replace(/\s/g, ""));

export default function Markdown({ text }) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.trim().startsWith("```")) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) buf.push(lines[i++]);
      i++;
      blocks.push(<pre key={`b${i}`} className="overflow-x-auto rounded-md bg-muted p-2 text-xs">{buf.join("\n")}</pre>);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push(<p key={`b${i}`} dir="auto" className="mt-1 font-semibold text-foreground">{inline(h[2], `h${i}`)}</p>);
      i++;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      blocks.push(
        <div key={`b${i}`} className="max-w-full overflow-x-auto rounded-md border border-border">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-primary text-primary-foreground">
                {head.map((c, j) => (
                  <th key={j} dir="auto" className="whitespace-nowrap px-2 py-1.5 text-start font-semibold">{inline(c, `th${i}${j}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-t border-border even:bg-muted/40">
                  {head.map((_, j) => (
                    <td key={j} dir="auto" className={`px-2 py-1 ${numeric(r[j] ?? "") ? "whitespace-nowrap text-end tabular-nums" : "text-start"}`}>{inline(r[j] ?? "", `td${i}${ri}${j}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
        i++;
      }
      const Tag = ordered ? "ol" : "ul";
      blocks.push(
        <Tag key={`b${i}`} className={`${ordered ? "list-decimal" : "list-disc"} space-y-0.5 ps-5`}>
          {items.map((it, j) => (
            <li key={j} dir="auto">{inline(it, `li${i}${j}`)}</li>
          ))}
        </Tag>,
      );
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s+/.test(lines[i]) && !lines[i].trim().startsWith("```") && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) && !(lines[i].includes("|") && i + 1 < lines.length && isSep(lines[i + 1]))) {
      buf.push(lines[i++]);
    }
    blocks.push(
      <p key={`b${i}`} dir="auto" className="leading-relaxed">
        {buf.map((b, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {inline(b, `p${i}${j}`)}
          </Fragment>
        ))}
      </p>,
    );
  }
  // An Urdu answer reads right-to-left in the Urdu font; English lines inside keep their own direction (dir="auto").
  const urdu = hasUrdu(text);
  return (
    <div dir={urdu ? "rtl" : undefined} lang={urdu ? "ur" : undefined} className={`space-y-2 break-words text-sm ${urdu ? "urdu-text text-start" : ""}`}>
      {blocks}
    </div>
  );
}
