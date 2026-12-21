import { DIRECTORS, GROK_BOT, ALEX, STARTER_WORKERS, type AgentDef } from "./shared/org";
import type { BuildingId } from "./shared/map";
import type { ViewId } from "./game/Game";
import { portraitDataUrl } from "./game/sprites";
import { api as villageApi, clearBrowserOpenRouterKey, readBrowserOpenRouterKey, saveBrowserOpenRouterKey, type ApprovalRecord, type ChatReply, type TaskRecord, type VillageState } from "./api";
import { taskStatusLabel } from "./shared/delegation";
import { DEFAULT_OPENROUTER_MODELS, OPENROUTER_MODEL_LABELS } from "./shared/openrouter";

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
  delegate: (text: string, directorId?: string) => Promise<{ task: TaskRecord; blocked?: { title: string; message: string } }>;
  sendChat: (agentId: string, message: string) => Promise<ChatReply>;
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
  sheet: "none" | "todo" | "hall" = "none";
  hallMinimized = false;
  hallTarget = "grok-bot";
  todoDirector = "auto";
  todoLog: { who: string; text: string; model?: string }[] = [];
  hallLog: { who: string; text: string; model?: string }[] = [];
  sending = false;
  chatHistory: { who: string; text: string; model?: string }[] = [];
  chatMeeting = false;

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
    const enteredHall = view === "town-hall" && this.view !== "town-hall";
    this.view = view;
    this.render();
    if (view === "town-hall" && (enteredHall || this.sheet !== "hall")) {
      this.hallMinimized = false;
      this.openTownHallTalk();
    } else if (view !== "town-hall" && this.sheet === "hall") {
      this.sheet = "none";
      this.hallMinimized = false;
      if (!this.blockedOpen) this.overlay.innerHTML = "";
      if (this.pendingDeliverable) {
        const task = this.pendingDeliverable;
        this.pendingDeliverable = null;
        this.showDeliverable(task);
      }
    }
  }

  setState(state: VillageState): void {
    this.state = state;
    const pill = this.root.querySelector(".llm-pill");
    if (pill) {
      const browserKey = Boolean(readBrowserOpenRouterKey());
      pill.textContent = browserKey ? "OpenRouter Live" : state.llm.badge || (state.llm.enabled ? "OpenRouter Live" : "Local mode · $0");
      pill.classList.toggle("live", browserKey || (state.llm.provider === "openrouter" && !state.llm.fallback));
      (pill as HTMLElement).onclick = () => this.openSettings();
      (pill as HTMLElement).style.cursor = "pointer";
    }
  }

  render(): void {
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="brand">MY AGENT VILLAGE</div>
        <button class="llm-pill" type="button">Local mode · $0</button>
      </div>
      <div class="hud-tabs">
        ${TABS.map((t) => `<button class="tab ${this.view === t.id ? "active" : ""}" data-view="${t.id}">${t.label}</button>`).join("")}
      </div>
      <div class="hud-actions">
        <button data-act="settings">API Key</button>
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
    this.root.querySelector<HTMLButtonElement>("[data-act=settings]")!.onclick = () => this.openSettings();
    this.root.querySelector<HTMLButtonElement>(".llm-pill")!.onclick = () => this.openSettings();
    if (this.state) this.setState(this.state);
    else if (readBrowserOpenRouterKey()) {
      const pill = this.root.querySelector(".llm-pill");
      if (pill) {
        pill.textContent = "OpenRouter Live";
        pill.classList.add("live");
      }
    }
  }

  openSettings(): void {
    this.sheet = "none";
    const saved = Boolean(readBrowserOpenRouterKey());
    this.overlay.innerHTML = `
      <div class="modal-backdrop talk-backdrop">
        <div class="modal talk-sheet" role="dialog" aria-label="API Key">
          <h2>Settings / API Key</h2>
          <label for="openrouter-key">OpenRouter API Key</label>
          <input id="openrouter-key" type="password" autocomplete="off" placeholder="${saved ? "Key saved in this browser" : "sk-or-v1-..."}" />
          <p class="settings-note">Saved only in this browser — never committed to GitHub or logged on the server.</p>
          <p class="model-line" id="settings-status">${saved ? "A key is saved in this browser." : "No browser key saved. The village stays in local mode unless the server already has a key."}</p>
          <div class="model-list">
            <strong>Live OpenRouter models</strong>
            ${Object.entries(this.state?.llm.models && Object.keys(this.state.llm.models).length ? this.state.llm.models : DEFAULT_OPENROUTER_MODELS)
              .map(
                ([slug, model]) =>
                  `<div class="model-line">${escapeHtml(OPENROUTER_MODEL_LABELS[slug] || slug)} · ${escapeHtml(model)}</div>`,
              )
              .join("")}
          </div>
          <div class="row talk-actions">
            <button class="primary" id="key-save">Save Key</button>
            <button id="key-test">Test Connection</button>
            <button id="key-clear">Clear Key</button>
            <button id="panel-close">Close</button>
          </div>
        </div>
      </div>
    `;
    const status = this.overlay.querySelector("#settings-status")!;
    this.overlay.querySelector("#panel-close")!.addEventListener("click", () => this.closePanels());
    this.overlay.querySelector("#key-save")!.addEventListener("click", () => {
      const input = this.overlay.querySelector<HTMLInputElement>("#openrouter-key")!;
      const key = input.value.trim();
      if (!key) {
        status.textContent = "Paste an OpenRouter key first.";
        return;
      }
      saveBrowserOpenRouterKey(key);
      input.value = "";
      status.textContent = "Key saved in this browser.";
      this.render();
    });
    this.overlay.querySelector("#key-clear")!.addEventListener("click", () => {
      clearBrowserOpenRouterKey();
      status.textContent = "Browser key cleared.";
      this.render();
    });
    this.overlay.querySelector("#key-test")!.addEventListener("click", async () => {
      status.textContent = "Testing OpenRouter…";
      try {
        const result = await villageApi.testOpenRouter();
        status.textContent = result.message;
        if (result.ok) this.render();
      } catch {
        status.textContent = "Could not test the key.";
      }
    });
    this.overlay.querySelector<HTMLInputElement>("#openrouter-key")!.focus();
  }

  closePanels(): void {
    this.overlay.innerHTML = "";
    this.chatAgent = null;
    this.blockedOpen = false;
    this.sheet = "none";
    this.hallMinimized = false;
    if (this.pendingDeliverable) {
      const task = this.pendingDeliverable;
      this.pendingDeliverable = null;
      this.showDeliverable(task, true);
      return;
    }
    if (this.view === "town-hall") this.openTownHallTalk();
  }

  scrollHistory(id: string): void {
    const log = this.overlay.querySelector<HTMLElement>(`#${id}, .history`);
    if (log) log.scrollTop = log.scrollHeight;
  }

  focusInput(id: string): void {
    const input = this.overlay.querySelector<HTMLTextAreaElement | HTMLInputElement>(`#${id}`);
    input?.focus();
  }

  bindEnter(id: string, send: () => void): void {
    this.overlay.querySelector(`#${id}`)?.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter" && !(e as KeyboardEvent).shiftKey) {
        e.preventDefault();
        send();
      }
    });
  }

  openTodo(): void {
    this.sheet = "todo";
    this.hallMinimized = false;
    const tasks = this.state?.tasks ?? [];
    this.overlay.innerHTML = `
      <div class="modal-backdrop talk-backdrop">
        <div class="modal talk-sheet" role="dialog" aria-label="To-do">
          <h2>To-do</h2>
          <p>Type a task or message. Grok Bot can choose the house, or you can assign one yourself.</p>
          <label for="todo-director">Assign to</label>
          <select id="todo-director">
            <option value="auto" ${this.todoDirector === "auto" ? "selected" : ""}>Auto — Grok Bot chooses</option>
            ${DIRECTORS.map(
              (d) =>
                `<option value="${escapeHtml(d.id)}" ${this.todoDirector === d.id ? "selected" : ""}>${escapeHtml(d.aiBrain ?? d.name)} · ${escapeHtml(d.title.replace(/^.*?Director, /, ""))}</option>`,
            ).join("")}
          </select>
          <div class="history" id="todo-log">
            ${this.todoLog
              .map(
                (h) =>
                  `<div class="bubble ${h.who === "Alex" ? "me" : ""}"><strong>${escapeHtml(h.who)}:</strong> ${escapeHtml(h.text)}${
                    h.model ? `<div class="model-line">${escapeHtml(h.model)}</div>` : ""
                  }</div>`,
              )
              .join("")}
          </div>
          <textarea id="task-input" rows="3" enterkeyhint="send" placeholder="Example: Draft a Shopify listing for a pocket translator"></textarea>
          <div class="row talk-actions">
            <button class="primary enter-btn" id="task-send">Enter</button>
            <button id="panel-close">Close</button>
          </div>
          <div class="task-list">
            ${tasks
              .map(
                (t) =>
                  `<button class="card task-card" type="button" data-task="${escapeHtml(t.id)}"><strong>${escapeHtml(t.directorName)}</strong> · ${escapeHtml(taskStatusLabel(t.status))}<br>${escapeHtml(t.text)}${
                    t.deliverable ? `<div class="model-line">${escapeHtml(t.deliverable.badge || t.deliverable.model || "Local mode")} · tap to read</div>` : ""
                  }</button>`,
              )
              .join("")}
          </div>
        </div>
      </div>
    `;
    const send = async () => {
      const input = this.overlay.querySelector<HTMLTextAreaElement>("#task-input")!;
      const picker = this.overlay.querySelector<HTMLSelectElement>("#todo-director");
      const text = input.value.trim();
      if (!text || this.sending) return;
      this.sending = true;
      this.todoDirector = picker?.value || "auto";
      input.value = "";
      this.todoLog.push({ who: "Alex", text });
      this.todoLog.push({ who: "Grok Bot", text: "Grok Bot is thinking..." });
      this.openTodo();
      try {
        const created = await this.api.delegate(text, this.todoDirector);
        this.todoLog = this.todoLog.filter((h) => h.text !== "Grok Bot is thinking...");
        if (!created.blocked) {
          this.todoLog.push({
            who: "Grok Bot",
            text: `Assigned to ${created.task.directorName}. Status: Assigned → Working. I'll bring the Deliverable Card back here.`,
          });
        }
      } catch (err) {
        this.todoLog = this.todoLog.filter((h) => h.text !== "Grok Bot is thinking...");
        this.todoLog.push({ who: "Grok Bot", text: err instanceof Error ? err.message : "Could not send that task." });
      }
      this.sending = false;
      if (this.sheet === "todo") this.openTodo();
    };
    this.overlay.querySelector("#panel-close")!.addEventListener("click", () => this.closePanels());
    this.overlay.querySelector("#task-send")!.addEventListener("click", () => void send());
    this.overlay.querySelector("#todo-director")!.addEventListener("change", (e) => {
      this.todoDirector = (e.target as HTMLSelectElement).value;
    });
    this.overlay.querySelectorAll<HTMLButtonElement>("[data-task]").forEach((btn) => {
      btn.onclick = () => {
        const task = (this.state?.tasks ?? []).find((t) => t.id === btn.dataset.task);
        if (task?.deliverable) this.showDeliverable(task, true);
      };
    });
    this.bindEnter("task-input", () => void send());
    this.scrollHistory("todo-log");
    this.focusInput("task-input");
  }

  hallRecipients(): { id: string; label: string }[] {
    return [
      { id: "grok-bot", label: "Grok Bot" },
      { id: "everyone", label: "Everyone" },
      ...DIRECTORS.map((d) => ({ id: d.id, label: d.aiBrain ?? d.name })),
    ];
  }

  openTownHallTalk(): void {
    this.sheet = "hall";
    if (this.hallMinimized) {
      this.overlay.innerHTML = `<button class="talk-pill" id="talk-reopen">Talk</button>`;
      this.overlay.querySelector("#talk-reopen")!.addEventListener("click", () => {
        this.hallMinimized = false;
        this.openTownHallTalk();
      });
      return;
    }
    const target = this.hallRecipients().find((r) => r.id === this.hallTarget) ?? this.hallRecipients()[0];
    this.overlay.innerHTML = `
      <div class="talk-sheet hall-sheet" role="dialog" aria-label="Town Hall Talk">
        <div class="talk-head">
          <h2>Town Hall Talk</h2>
          <button id="talk-min">Minimize</button>
        </div>
        <div class="row recipient-row">
          ${this.hallRecipients()
            .map(
              (r) =>
                `<button class="${r.id === target.id ? "primary" : ""}" data-target="${escapeHtml(r.id)}">${escapeHtml(r.label)}</button>`,
            )
            .join("")}
        </div>
        <div class="history" id="hall-log">
          ${this.hallLog
            .map(
              (h) =>
                `<div class="bubble ${h.who === "Alex" ? "me" : ""}"><strong>${escapeHtml(h.who)}:</strong> ${escapeHtml(h.text)}${
                  h.model ? `<div class="model-line">Model: ${escapeHtml(h.model)}</div>` : ""
                }</div>`,
            )
            .join("")}
        </div>
        <textarea id="hall-input" rows="2" enterkeyhint="send" placeholder="Talk to ${escapeHtml(target.label)}…"></textarea>
        <div class="row talk-actions">
          <button class="primary enter-btn" id="hall-send">Enter</button>
          <button id="talk-close">Close</button>
        </div>
      </div>
    `;
    const send = async () => {
      const input = this.overlay.querySelector<HTMLTextAreaElement>("#hall-input")!;
      const text = input.value.trim();
      if (!text || this.sending) return;
      this.sending = true;
      input.value = "";
      this.hallLog.push({ who: "Alex", text });
      this.hallLog.push({ who: target.label, text: `${target.label} is thinking...` });
      this.openTownHallTalk();
      try {
        const reply = await this.api.sendChat(target.id, text);
        this.hallLog = this.hallLog.filter((h) => !h.text.endsWith("is thinking..."));
        if (reply.replies?.length) {
          for (const item of reply.replies) {
            this.hallLog.push({ who: item.speaker, text: item.reply, model: item.badge || item.model });
          }
        } else {
          this.hallLog.push({ who: target.label, text: reply.reply, model: reply.badge || reply.model });
        }
        if (reply.delegated?.task.deliverable) {
          this.sending = false;
          this.showDeliverable(reply.delegated.task, true);
          return;
        }
      } catch (err) {
        this.hallLog = this.hallLog.filter((h) => !h.text.endsWith("is thinking..."));
        this.hallLog.push({ who: target.label, text: err instanceof Error ? err.message : "No reply yet." });
      }
      this.sending = false;
      if (this.sheet === "hall" && !this.hallMinimized) this.openTownHallTalk();
    };
    this.overlay.querySelector("#talk-min")!.addEventListener("click", () => {
      this.hallMinimized = true;
      this.openTownHallTalk();
    });
    this.overlay.querySelector("#talk-close")!.addEventListener("click", () => {
      this.hallMinimized = true;
      this.openTownHallTalk();
    });
    this.overlay.querySelector("#hall-send")!.addEventListener("click", () => void send());
    this.bindEnter("hall-input", () => void send());
    this.overlay.querySelectorAll<HTMLButtonElement>("[data-target]").forEach((btn) => {
      btn.onclick = () => {
        this.hallTarget = btn.dataset.target!;
        this.openTownHallTalk();
      };
    });
    this.scrollHistory("hall-log");
    this.focusInput("hall-input");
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
    this.chatHistory = history;
    this.chatMeeting = meeting;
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
        <div class="history" id="chat-log">
          ${history
            .map(
              (h) =>
                `<div class="bubble ${h.who === "Alex" ? "me" : ""}"><strong>${escapeHtml(h.who)}:</strong> ${escapeHtml(h.text)}${
                  h.model ? `<div class="model-line">${escapeHtml(h.model)}</div>` : ""
                }</div>`,
            )
            .join("")}
        </div>
        <textarea id="chat-input" rows="2" enterkeyhint="send" placeholder="Say something…"></textarea>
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
      if (!text || !this.chatAgent || this.sending) return;
      this.sending = true;
      input.value = "";
      const pending = this.api.sendChat(this.chatAgent.id, text);
      this.openChat(this.chatAgent, this.chatHistory, this.chatMeeting);
      try {
        const reply = await pending;
        if (reply.delegated?.task.deliverable) this.pendingDeliverable = reply.delegated.task;
      } catch (err) {
        if (!this.chatHistory.some((h) => h.text === (err instanceof Error ? err.message : "No reply yet."))) {
          this.chatHistory.push({
            who: this.chatAgent.name,
            text: err instanceof Error ? err.message : "No reply yet.",
          });
        }
      }
      this.sending = false;
      if (this.chatAgent) this.openChat(this.chatAgent, this.chatHistory, this.chatMeeting);
    };
    this.overlay.querySelector("#chat-send")!.addEventListener("click", send);
    this.overlay.querySelector("#chat-close")!.addEventListener("click", () => this.closePanels());
    this.overlay.querySelector("#chat-input")!.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter" && !(e as KeyboardEvent).shiftKey) {
        e.preventDefault();
        void send();
      }
    });
    this.scrollHistory("chat-log");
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

  showDeliverable(task: TaskRecord, forceCard = false): void {
    const d = task.deliverable;
    if (!d) return;
    if (this.sheet === "todo") {
      this.todoLog.push({
        who: task.directorName,
        text: `${d.summary}`,
        model: d.badge || (d.provider === "openrouter" && d.model ? `Live · ${d.model}` : "Local mode"),
      });
    }
    if (!forceCard && this.sheet === "todo") {
      this.sheet = "none";
    }
    if (!forceCard && this.sheet === "hall") {
      this.pendingDeliverable = task;
      return;
    }
    if (this.blockedOpen) {
      this.pendingDeliverable = task;
      return;
    }
    this.pendingDeliverable = null;
    this.overlay.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal deliverable">
          <h2>Deliverable Card</h2>
          <h3>${escapeHtml(d.title)}</h3>
          <p class="model-line">${escapeHtml(d.badge || (d.provider === "openrouter" && d.model ? `Live · ${d.model}` : "Local mode"))}</p>
          ${d.fallbackReason ? `<p class="model-line">${escapeHtml(`OpenRouter fallback: ${d.fallbackReason}`)}</p>` : ""}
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
    if (this.sheet === "todo") {
      this.todoLog.push({ who: "Village", text: `${title}. ${message}` });
      this.openTodo();
      return;
    }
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
