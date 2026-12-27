// npm run n8n:secrets
// Creates the secrets Convex and n8n share, once, and gives each side its copy:
// n8n/.env for Docker, and environment variables on the Convex deployment.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const file = new URL("../n8n/.env", import.meta.url);

if (existsSync(file)) {
  console.log("Using the existing n8n/.env");
} else {
  const secret = () => randomBytes(32).toString("hex");
  writeFileSync(
    file,
    [
      `N8N_ENCRYPTION_KEY=${secret()}`,
      `CONVEX_TO_N8N_SECRET=${secret()}`,
      `N8N_TO_CONVEX_SECRET=${secret()}`,
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  console.log("Created n8n/.env");
}

const values = Object.fromEntries(
  readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => /^\w+=/.test(line))
    .map((line) => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1).trim(),
    ]),
);

const settings = {
  CONVEX_TO_N8N_SECRET: values.CONVEX_TO_N8N_SECRET,
  N8N_TO_CONVEX_SECRET: values.N8N_TO_CONVEX_SECRET,
  N8N_WEBHOOK_URL: "http://localhost:5678/webhook/lendloop-loan-update",
};
for (const name of Object.keys(settings)) {
  if (!settings[name]) throw new Error(`${name} is missing from n8n/.env`);
}
// Sent over stdin, so the secrets never show up in the process list.
execFileSync("npx", ["convex", "env", "set", "--force"], {
  input: Object.entries(settings)
    .map(([name, value]) => `${name}=${value}\n`)
    .join(""),
  stdio: ["pipe", "inherit", "inherit"],
});
