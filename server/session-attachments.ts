import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

interface StoredAgentFile {
  id: string;
  provider?: string;
  cwd?: string;
  workspaceId?: string;
  title?: string | null;
  createdAt?: string;
  updatedAt?: string;
  lastActivityAt?: string;
  archivedAt?: string | null;
  background?: boolean;
  internal?: boolean;
  labels?: Record<string, string>;
  persistence?: {
    provider?: string;
    sessionId?: string;
    metadata?: {
      pluginProviderPersistence?: {
        data?: {
          sessionId?: string;
          conversationId?: string;
        };
      };
    };
  };
}

interface DialogueTurn {
  role: "User" | "Assistant";
  text: string;
}

export interface SessionSearchResult {
  id: string;
  title: string;
  subtitle: string;
}

const MAX_RESULTS = 25;
const MAX_TURNS = 10;
const MAX_TURN_CHARS = 1200;
const MAX_CONTEXT_CHARS = 8000;
const MIN_HIDDEN_ID_PREFIX_LEN = 6;
const ID_QUERY_PATTERN = /^[a-z0-9_-]+$/;

function getPaseoHome(): string {
  return process.env.PASEO_HOME || join(homedir(), ".paseo");
}

function isHiddenAgent(agent: StoredAgentFile): boolean {
  if (agent.background || agent.internal) return true;
  if (agent.labels?.["lark-inbox/assistant"] === "true") return true;
  if (agent.labels?.["lark-inbox/chat-id"]) return true;
  return false;
}

function extractAntigravityConvId(agent: StoredAgentFile): string | null {
  const meta = agent.persistence?.metadata?.pluginProviderPersistence?.data;
  if (meta?.sessionId) return meta.sessionId;
  if (meta?.conversationId) return meta.conversationId;
  const sid = agent.persistence?.sessionId;
  if (sid && sid.startsWith("plugin:")) {
    try {
      const parsed = JSON.parse(sid.slice("plugin:".length));
      if (typeof parsed?.data?.sessionId === "string") return parsed.data.sessionId;
      if (typeof parsed?.data?.conversationId === "string") return parsed.data.conversationId;
    } catch {
      // ignore
    }
  }
  return null;
}

function getSearchableIds(agent: StoredAgentFile): string[] {
  const ids: string[] = [agent.id];
  const rawSessionId = agent.persistence?.sessionId;
  if (rawSessionId && !rawSessionId.startsWith("plugin:")) {
    ids.push(rawSessionId);
  }
  const antigravityConvId = extractAntigravityConvId(agent);
  if (antigravityConvId) {
    ids.push(antigravityConvId);
  }
  return ids.map((id) => id.toLowerCase());
}

function matchesHiddenAgentIdQuery(agent: StoredAgentFile, query: string): boolean {
  if (!query || !ID_QUERY_PATTERN.test(query)) return false;
  return getSearchableIds(agent).some(
    (id) =>
      id === query ||
      (query.length >= MIN_HIDDEN_ID_PREFIX_LEN && id.startsWith(query)),
  );
}

function stripUserRequestWrapper(raw: string): string {
  return raw
    .replace(/^\s*<USER_REQUEST>\s*/i, "")
    .replace(/\s*<\/USER_REQUEST>\s*$/i, "")
    .trim();
}

function truncateText(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars)}\n... (truncated, ${clean.length} chars total)`;
}

function readAntigravityTranscript(convId: string): {
  turns: DialogueTurn[];
  transcriptPath: string;
} | null {
  const transcriptPath = join(
    homedir(),
    ".gemini",
    "antigravity-cli",
    "brain",
    convId,
    ".system_generated",
    "logs",
    "transcript.jsonl",
  );
  if (!existsSync(transcriptPath)) return null;

  try {
    const raw = readFileSync(transcriptPath, "utf8");
    const turns: DialogueTurn[] = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      let entry: Record<string, unknown>;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (entry.type === "USER_INPUT" && typeof entry.content === "string") {
        const text = stripUserRequestWrapper(entry.content);
        if (text) turns.push({ role: "User", text });
      } else if (entry.type === "PLANNER_RESPONSE" && typeof entry.content === "string") {
        const text = entry.content.trim();
        if (text) turns.push({ role: "Assistant", text });
      }
    }
    return { turns, transcriptPath };
  } catch {
    return null;
  }
}

function findCodexTranscriptFile(sessionId: string): string | null {
  const root = join(homedir(), ".codex", "sessions");
  if (!existsSync(root)) return null;

  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(".jsonl") && entry.name.includes(sessionId)) {
        return fullPath;
      }
    }
  }
  return null;
}

function readCodexTranscript(sessionId: string): {
  turns: DialogueTurn[];
  transcriptPath: string;
} | null {
  const transcriptPath = findCodexTranscriptFile(sessionId);
  if (!transcriptPath) return null;

  try {
    const raw = readFileSync(transcriptPath, "utf8");
    const turns: DialogueTurn[] = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      let entry: Record<string, unknown>;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      const payload = entry.payload as Record<string, unknown> | undefined;
      if (entry.type === "response_item" && payload?.type === "message") {
        const role = payload.role === "user" ? "User" : payload.role === "assistant" ? "Assistant" : null;
        if (!role) continue;
        const content = Array.isArray(payload.content) ? payload.content : [];
        const parts: string[] = [];
        for (const c of content) {
          if (c && typeof c === "object" && typeof (c as Record<string, unknown>).text === "string") {
            parts.push(String((c as Record<string, unknown>).text));
          }
        }
        const text = parts.join("\n").trim();
        if (text) turns.push({ role, text });
      }
    }
    return { turns, transcriptPath };
  } catch {
    return null;
  }
}

function formatTurnsForContext(turns: DialogueTurn[]): string {
  const recent = turns.slice(-MAX_TURNS);
  const blocks: string[] = [];
  let totalChars = 0;

  for (const turn of recent) {
    const block = `### ${turn.role}\n${truncateText(turn.text, MAX_TURN_CHARS)}`;
    if (totalChars + block.length > MAX_CONTEXT_CHARS && blocks.length > 0) {
      break;
    }
    blocks.push(block);
    totalChars += block.length;
  }
  return blocks.join("\n\n");
}

