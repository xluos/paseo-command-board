import type { PaseoApi } from "@getpaseo/client";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  archiveAgentRpc,
  boardWatch,
  dismissAttentionRpc,
  feishuApproveRpc,
  feishuDeleteRpc,
  feishuIgnoreRpc,
  feishuReactRpc,
  feishuReviseRpc,
  feishuUntrackRpc,
  getAgentComposerMetaRpc,
  getAgentMessagesRpc,
  getBoardSnapshotRpc,
  markAutoRepliedReadRpc,
  respondPermissionRpc,
  searchSessionsRpc,
  sendAgentReplyRpc,
  togglePinRpc,
  type AgentLiveActivityItem,
  type AgentTimelinePreviewItem,
  type BoardAgentCard,
  type BoardFeishuItem,
  type BoardOutboundItem,
  type BoardProject,
  type BoardSnapshot,
  type PendingPermissionItem,
} from "./shared/contracts";
import {
  buildAttachedSessionsContext,
  searchStoredSessions,
} from "./server/session-attachments";

const LARKX_DIR = path.join(os.homedir(), ".larkx");
const LARK_INBOX_STATE_PATH = path.join(LARKX_DIR, "paseo_lark_inbox_state.json");
const LARK_OUTBOUND_PATH = path.join(LARKX_DIR, "paseo_outbound_inquiries.json");
const LARK_INBOX_SOCK_PATH = path.join(LARKX_DIR, "paseo_lark_inbox.sock");
const BOARD_DATA_DIR = path.join(os.homedir(), ".paseo", "plugin-data", "command-board");
const BOARD_STATE_PATH = path.join(BOARD_DATA_DIR, "state.json");

interface LocalBoardState {
  readAutoReplyIds: string[];
  readAllBefore: number;
  pinnedAgentIds: string[];
  dismissedAttention: Record<string, number>;
}

function defaultBoardState(): LocalBoardState {
  return {
    readAutoReplyIds: [],
    // First-time boot: treat auto-replies older than 24h as already read so the badge highlights recent ones
    readAllBefore: Date.now() - 24 * 60 * 60 * 1000,
    pinnedAgentIds: [],
    dismissedAttention: {},
  };
}

function loadLocalState(): LocalBoardState {
  try {
    if (!fs.existsSync(BOARD_STATE_PATH)) {
      const init = defaultBoardState();
      saveLocalState(init);
      return init;
    }
    const raw = JSON.parse(fs.readFileSync(BOARD_STATE_PATH, "utf8")) as Partial<LocalBoardState>;
    const dismissedAttention: Record<string, number> = {};
    if (raw.dismissedAttention && typeof raw.dismissedAttention === "object") {
      for (const [k, v] of Object.entries(raw.dismissedAttention)) {
        if (typeof v === "number" && Number.isFinite(v)) {
          dismissedAttention[k] = v;
        }
      }
    }
    return {
      readAutoReplyIds: Array.isArray(raw.readAutoReplyIds)
        ? raw.readAutoReplyIds.filter((x): x is string => typeof x === "string").slice(-500)
        : [],
      readAllBefore:
        typeof raw.readAllBefore === "number"
          ? raw.readAllBefore
          : Date.now() - 24 * 60 * 60 * 1000,
      pinnedAgentIds: Array.isArray(raw.pinnedAgentIds)
        ? raw.pinnedAgentIds.filter((x): x is string => typeof x === "string")
        : [],
      dismissedAttention,
    };
  } catch {
    return defaultBoardState();
  }
}

