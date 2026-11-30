import { readFileSync } from "node:fs";
import { join } from "node:path";

export function versionApp() {
  try {
    const raw = readFileSync(join(process.cwd(), "package.json"), "utf8");
    const v = String(JSON.parse(raw).version || "1.0.0");
    const [maj, min] = v.split(".");
    const label = `Beta ${Number(maj) || 1}.${Number(min) || 0}`;
    return { version: `${Number(maj) || 1}.${Number(min) || 0}`, label };
  } catch {
    return { version: "1.0", label: "Beta 1.0" };
  }
}
