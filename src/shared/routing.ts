import { DIRECTORS, type AgentDef } from "./org.js";

export interface RouteResult {
  slug: string;
  directorId: string;
  directorName: string;
  reason: string;
  score: number;
}

const KEYWORDS: Record<string, string[]> = {
  "project-zeus": [
    "zeus",
    "livestream",
    "live stream",
    "stream",
    "youtube",
    "broadcast live",
    "ring light",
    "vod",
    "twitch",
    "host",
    "episode",
    "on camera",
    "show notes",
    "chatgpt",
    "tiktok",
    "youtube script",
    "live show",
  ],
  "gadget-grove": [
    "shopify",
    "gadget",
    "storefront",
    "product listing",
    "sku",
    "inventory",
    "fulfillment",
    "crate",
    "ecommerce",
    "e-commerce",
    "checkout",
    "tech store",
    "gadget grove",
    "meta ai",
    "dropshipping",
    "drop shipping",
    "facebook",
    "instagram",
    "social commerce",
  ],
  "kdp-ebooks": [
    "kdp",
    "ebook",
    "e-book",
    "canva",
    "kindle",
    "manuscript",
    "chapter",
    "paperback",
    "publishing",
    "book cover",
    "lead magnet",
    "amazon kdp",
    "gemini",
    "recipe book",
    "illustrated ebook",
    "canva layout",
  ],
  research: [
    "research",
    "investigate",
    "brief",
    "sources",
    "competitor",
    "observatory",
    "study",
    "literature",
    "fact check",
    "market scan",
    "whitepaper",
    "perplexity",
    "cited",
    "live web",
    "niche research",
  ],
  "play-store": [
    "play store",
    "google play",
    "mobile game",
    "arcade",
    "game design",
    "level design",
    "apk",
    "game studio",
    "pixel game",
    "gameplay",
    "unity",
    "claude",
    "play store prep",
    "game code",
  ],
  marketing: [
    "marketing",
    "campaign",
    "ads",
    "advert",
    "growth",
    "newsletter",
    "social post",
    "billboard",
    "seo",
    "funnel",
    "brand",
    "promo",
    "audience",
    "zeely",
    "paid ad",
    "ad creative",
    "ad creatives",
  ],
};

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9+\s-]/g, " ").replace(/\s+/g, " ").trim();
}

export function routeTask(task: string): RouteResult {
  const hay = normalize(task);
  let best: { slug: string; score: number; hit: string } | null = null;

  for (const director of DIRECTORS) {
    const words = KEYWORDS[director.slug] ?? [];
    let score = 0;
    let hit = "";
    for (const word of words) {
      if (hay.includes(word)) {
        const add = word.length > 6 ? 3 : 2;
        score += add;
        if (!hit) hit = word;
      }
    }
    if (
      hay.includes(director.name.toLowerCase()) ||
      hay.includes((director.aiBrain ?? "").toLowerCase()) ||
      hay.includes((director.villageName ?? "").toLowerCase()) ||
      hay.includes(director.slug.replace("-", " "))
    ) {
      score += 5;
      hit = hit || director.name;
    }
    if (!best || score > best.score) {
      best = { slug: director.slug, score, hit };
    }
  }

  const fallback = DIRECTORS.find((d) => d.slug === "research")!;
  const chosen =
    best && best.score > 0
      ? DIRECTORS.find((d) => d.slug === best!.slug)!
      : fallback;

  return {
    slug: chosen.slug,
    directorId: chosen.id,
    directorName: chosen.name,
    reason:
      best && best.score > 0
        ? `Matched "${best.hit}" to ${chosen.title}.`
        : `No strong project keyword found, so Grok Bot routed this to ${chosen.name} in Research for a first brief.`,
    score: best?.score ?? 0,
  };
}

export function directorForRoute(result: RouteResult): AgentDef {
  return DIRECTORS.find((d) => d.id === result.directorId)!;
}
