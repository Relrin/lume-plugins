/**
 * The marks of the agents and of the places their models are run, on a quiet tile so
 * each reads in a light and in a dark window. The drawings are the ones kept in
 * `icons/brands`, drawn from Devicons, and Pi's own from its press kit; a mark of one
 * colour takes the text's. An agent with no mark is known by a letter.
 */

import anthropic from "../../../icons/brands/anthropic.svg?raw";
import antigravity from "../../../icons/brands/antigravity.svg?raw";
import azure from "../../../icons/brands/azure.svg?raw";
import bedrock from "../../../icons/brands/bedrock.svg?raw";
import claudeCode from "../../../icons/brands/claude-code.svg?raw";
import codex from "../../../icons/brands/codex.svg?raw";
import copilot from "../../../icons/brands/copilot.svg?raw";
import cursor from "../../../icons/brands/cursor.svg?raw";
import gemini from "../../../icons/brands/gemini.svg?raw";
import github from "../../../icons/brands/github.svg?raw";
import google from "../../../icons/brands/google.svg?raw";
import goose from "../../../icons/brands/goose.svg?raw";
import ollama from "../../../icons/brands/ollama.svg?raw";
import openai from "../../../icons/brands/openai.svg?raw";
import opencode from "../../../icons/brands/opencode.svg?raw";
import openrouter from "../../../icons/brands/openrouter.svg?raw";
import qwen from "../../../icons/brands/qwen.svg?raw";
import vertex from "../../../icons/brands/vertex.svg?raw";
import pi from "../../../icons/pi.svg?raw";
import { cx } from "../common.tsx";

const AGENTS: Readonly<Record<string, string>> = {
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

const PROVIDERS: Readonly<Record<string, string>> = {
  anthropic,
  openai,
  bedrock,
  vertex,
  azure,
  google,
  github,
  openrouter,
  ollama,
  cursor,
  qwen,
};

export type BrandSize = "md" | "sm" | "xs";

function Tile({
  drawing,
  letter,
  size,
  off,
  className,
}: {
  drawing: string | undefined;
  letter: string;
  size: BrandSize;
  off?: boolean | undefined;
  className?: string | undefined;
}) {
  const names = cx("cs-ico", size !== "md" && size, off && "off", className);
  if (drawing === undefined) {
    return (
      <span className={cx(names, "letter")} aria-hidden="true">
        {letter}
      </span>
    );
  }
  // The drawings are the plugin's own files, read when it was built.
  return <span className={names} aria-hidden="true" dangerouslySetInnerHTML={{ __html: drawing }} />;
}

/** An agent's mark, by its id; a letter of its name where it has none. */
export function AgentMark({
  id,
  label,
  size = "md",
  off,
  className,
}: {
  id: string;
  label: string;
  size?: BrandSize;
  off?: boolean | undefined;
  className?: string | undefined;
}) {
  return (
    <Tile
      drawing={AGENTS[id]}
      letter={(label.trim()[0] ?? "?").toUpperCase()}
      size={size}
      off={off}
      className={className}
    />
  );
}

/** The mark of a place models are run, by its name in a profile. */
export function ProviderMark({ id, name, size = "sm", className }: { id: string; name: string; size?: BrandSize; className?: string }) {
  return <Tile drawing={PROVIDERS[id]} letter={(name.trim()[0] ?? "?").toUpperCase()} size={size} className={className} />;
}

/** How much of an effort's four steps is filled. */
export function EffortBars({ level }: { level: number }) {
  return (
    <span className="cs-eff" aria-hidden="true">
      {[1, 2, 3, 4].map((step) => (
        <i key={step} className={step <= level ? "on" : undefined} />
      ))}
    </span>
  );
}
