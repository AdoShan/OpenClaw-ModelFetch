export type AgentConfigEntryLike = {
  modelPolicy?: {
    allow?: unknown;
  };
  models?: Record<string, Record<string, unknown> | undefined>;
  [key: string]: unknown;
};

type AgentConfigLike = {
  agents?: {
    entries?: Record<string, AgentConfigEntryLike | undefined>;
    list?: (AgentConfigEntryLike & { id?: string })[];
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read configured Agent entries, using the runtime list only as a legacy fallback. */
export function listConfiguredAgentEntries(
  config: unknown,
): { id: string; entry: AgentConfigEntryLike }[] {
  const agents = (config as AgentConfigLike | undefined)?.agents;
  if (!agents) return [];

  if (isRecord(agents.entries)) {
    const entries = Object.entries(agents.entries)
      .filter(([id, entry]) => id.trim().length > 0 && isRecord(entry))
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([id, entry]) => ({ id, entry: entry as AgentConfigEntryLike }));
    if (entries.length > 0 || !Array.isArray(agents.list)) return entries;
  }

  if (!Array.isArray(agents.list)) return [];
  const entries: { id: string; entry: AgentConfigEntryLike }[] = [];
  for (const entry of agents.list) {
    if (!isRecord(entry)) continue;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id) continue;
    entries.push({ id, entry: entry as AgentConfigEntryLike });
  }
  return entries.sort((left, right) => left.id.localeCompare(right.id));
}
