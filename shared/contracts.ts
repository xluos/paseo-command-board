import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const PendingPermissionSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
});
export type PendingPermissionItem = z.infer<typeof PendingPermissionSchema>;

export const BoardAgentCardSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  provider: z.string(),
  model: z.string().optional(),
  workspaceId: z.string(),
  workspaceName: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  cwd: z.string(),
  requiresAttention: z.boolean(),
  attentionReason: z.string().optional(),
  lastError: z.string().optional(),
  pendingPermissions: z.array(PendingPermissionSchema),
  updatedAt: z.string(),
  createdAt: z.string(),
  pinned: z.boolean(),
  isBackground: z.boolean(),
});
export type BoardAgentCard = z.infer<typeof BoardAgentCardSchema>;

export const FeishuIncomingMsgSchema = z.object({
  msgId: z.string().default(""),
  senderName: z.string().default(""),
  content: z.string().default(""),
  timestamp: z.number().optional(),
  atMe: z.boolean().optional(),
});
export type FeishuIncomingMsg = z.infer<typeof FeishuIncomingMsgSchema>;

export const BoardFeishuItemSchema = z.object({
  id: z.string(),
  status: z.string(),
  chatId: z.string(),
  chatName: z.string(),
  chatType: z.string(),
  replyMode: z.string(),
  latestMsgId: z.string().default(""),
  messages: z.array(FeishuIncomingMsgSchema),
  draftText: z.string(),
  reasoning: z.string(),
  suggestedAction: z.string(),
  decision: z.string().optional(),
  confidence: z.string().optional(),
  needsOwnerFollowUp: z.boolean(),
  autoReplied: z.boolean(),
  agentId: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  resolvedAt: z.number().optional(),
  isRead: z.boolean(),
});
export type BoardFeishuItem = z.infer<typeof BoardFeishuItemSchema>;

export const BoardOutboundItemSchema = z.object({
  id: z.string(),
  chatId: z.string(),
  chatName: z.string(),
  questionText: z.string(),
  agentId: z.string(),
  createdAt: z.number(),
});
export type BoardOutboundItem = z.infer<typeof BoardOutboundItemSchema>;

export const BoardProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type BoardProject = z.infer<typeof BoardProjectSchema>;

export const BoardCountsSchema = z.object({
  attentionAgents: z.number(),
  runningAgents: z.number(),
  idleAgents: z.number(),
  feishuPending: z.number(),
  feishuAutoReplied: z.number(),
  feishuUnreadAutoReplied: z.number(),
  badgeTotal: z.number(),
});
export type BoardCounts = z.infer<typeof BoardCountsSchema>;

export const BoardSnapshotSchema = z.object({
  updatedAt: z.number(),
  projects: z.array(BoardProjectSchema),
  agents: z.array(BoardAgentCardSchema),
  feishuPending: z.array(BoardFeishuItemSchema),
  feishuAutoReplied: z.array(BoardFeishuItemSchema),
  feishuOutbound: z.array(BoardOutboundItemSchema),
  counts: BoardCountsSchema,
});
export type BoardSnapshot = z.infer<typeof BoardSnapshotSchema>;

export const AgentTimelinePreviewItemSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant", "tool", "system"]),
  text: z.string(),
  timestamp: z.string().optional(),
});
export type AgentTimelinePreviewItem = z.infer<typeof AgentTimelinePreviewItemSchema>;

export const AgentLiveActivityItemSchema = z.object({
  id: z.string(),
  kind: z.enum(["tool", "reasoning", "todo", "compaction"]),
  label: z.string(),
  detail: z.string().optional(),
  status: z.enum(["running", "completed", "failed", "canceled"]).optional(),
  timestamp: z.string().optional(),
});
export type AgentLiveActivityItem = z.infer<typeof AgentLiveActivityItemSchema>;

export const getBoardSnapshotRpc = defineRpc({
  name: "board.snapshot",
  input: z.object({}),
  output: BoardSnapshotSchema,
});

export const boardWatch = defineSubscription({
  name: "board.watch",
  input: z.object({}),
  event: BoardSnapshotSchema,
});

