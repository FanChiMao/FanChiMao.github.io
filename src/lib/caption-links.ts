/**
 * Links in post captions, written the Markdown way: "[草莓保母的個人頁面](https://…)". Only http(s)
 * links; anything else stays plain text.
 */
const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

export type CaptionPart = string | { text: string; href: string };

/** A caption paragraph split into plain text and links, in order. */
export function captionParts(text: string): CaptionPart[] {
  const out: CaptionPart[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ text: m[1], href: m[2] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** The caption as plain text: link text only (excerpts, labels). */
export const captionText = (text: string) => text.replace(LINK, '$1');

/** The caption for places without links (Instagram): "text：url". */
export const captionWithUrls = (text: string) => text.replace(LINK, '$1：$2');