function saveLocalState(state: LocalBoardState): void {
  try {
    fs.mkdirSync(BOARD_DATA_DIR, { recursive: true });
    fs.writeFileSync(BOARD_STATE_PATH, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // ignore disk errors
  }
}

function safeReadJson<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const content = fs.readFileSync(filePath, "utf8");
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

function stripWatermark(text: string): string {
  return text.replace(/[\u200B\u2060]/g, "").trim();
}

function basenameSafe(dirPath: string): string {
  if (!dirPath) return "未分组";
  const cleaned = dirPath.replace(/\/+$/, "");
  const base = path.basename(cleaned);
  return base || cleaned;
}

function toIsoString(val: unknown): string {
  if (typeof val === "string" && val.length > 0) return val;
  if (typeof val === "number" && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  return new Date(0).toISOString();
}

function readFeishuData(localState: LocalBoardState): {
  feishuPending: BoardFeishuItem[];
  feishuAutoReplied: BoardFeishuItem[];
  feishuOutbound: BoardOutboundItem[];
} {
  const readSet = new Set(localState.readAutoReplyIds);
  const inboxJson = safeReadJson<{ drafts?: unknown[] }>(LARK_INBOX_STATE_PATH);
  const rawDrafts = Array.isArray(inboxJson?.drafts) ? inboxJson.drafts : [];

  const feishuPending: BoardFeishuItem[] = [];
  const feishuAutoReplied: BoardFeishuItem[] = [];

  for (const raw of rawDrafts) {
    if (!raw || typeof raw !== "object") continue;
    const d = raw as Record<string, unknown>;
    const id = typeof d.id === "string" ? d.id : "";
    if (!id) continue;

    const status = typeof d.status === "string" ? d.status : "unknown";
    const autoReplied = Boolean(d.autoReplied);
    const isPending = status === "pending" || status === "processing";

    if (!isPending && !autoReplied) continue;

    const rawMsgs = Array.isArray(d.messages) ? d.messages : [];
    const messages = rawMsgs
      .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object"))
      .map((m) => ({
        msgId: typeof m.msgId === "string" ? m.msgId : "",
        senderName: typeof m.senderName === "string" ? m.senderName : "",
        content:
          typeof m.content === "string"
            ? stripWatermark(m.content)
            : typeof m.text === "string"
              ? stripWatermark(m.text)
              : "",
        timestamp: typeof m.timestamp === "number" ? m.timestamp : undefined,
        atMe: typeof m.atMe === "boolean" ? m.atMe : undefined,
      }));

    const createdAt = typeof d.createdAt === "number" ? d.createdAt : 0;
    const updatedAt = typeof d.updatedAt === "number" ? d.updatedAt : createdAt;
    const resolvedAt = typeof d.resolvedAt === "number" ? d.resolvedAt : undefined;
    const effectiveTs = resolvedAt || updatedAt || createdAt;

    const item: BoardFeishuItem = {
      id,
      status,
      chatId: typeof d.chatId === "string" ? d.chatId : "",
      chatName: typeof d.chatName === "string" && d.chatName ? d.chatName : String(d.chatId || "未知会话"),
      chatType: typeof d.chatType === "string" ? d.chatType : "unknown",
      replyMode: typeof d.replyMode === "string" ? d.replyMode : "direct",
      latestMsgId: typeof d.latestMsgId === "string" ? d.latestMsgId : "",
      messages,
      draftText: typeof d.draftText === "string" ? stripWatermark(d.draftText) : "",
      reasoning: typeof d.reasoning === "string" ? d.reasoning.trim() : "",
      suggestedAction: typeof d.suggestedAction === "string" ? d.suggestedAction : "reply",
      decision: typeof d.decision === "string" ? d.decision : undefined,
      confidence: typeof d.confidence === "string" ? d.confidence : undefined,
      needsOwnerFollowUp: Boolean(d.needsOwnerFollowUp),
      autoReplied,
      agentId: typeof d.agentId === "string" ? d.agentId : "",
      createdAt,
      updatedAt,
      resolvedAt,
      isRead: autoReplied ? readSet.has(id) || effectiveTs <= localState.readAllBefore : false,
    };

    if (isPending) {
      feishuPending.push(item);
    }
    if (autoReplied) {
      feishuAutoReplied.push(item);
    }
  }

  feishuPending.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  feishuAutoReplied.sort(
    (a, b) => (b.resolvedAt || b.updatedAt || b.createdAt) - (a.resolvedAt || a.updatedAt || a.createdAt),
  );

  const outboundJson = safeReadJson<{ inquiries?: unknown[] }>(LARK_OUTBOUND_PATH);
  const rawInquiries = Array.isArray(outboundJson?.inquiries) ? outboundJson.inquiries : [];
  const feishuOutbound: BoardOutboundItem[] = [];
  for (const raw of rawInquiries) {
    if (!raw || typeof raw !== "object") continue;
    const q = raw as Record<string, unknown>;
    if (q.resolvedAt || q.status === "resolved" || q.status === "closed") continue;
    feishuOutbound.push({
      id: typeof q.id === "string" ? q.id : String(q.chatId || Math.random()),
      chatId: typeof q.chatId === "string" ? q.chatId : "",
      chatName: typeof q.chatName === "string" && q.chatName ? q.chatName : String(q.chatId || "飞书外发"),
      questionText: typeof q.questionText === "string" ? q.questionText : typeof q.text === "string" ? q.text : "",
      agentId: typeof q.agentId === "string" ? q.agentId : "",
      createdAt: typeof q.createdAt === "number" ? q.createdAt : 0,
    });
  }

  return {
    feishuPending,
    feishuAutoReplied: feishuAutoReplied.slice(0, 80),
    feishuOutbound,
  };
}

async function buildBoardSnapshot(paseo: PaseoApi): Promise<BoardSnapshot> {
  const localState = loadLocalState();
  const pinnedSet = new Set(localState.pinnedAgentIds);

  const [projectsRes, workspacesRes, agentsRes] = await Promise.all([
    paseo.projects.list().catch(() => null),
    paseo.workspaces.list({ page: { limit: 200 } }).catch(() => null),
    paseo.agents.list({ page: { limit: 200 } }).catch(() => null),
  ]);

  const projectMap = new Map<string, BoardProject>();
  const rawProjects = Array.isArray(projectsRes?.projects) ? projectsRes.projects : [];

  for (const raw of rawProjects) {
    if (!raw || typeof raw !== "object") continue;
    const p = raw as unknown as Record<string, unknown>;
    const id =
      (typeof p.projectId === "string" && p.projectId) ||
      (typeof p.id === "string" && p.id) ||
      (typeof p.projectKey === "string" && p.projectKey) ||
      "";
    const name =
      (typeof p.projectCustomName === "string" && p.projectCustomName) ||
      (typeof p.projectDisplayName === "string" && p.projectDisplayName) ||
      (typeof p.name === "string" && p.name) ||
      (typeof p.projectRootPath === "string" && basenameSafe(p.projectRootPath)) ||
      id;
    if (id) {
      projectMap.set(id, { id, name });
    }
    if (typeof p.projectKey === "string" && p.projectKey && p.projectKey !== id) {
      projectMap.set(p.projectKey, { id: p.projectKey, name });
    }
  }

  const workspaceMap = new Map<
    string,
    { id: string; name: string; projectId: string; projectName: string; cwd: string; archived: boolean }
  >();
  const rawWorkspaces = Array.isArray(workspacesRes?.entries) ? workspacesRes.entries : [];
  for (const raw of rawWorkspaces) {
    const w = raw as unknown as Record<string, unknown>;
    const id = typeof w.id === "string" ? w.id : "";
    if (!id) continue;
    const archived = Boolean(w.archivedAt);
    const cwd = typeof w.directory === "string" ? w.directory : typeof w.cwd === "string" ? w.cwd : "";
    const name =
      typeof w.title === "string" && w.title.trim()
        ? w.title.trim()
        : typeof w.name === "string" && w.name.trim()
          ? w.name.trim()
          : basenameSafe(cwd);
    const projectId = typeof w.projectId === "string" && w.projectId ? w.projectId : cwd || "default";
    const projectName = projectMap.get(projectId)?.name || basenameSafe(cwd);
    if (!projectMap.has(projectId)) {
      projectMap.set(projectId, { id: projectId, name: projectName });
    }
    workspaceMap.set(id, { id, name, projectId, projectName, cwd, archived });
  }

  const agents: BoardAgentCard[] = [];
  const rawAgents = Array.isArray(agentsRes?.entries) ? agentsRes.entries : [];
  for (const rawEntry of rawAgents) {
    const entry = rawEntry as unknown as Record<string, unknown>;
    const snap = (entry.agent && typeof entry.agent === "object"
      ? entry.agent
      : entry) as Record<string, unknown>;
    const id = typeof snap.id === "string" ? snap.id : "";
    if (!id) continue;
    if (snap.archivedAt) continue;

    const workspaceId = typeof snap.workspaceId === "string" ? snap.workspaceId : "";
    const ws = workspaceId ? workspaceMap.get(workspaceId) : undefined;
    if (ws?.archived) continue;

    const cwd = typeof snap.cwd === "string" ? snap.cwd : ws?.cwd || "";
    const entryProject = (entry.project && typeof entry.project === "object"
      ? entry.project
      : null) as Record<string, unknown> | null;

    const projectId =
      (typeof entryProject?.projectKey === "string" && entryProject.projectKey) ||
      (typeof entryProject?.id === "string" && entryProject.id) ||
      ws?.projectId ||
      cwd ||
      "default";

    const projectName =
      (typeof entryProject?.name === "string" && entryProject.name) ||
      projectMap.get(projectId)?.name ||
      ws?.projectName ||
      basenameSafe(cwd);

    if (!projectMap.has(projectId)) {
      projectMap.set(projectId, { id: projectId, name: projectName });
    }

    const rawPerms = Array.isArray(snap.pendingPermissions) ? snap.pendingPermissions : [];
    const pendingPermissions: PendingPermissionItem[] = rawPerms
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
      .map((p) => ({
        id: typeof p.id === "string" ? p.id : "",
        name: typeof p.name === "string" ? p.name : "权限请求",
        title: typeof p.title === "string" ? p.title : undefined,
        description: typeof p.description === "string" ? p.description : undefined,
      }))
      .filter((p) => p.id.length > 0);

    const status = typeof snap.status === "string" ? snap.status : "idle";
    const lastError = typeof snap.lastError === "string" && snap.lastError ? snap.lastError : undefined;
    const updatedAtIso = toIsoString(snap.updatedAt || snap.lastActivityAt || snap.createdAt);
    const updatedAtMs = Date.parse(updatedAtIso) || 0;
    const dismissedAt = localState.dismissedAttention[id] ?? 0;
    const entryRequiresAttention = Boolean(entry.requiresAttention || snap.requiresAttention);
    const isDismissed =
      dismissedAt > 0 &&
      updatedAtMs <= dismissedAt &&
      pendingPermissions.length === 0 &&
      status !== "error";
    const requiresAttention =
      pendingPermissions.length > 0 ||
      status === "error" ||
      (entryRequiresAttention && !isDismissed);

    let attentionReason: string | undefined;
    if (pendingPermissions.length > 0) {
      attentionReason = `等待审批 (${pendingPermissions.length})`;
    } else if (status === "error") {
      attentionReason = "运行出错";
    } else if (entryRequiresAttention) {
      attentionReason = "等你查看/回复";
    }

    const title =
      (typeof snap.title === "string" && snap.title.trim()) ||
      (typeof snap.name === "string" && snap.name.trim()) ||
      `会话 ${id.slice(0, 7)}`;

    const provider = typeof snap.provider === "string" ? snap.provider : "";
    const model = typeof snap.model === "string" ? snap.model : undefined;
    const isBackground = Boolean(snap.background || snap.isBackground);

    agents.push({
      id,
      title,
      status,
      provider,
      model,
      workspaceId,
      workspaceName: ws?.name || basenameSafe(cwd),
      projectId,
      projectName,
      cwd,
      requiresAttention,
      attentionReason,
      lastError,
      pendingPermissions,
      updatedAt: updatedAtIso,
      createdAt: toIsoString(snap.createdAt),
      pinned: pinnedSet.has(id),
      isBackground,
    });
  }

  agents.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });

  const { feishuPending, feishuAutoReplied, feishuOutbound } = readFeishuData(localState);

  let attentionAgents = 0;
  let runningAgents = 0;
  let idleAgents = 0;
  for (const a of agents) {
    if (a.requiresAttention) {
      attentionAgents++;
    } else if (a.status === "running" || a.status === "initializing") {
      runningAgents++;
    } else {
      idleAgents++;
    }
  }

  const feishuUnreadAutoReplied = feishuAutoReplied.filter((x) => !x.isRead).length;
  // Only truly actionable items count toward badgeTotal (pending agents + pending Feishu confirmations)
  const badgeTotal = attentionAgents + feishuPending.length;

  const projects = Array.from(projectMap.values()).sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  return {
    updatedAt: Date.now(),
    projects,
    agents,
    feishuPending,
    feishuAutoReplied,
    feishuOutbound,
    counts: {
      attentionAgents,
      runningAgents,
      idleAgents,
      feishuPending: feishuPending.length + feishuOutbound.length,
      feishuAutoReplied: feishuAutoReplied.length,
      feishuUnreadAutoReplied,
      badgeTotal,
    },
  };
}

