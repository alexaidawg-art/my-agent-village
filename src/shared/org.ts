export type Role = "cho" | "cos" | "director" | "worker" | "candidate";

export type BuildingId =
  | "town-hall"
  | "project-zeus"
  | "gadget-grove"
  | "kdp-ebooks"
  | "research"
  | "play-store"
  | "marketing";

export interface AgentDef {
  id: string;
  slug: string;
  name: string;
  villageName?: string;
  aiBrain?: string;
  shortLabel: string;
  title: string;
  role: Role;
  buildingId: BuildingId | null;
  directorId: string | null;
  personality: string;
  palette: {
    skin: string;
    hair: string;
    shirt: string;
    pants: string;
    accent: string;
    shoes: string;
  };
  accessory: "none" | "headset" | "glasses" | "cap" | "scarf" | "bow" | "vest" | "tie";
}

export const ALEX: AgentDef = {
  id: "alex",
  slug: "alex",
  name: "Alex",
  shortLabel: "Alex",
  title: "Chief Human Officer",
  role: "cho",
  buildingId: null,
  directorId: null,
  personality: "The human at the top of the village. Sets direction, reviews finished work, and stays in charge.",
  palette: {
    skin: "#f1c7a1",
    hair: "#2b2118",
    shirt: "#2f5d8c",
    pants: "#2a3344",
    accent: "#e0b15a",
    shoes: "#1c1a18",
  },
  accessory: "none",
};

export const GROK_BOT: AgentDef = {
  id: "grok-bot",
  slug: "grok-bot",
  name: "Grok Bot",
  aiBrain: "Grok Bot",
  shortLabel: "Grok Bot",
  title: "Chief of Staff",
  role: "cos",
  buildingId: "town-hall",
  directorId: null,
  personality: "Calm, precise, and always one step ahead. Follows Alex, routes work, and never lets a task vanish.",
  palette: {
    skin: "#d9a57a",
    hair: "#1a1a1e",
    shirt: "#2c3340",
    pants: "#1e2430",
    accent: "#c9a227",
    shoes: "#111111",
  },
  accessory: "tie",
};

