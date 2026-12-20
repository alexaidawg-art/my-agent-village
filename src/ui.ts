import { DIRECTORS, GROK_BOT, ALEX, STARTER_WORKERS, type AgentDef } from "./shared/org";
import type { BuildingId } from "./shared/map";
import type { ViewId } from "./game/Game";
import { portraitDataUrl } from "./game/sprites";
import type { ApprovalRecord, TaskRecord, VillageState } from "./api";

const TABS: { id: ViewId; label: string }[] = [
  { id: "town", label: "Town" },
  { id: "town-hall", label: "Town Hall" },
  { id: "project-zeus", label: "Zeus · ChatGPT" },
  { id: "gadget-grove", label: "Grove · Meta AI" },
  { id: "kdp-ebooks", label: "KDP · Gemini" },
  { id: "research", label: "Research · Perplexity" },
  { id: "play-store", label: "Games · Claude" },
  { id: "marketing", label: "Marketing · Zeely" },
];

export interface UiApi {
  setView: (view: ViewId) => void;
  toggleMask: () => void;
  callMeeting: () => void;
  endMeeting: () => void;
  delegate: (text: string) => Promise<void>;
  sendChat: (agentId: string, message: string) => Promise<string>;
  summon: () => void;
  hire: (directorId: string, name: string) => Promise<void>;
  resolveApproval: (id: string, approve: boolean) => Promise<void>;
  requestHelp: (directorId: string) => Promise<void>;
}

export class Hud {
  root: HTMLElement;
  overlay: HTMLElement;
  hint: HTMLElement;
  view: ViewId = "town";
  mask = false;
  meeting = false;
  state: VillageState | null = null;
  api: UiApi;
  chatAgent: AgentDef | null = null;
  blockedOpen = false;
  pendingDeliverable: TaskRecord | null = null;

  constructor(api: UiApi) {
    this.api = api;
    this.root = document.getElementById("hud")!;
    this.overlay = document.getElementById("overlay")!;
    this.hint = document.getElementById("hint")!;
    this.render();
  }

  setHint(text: string): void {
    this.hint.textContent = text;
  }

  setView(view: ViewId): void {
    this.view = view;
    this.render();
  }

  setState(state: VillageState): void {
    this.state = state;
    const pill = this.root.querySelector(".llm-pill");
    if (pill) {
      pill.textContent = state.llm.badge || (state.llm.enabled ? "OpenRouter Live" : "Local mode · $0");
      pill.classList.toggle("live", state.llm.provider === "openrouter" && !state.llm.fallback);
    }
  }