function formatRelativeAge(iso?: string): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return "刚刚";
  if (diffMin < 60) return `${diffMin}m前`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h前`;
  return `${Math.floor(diffHours / 24)}d前`;
}

function loadStoredAgents(): StoredAgentFile[] {
  const agentsRoot = join(getPaseoHome(), "agents");
  if (!existsSync(agentsRoot)) return [];

  const result: StoredAgentFile[] = [];
  let dirs: string[];
  try {
    dirs = readdirSync(agentsRoot);
  } catch {
    return [];
  }

  for (const dir of dirs) {
    const dirPath = join(agentsRoot, dir);
    try {
      if (!statSync(dirPath).isDirectory()) continue;
    } catch {
      continue;
    }
    let files: string[];
    try {
      files = readdirSync(dirPath);
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(readFileSync(join(dirPath, file), "utf8")) as StoredAgentFile;
        if (!parsed || typeof parsed.id !== "string") continue;
        result.push(parsed);
      } catch {
        continue;
      }
    }
  }

  result.sort((a, b) => {
    const ta = Date.parse(a.lastActivityAt || a.updatedAt || a.createdAt || "") || 0;
    const tb = Date.parse(b.lastActivityAt || b.updatedAt || b.createdAt || "") || 0;
    return tb - ta;
  });

  return result;
}

export function searchStoredSessions(rawQuery: string, excludeAgentId?: string): SessionSearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  const agents = loadStoredAgents().filter((a) => a.id !== excludeAgentId);

  const filtered = query
    ? agents.filter((agent) => {
        if (isHiddenAgent(agent)) {
          return matchesHiddenAgentIdQuery(agent, query);
        }
        const haystack = [
          agent.title ?? "",
          agent.cwd ?? "",
          agent.provider ?? "",
          ...getSearchableIds(agent),
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      })
    : agents.filter((agent) => !isHiddenAgent(agent));

  return filtered.slice(0, MAX_RESULTS).map((agent) => {
    const title = agent.title?.trim() || "(未命名会话)";
    const dirName = agent.cwd ? basename(agent.cwd) : "";
    const age = formatRelativeAge(agent.lastActivityAt || agent.updatedAt || agent.createdAt);
    const hiddenTag = isHiddenAgent(agent) ? " · 后台" : "";
    const statusTag = agent.archivedAt ? " · 已归档" : "";
    const subtitle =
      [dirName, agent.provider || "agent", age].filter(Boolean).join(" · ") +
      hiddenTag +
      statusTag;

    return {
      id: agent.id,
      title,
      subtitle,
    };
  });
}

export function buildAttachedSessionsContext(sessionIds: string[]): string {
  if (!sessionIds.length) return "";
  const agents = loadStoredAgents();
  const byId = new Map(agents.map((a) => [a.id, a]));
  const sections: string[] = [];

  for (const id of sessionIds) {
    const agent = byId.get(id);
    if (!agent) continue;

    const title = agent.title?.trim() || "(Untitled session)";
    const provider = agent.provider || "unknown";
    const cwd = agent.cwd || "";
    const lastActivity = agent.lastActivityAt || agent.updatedAt || agent.createdAt || "";

    let transcriptResult: { turns: DialogueTurn[]; transcriptPath: string } | null = null;
    if (provider === "antigravity") {
      const convId = extractAntigravityConvId(agent);
      if (convId) transcriptResult = readAntigravityTranscript(convId);
    } else if (provider === "codex" && agent.persistence?.sessionId) {
      transcriptResult = readCodexTranscript(agent.persistence.sessionId);
    }

    const lines: string[] = [
      `# Referenced Paseo Session`,
      `- Title: ${title}`,
      `- Paseo Agent ID: ${agent.id}`,
      `- Provider: ${provider}`,
      `- Working Directory: ${cwd}`,
      `- Last Activity: ${lastActivity}`,
    ];
    if (transcriptResult?.transcriptPath) {
      lines.push(`- Full Transcript Path: ${transcriptResult.transcriptPath}`);
    }
    lines.push("");

    if (transcriptResult && transcriptResult.turns.length > 0) {
      lines.push(
        `## Recent Conversation Excerpt (latest ${Math.min(transcriptResult.turns.length, MAX_TURNS)} of ${transcriptResult.turns.length} messages)`,
      );
      lines.push("");
      lines.push(formatTurnsForContext(transcriptResult.turns));
    } else {
      lines.push(
        `> No local transcript excerpt was extracted automatically. Call \`get_agent_activity(agentId="${agent.id}")\` to inspect this session's recent timeline.`,
      );
    }

    sections.push(lines.join("\n"));
  }

  return sections.join("\n\n---\n\n");
}