function summarizeToolDetail(item: Record<string, unknown>): string {
  const detail = item.detail && typeof item.detail === "object"
    ? (item.detail as Record<string, unknown>)
    : null;
  if (!detail) return "";
  const input = detail.input && typeof detail.input === "object"
    ? (detail.input as Record<string, unknown>)
    : null;
  const candidates = [
    input?.toolSummary,
    detail.command,
    detail.path,
    detail.filePath,
    detail.query,
    detail.pattern,
    detail.url,
    detail.description,
    input?.CommandLine,
    input?.Path,
    input?.query,
    input?.Prompt,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) {
      const cleaned = c.replace(/\s+/g, " ").trim();
      return cleaned.length > 100 ? `${cleaned.slice(0, 100)}…` : cleaned;
    }
  }
  return "";
}

function extractTimelineAndActivity(payload: unknown): {
  items: AgentTimelinePreviewItem[];
  activity: AgentLiveActivityItem[];
} {
  if (!payload || typeof payload !== "object") return { items: [], activity: [] };
  const p = payload as Record<string, unknown>;
  const entries = Array.isArray(p.entries)
    ? p.entries
    : Array.isArray(p.items)
      ? p.items
      : [];

  const result: AgentTimelinePreviewItem[] = [];
  let lastUserIdx = -1;
  for (let i = 0; i < entries.length; i++) {
    const raw = entries[i];
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const item = (entry.item && typeof entry.item === "object" ? entry.item : entry) as Record<
      string,
      unknown
    >;
    const type = typeof item.type === "string" ? item.type : "";
    const ts =
      typeof entry.timestamp === "string"
        ? entry.timestamp
        : typeof item.timestamp === "string"
          ? item.timestamp
          : undefined;
    const id = String(entry.seq ?? item.id ?? i);

    if (type === "user_message" || type === "assistant_message") {
      if (type === "user_message") lastUserIdx = i;
      const text = typeof item.text === "string" ? item.text.trim() : "";
      if (!text) continue;
      result.push({
        id,
        role: type === "user_message" ? "user" : "assistant",
        text: text.length > 8000 ? `${text.slice(0, 8000)}…` : text,
        timestamp: ts,
      });
    } else if (type === "error") {
      const msg = typeof item.message === "string" ? item.message : "发生错误";
      result.push({
        id,
        role: "system",
        text: msg,
        timestamp: ts,
      });
    }
  }

  // Extract live progress items from the current turn (after the latest user_message)
  const activity: AgentLiveActivityItem[] = [];
  const startIdx = lastUserIdx >= 0 ? lastUserIdx + 1 : Math.max(0, entries.length - 12);
  for (let i = startIdx; i < entries.length; i++) {
    const raw = entries[i];
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const item = (entry.item && typeof entry.item === "object" ? entry.item : entry) as Record<
      string,
      unknown
    >;
    const type = typeof item.type === "string" ? item.type : "";
    const ts =
      typeof entry.timestamp === "string"
        ? entry.timestamp
        : typeof item.timestamp === "string"
          ? item.timestamp
          : undefined;
    const id = String(entry.seq ?? item.id ?? item.callId ?? i);

    if (type === "tool_call") {
      const name = typeof item.name === "string" && item.name ? item.name : "tool";
      const rawStatus = typeof item.status === "string" ? item.status : "running";
      const status =
        rawStatus === "running" ||
        rawStatus === "completed" ||
        rawStatus === "failed" ||
        rawStatus === "canceled"
          ? rawStatus
          : "running";
      const detail = summarizeToolDetail(item);
      activity.push({
        id,
        kind: "tool",
        label: name,
        ...(detail ? { detail } : {}),
        status,
        timestamp: ts,
      });
    } else if (type === "reasoning") {
      const text = typeof item.text === "string" ? item.text.replace(/\s+/g, " ").trim() : "";
      if (!text) continue;
      activity.push({
        id,
        kind: "reasoning",
        label: "思考中",
        detail: text.length > 140 ? `${text.slice(0, 140)}…` : text,
        timestamp: ts,
      });
    } else if (type === "todo" && Array.isArray(item.items)) {
      const todos = item.items as Array<Record<string, unknown>>;
      const active = todos.find((t) => t?.status === "in_progress") ?? todos.find((t) => !t?.completed);
      const doneCount = todos.filter((t) => t?.completed || t?.status === "completed").length;
      if (todos.length > 0) {
        const activeText =
          typeof active?.activeForm === "string" && active.activeForm
            ? active.activeForm
            : typeof active?.text === "string"
              ? active.text
              : "";
        activity.push({
          id,
          kind: "todo",
          label: `步骤进度 (${doneCount}/${todos.length})`,
          ...(activeText ? { detail: activeText.slice(0, 100) } : {}),
          status: doneCount === todos.length ? "completed" : "running",
          timestamp: ts,
        });
      }
    } else if (type === "compaction") {
      const st = item.status === "completed" ? "completed" : "running";
      activity.push({
        id,
        kind: "compaction",
        label: st === "completed" ? "上下文压缩完成" : "正在压缩上下文...",
        status: st,
        timestamp: ts,
      });
    }
  }

  return {
    items: result,
    activity: activity.slice(-8),
  };
}

