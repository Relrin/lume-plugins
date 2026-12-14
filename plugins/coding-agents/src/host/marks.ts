/**
 * The marks of the agents, as drawings: the ones kept in `icons/brands`, drawn from
 * Devicons, and Pi's own from its press kit. The settings page draws them, and other
 * plugins are given them with what a new session can be, to draw beside an agent's
 * name. A drawing's `currentColor` is the text's; an agent with none has no mark.
 */

import antigravity from "../../icons/brands/antigravity.svg?raw";
import claudeCode from "../../icons/brands/claude-code.svg?raw";
import codex from "../../icons/brands/codex.svg?raw";
import copilot from "../../icons/brands/copilot.svg?raw";
import cursor from "../../icons/brands/cursor.svg?raw";
import gemini from "../../icons/brands/gemini.svg?raw";
import goose from "../../icons/brands/goose.svg?raw";
import opencode from "../../icons/brands/opencode.svg?raw";
import qwen from "../../icons/brands/qwen.svg?raw";
import pi from "../../icons/pi.svg?raw";

/** Each built-in agent's mark, by its id. */
export const AGENT_MARKS: Readonly<Record<string, string>> = {
  claude: claudeCode,
  codex,
  gemini,
  copilot,
  cursor,
  qwen,
  goose,
  opencode,
  antigravity,
  pi,
};

/** An agent's mark, by its id; none for an agent the user added. */
export function markOf(id: string): string | undefined {
  return Object.hasOwn(AGENT_MARKS, id) ? AGENT_MARKS[id] : undefined;
}
