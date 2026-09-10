import { readFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";

export interface ArchivePrompts {
  tryOnPrompt: string;
  bannerPrompt: string;
}

export function loadArchivePrompts(): ArchivePrompts {
  const candidatePaths = [
    resolve(process.cwd(), "archiveprompt.md"),
    resolve(process.cwd(), "..", "archiveprompt.md"),
    join(__dirname, "..", "..", "..", "..", "archiveprompt.md"),
  ];

  let content = "";
  for (const path of candidatePaths) {
    if (existsSync(path)) {
      try {
        content = readFileSync(path, "utf8");
        if (content.trim()) break;
      } catch {
        // Keep searching candidates
      }
    }
  }

  let tryOnPrompt = "";
  let bannerPrompt = "";

  if (content) {
    const tryOnMatch = content.match(/===thay đồ====\s*([\s\S]*?)(?=\s*===|$)/i);
    if (tryOnMatch && tryOnMatch[1]) {
      tryOnPrompt = tryOnMatch[1].trim();
    }

    const bannerMatch = content.match(/===đổi người===\s*([\s\S]*?)(?=\s*===|$)/i);
    if (bannerMatch && bannerMatch[1]) {
      bannerPrompt = bannerMatch[1].trim();
    }
  }

  return {
    tryOnPrompt,
    bannerPrompt,
  };
}
