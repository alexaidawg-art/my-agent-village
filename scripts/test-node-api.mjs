import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "node_modules", ".cache", "village-node-api");
fs.rmSync(outDir, { recursive: true, force: true });

const entries = [
  "api/chat.ts",
  "api/health.ts",
  "api/ping.ts",
  "api/state.ts",
  "api/_lib/api-entry.ts",
  "api/_lib/village.ts",
  "api/_lib/db.ts",
  "api/_lib/agent-seed.ts",
  "src/shared/agentslug.ts",
  "src/shared/org.ts",
  "src/shared/delegation.ts",
  "src/shared/routing.ts",
  "src/shared/nexttask.ts",
  "src/shared/guardrails.ts",
  "src/shared/openrouter.ts",
  "src/shared/persist.ts",
  "src/shared/agentsafe.ts",
  "cursor/identity.ts",
  "cursor/identity.dev.ts",
];

execFileSync(
  "npx",
  [
    "esbuild",
    ...entries,
    `--outdir=${outDir}`,
    `--outbase=${root}`,
    "--platform=node",
    "--format=esm",
    "--packages=external",
  ],
  { cwd: root, stdio: "inherit" },
);

fs.mkdirSync(path.join(outDir, "cursor"), { recursive: true });
fs.copyFileSync(path.join(root, "cursor", "identity.dev.js"), path.join(outDir, "cursor", "identity.dev.js"));
fs.writeFileSync(path.join(outDir, "package.json"), JSON.stringify({ type: "module" }));

const runner = `
import { Readable } from "node:stream";
import chat from ${JSON.stringify(path.join(outDir, "api", "chat.js"))};
import health from ${JSON.stringify(path.join(outDir, "api", "health.js"))};

function mockReq({ method, url, body }) {
  const payload = body ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0);
  const req = Readable.from(payload.length ? [payload] : []);
  req.method = method;
  req.url = url;
  req.headers = {
    host: "village.local",
    "content-type": "application/json",
  };
  req.body = body;
  return req;
}

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: "",
    headersSent: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(chunk) {
      this.headersSent = true;
      this.body = chunk ? String(chunk) : "";
    },
  };
  return res;
}

async function invoke(handler, options) {
  const req = mockReq(options);
  const res = mockRes();
  await handler(req, res);
  return res;
}

const healthResult = await invoke(health, { method: "GET", url: "/api/health" });
if (healthResult.statusCode !== 200 || !healthResult.body.includes('"ok":true')) {
  throw new Error("health failed: " + healthResult.statusCode + " " + healthResult.body);
}

const chatResult = await invoke(chat, {
  method: "POST",
  url: "/api/chat",
  body: { agentId: "quill", message: "Hey how are you" },
});
if (chatResult.statusCode !== 200) {
  throw new Error("chat failed: " + chatResult.statusCode + " " + chatResult.body);
}
const parsed = JSON.parse(chatResult.body);
if (!parsed.reply || !parsed.speaker) {
  throw new Error("chat returned no reply: " + chatResult.body);
}
console.log("node api ok", parsed.speaker);
process.exit(0);
`;

const runnerPath = path.join(outDir, "run-node-api.mjs");
fs.writeFileSync(runnerPath, runner);
const output = execFileSync(process.execPath, [runnerPath], { cwd: root, encoding: "utf8" });
if (!output.includes("node api ok")) {
  throw new Error(output || "node api test produced no success line");
}
process.stdout.write(output);
