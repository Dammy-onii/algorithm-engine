import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { ServiceError } from "@/lib/assessment/server/service";

const MAX_PAGE_BYTES = 1_500_000;
const MAX_SCRIPT_BYTES = 4_000_000;
const MAX_SCRIPTS = 3;
const MAX_TEXT_CHARS = 40_000;
const MAX_EXTRA_PAGES = 3;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
const USEFUL_LINK = /about|company|careers|jobs|team|mission|product|platform|solutions|customers|values|culture/i;

export interface WebsitePage {
  url: string;
  title: string;
  text: string;
}

/** Normalise what the user typed ("acme.com", "https://acme.com/about") into a URL. */
export function parseWebsiteUrl(raw: string): URL {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new ServiceError("invalid", "That doesn't look like a website address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ServiceError("invalid", "Use an http or https website address.");
  }
  if (!url.hostname.includes(".")) throw new ServiceError("invalid", "That doesn't look like a website address.");
  return url;
}

function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 6) {
    const a = address.toLowerCase();
    if (a.startsWith("::ffff:")) return isPrivateAddress(a.slice(7));
    return a === "::1" || a === "::" || a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80");
  }
  const [a, b] = address.split(".").map(Number);
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** Refuse internal addresses so the server can't be pointed at its own network. */
async function assertPublicHost(url: URL) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new ServiceError("invalid", "That website address isn't reachable from the internet.");
  }
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new ServiceError("invalid", `Couldn't find a website at ${url.hostname}.`);
  if (addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new ServiceError("invalid", "That website address isn't reachable from the internet.");
  }
}

async function fetchHtml(start: URL): Promise<{ url: URL; html: string }> {
  const { url, body } = await fetchText(start, "text/html,*/*;q=0.5", /html|text\/plain/i, MAX_PAGE_BYTES);
  return { url, html: body };
}

async function fetchText(start: URL, accept: string, type: RegExp, maxBytes: number): Promise<{ url: URL; body: string }> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(url);
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { "user-agent": "Mozilla/5.0 (compatible; CTRL-interview-setup/1.0)", accept },
    });
    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      url = new URL(response.headers.get("location")!, url);
      if (url.protocol !== "http:" && url.protocol !== "https:") break;
      continue;
    }
    if (!response.ok) throw new ServiceError("invalid", `The website answered with an error (${response.status}).`);
    if (!type.test(response.headers.get("content-type") ?? "")) throw new ServiceError("invalid", "That address isn't a web page.");
    const reader = response.body?.getReader();
    if (!reader) return { url, body: "" };
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
    await reader.cancel().catch(() => {});
    return { url, body: new TextDecoder().decode(Buffer.concat(chunks)) };
  }
  throw new ServiceError("invalid", "The website redirected too many times.");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

function decode(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(\w+|#39);/g, (m, name) => ENTITIES[name] ?? m);
}

function meta(html: string, name: string): string {
  const tag = html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, "i"))?.[0];
  return decode(tag?.match(/content=["']([^"']*)["']/i)?.[1] ?? "").trim();
}

/** Visible text of a page, with headings and list items kept on their own lines. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim();
  const description = meta(html, "description") || meta(html, "og:description");
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/header|\/footer)[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ");
  const text = decode(body)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 1)
    .join("\n");
  return { title, text: description ? `${description}\n\n${text}` : text };
}

/**
 * Sites built as single-page apps (React, Vue, Vite…) ship an empty page and put their
 * copy in a JavaScript bundle. Pull the human-readable sentences out of the site's own
 * scripts so those sites can still be read without running them.
 */
export function copyFromScript(source: string): string[] {
  const found = new Set<string>();
  for (const match of source.matchAll(/"((?:[^"\\\n]|\\.){0,500})"|'((?:[^'\\\n]|\\.){0,500})'|`((?:[^`\\$]|\\.){0,500})`/g)) {
    const text = (match[1] ?? match[2] ?? match[3]).replace(/\\n/g, " ").replace(/\s+/g, " ").trim();
    if (text.length < 8 || !/\s/.test(text) || !/^[A-Z0-9"'“(•$€£]/.test(text)) continue;
    const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
    if (letters / text.length < 0.7) continue;
    // Code, URLs, CSS classes and library error messages rather than the site's copy.
    if (/[{};=<>`\\]|\(\)|https?:|\.(js|css)\b|\b(function|return|null|undefined|React|component|render|hydrat)/i.test(text)) continue;
    found.add(text);
  }
  return [...found];
}

async function readScripts(html: string, base: URL): Promise<string> {
  const sources = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)]
    .map((match) => {
      try {
        return new URL(match[1], base);
      } catch {
        return null;
      }
    })
    .filter((url): url is URL => !!url && url.hostname.replace(/^www\./, "") === base.hostname.replace(/^www\./, ""))
    .slice(0, MAX_SCRIPTS);
  const scripts = await Promise.allSettled(
    sources.map((src) => fetchText(src, "application/javascript,*/*;q=0.5", /javascript|ecmascript|text\/plain/i, MAX_SCRIPT_BYTES)),
  );
  const lines = scripts.flatMap((result) => (result.status === "fulfilled" ? copyFromScript(result.value.body) : []));
  return [...new Set(lines)].join("\n");
}

function usefulLinks(html: string, base: URL): URL[] {
  const seen = new Set<string>([base.href.replace(/#.*$/, "")]);
  const links: URL[] = [];
  for (const match of html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)) {
    let link: URL;
    try {
      link = new URL(match[1], base);
    } catch {
      continue;
    }
    if (link.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
    if (!USEFUL_LINK.test(link.pathname) || /\.(pdf|png|jpe?g|zip)$/i.test(link.pathname)) continue;
    const key = link.href.replace(/[?#].*$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    links.push(link);
  }
  return links.slice(0, MAX_EXTRA_PAGES);
}

/**
 * Read a company's site: the page the user gave plus up to three about/careers/product
 * pages linked from it. Extra pages that fail are skipped.
 */
export async function readCompanyWebsite(raw: string): Promise<WebsitePage[]> {
  const { url, html } = await fetchHtml(parseWebsiteUrl(raw)).catch((error) => {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError("invalid", "Couldn't open that website. Check the address, or upload a PDF instead.");
  });
  const home = htmlToText(html);
  if (home.text.length < 200) {
    const copy = await readScripts(html, url).catch(() => "");
    if (copy) home.text = `${home.text}\n\n${copy}`.trim();
  }
  const pages: WebsitePage[] = [{ url: url.href, ...home }];
  const extras = await Promise.allSettled(
    usefulLinks(html, url).map(async (link) => {
      const page = await fetchHtml(link);
      return { url: page.url.href, ...htmlToText(page.html) };
    }),
  );
  for (const result of extras) if (result.status === "fulfilled" && result.value.text) pages.push(result.value);

  let budget = MAX_TEXT_CHARS;
  const trimmed = pages.map((page) => {
    const text = page.text.slice(0, Math.max(0, budget));
    budget -= text.length;
    return { ...page, text };
  });
  if (trimmed.every((page) => page.text.length < 200)) {
    throw new ServiceError(
      "invalid",
      "That website has almost no readable text (it may need JavaScript to load). Try uploading a PDF about the company instead.",
    );
  }
  return trimmed.filter((page) => page.text);
}
