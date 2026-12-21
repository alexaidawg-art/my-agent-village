import { DIRECTORS, GROK_BOT } from "./org.js";

export interface TaskBriefItem {
  text: string;
  slug: string;
  directorName: string;
  status: string;
}

const DEFAULT_NEXT: Record<string, string> = {
  "grok-bot": "Ask Alex which house should start the next village task.",
  "project-zeus": "Draft the next Project Zeus livestream or TikTok script.",
  "gadget-grove": "Draft the next Gadget Grove Shopify listing or social commerce angle.",
  "kdp-ebooks": "Outline the next illustrated ebook or recipe chapter.",
  research: "Write the next cited research brief.",
  "play-store": "Prepare the next Play Store game design or listing note.",
  marketing: "Draft the next paid ad creative or campaign angle.",
};

function isOpen(status: string): boolean {
  return status === "queued" || status === "assigned" || status === "working";
}

function isDone(status: string): boolean {
  return status === "done" || status === "review";
}

export function wantsToStartNext(message: string): boolean {
  return /^(go|start|do it|yes|kick it off|start the next task|start next)\b/i.test(message.trim());
}

export function tasksForAgent(slug: string, tasks: TaskBriefItem[]): TaskBriefItem[] {
  if (slug === "grok-bot") return tasks;
  return tasks.filter((task) => task.slug === slug);
}

export function recommendedNextTask(slug: string, tasks: TaskBriefItem[]): string {
  const mine = tasksForAgent(slug, tasks);
  const open = mine.find((task) => isOpen(task.status));
  if (open) return open.text;
  return DEFAULT_NEXT[slug] ?? DEFAULT_NEXT["grok-bot"];
}

export function nextTaskBrief(slug: string, name: string, tasks: TaskBriefItem[]): string {
  const mine = tasksForAgent(slug, tasks);
  const open = mine.filter((task) => isOpen(task.status)).slice(0, 5);
  const done = mine.filter((task) => isDone(task.status)).slice(0, 5);
  const next = recommendedNextTask(slug, tasks);
  const openLine = open.length ? open.map((task) => `${task.directorName}: ${task.text} (${task.status})`).join(" | ") : "none";
  const doneLine = done.length ? done.map((task) => `${task.directorName}: ${task.text}`).join(" | ") : "none";
  return [
    `${name} task board.`,
    `Open tasks: ${openLine}.`,
    `Recently completed: ${doneLine}.`,
    `Next recommended step: ${next}`,
    "When Alex speaks, say what you understood and which task you are ready to start next.",
  ].join(" ");
}

export function localAwareReply(message: string, slug: string, name: string, tasks: TaskBriefItem[], personality: string): string {
  const next = recommendedNextTask(slug, tasks);
  if (slug === GROK_BOT.slug) {
    return `${name} understood: "${message}". I am ready to start next: ${next}. Say go and I will assign it.`;
  }
  const director = DIRECTORS.find((d) => d.slug === slug);
  return `${name} understood: "${message}". ${personality} I am ready to start next: ${next}${
    director?.villageName ? ` from ${director.villageName}` : ""
  }.`;
}