export const getAgentMessagesRpc = defineRpc({
  name: "board.agent_messages",
  input: z.object({
    agentId: z.string().min(1),
    limit: z.number().int().min(1).max(60).default(30),
  }),
  output: z.object({
    agentId: z.string(),
    status: z.string().optional(),
    items: z.array(AgentTimelinePreviewItemSchema),
    activity: z.array(AgentLiveActivityItemSchema).default([]),
  }),
});

export const ImageAttachmentSchema = z.object({
  data: z.string().min(1),
  mimeType: z.string().min(1),
});
export type ImageAttachment = z.infer<typeof ImageAttachmentSchema>;

export const AgentComposerMetaSchema = z.object({
  agentId: z.string(),
  currentModeId: z.string().optional(),
  modes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
    }),
  ),
  commands: z.array(
    z.object({
      name: z.string(),
      description: z.string().optional(),
    }),
  ),
});
export type AgentComposerMeta = z.infer<typeof AgentComposerMetaSchema>;

export const getAgentComposerMetaRpc = defineRpc({
  name: "board.agent_composer_meta",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: AgentComposerMetaSchema,
});

export const SessionAttachmentOptionSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string(),
});
export type SessionAttachmentOption = z.infer<typeof SessionAttachmentOptionSchema>;

export const searchSessionsRpc = defineRpc({
  name: "board.search_sessions",
  input: z.object({
    query: z.string().default(""),
    excludeAgentId: z.string().optional(),
  }),
  output: z.object({
    items: z.array(SessionAttachmentOptionSchema),
  }),
});

export const sendAgentReplyRpc = defineRpc({
  name: "board.send_reply",
  input: z.object({
    agentId: z.string().min(1),
    text: z.string().default(""),
    sessionMode: z.string().optional(),
    images: z.array(ImageAttachmentSchema).optional(),
    attachedSessionIds: z.array(z.string()).optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().optional(),
  }),
});

export const respondPermissionRpc = defineRpc({
  name: "board.respond_permission",
  input: z.object({
    agentId: z.string().min(1),
    requestId: z.string().min(1),
    behavior: z.enum(["allow", "deny"]),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().optional(),
  }),
});

export const archiveAgentRpc = defineRpc({
  name: "board.archive_agent",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().optional(),
  }),
});

export const markAutoRepliedReadRpc = defineRpc({
  name: "board.mark_read",
  input: z.object({
    ids: z.array(z.string()).optional(),
    all: z.boolean().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
  }),
});

export const togglePinRpc = defineRpc({
  name: "board.toggle_pin",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    pinned: z.boolean(),
  }),
});

export const dismissAttentionRpc = defineRpc({
  name: "board.dismiss_attention",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
  }),
});

export const feishuApproveRpc = defineRpc({
  name: "board.feishu_approve",
  input: z.object({
    id: z.string().min(1),
    draftText: z.string().min(1),
    replyMode: z.enum(["direct", "quote", "thread"]).optional(),
    mentionSender: z.boolean().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().nullable().optional(),
  }),
});

export const feishuReactRpc = defineRpc({
  name: "board.feishu_react",
  input: z.object({
    id: z.string().min(1),
    reactionType: z.enum(["OK", "THUMBSUP", "DONE", "THANKS", "JIAYI", "APPLAUSE", "HEART"]).default("OK"),
    msgId: z.string().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().nullable().optional(),
  }),
});

export const feishuIgnoreRpc = defineRpc({
  name: "board.feishu_ignore",
  input: z.object({
    id: z.string().min(1),
    reason: z.string().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().nullable().optional(),
  }),
});

export const feishuReviseRpc = defineRpc({
  name: "board.feishu_revise",
  input: z.object({
    id: z.string().min(1),
    instruction: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().nullable().optional(),
  }),
});

export const feishuDeleteRpc = defineRpc({
  name: "board.feishu_delete",
  input: z.object({
    id: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().nullable().optional(),
  }),
});

export const feishuUntrackRpc = defineRpc({
  name: "board.feishu_untrack",
  input: z.object({
    chatId: z.string().default(""),
    inquiryId: z.string().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    removedCount: z.number().optional(),
    error: z.string().nullable().optional(),
  }),
});