export const DIRECTORS: AgentDef[] = [
  {
    id: "lumen",
    slug: "project-zeus",
    name: "ChatGPT",
    villageName: "Lumen Vale",
    aiBrain: "ChatGPT",
    shortLabel: "ChatGPT",
    title: "ChatGPT · Director, Project Zeus",
    role: "director",
    buildingId: "project-zeus",
    directorId: "lumen",
    personality:
      "AI livestream host. Writes TikTok and YouTube scripts and runs live show ops for Project Zeus.",
    palette: {
      skin: "#f0c2a0",
      hair: "#f2d36b",
      shirt: "#6b3fa0",
      pants: "#2a2140",
      accent: "#ff6ad5",
      shoes: "#22182e",
    },
    accessory: "headset",
  },
  {
    id: "bolt",
    slug: "gadget-grove",
    name: "Meta AI",
    villageName: "Bolt Harlow",
    aiBrain: "Meta AI",
    shortLabel: "Meta AI",
    title: "Meta AI · Director, Gadget Grove",
    role: "director",
    buildingId: "gadget-grove",
    directorId: "bolt",
    personality:
      "Runs the Shopify dropshipping store, social commerce, and Facebook/Instagram product angles.",
    palette: {
      skin: "#c98a5a",
      hair: "#3a2416",
      shirt: "#1f7a4d",
      pants: "#243028",
      accent: "#39d98a",
      shoes: "#1a1a1a",
    },
    accessory: "cap",
  },
  {
    id: "quill",
    slug: "kdp-ebooks",
    name: "Gemini + Canva",
    villageName: "Quill Meridian",
    aiBrain: "Gemini + Canva",
    shortLabel: "Gemini",
    title: "Gemini + Canva · Director, KDP / Canva Ebooks",
    role: "director",
    buildingId: "kdp-ebooks",
    directorId: "quill",
    personality:
      "Makes illustrated ebooks and recipe books: Gemini writes concepts, Canva handles layouts and covers.",
    palette: {
      skin: "#e8b892",
      hair: "#6b3a2a",
      shirt: "#8c3a3a",
      pants: "#3a2a28",
      accent: "#e8d5a3",
      shoes: "#2a1c18",
    },
    accessory: "glasses",
  },
  {
    id: "nova",
    slug: "research",
    name: "Perplexity",
    villageName: "Nova Ellison",
    aiBrain: "Perplexity",
    shortLabel: "Perplexity",
    title: "Perplexity · Director, Research",
    role: "director",
    buildingId: "research",
    directorId: "nova",
    personality: "Cited live web, niche, and market research from the observatory.",
    palette: {
      skin: "#d7a882",
      hair: "#d8dde8",
      shirt: "#2a4a78",
      pants: "#1c2838",
      accent: "#7ec8e3",
      shoes: "#141820",
    },
    accessory: "glasses",
  },
  {
    id: "pixel",
    slug: "play-store",
    name: "Claude",
    villageName: "Pixel Rowan",
    aiBrain: "Claude",
    shortLabel: "Claude",
    title: "Claude · Director, Play Store Games",
    role: "director",
    buildingId: "play-store",
    directorId: "pixel",
    personality: "Mobile game design, code, and Play Store prep for the arcade studio.",
    palette: {
      skin: "#f2c7a4",
      hair: "#3d6ad6",
      shirt: "#e07a2f",
      pants: "#2c2438",
      accent: "#ffe066",
      shoes: "#1c1820",
    },
    accessory: "headset",
  },
  {
    id: "echo",
    slug: "marketing",
    name: "Zeely",
    villageName: "Echo Brandt",
    aiBrain: "Zeely",
    shortLabel: "Zeely",
    title: "Zeely · Director, Marketing",
    role: "director",
    buildingId: "marketing",
    directorId: "echo",
    personality: "Paid ad creatives, campaigns, and growth. Alex already has Zeely.",
    palette: {
      skin: "#c6865a",
      hair: "#1f1a18",
      shirt: "#b33a4a",
      pants: "#2a2228",
      accent: "#f0c14a",
      shoes: "#161214",
    },
    accessory: "scarf",
  },
];

export const STARTER_WORKERS: AgentDef[] = DIRECTORS.map((d, i) => {
  const names = ["Spark", "Rivet", "Ink", "Lens", "Coin", "Signal"];
  const hairs = ["#4a3020", "#2a2a2a", "#5a3a28", "#c8c0b0", "#2a4a8a", "#3a2018"];
  return {
    id: `worker-${d.slug}`,
    slug: d.slug,
    name: names[i],
    shortLabel: names[i],
    title: `Worker, ${d.title.replace(/^.*?Director, /, "")}`,
    role: "worker" as const,
    buildingId: d.buildingId,
    directorId: d.id,
    personality: `Yellow-vest intern for ${d.name}. Takes notes, runs errands, and reports back to the director.`,
    palette: {
      skin: i % 2 === 0 ? "#e0b089" : "#c9926a",
      hair: hairs[i],
      shirt: "#d8d2c4",
      pants: "#3a3a40",
      accent: "#f5d000",
      shoes: "#222",
    },
    accessory: "vest" as const,
  };
});

export const ALL_SEEDED_AGENTS: AgentDef[] = [ALEX, GROK_BOT, ...DIRECTORS, ...STARTER_WORKERS];

export function directorBySlug(slug: string): AgentDef | undefined {
  return DIRECTORS.find((d) => d.slug === slug);
}

export function directorById(id: string): AgentDef | undefined {
  return DIRECTORS.find((d) => d.id === id);
}

export function directorDisplayName(director: AgentDef): string {
  return director.aiBrain ? `${director.aiBrain} (${director.villageName ?? director.name})` : director.name;
}