export default function register(server: PluginServerContext) {
  const watchers = new Set<() => void>();
  const notifyAll = () => {
    for (const fn of watchers) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
  };

  server.handle(getBoardSnapshotRpc, async (_input, context) => {
    return buildBoardSnapshot(context.paseo);
  });

  server.handle(boardWatch, async (_input, context) => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let queued = false;

    const pushNow = async () => {
      if (closed || context.signal.aborted) return;
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      try {
        const snapshot = await buildBoardSnapshot(context.paseo);
        if (!closed && !context.signal.aborted) {
          await context.push(snapshot);
        }
      } catch {
        // ignore transient errors
      } finally {
        inFlight = false;
        if (queued && !closed && !context.signal.aborted) {
          queued = false;
          schedulePush(300);
        }
      }
    };

    const schedulePush = (delayMs = 400) => {
      if (closed || context.signal.aborted) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void pushNow();
      }, delayMs);
    };

    const trigger = () => schedulePush(350);
    watchers.add(trigger);

    const unsubAgents = context.paseo.agents.subscribe(() => schedulePush(450));
    const unsubWorkspaces = context.paseo.workspaces.subscribe(() => schedulePush(450));

    let fsWatcher: fs.FSWatcher | null = null;
    try {
      if (fs.existsSync(LARKX_DIR)) {
        fsWatcher = fs.watch(LARKX_DIR, (_eventType, filename) => {
          if (
            !filename ||
            filename.includes("paseo_lark_inbox_state") ||
            filename.includes("paseo_outbound_inquiries")
          ) {
            schedulePush(500);
          }
        });
      }
    } catch {
      fsWatcher = null;
    }

    const interval = setInterval(() => {
      void pushNow();
    }, 15_000);

    await pushNow();

    await new Promise<void>((resolve) => {
      if (context.signal.aborted) {
        resolve();
        return;
      }
      context.signal.addEventListener("abort", () => resolve(), { once: true });
    });

    closed = true;
    watchers.delete(trigger);
    if (timer) clearTimeout(timer);
    clearInterval(interval);
    unsubAgents();
    unsubWorkspaces();
    try {
      fsWatcher?.close();
    } catch {
      // ignore
    }
  });

  server.handle(getAgentMessagesRpc, async (input, context) => {
    try {
      const ref = context.paseo.agents.ref(input.agentId);
      const [payload, snapRes] = await Promise.all([
        ref.timeline.refetch({
          direction: "tail",
          limit: Math.max(input.limit, 40),
        }),
        ref.refresh().catch(() => null),
      ]);
      const snap = (snapRes as unknown as { agent?: Record<string, unknown> } | null)?.agent ??
        (ref.current() as unknown as Record<string, unknown> | null);
      const status = typeof snap?.status === "string" ? snap.status : undefined;
      const { items, activity } = extractTimelineAndActivity(payload);
      return {
        agentId: input.agentId,
        status,
        items,
        activity,
      };
    } catch {
      return {
        agentId: input.agentId,
        items: [],
        activity: [],
      };
    }
  });

  server.handle(getAgentComposerMetaRpc, async (input, context) => {
    const ref = context.paseo.agents.ref(input.agentId);
    const [refreshed, cmdRes] = await Promise.all([
      ref.refresh().catch(() => null),
      ref.commands().catch(() => null),
    ]);

    const snap = (refreshed as unknown as { agent?: Record<string, unknown> } | null)?.agent ??
      (ref.current() as unknown as Record<string, unknown> | null);

    const rawModes = Array.isArray(snap?.availableModes) ? snap.availableModes : [];
    const modes: Array<{ id: string; label: string }> = [];
    for (const m of rawModes) {
      if (!m || typeof m !== "object") continue;
      const obj = m as Record<string, unknown>;
      const id = typeof obj.id === "string" ? obj.id : "";
      const label =
        (typeof obj.label === "string" && obj.label) ||
        (typeof obj.name === "string" && obj.name) ||
        id;
      if (id) modes.push({ id, label });
    }

    const currentModeId =
      typeof snap?.currentModeId === "string"
        ? snap.currentModeId
        : typeof snap?.modeId === "string"
          ? snap.modeId
          : undefined;

    const rawCmds = Array.isArray((cmdRes as unknown as { commands?: unknown[] } | null)?.commands)
      ? ((cmdRes as unknown as { commands: unknown[] }).commands)
      : [];
    const commands: Array<{ name: string; description?: string }> = [];
    for (const c of rawCmds) {
      if (!c || typeof c !== "object") continue;
      const obj = c as Record<string, unknown>;
      const name = typeof obj.name === "string" ? obj.name : "";
      if (!name) continue;
      commands.push({
        name,
        description: typeof obj.description === "string" ? obj.description : undefined,
      });
    }

    return {
      agentId: input.agentId,
      currentModeId,
      modes,
      commands: commands.slice(0, 60),
    };
  });

  server.handle(searchSessionsRpc, async (input) => {
    return {
      items: searchStoredSessions(input.query, input.excludeAgentId),
    };
  });

  server.handle(sendAgentReplyRpc, async (input, context) => {
    try {
      const userText = input.text.trim();
      const images = input.images && input.images.length > 0 ? input.images : undefined;
      const attachedCtx =
        input.attachedSessionIds && input.attachedSessionIds.length > 0
          ? buildAttachedSessionsContext(input.attachedSessionIds)
          : "";

      if (!userText && !images && !attachedCtx) {
        return { ok: false, error: "消息、图片或引用会话不能同时为空" };
      }

      const finalText = attachedCtx
        ? `${attachedCtx}\n\n---\n\n${userText || "请参考以上历史会话上下文。"}`
        : userText || " ";

      await context.paseo.agents.ref(input.agentId).send(finalText, {
        ...(input.sessionMode ? { sessionMode: input.sessionMode } : {}),
        ...(images ? { images } : {}),
      });
      notifyAll();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  server.handle(respondPermissionRpc, async (input, context) => {
    try {
      await context.paseo.agents.ref(input.agentId).respondToPermission({
        requestId: input.requestId,
        response:
          input.behavior === "allow"
            ? { behavior: "allow" }
            : { behavior: "deny", message: "用户在工作台看板中拒绝了该请求" },
      });
      notifyAll();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  server.handle(archiveAgentRpc, async (input, context) => {
    try {
      await context.paseo.agents.ref(input.agentId).archive();
      notifyAll();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  server.handle(markAutoRepliedReadRpc, async (input) => {
    const state = loadLocalState();
    if (input.all) {
      state.readAllBefore = Date.now();
    }
    if (Array.isArray(input.ids) && input.ids.length > 0) {
      const merged = new Set([...state.readAutoReplyIds, ...input.ids]);
      state.readAutoReplyIds = Array.from(merged).slice(-500);
    }
    saveLocalState(state);
    notifyAll();
    return { ok: true };
  });

  server.handle(togglePinRpc, async (input) => {
    const state = loadLocalState();
    const set = new Set(state.pinnedAgentIds);
    let pinned = false;
    if (set.has(input.agentId)) {
      set.delete(input.agentId);
      pinned = false;
    } else {
      set.add(input.agentId);
      pinned = true;
    }
    state.pinnedAgentIds = Array.from(set);
    saveLocalState(state);
    notifyAll();
    return { ok: true, pinned };
  });

  server.handle(dismissAttentionRpc, async (input) => {
    const state = loadLocalState();
    state.dismissedAttention[input.agentId] = Date.now();
    // Prune entries older than 30 days to keep state file small
    const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
    for (const [k, v] of Object.entries(state.dismissedAttention)) {
      if (v < cutoff) delete state.dismissedAttention[k];
    }
    saveLocalState(state);
    notifyAll();
    return { ok: true };
  });

  const callLarkInboxIpc = (
    payload: Record<string, unknown>,
  ): Promise<{ ok: boolean; error?: string | null; removedCount?: number }> =>
    new Promise((resolve) => {
      if (!fs.existsSync(LARK_INBOX_SOCK_PATH)) {
        resolve({ ok: false, error: "lark-inbox 插件未就绪（请先重载 lark-inbox）" });
        return;
      }
      const body = JSON.stringify(payload);
      const req = http.request(
        {
          socketPath: LARK_INBOX_SOCK_PATH,
          path: "/action",
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
          },
          timeout: 30_000,
        },
        (res) => {
          let raw = "";
          res.on("data", (chunk: Buffer) => {
            raw += chunk.toString("utf8");
          });
          res.on("end", () => {
            try {
              const parsed = JSON.parse(raw || "{}") as {
                ok?: boolean;
                error?: string | null;
                removedCount?: number;
              };
              resolve({
                ok: Boolean(parsed.ok),
                error: parsed.error ?? null,
                ...(typeof parsed.removedCount === "number"
                  ? { removedCount: parsed.removedCount }
                  : {}),
              });
            } catch {
              resolve({ ok: false, error: raw || `HTTP ${res.statusCode ?? 500}` });
            }
          });
        },
      );
      req.on("timeout", () => {
        req.destroy(new Error("调用 lark-inbox 超时"));
      });
      req.on("error", (err) => {
        resolve({ ok: false, error: err.message });
      });
      req.end(body);
    });

  server.handle(feishuApproveRpc, async (input) => {
    const res = await callLarkInboxIpc({ action: "approve", ...input });
    notifyAll();
    return res;
  });

  server.handle(feishuReactRpc, async (input) => {
    const res = await callLarkInboxIpc({ action: "react", ...input });
    notifyAll();
    return res;
  });

  server.handle(feishuIgnoreRpc, async (input) => {
    const res = await callLarkInboxIpc({ action: "ignore", ...input });
    notifyAll();
    return res;
  });

  server.handle(feishuReviseRpc, async (input) => {
    const res = await callLarkInboxIpc({ action: "revise", ...input });
    notifyAll();
    return res;
  });

  server.handle(feishuDeleteRpc, async (input) => {
    const res = await callLarkInboxIpc({ action: "delete", ...input });
    notifyAll();
    return res;
  });

  server.handle(feishuUntrackRpc, async (input) => {
    const res = await callLarkInboxIpc({ action: "untrack", ...input });
    notifyAll();
    return res;
  });

  return () => {
    watchers.clear();
  };
}
