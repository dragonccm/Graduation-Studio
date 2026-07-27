import { isAbsolute, resolve } from "node:path";

export function resolveUploadsRoot(configured?: string) {
  const fromBackend = process.cwd().toLowerCase().endsWith("backend");
  const workspaceRoot = resolve(process.cwd(), fromBackend ? ".." : ".");
  if (configured)
    return isAbsolute(configured)
      ? configured
      : resolve(workspaceRoot, configured);
  return resolve(workspaceRoot, "uploads");
}
