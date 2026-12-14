/** Text -> sign items without the server: words you recorded play their
 * motion, the rest are spelled with the illustrative letter handshapes. */

import type { ComposeItem } from "./types";
import { loadLocalSigns } from "./localSigns";

function tokens(text: string): string[] {
  return text
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function localComposeItems(text: string): ComposeItem[] {
  const signs = loadLocalSigns();
  const byLabel = new Map(signs.map((sign, index) => [sign.label, { sign, id: -(index + 1) }]));
  const items: ComposeItem[] = [];

  for (const word of tokens(text)) {
    const found = byLabel.get(word);
    if (found) {
      items.push({
        kind: "sign",
        sign_id: found.id,
        gloss: found.sign.label,
        arabic: found.sign.label,
        word: null,
        has_motion: true,
        frames: found.sign.frames.length,
        duration_ms: found.sign.durationMs,
      });
      continue;
    }
    items.push({
      kind: "letters",
      sign_id: null,
      gloss: null,
      arabic: word,
      word,
      has_motion: true,
      frames: 0,
      duration_ms: null,
    });
  }

  return items;
}