  render(): void {
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="brand">MY AGENT VILLAGE</div>
        <span class="llm-pill">Local mode · $0</span>
      </div>
      <div class="hud-tabs">
        ${TABS.map((t) => `<button class="tab ${this.view === t.id ? "active" : ""}" data-view="${t.id}">${t.label}</button>`).join("")}
      </div>
      <div class="hud-actions">
        <button data-act="todo">To-do</button>
        <button data-act="meeting">${this.meeting ? "End meeting" : "Call meeting"}</button>
        <button data-act="hire">Hire / Org</button>
        <button data-act="mask">${this.mask ? "Mask on" : "Mask"}</button>
        <button data-act="approvals">Approvals</button>
        <button data-act="summon">Summon Grok Bot</button>
      </div>
    `;
    this.root.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((btn) => {
      btn.onclick = () => this.api.setView(btn.dataset.view as ViewId);
    });
    this.root.querySelector<HTMLButtonElement>("[data-act=todo]")!.onclick = () => this.openTodo();
    this.root.querySelector<HTMLButtonElement>("[data-act=meeting]")!.onclick = () => {
      if (this.meeting) {
        this.meeting = false;
        this.api.endMeeting();
      } else {
        this.meeting = true;
        this.api.callMeeting();
      }
      this.render();
    };
    this.root.querySelector<HTMLButtonElement>("[data-act=hire]")!.onclick = () => this.openOrg();
    this.root.querySelector<HTMLButtonElement>("[data-act=mask]")!.onclick = () => {
      this.mask = !this.mask;
      this.api.toggleMask();
      this.render();
    };
    this.root.querySelector<HTMLButtonElement>("[data-act=approvals]")!.onclick = () => this.openApprovals();
    this.root.querySelector<HTMLButtonElement>("[data-act=summon]")!.onclick = () => this.api.summon();
  }

  closePanels(): void {
    this.overlay.innerHTML = "";
    this.chatAgent = null;
    this.blockedOpen = false;
    if (this.pendingDeliverable) {
      const task = this.pendingDeliverable;
      this.pendingDeliverable = null;
      this.showDeliverable(task);
    }
  }

  openTodo(): void {
    const tasks = this.state?.tasks ?? [];
    this.overlay.innerHTML = `
      <div class="panel">
        <h2>Village To-do</h2>
        <p>Type a plain-English task. Grok Bot routes it to the matching director.</p>
        <textarea id="task-input" rows="3" placeholder="Example: Draft a Shopify listing for a pocket translator"></textarea>
        <div class="row">
          <button class="primary" id="task-send">Delegate</button>
          <button id="panel-close">Close</button>
        </div>
        <div class="task-list">
          ${tasks
            .map(
              (t) =>
                `<div class="card"><strong>${escapeHtml(t.directorName)}</strong> · ${escapeHtml(t.status)}<br>${escapeHtml(t.text)}</div>`,
            )
            .join("")}
        </div>
      </div>
    `;
    this.overlay.querySelector("#panel-close")!.addEventListener("click", () => this.closePanels());
    this.overlay.querySelector("#task-send")!.addEventListener("click", async () => {
      const input = this.overlay.querySelector<HTMLTextAreaElement>("#task-input")!;
      const text = input.value.trim();
      if (!text) return;
      await this.api.delegate(text);
      if (!this.blockedOpen) this.closePanels();
    });
  }

  openOrg(): void {
    const hired = this.state?.hired ?? [];
    this.overlay.innerHTML = `
      <div class="panel">
        <h2>Hire / Org Chart</h2>
        <div class="org-list">
          <div class="card"><strong>${ALEX.name}</strong> · ${ALEX.title}</div>
          <div class="card"><strong>${GROK_BOT.name}</strong> · ${GROK_BOT.title}</div>
          ${DIRECTORS.map((d) => {
            const workers = [...STARTER_WORKERS.filter((w) => w.directorId === d.id), ...hired.filter((h) => h.directorId === d.id)];
            return `<div class="card"><strong>${escapeHtml(d.aiBrain ?? d.name)}</strong> · ${escapeHtml(d.villageName ?? "")}<br>${escapeHtml(d.title)}<br>${escapeHtml(d.personality)}<br>Workers: ${workers
              .map((w) => escapeHtml("name" in w ? w.name : ""))
              .join(", ")}
              <div class="row">
                <button data-help="${d.id}">Request help</button>
                <button data-interview="${d.id}">Interview candidate</button>
              </div>
            </div>`;
          }).join("")}
        </div>
        <div class="row"><button id="panel-close">Close</button></div>
      </div>
    `;
    this.overlay.querySelector("#panel-close")!.addEventListener("click", () => this.closePanels());
    this.overlay.querySelectorAll<HTMLButtonElement>("[data-help]").forEach((btn) => {
      btn.onclick = () => this.api.requestHelp(btn.dataset.help!);
    });
    this.overlay.querySelectorAll<HTMLButtonElement>("[data-interview]").forEach((btn) => {
      btn.onclick = () => this.openInterview(btn.dataset.interview!);
    });
  }

  openInterview(directorId: string): void {
    const director = DIRECTORS.find((d) => d.id === directorId)!;
    const candidate = `${director.name.split(" ")[0]}'s candidate`;
    this.overlay.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal">
          <h2>Town Hall Interview</h2>
          <p>${escapeHtml(director.name)} asked for help. Interview the candidate, then hire or decline.</p>
          <label>Candidate name</label>
          <input id="cand-name" value="${escapeHtml(candidate)}" />
          <p>They will wear a yellow safety vest and work in ${escapeHtml(director.title.replace(/^.*?Director, /, ""))}.</p>
          <div class="row">
            <button class="primary" id="hire-yes">Hire</button>
            <button id="hire-no">Not now</button>
          </div>
        </div>
      </div>
    `;
    this.overlay.querySelector("#hire-no")!.addEventListener("click", () => this.closePanels());
    this.overlay.querySelector("#hire-yes")!.addEventListener("click", async () => {
      const name = this.overlay.querySelector<HTMLInputElement>("#cand-name")!.value.trim() || "New Worker";
      await this.api.hire(directorId, name);
      this.closePanels();
    });
  }

  openApprovals(): void {
    const approvals = this.state?.approvals ?? [];
    this.overlay.innerHTML = `
      <div class="panel">
        <h2>Approvals</h2>
        <p>Emails stay drafts. Spends and live publishes wait here for Alex.</p>
        <div class="approval-list">
          ${
            approvals.length
              ? approvals
                  .map(
                    (a) => `<div class="card"><strong>${escapeHtml(a.action)}</strong> · ${escapeHtml(a.status)}<br>${escapeHtml(a.detail)}
                    ${
                      a.status === "pending"
                        ? `<div class="row"><button data-ok="${escapeHtml(a.id)}">Approve</button><button data-no="${escapeHtml(a.id)}">Deny</button></div>`
                        : ""
                    }</div>`,
                  )
                  .join("")
              : `<div class="card">No pending approvals.</div>`
          }
        </div>
        <div class="row"><button id="panel-close">Close</button></div>
      </div>
    `;
    this.overlay.querySelector("#panel-close")!.addEventListener("click", () => this.closePanels());
    this.overlay.querySelectorAll<HTMLButtonElement>("[data-ok]").forEach((btn) => {
      btn.onclick = async () => {
        await this.api.resolveApproval(btn.dataset.ok!, true);
        this.openApprovals();
      };
    });
    this.overlay.querySelectorAll<HTMLButtonElement>("[data-no]").forEach((btn) => {
      btn.onclick = async () => {
        await this.api.resolveApproval(btn.dataset.no!, false);
        this.openApprovals();
      };
    });
  }

  openChat(agent: AgentDef, history: { who: string; text: string; model?: string }[], meeting = false): void {
    this.chatAgent = agent;
    const portrait = portraitDataUrl(agent);
    this.overlay.innerHTML = `
      <div class="chat">
        <div class="chat-head">
          <img src="${portrait}" alt="${escapeHtml(agent.name)}" />
          <div>
            <h2>${escapeHtml(agent.name)}</h2>
            <div>${escapeHtml(agent.villageName ? `${agent.villageName} · ${agent.title}` : agent.title)}</div>
          </div>
        </div>
        ${
          meeting
            ? `<div class="row">
                <button data-meet="everyone">Everyone</button>
                ${DIRECTORS.map((d) => `<button data-meet="${d.id}">${d.shortLabel}</button>`).join("")}
              </div>`
            : ""
        }
        <div class="history">
          ${history
            .map(
              (h) =>
                `<div class="bubble ${h.who === "Alex" ? "me" : ""}"><strong>${escapeHtml(h.who)}:</strong> ${escapeHtml(h.text)}${
                  h.model ? `<div class="model-line">Model: ${escapeHtml(h.model)}</div>` : ""
                }</div>`,
            )
            .join("")}
        </div>
        <textarea id="chat-input" rows="2" placeholder="Say something…"></textarea>
        <div class="row">
          <button class="primary" id="chat-send">Send</button>
          ${agent.role === "cos" ? `<button id="chat-summon-dir">Ask Grok Bot to fetch…</button>` : ""}
          <button id="chat-close">Close</button>
        </div>
      </div>
    `;
    const send = async () => {
      const input = this.overlay.querySelector<HTMLTextAreaElement>("#chat-input")!;
      const text = input.value.trim();
      if (!text || !this.chatAgent) return;
      await this.api.sendChat(this.chatAgent.id, text);
    };
    this.overlay.querySelector("#chat-send")!.addEventListener("click", send);
    this.overlay.querySelector("#chat-close")!.addEventListener("click", () => this.closePanels());
    this.overlay.querySelector("#chat-input")!.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter" && !(e as KeyboardEvent).shiftKey) {
        e.preventDefault();
        void send();
      }
    });
    this.overlay.querySelectorAll<HTMLButtonElement>("[data-meet]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.meet!;
        if (id === "everyone") {
          this.openChat(
            { ...ALEX, id: "everyone", name: "Everyone", title: "Town Hall meeting" },
            history,
            true,
          );
        } else {
          const d = DIRECTORS.find((x) => x.id === id)!;
          this.openChat(d, history, true);
        }
      };
    });
  }

  showDeliverable(task: TaskRecord): void {
    const d = task.deliverable;
    if (!d) return;
    if (this.blockedOpen) {
      this.pendingDeliverable = task;
      return;
    }
    this.overlay.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal deliverable">
          <h2>Deliverable Card</h2>
          <h3>${escapeHtml(d.title)}</h3>
          <p class="model-line">Answered by ${escapeHtml(d.model || "local-village")} · ${escapeHtml(d.provider || "local")}</p>
          <p>${escapeHtml(d.summary)}</p>
          ${d.sections.map((s) => `<h3>${escapeHtml(s.heading)}</h3><p>${escapeHtml(s.body)}</p>`).join("")}
          <h3>Takeaways</h3>
          <ul>${d.takeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
          ${d.draftEmail ? `<h3>Email draft (not sent)</h3><pre>${escapeHtml(d.draftEmail)}</pre>` : ""}
          <div class="row">
            <button class="primary" id="print-pdf">Print / PDF</button>
            <button id="panel-close">Close</button>
          </div>
        </div>
      </div>
    `;
    this.overlay.querySelector("#print-pdf")!.addEventListener("click", () => window.print());
    this.overlay.querySelector("#panel-close")!.addEventListener("click", () => this.closePanels());
  }

  showBlocked(title: string, message: string): void {
    this.blockedOpen = true;
    this.overlay.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal blocked">
          <h2>${escapeHtml(title)}</h2>
          <p>${escapeHtml(message)}</p>
          <div class="row"><button class="primary" id="panel-close">Understood</button></div>
        </div>
      </div>
    `;
    this.overlay.querySelector("#panel-close")!.addEventListener("click", () => this.closePanels());
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export type { BuildingId, ApprovalRecord };
