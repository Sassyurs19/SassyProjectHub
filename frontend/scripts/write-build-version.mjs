import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = process.cwd();
const builtAt = new Date().toISOString();
const stamp = builtAt.replace(/[-:.]/g, "").slice(0, 15);
const buildId = `${stamp}-${crypto.randomBytes(3).toString("hex")}`;

const publicDir = path.join(root, "public");
const libDir = path.join(root, "src", "lib");
fs.mkdirSync(publicDir, { recursive: true });
fs.mkdirSync(libDir, { recursive: true });

fs.writeFileSync(
  path.join(publicDir, "build-version.json"),
  JSON.stringify({ buildId, builtAt }, null, 2) + "\n",
  "utf8"
);

fs.writeFileSync(
  path.join(libDir, "buildVersion.ts"),
  `export const CLIENT_BUILD_ID = ${JSON.stringify(buildId)};\nexport const CLIENT_BUILT_AT = ${JSON.stringify(builtAt)};\n`,
  "utf8"
);

console.log(`[build-version] ${buildId} (${builtAt})`);
