import type { ReactNode } from "react";
import "./markdown.css";

/** Optional [[Wikilink]] handling; without it links render as plain text. */
export interface LinkHandler {
  open: (title: string) => void;
  exists: (title: string) => boolean;
}

/** Inline: **bold**, `code` and [[Wikilink]] / [[Wikilink|Alias]]. */
function inline(text: string, links?: LinkHandler): ReactNode[] {
  text = text.replace(/\[([^\]]+)\]\(([^():#]+\.md)(?:#[^)]*)?\)/gi, (_, label, path) => "[[" + path + "|" + label + "]]");
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\])/g).map((part, i) => {
    const wiki = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(part);
    if (wiki) {
      const target = wiki[1]!.trim();
      const label = wiki[2]?.trim() || target;
      if (!links) return label;
      const handler = links;
      return (
        <a
          key={i}
          href="#"
          className={`wikilink${handler.exists(target) ? "" : " wikilink--missing"}`}
          onClick={(e) => {
            e.preventDefault();
            handler.open(target);
          }}
        >
          {label}
        </a>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    return part;
  });
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/** Tiny markdown renderer: headings, bold, lists, tables, paragraphs, wikilinks. YAML frontmatter is skipped. */
export function Markdown({ source, onLink }: { source: string; onLink?: LinkHandler }) {
  const il = (text: string) => inline(text, onLink);
  const lines = source.replace(/\r/g, "").replace(/^---\n[\s\S]*?\n---\n?/, "").split("\n");
  const out: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = out.length;

    if (!line.trim()) {
      i++;
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const content = il(heading[2]);
      out.push(level === 1 ? <h1 key={key}>{content}</h1> : level === 2 ? <h2 key={key}>{content}</h2> : <h3 key={key}>{content}</h3>);
      i++;
      continue;
    }

    if (line.trim().startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        if (!/^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i])) rows.push(cells(lines[i]));
        i++;
      }
      const [head, ...body] = rows;
      out.push(
        <table key={key}>
          <thead>
            <tr>{head.map((c, j) => <th key={j}>{il(c)}</th>)}</tr>
          </thead>
          <tbody>
            {body.map((r, k) => (
              <tr key={k}>{r.map((c, j) => <td key={j}>{il(c)}</td>)}</tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }

    const bullet = /^\s*[-*]\s+/;
    const numbered = /^\s*\d+\.\s+/;
    if (bullet.test(line) || numbered.test(line)) {
      const ordered = numbered.test(line);
      const re = ordered ? numbered : bullet;
      const items: ReactNode[] = [];
      while (i < lines.length && re.test(lines[i])) {
        items.push(<li key={items.length}>{il(lines[i].replace(re, ""))}</li>);
        i++;
      }
      out.push(ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>);
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\s*\||\s*[-*]\s|\s*\d+\.\s)/.test(lines[i])) {
      para.push(lines[i].trim());
      i++;
    }
    out.push(<p key={key}>{il(para.join(" "))}</p>);
  }

  return <div className="md">{out}</div>;
}
