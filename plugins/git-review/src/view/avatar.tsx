/** Who an agent is, at a glance: its sign in a circle of its colour. */

/** The signs agents are known by; one without a sign is its name's first letter. */
const SIGNS: Readonly<Record<string, string>> = { claude: "✳", codex: "◎", opencode: "▢", pi: "π" };

export function AgentAvatar({ agent, label, small = false }: { agent: string | undefined; label: string; small?: boolean }) {
  const known = agent !== undefined && agent in SIGNS ? agent : undefined;
  return (
    <span className="rv-av" data-agent={known ?? "other"} data-small={small ? "" : undefined} aria-hidden="true">
      {known === undefined ? ([...label][0] ?? "?").toUpperCase() : SIGNS[known]}
    </span>
  );
}
