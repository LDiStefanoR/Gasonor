import { copyFileSync, chmodSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const gitHooks = join(root, ".git", "hooks");
const src = join(root, "scripts", "git-hooks", "pre-push");
if (!existsSync(join(root, ".git")) || !existsSync(src)) process.exit(0);
try {
  mkdirSync(gitHooks, { recursive: true });
  copyFileSync(src, join(gitHooks, "pre-push"));
  try {
    chmodSync(join(gitHooks, "pre-push"), 0o755);
  } catch {
    /* Windows */
  }
} catch {
  /* sin git */
}
