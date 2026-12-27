// Runs inside the "setup" container. Loads the credentials and workflows into
// n8n. Ids are fixed, so running it again updates them instead of adding more.
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const n8n = (...args) => execFileSync("n8n", args, { stdio: "inherit" });

const workflows = "/setup/workflows";

const credentials = [
  {
    id: "lendloopFromConvex",
    name: "LendLoop: messages from Convex",
    type: "crypto",
    data: { hmacSecret: process.env.CONVEX_TO_N8N_SECRET },
  },
  {
    id: "lendloopToConvex",
    name: "LendLoop: calls to Convex",
    type: "crypto",
    data: { hmacSecret: process.env.N8N_TO_CONVEX_SECRET },
  },
  {
    id: "lendloopMail",
    name: "LendLoop: Mailpit",
    type: "smtp",
    data: { host: "mailpit", port: 1025, secure: false, disableStartTls: true },
  },
];

const dir = mkdtempSync(join(tmpdir(), "lendloop-"));
try {
  const file = join(dir, "credentials.json");
  writeFileSync(file, JSON.stringify(credentials), { mode: 0o600 });
  n8n("import:credentials", `--input=${file}`);
} finally {
  rmSync(dir, { recursive: true });
}
n8n("import:workflow", "--separate", `--input=${workflows}`);
// Importing leaves workflows switched off; publishing switches them on. n8n
// refuses to publish one that uses an unpublished one, so the order matters.
for (const name of [
  "call-convex",
  "errors",
  "send-message",
  "loan-updates",
  "overdue-reminders",
]) {
  const file = join(workflows, `${name}.json`);
  const { id } = JSON.parse(readFileSync(file, "utf8"));
  n8n("publish:workflow", `--id=${id}`);
}
