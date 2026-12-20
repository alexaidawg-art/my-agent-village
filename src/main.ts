import "./style.css";
import { Game, type ViewId } from "./game/Game";
import { Hud } from "./ui";
import { api } from "./api";
import { DIRECTORS, type AgentDef } from "./shared/org";

const canvas = document.getElementById("game") as HTMLCanvasElement;

let game: Game;
let hud: Hud;
let meetingChat = false;

hud = new Hud({
  setView: (view: ViewId) => {
    if (view === "town") game.endMeeting();
    else game.setView(view);
    hud.setView(view);
  },
  toggleMask: () => {
    game.mask = !game.mask;
  },
  callMeeting: () => {
    meetingChat = true;
    game.startMeeting();
    hud.setView("town-hall");
    hud.openChat(
      { id: "everyone", slug: "town-hall", name: "Everyone", shortLabel: "Everyone", title: "Town Hall meeting", role: "director", buildingId: "town-hall", directorId: null, personality: "", palette: DIRECTORS[0].palette, accessory: "none" },
      [],
      true,
    );
  },
  endMeeting: () => {
    meetingChat = false;
    game.endMeeting();
    hud.setView("town");
  },
  delegate: async (text: string) => {
    await game.delegate(text);
  },
  sendChat: async (agentId: string, message: string) => {
    if (agentId === "everyone") {
      const replies: string[] = [];
      for (const d of DIRECTORS) {
        const reply = await game.sendChat(d.id, message);
        replies.push(`${d.name}: ${reply}`);
      }
      const history = replies.map((text) => ({ who: "Director", text }));
      hud.openChat(
        { id: "everyone", slug: "town-hall", name: "Everyone", shortLabel: "Everyone", title: "Town Hall meeting", role: "director", buildingId: "town-hall", directorId: null, personality: "", palette: DIRECTORS[0].palette, accessory: "none" },
        [{ who: "Alex", text: message }, ...history],
        true,
      );
      return replies.join("\n");
    }
    const reply = await game.sendChat(agentId, message);
    const agent =
      game.actors.find((a) => a.id === agentId)?.agent ??
      DIRECTORS.find((d) => d.id === agentId)!;
    hud.openChat(agent, game.chatHistory.get(agentId) ?? [], meetingChat);
    api.state().then((state) => hud.setState(state)).catch(() => undefined);
    return reply;
  },
  summon: () => game.summonGrokBot(),
  hire: async (directorId: string, name: string) => {
    const director = DIRECTORS.find((d) => d.id === directorId)!;
    const res = await api.hire(directorId, name);
    const worker: AgentDef = {
      id: res.worker.id,
      slug: director.slug,
      name,
      shortLabel: name,
      title: `Worker, ${director.title.replace(/^.*?Director, /, "")}`,
      role: "worker",
      buildingId: director.buildingId,
      directorId,
      personality: "Newly hired yellow-vest worker.",
      palette: {
        skin: "#e0b089",
        hair: "#3a2a20",
        shirt: "#d8d2c4",
        pants: "#3a3a40",
        accent: "#f5d000",
        shoes: "#222",
      },
      accessory: "vest",
    };
    game.addWorker(worker);
    const state = await api.state();
    hud.setState(state);
    hud.setHint(`${name} joined ${director.name}'s building in a yellow vest.`);
  },
  resolveApproval: async (id, approve) => {
    await api.resolveApproval(id, approve);
    hud.setState(await api.state());
  },
  requestHelp: async (directorId) => {
    const director = DIRECTORS.find((d) => d.id === directorId)!;
    await api.requestApproval("hire", `${director.name} requested another yellow-vest worker.`);
    hud.setState(await api.state());
    hud.setHint(`${director.name} asked for help. Interview a candidate in Town Hall.`);
    hud.openInterview(directorId);
  },
});

game = new Game(canvas, {
  onHint: (text) => hud.setHint(text),
  onChat: (agent, history) => hud.openChat(agent, history, meetingChat),
  onDeliverable: (task) => hud.showDeliverable(task),
  onBlocked: (title, message) => hud.showBlocked(title, message),
  onState: (state) => hud.setState(state),
  onView: (view) => hud.setView(view),
});

hud.setHint("WASD / arrows to walk · Shift to run · click to path · T to talk · double-tap M for Grok Bot");
game.start();

api
  .state()
  .then((state) => hud.setState(state))
  .catch(() => hud.setHint("Village server is starting… refresh if the HUD stays quiet."));
