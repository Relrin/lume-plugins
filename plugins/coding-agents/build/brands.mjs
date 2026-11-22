// Draws the marks of the agents and of the places their models are run into
// `icons/brands`, one SVG each, from Devicons. Run with `pnpm run icons` when the
// package changes; what it writes is kept in the repository, and the plugin's package
// holds the drawings and not the package they came from.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as marks from "@dev.icons/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** The file each mark is written to, and the component it is drawn from. */
const WANTED = {
  // Agents.
  "claude-code": "ClaudeCode",
  codex: "CodexIcon",
  gemini: "GoogleGeminiIcon",
  copilot: "GithubCopilot",
  cursor: "CursorIcon",
  qwen: "QwenIcon",
  goose: "GooseIcon",
  opencode: "OpencodeIcon",
  antigravity: "GoogleAntigravityIcon",
  // Where models are run.
  anthropic: "ClaudeIcon",
  openai: "OpenaiIcon",
  bedrock: "AwsBedrockIcon",
  vertex: "GoogleVertexAiIcon",
  azure: "MicrosoftAzure",
  google: "GoogleGeminiIcon",
  github: "GithubIcon",
  openrouter: "OpenrouterIcon",
  ollama: "OllamaIcon",
};

/** Whether a colour written as `#rgb` or `#rrggbb` is close to black. */
function isDark(colour) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour)?.[1];
  if (hex === undefined) return false;
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  return [0, 2, 4].every((at) => parseInt(full.slice(at, at + 2), 16) < 0x30);
}

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "icons", "brands");
mkdirSync(out, { recursive: true });

const plain = [];
for (const [name, component] of Object.entries(WANTED)) {
  const mark = marks[component];
  if (mark === undefined) throw new Error(`Devicons has no ${component}`);
  let drawn = renderToStaticMarkup(createElement(mark, { width: 24, height: 24 }));
  if (!drawn.startsWith("<svg")) throw new Error(`${component} is not drawn as an SVG`);
  // A mark of one colour takes the colour of the text around it: it is declared as a
  // picture that is tinted. One with colours of its own is shown as it is.
  const colours = new Set([...drawn.matchAll(/(?:fill|stroke|stop-color)="([^"]+)"/g)].map((found) => found[1]));
  colours.delete("none");
  colours.delete("currentColor");
  // Drawn in black for a light page: the one colour is the text's, whatever the page.
  const [only] = colours;
  if (colours.size === 1 && isDark(only)) {
    drawn = drawn.replaceAll(`"${only}"`, '"currentColor"');
    colours.clear();
  }
  if (colours.size === 0) plain.push(name);
  writeFileSync(join(out, `${name}.svg`), `${drawn}\n`);
}
console.log(`${Object.keys(WANTED).length} marks written to icons/brands`);
console.log(`of one colour (declare with tint = true): ${plain.join(", ") || "none"}`);
