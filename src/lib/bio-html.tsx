import type { ReactNode } from "react";

interface BioHtmlProps {
  html: string;
  compact?: boolean;
  onArtist?: (artistId: string) => void;
  onAlbum?: (albumId: string) => void;
}

interface HtmlNode {
  tag: string;
  href?: string;
  children: Array<string | HtmlNode>;
}

const SKIP_BODY_TAGS = new Set(["script", "style", "iframe", "object", "svg"]);
const VOID_TAGS = new Set(["br", "hr", "img", "input", "meta", "link"]);
const BLOCK_TAGS = new Set(["p", "div", "blockquote", "li"]);
const TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9]*)(?:\s+([^>]*?))?\s*\/?>/g;
const HREF_RE = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? full;
  });
}

function parseBioTree(raw: string): Array<string | HtmlNode> {
  const root: HtmlNode = { tag: "root", children: [] };
  const stack: HtmlNode[] = [root];
  let skipDepth = 0;
  let lastIndex = 0;

  TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_RE.exec(raw)) !== null) {
    if (match.index > lastIndex && skipDepth === 0) {
      const text = decodeHtmlEntities(raw.slice(lastIndex, match.index));
      if (text) stack[stack.length - 1].children.push(text);
    }
    lastIndex = TAG_RE.lastIndex;

    const full = match[0];
    const tag = match[1].toLowerCase();
    const attrs = match[2] || "";
    const isClosing = full.startsWith("</");
    const isSelfClosing = full.endsWith("/>") || VOID_TAGS.has(tag);

    if (SKIP_BODY_TAGS.has(tag)) {
      if (!isSelfClosing) {
        if (isClosing) skipDepth = Math.max(0, skipDepth - 1);
        else skipDepth += 1;
      }
      continue;
    }
    if (skipDepth > 0) continue;

    if (isClosing) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const hrefMatch = tag === "a" ? HREF_RE.exec(attrs) : null;
    const rawHref = hrefMatch ? decodeHtmlEntities(hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "").trim() : undefined;
    const node: HtmlNode = { tag, href: rawHref, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!isSelfClosing) stack.push(node);
  }

  if (lastIndex < raw.length && skipDepth === 0) {
    const tail = decodeHtmlEntities(raw.slice(lastIndex));
    if (tail) stack[stack.length - 1].children.push(tail);
  }
  return root.children;
}

function parseSpotifyHref(href: string): { kind: "artist" | "album"; id: string } | null {
  const uri = /^spotify:(artist|album):([A-Za-z0-9]+)$/i.exec(href);
  if (uri) return { kind: uri[1].toLowerCase() as "artist" | "album", id: uri[2] };
  const web = /^https?:\/\/open\.spotify\.com\/(artist|album)\/([A-Za-z0-9]+)/i.exec(href);
  if (web) return { kind: web[1].toLowerCase() as "artist" | "album", id: web[2] };
  return null;
}

function isSafeExternalUrl(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

// ponytail: pure-React whitelist parser for Spotify bio HTML (b/strong/i/em/u/br/p/a); swap to DOMPurify only if arbitrary HTML/tables are ever needed.
export function BioHtml({ html, compact = false, onArtist, onAlbum }: BioHtmlProps) {
  const renderNodes = (items: Array<string | HtmlNode>, prefix: string): ReactNode[] =>
    items.map((item, idx) => {
      const key = `${prefix}-${idx}`;
      if (typeof item === "string") return item;

      const children = renderNodes(item.children, key);
      switch (item.tag) {
        case "b":
        case "strong":
          return <strong key={key} className="bio-strong">{children}</strong>;
        case "i":
        case "em":
          return <em key={key} className="bio-em">{children}</em>;
        case "u":
          return <u key={key} className="bio-u">{children}</u>;
        case "br":
          return compact ? " " : <br key={key} />;
        case "a": {
          const href = item.href || "";
          const spotifyTarget = parseSpotifyHref(href);
          if (spotifyTarget?.kind === "artist" && onArtist) {
            return (
              <span
                key={key}
                role="link"
                tabIndex={0}
                className="bio-link"
                onClick={(e) => {
                  e.stopPropagation();
                  onArtist(spotifyTarget.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onArtist(spotifyTarget.id);
                  }
                }}
              >
                {children}
              </span>
            );
          }
          if (spotifyTarget?.kind === "album" && onAlbum) {
            return (
              <span
                key={key}
                role="link"
                tabIndex={0}
                className="bio-link"
                onClick={(e) => {
                  e.stopPropagation();
                  onAlbum(spotifyTarget.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onAlbum(spotifyTarget.id);
                  }
                }}
              >
                {children}
              </span>
            );
          }
          if (isSafeExternalUrl(href)) {
            return (
              <a
                key={key}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="bio-link"
                onClick={(e) => e.stopPropagation()}
              >
                {children}
              </a>
            );
          }
          return <span key={key} className="bio-link-static">{children}</span>;
        }
        default:
          if (BLOCK_TAGS.has(item.tag)) {
            return compact ? (
              <span key={key}>{children} </span>
            ) : (
              <p key={key} className="bio-paragraph">{children}</p>
            );
          }
          return <span key={key}>{children}</span>;
      }
    });

  return <>{renderNodes(parseBioTree(html), "bio")}</>;
}
