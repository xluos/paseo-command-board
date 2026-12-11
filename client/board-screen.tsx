import {
  useRpc,
  useSubscription,
  type PluginScreenProps,
} from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Markdown,
  Modal,
  ProviderIcon,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ScrollView as NativeScrollView,
} from "react-native";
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
  type AgentComposerMeta,
  type AgentLiveActivityItem,
  type AgentTimelinePreviewItem,
  type BoardAgentCard,
  type BoardFeishuItem,
  type BoardOutboundItem,
  type BoardSnapshot,
  type SessionAttachmentOption,
} from "../shared/contracts";
import { buildBoardPalette, projectTone, type BoardPalette } from "./board-theme";

type TimeWindow = "24h" | "7d" | "all";
type AgentColKey = "attention" | "running" | "idle";
type SelectedDetail =
  | { kind: "agent"; id: string }
  | { kind: "feishu"; id: string }
  | null;

function formatRelativeTime(input: string | number | undefined): string {
  if (!input) return "";
  const ts = typeof input === "number" ? input : Date.parse(input);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

function formatClock(ts: number | undefined): string {
  if (!ts || !Number.isFinite(ts)) return "";
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function withinTimeWindow(ts: number, window: TimeWindow): boolean {
  if (window === "all" || !Number.isFinite(ts) || ts <= 0) return true;
  const limitMs = window === "24h" ? 24 * 3600 * 1000 : 7 * 24 * 3600 * 1000;
  return Date.now() - ts <= limitMs;
}

function chatTypeLabel(chatType: string): string {
  if (chatType === "p2p") return "私聊";
  if (chatType === "topic_group") return "话题群";
  if (chatType === "group") return "群聊";
  return "飞书";
}

function incomingSummary(item: BoardFeishuItem): string {
  if (!item.messages.length) return "主动外发 / 定时跟进";
  const last = item.messages[item.messages.length - 1];
  const sender = last.senderName ? `${last.senderName}: ` : "";
  const content = (last.content || "").replace(/\s+/g, " ").trim();
  return `${sender}${content || "[非文本消息]"}`;
}

/**
 * Rock-solid card hover hook for React Native Web:
 * Avoids nested-Pressable onHoverOut glitches by debouncing leave and cancelling on child re-enter.
 */
function useStableHover() {
  const [hovered, setHovered] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onEnter = useCallback(() => {
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    setHovered(true);
  }, []);

  const onLeave = useCallback(() => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => {
      leaveTimer.current = null;
      setHovered(false);
    }, 90);
  }, []);

  useEffect(() => {
    return () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    };
  }, []);

  return { hovered, onEnter, onLeave };
}

interface IconBtnProps {
  icon: string;
  label: string;
  size?: number;
  boxSize?: number;
  color: string;
  hoverBg: string;
  bg?: string;
  borderColor?: string;
  tooltipBg: string;
  tooltipText: string;
  onPress: () => void;
  onParentEnter?: () => void;
}

function IconBtn({
  icon,
  label,
  size = 13,
  boxSize = 24,
  color,
  hoverBg,
  bg = "transparent",
  borderColor,
  tooltipBg,
  tooltipText,
  onPress,
  onParentEnter,
}: IconBtnProps) {
  const [btnHovered, setBtnHovered] = useState(false);
  const webProps = {
    title: label,
    onMouseEnter: () => {
      onParentEnter?.();
      setBtnHovered(true);
    },
    onMouseLeave: () => setBtnHovered(false),
  } as unknown as Record<string, unknown>;

  return (
    <View style={{ position: "relative" }}>
      <Pressable
        accessibilityLabel={label}
        onPress={(e) => {
          e.stopPropagation();
          onPress();
        }}
        onHoverIn={() => {
          onParentEnter?.();
          setBtnHovered(true);
        }}
        onHoverOut={() => setBtnHovered(false)}
        style={{
          width: boxSize,
          height: boxSize,
          borderRadius: 6,
          backgroundColor: btnHovered ? hoverBg : bg,
          borderWidth: borderColor ? 1 : 0,
          borderColor,
          alignItems: "center",
          justifyContent: "center",
        }}
        {...webProps}
      >
        <Icon name={icon} size={size} color={color} />
      </Pressable>
      {btnHovered ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: boxSize + 4,
            right: 0,
            backgroundColor: tooltipBg,
            paddingHorizontal: 7,
            paddingVertical: 3,
            borderRadius: 5,
            zIndex: 100,
          }}
        >
          <Text
            numberOfLines={1}
            style={{
              fontSize: 10,
              fontWeight: "600",
              color: tooltipText,
            }}
          >
            {label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

interface AgentCardProps {
  agent: BoardAgentCard;
  selected: boolean;
  showArchive?: boolean;
  showDismiss?: boolean;
  palette: BoardPalette;
  onSelect: () => void;
  onOpenAgent: () => void;
  onTogglePin: () => void;
  onArchive: () => void;
  onDismiss?: () => void;
  onPermission: (requestId: string, behavior: "allow" | "deny") => void;
}

function AgentCard({
  agent,
  selected,
  showArchive,
  showDismiss,
  palette: p,
  onSelect,
  onOpenAgent,
  onTogglePin,
  onArchive,
  onDismiss,
  onPermission,
}: AgentCardProps) {
  const { hovered, onEnter, onLeave } = useStableHover();
  const pTone = projectTone(p, agent.projectName);

  const leftTone =
    agent.status === "error" || agent.pendingPermissions.length > 0
      ? p.attention.accent
      : agent.requiresAttention
        ? p.feishuBrand.accent
        : agent.status === "running" || agent.status === "initializing"
          ? p.running.accent
          : undefined;

  const showActions = hovered || selected;
  const webHoverProps = {
    onMouseEnter: onEnter,
    onMouseLeave: onLeave,
  } as unknown as Record<string, unknown>;

  return (
    <Pressable
      onPress={onSelect}
      onHoverIn={onEnter}
      onHoverOut={onLeave}
      style={{
        backgroundColor: selected ? p.cardSelectedBg : hovered ? p.cardHoverBg : p.cardBg,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: selected ? p.feishuBrand.accent : hovered ? p.borderStrong : p.border,
        borderLeftWidth: leftTone ? 3 : 1,
        borderLeftColor: leftTone ?? (selected ? p.feishuBrand.accent : p.border),
        paddingHorizontal: 11,
        paddingVertical: 10,
        gap: 6,
      }}
      {...webHoverProps}
    >
      {/* Top Row: Project Color Tag + Workspace + Hover Icon Actions / Time */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, minHeight: 22 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1 }}>
          <View
            style={{
              paddingHorizontal: 6,
              paddingVertical: 1,
              borderRadius: 4,
              backgroundColor: pTone.bg,
              borderWidth: 1,
              borderColor: pTone.border,
            }}
          >
            <Text numberOfLines={1} style={{ fontSize: 10, fontWeight: "600", color: pTone.text }}>
              {agent.projectName}
            </Text>
          </View>
          <Text numberOfLines={1} style={{ fontSize: 11, color: p.textSubtle, flex: 1 }}>
            {agent.workspaceName}
          </Text>
        </View>

        {showActions ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            {showDismiss && onDismiss && agent.pendingPermissions.length === 0 && agent.status !== "error" ? (
              <IconBtn
                icon="Check"
                label="标记已处理"
                size={12}
                boxSize={22}
                color={p.running.text}
                bg={p.running.softBg}
                hoverBg={p.running.border}
                tooltipBg={p.text}
                tooltipText={p.canvasBg}
                onPress={onDismiss}
                onParentEnter={onEnter}
              />
            ) : null}
            <IconBtn
              icon={agent.pinned ? "PinOff" : "Pin"}
              label={agent.pinned ? "取消置顶" : "置顶"}
              size={12}
              boxSize={22}
              color={p.textMuted}
              hoverBg={p.border}
              tooltipBg={p.text}
              tooltipText={p.canvasBg}
              onPress={onTogglePin}
              onParentEnter={onEnter}
            />
            {showArchive ? (
              <IconBtn
                icon="Archive"
                label="归档"
                size={12}
                boxSize={22}
                color={p.textMuted}
                hoverBg={p.border}
                tooltipBg={p.text}
                tooltipText={p.canvasBg}
                onPress={onArchive}
                onParentEnter={onEnter}
              />
            ) : null}
            <IconBtn
              icon="ExternalLink"
              label="定位 Tab"
              size={12}
              boxSize={22}
              color={p.feishuBrand.text}
              bg={p.feishuBrand.softBg}
              hoverBg={p.feishuBrand.border}
              tooltipBg={p.text}
              tooltipText={p.canvasBg}
              onPress={onOpenAgent}
              onParentEnter={onEnter}
            />
          </View>
        ) : (
          <Text style={{ fontSize: 11, color: p.textSubtle }}>
            {formatRelativeTime(agent.updatedAt)}
          </Text>
        )}
      </View>

      {/* Main Title */}
      <Text numberOfLines={2} style={{ fontSize: 13, fontWeight: "600", color: p.text, lineHeight: 18 }}>
        {agent.pinned ? "📌 " : ""}
        {agent.title}
      </Text>

      {/* Status Pill (only when meaningful) */}
      {(agent.attentionReason || agent.status === "running" || agent.status === "initializing") ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {agent.attentionReason ? (
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor:
                  agent.status === "error" || agent.pendingPermissions.length > 0
                    ? p.attention.softBg
                    : p.feishuBrand.softBg,
              }}
            >
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: "600",
                  color:
                    agent.status === "error" || agent.pendingPermissions.length > 0
                      ? p.attention.text
                      : p.feishuBrand.text,
                }}
              >
                {agent.attentionReason}
              </Text>
            </View>
          ) : (
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor: p.running.softBg,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: "600", color: p.running.text }}>运行中</Text>
            </View>
          )}
          {agent.provider ? (
            <Text style={{ fontSize: 10, color: p.textSubtle }}>{agent.provider}</Text>
          ) : null}
        </View>
      ) : null}

      {agent.lastError ? (
        <Text numberOfLines={2} style={{ fontSize: 11, color: p.attention.text, lineHeight: 16 }}>
          {agent.lastError}
        </Text>
      ) : null}

      {agent.pendingPermissions.length > 0 ? (
        <View
          style={{
            marginTop: 2,
            paddingTop: 6,
            borderTopWidth: 1,
            borderTopColor: p.border,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text numberOfLines={1} style={{ fontSize: 11, color: p.textMuted, flex: 1 }}>
            审批：{agent.pendingPermissions[0].title || agent.pendingPermissions[0].name}
          </Text>
          <View style={{ flexDirection: "row", gap: 5 }}>
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onPermission(agent.pendingPermissions[0].id, "allow");
              }}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 5,
                backgroundColor: p.running.accent,
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: "600", color: "#FFFFFF" }}>允许</Text>
            </Pressable>
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onPermission(agent.pendingPermissions[0].id, "deny");
              }}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: p.borderStrong,
                backgroundColor: p.columnBg,
              }}
            >
              <Text style={{ fontSize: 11, color: p.textMuted }}>拒绝</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

function FeishuPendingCard({
  item,
  selected,
  busy,
  palette: p,
  onSelect,
  onOpenAgent,
  onApprove,
  onQuickReact,
  onIgnore,
}: {
  item: BoardFeishuItem;
  selected: boolean;
  busy?: boolean;
  palette: BoardPalette;
  onSelect: () => void;
  onOpenAgent: () => void;
  onApprove: () => void;
  onQuickReact: () => void;
  onIgnore: () => void;
}) {
  const { hovered, onEnter, onLeave } = useStableHover();
  const ts = item.updatedAt || item.createdAt;
  const isProcessing = item.status === "processing";
  const webHoverProps = {
    onMouseEnter: onEnter,
    onMouseLeave: onLeave,
  } as unknown as Record<string, unknown>;

  const stopPress = (fn: () => void) => (e: { stopPropagation?: () => void }) => {
    e?.stopPropagation?.();
    if (!busy) fn();
  };

  return (
    <Pressable
      onPress={onSelect}
      onHoverIn={onEnter}
      onHoverOut={onLeave}
      style={{
        backgroundColor: selected ? p.cardSelectedBg : hovered ? p.cardHoverBg : p.cardBg,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: selected ? p.feishuPending.accent : p.feishuPending.border,
        borderLeftWidth: 3,
        borderLeftColor: p.feishuPending.accent,
        paddingHorizontal: 10,
        paddingVertical: 8,
        gap: 5,
        opacity: busy ? 0.6 : 1,
      }}
      {...webHoverProps}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, minHeight: 20 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: "700", color: p.text, flexShrink: 1 }}>
            {item.chatName}
          </Text>
          <View
            style={{
              paddingHorizontal: 5,
              paddingVertical: 1,
              borderRadius: 4,
              backgroundColor: isProcessing ? p.running.softBg : p.feishuPending.softBg,
            }}
          >
            <Text
              style={{
                fontSize: 9,
                fontWeight: "600",
                color: isProcessing ? p.running.text : p.feishuPending.text,
              }}
            >
              {isProcessing ? "排查中" : "待确认"}
            </Text>
          </View>
        </View>
        {hovered || selected ? (
          item.agentId ? (
            <IconBtn
              icon="ExternalLink"
              label="定位会话"
              size={11}
              boxSize={20}
              color={p.textMuted}
              hoverBg={p.border}
              tooltipBg={p.text}
              tooltipText={p.canvasBg}
              onPress={onOpenAgent}
              onParentEnter={onEnter}
            />
          ) : null
        ) : (
          <Text style={{ fontSize: 10, color: p.textSubtle }}>{formatRelativeTime(ts)}</Text>
        )}
      </View>

      {item.draftText ? (
        <Text numberOfLines={2} style={{ fontSize: 12, color: p.text, lineHeight: 17 }}>
          {item.draftText}
        </Text>
      ) : null}

      <Text numberOfLines={1} style={{ fontSize: 11, color: p.textSubtle }}>
        来信：{incomingSummary(item)}
      </Text>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
        {isProcessing ? (
          <Pressable
            onPress={stopPress(onIgnore)}
            disabled={busy}
            style={{
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 5,
              borderWidth: 1,
              borderColor: p.borderStrong,
              backgroundColor: p.cardBg,
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: "600", color: p.textMuted }}>
              {busy ? "取消中..." : "取消排查"}
            </Text>
          </Pressable>
        ) : (
          <>
            {item.draftText.trim() ? (
              <Pressable
                onPress={stopPress(onApprove)}
                disabled={busy}
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 5,
                  backgroundColor: p.feishuBrand.accent,
                }}
              >
                <Text style={{ fontSize: 10, fontWeight: "700", color: "#FFFFFF" }}>发送</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={stopPress(onQuickReact)}
              disabled={busy}
              style={{
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: p.border,
                backgroundColor: p.cardBg,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: "600", color: p.text }}>👌</Text>
            </Pressable>
            <Pressable
              onPress={stopPress(onIgnore)}
              disabled={busy}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: p.border,
                backgroundColor: p.cardBg,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: "600", color: p.textMuted }}>忽略</Text>
            </Pressable>
          </>
        )}
      </View>
    </Pressable>
  );
}

function FeishuAutoRow({
  item,
  selected,
  isUnread,
  palette: p,
  onSelect,
  onOpenAgent,
  onHoverRead,
}: {
  item: BoardFeishuItem;
  selected: boolean;
  isUnread: boolean;
  palette: BoardPalette;
  onSelect: () => void;
  onOpenAgent: () => void;
  onHoverRead: () => void;
}) {
  const { hovered, onEnter, onLeave } = useStableHover();
  const ts = item.resolvedAt || item.updatedAt || item.createdAt;
  const hasIncoming = item.messages.length > 0;

  const handleEnter = useCallback(() => {
    onEnter();
    if (isUnread) onHoverRead();
  }, [onEnter, isUnread, onHoverRead]);

  const webHoverProps = {
    onMouseEnter: handleEnter,
    onMouseLeave: onLeave,
  } as unknown as Record<string, unknown>;

  return (
    <Pressable
      onPress={onSelect}
      onHoverIn={handleEnter}
      onHoverOut={onLeave}
      style={{
        backgroundColor: selected ? p.cardSelectedBg : hovered ? p.cardHoverBg : "transparent",
        borderRadius: 7,
        borderWidth: 1,
        borderColor: selected ? p.borderStrong : hovered ? p.border : "transparent",
        paddingHorizontal: 8,
        paddingVertical: 7,
        gap: 3,
      }}
      {...webHoverProps}
    >
      {/* Primary focus: subtle unread dot + what AI actually replied */}
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
        {isUnread ? (
          <View
            style={{
              width: 5,
              height: 5,
              borderRadius: 3,
              backgroundColor: p.attention.accent,
              opacity: 0.72,
              marginTop: 6,
              flexShrink: 0,
            }}
          />
        ) : null}
        <Text numberOfLines={2} style={{ fontSize: 12, color: p.text, lineHeight: 18, flex: 1 }}>
          {item.draftText || "（空回复）"}
        </Text>
      </View>

      {/* Secondary muted row: incoming context + time + hover jump */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          minHeight: 18,
          paddingLeft: isUnread ? 11 : 0,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1 }}>
          {item.needsOwnerFollowUp ? (
            <Text style={{ fontSize: 10, fontWeight: "600", color: p.attention.text }}>需跟进 ·</Text>
          ) : null}
          <Text numberOfLines={1} style={{ fontSize: 10, color: p.textSubtle, flex: 1 }}>
            {hasIncoming ? `回 ${incomingSummary(item)}` : "主动外发 / 跟进"}
          </Text>
        </View>

        {hovered || selected ? (
          item.agentId ? (
            <IconBtn
              icon="ExternalLink"
              label="定位会话"
              size={11}
              boxSize={20}
              color={p.textMuted}
              hoverBg={p.border}
              tooltipBg={p.text}
              tooltipText={p.canvasBg}
              onPress={onOpenAgent}
              onParentEnter={handleEnter}
            />
          ) : null
        ) : (
          <Text style={{ fontSize: 10, color: p.textSubtle }}>{formatRelativeTime(ts)}</Text>
        )}
      </View>
    </Pressable>
  );
}

/**
 * Isolated uncontrolled TextInput for mobile voice dictation safety:
 * Background snapshot/timeline polls will NEVER re-render this input or interrupt iOS/Android dictation.
 */
interface IsolatedReplyInputProps {
  placeholder: string;
  placeholderColor: string;
  textColor: string;
  maxHeight: number;
  resetToken: number;
  insertPayload: { seq: number; text: string } | null;
  onTextChange: (text: string) => void;
  onEnterSendRef: React.MutableRefObject<() => void>;
  isComposingRef: React.MutableRefObject<boolean>;
  lastCompositionEndRef: React.MutableRefObject<number>;
}

const IsolatedReplyInput = memo(function IsolatedReplyInput({
  placeholder,
  placeholderColor,
  textColor,
  maxHeight,
  resetToken,
  insertPayload,
  onTextChange,
  onEnterSendRef,
  isComposingRef,
  lastCompositionEndRef,
}: IsolatedReplyInputProps) {
  const inputRef = useRef<unknown>(null);
  const currentTextRef = useRef("");
  const lastInsertSeqRef = useRef(0);

  useEffect(() => {
    currentTextRef.current = "";
    const el = inputRef.current as { clear?: () => void; setNativeProps?: (p: unknown) => void } | null;
    if (el?.clear) el.clear();
    else if (el?.setNativeProps) el.setNativeProps({ text: "" });
  }, [resetToken]);

  useEffect(() => {
    if (!insertPayload || insertPayload.seq === lastInsertSeqRef.current) return;
    lastInsertSeqRef.current = insertPayload.seq;
    const prev = currentTextRef.current;
    const next = prev ? `${prev} ${insertPayload.text}` : insertPayload.text;
    currentTextRef.current = next;
    const el = inputRef.current as { setNativeProps?: (p: unknown) => void; value?: string } | null;
    if (el?.setNativeProps) el.setNativeProps({ text: next });
    else if (el && "value" in el) el.value = next;
    onTextChange(next);
  }, [insertPayload, onTextChange]);

  const inputStyle = useMemo(
    () =>
      ({
        minHeight: 36,
        maxHeight,
        fontSize: 14,
        lineHeight: 20,
        color: textColor,
        paddingVertical: 0,
        borderWidth: 0,
        outlineStyle: "none",
        outlineWidth: 0,
      }) as unknown as Record<string, unknown>,
    [maxHeight, textColor],
  );

  return (
    <TextInput
      key={resetToken}
      ref={inputRef as never}
      defaultValue=""
      onChangeText={(t) => {
        currentTextRef.current = t;
        onTextChange(t);
      }}
      placeholder={placeholder}
      placeholderTextColor={placeholderColor}
      multiline
      onKeyPress={(e) => {
        const native = e.nativeEvent as {
          key?: string;
          shiftKey?: boolean;
          isComposing?: boolean;
          keyCode?: number;
        };
        const evt = e as unknown as {
          shiftKey?: boolean;
          isComposing?: boolean;
          keyCode?: number;
          preventDefault?: () => void;
        };
        const composing =
          Boolean(native.isComposing) ||
          Boolean(evt.isComposing) ||
          native.keyCode === 229 ||
          evt.keyCode === 229 ||
          isComposingRef.current ||
          Date.now() - lastCompositionEndRef.current < 80;
        if (composing) return;
        if (native.key === "Enter" && !native.shiftKey && !evt.shiftKey) {
          evt.preventDefault?.();
          onEnterSendRef.current();
        }
      }}
      style={inputStyle}
    />
  );
});

export function CommandBoardScreen({ theme, layout, navigation }: PluginScreenProps) {
  const p = useMemo(() => buildBoardPalette(theme), [theme]);
  const toast = useToast();
  const isCompact = Boolean(layout?.compact);

  const [snapshot, setSnapshot] = useState<BoardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("24h");
  const [mobileExpanded, setMobileExpanded] = useState<{
    attention: boolean;
    feishuPending: boolean;
    running: boolean;
    feishuAuto: boolean;
    idle: boolean;
  }>({
    attention: true,
    feishuPending: true,
    running: true,
    feishuAuto: false,
    idle: false,
  });
  const [feishuOpen, setFeishuOpen] = useState(true);
  const [showAllIdle, setShowAllIdle] = useState(false);
  const [expandedAutoGroups, setExpandedAutoGroups] = useState<Record<string, boolean>>({});
  const [localReadIds, setLocalReadIds] = useState<Record<string, true>>({});
  const [selected, setSelected] = useState<SelectedDetail>(null);

  const [timeline, setTimeline] = useState<AgentTimelinePreviewItem[]>([]);
  const [liveActivity, setLiveActivity] = useState<AgentLiveActivityItem[]>([]);
  const [liveAgentStatus, setLiveAgentStatus] = useState<string | undefined>(undefined);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [composerMeta, setComposerMeta] = useState<AgentComposerMeta | null>(null);
  const [selectedMode, setSelectedMode] = useState<string | undefined>(undefined);
  const [openMenu, setOpenMenu] = useState<"plus" | "sessions" | "mode" | "commands" | null>(null);
  const [sessionQuery, setSessionQuery] = useState("");
  const [sessionResults, setSessionResults] = useState<SessionAttachmentOption[]>([]);
  const [attachedSessions, setAttachedSessions] = useState<SessionAttachmentOption[]>([]);
  const [pastedImages, setPastedImages] = useState<Array<{ id: string; data: string; mimeType: string; previewUri: string }>>([]);
  const [replyText, setReplyText] = useState("");
  const [composerResetToken, setComposerResetToken] = useState(0);
  const [composerInsert, setComposerInsert] = useState<{ seq: number; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [feishuBusyIds, setFeishuBusyIds] = useState<Record<string, boolean>>({});
  const [feishuDraftEdit, setFeishuDraftEdit] = useState("");
  const [feishuReviseText, setFeishuReviseText] = useState("");
  const chatScrollRef = useRef<NativeScrollView | null>(null);
  const userScrolledRef = useRef(false);
  const lastMsgYRef = useRef<number | null>(null);
  const scrollRetryTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const isComposingRef = useRef(false);
  const lastCompositionEndRef = useRef(0);
  const enterSendRef = useRef<() => void>(() => {});

  const scrollToLastMsgTop = useCallback(() => {
    if (userScrolledRef.current) return;
    if (lastMsgYRef.current === null) return;
    const targetY = Math.max(0, lastMsgYRef.current - 12);
    chatScrollRef.current?.scrollTo({ y: targetY, animated: false });
  }, []);

  const scheduleScrollToLastMsgTop = useCallback(() => {
    if (userScrolledRef.current) return;
    for (const t of scrollRetryTimersRef.current) clearTimeout(t);
    scrollRetryTimersRef.current = [];
    requestAnimationFrame(() => scrollToLastMsgTop());
    // Retry after native sheet open animation & Markdown layout settle
    scrollRetryTimersRef.current.push(
      setTimeout(() => scrollToLastMsgTop(), 120),
      setTimeout(() => scrollToLastMsgTop(), 350),
    );
  }, [scrollToLastMsgTop]);

  useEffect(() => {
    return () => {
      for (const t of scrollRetryTimersRef.current) clearTimeout(t);
    };
  }, []);

  const fetchSnapshot = useRpc(getBoardSnapshotRpc);
  const fetchMessages = useRpc(getAgentMessagesRpc);
  const fetchComposerMeta = useRpc(getAgentComposerMetaRpc);
  const searchSessions = useRpc(searchSessionsRpc);
  const sendReply = useRpc(sendAgentReplyRpc);
  const respondPerm = useRpc(respondPermissionRpc);
  const archiveAgent = useRpc(archiveAgentRpc);
  const markAutoRead = useRpc(markAutoRepliedReadRpc);
  const togglePin = useRpc(togglePinRpc);
  const dismissAttention = useRpc(dismissAttentionRpc);
  const feishuApprove = useRpc(feishuApproveRpc);
  const feishuReact = useRpc(feishuReactRpc);
  const feishuIgnore = useRpc(feishuIgnoreRpc);
  const feishuRevise = useRpc(feishuReviseRpc);
  const feishuDelete = useRpc(feishuDeleteRpc);
  const feishuUntrack = useRpc(feishuUntrackRpc);

  const refresh = useCallback(async () => {
    try {
      const res = await fetchSnapshot({});
      setSnapshot(res);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [fetchSnapshot]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useSubscription(boardWatch, {}, (next) => {
    setSnapshot(next);
    setLoading(false);
  });

  useEffect(() => {
    if (!selected) {
      setTimeline([]);
      setLiveActivity([]);
      setLiveAgentStatus(undefined);
      setComposerMeta(null);
      setSelectedMode(undefined);
      setPastedImages([]);
      setAttachedSessions([]);
      setSessionQuery("");
      setOpenMenu(null);
      return;
    }
    if (selected.kind !== "agent") {
      setTimeline([]);
      setLiveActivity([]);
      setLiveAgentStatus(undefined);
      setComposerMeta(null);
      setSelectedMode(undefined);
      setPastedImages([]);
      setAttachedSessions([]);
      setSessionQuery("");
      setOpenMenu(null);
      return;
    }
    let cancelled = false;
    userScrolledRef.current = false;
    lastMsgYRef.current = null;
    for (const t of scrollRetryTimersRef.current) clearTimeout(t);
    scrollRetryTimersRef.current = [];
    setTimelineLoading(true);
    setLiveActivity([]);
    setLiveAgentStatus(undefined);
    setReplyText("");
    setComposerResetToken((n) => n + 1);
    setPastedImages([]);
    setAttachedSessions([]);
    setSessionQuery("");
    setOpenMenu(null);
    fetchMessages({ agentId: selected.id, limit: 40 })
      .then((res) => {
        if (!cancelled) {
          setTimeline(res.items.filter((m) => m.role !== "tool"));
          setLiveActivity(res.activity ?? []);
          setLiveAgentStatus(res.status);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTimeline([]);
          setLiveActivity([]);
        }
      })
      .finally(() => {
        if (!cancelled) setTimelineLoading(false);
      });
    fetchComposerMeta({ agentId: selected.id })
      .then((meta) => {
        if (!cancelled) {
          setComposerMeta(meta);
          setSelectedMode(meta.currentModeId);
        }
      })
      .catch(() => {
        if (!cancelled) setComposerMeta(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, fetchMessages, fetchComposerMeta]);

  // Live poll timeline & tool/reasoning progress every 2s while an opened agent or processing Feishu draft is running
  const activePollAgentId = useMemo(() => {
    if (selected?.kind === "agent") {
      const st = liveAgentStatus ?? snapshot?.agents.find((a) => a.id === selected.id)?.status;
      if (sending || st === "running" || st === "initializing") {
        return selected.id;
      }
      return null;
    }
    if (selected?.kind === "feishu") {
      const item =
        snapshot?.feishuPending.find((f) => f.id === selected.id) ??
        snapshot?.feishuAutoReplied.find((f) => f.id === selected.id);
      if (item?.status === "processing" && item.agentId) {
        return item.agentId;
      }
      return null;
    }
    return null;
  }, [selected, liveAgentStatus, snapshot, sending]);

  useEffect(() => {
    if (!activePollAgentId) return;
    let cancelled = false;
    const poll = () => {
      fetchMessages({ agentId: activePollAgentId, limit: 40 })
        .then((res) => {
          if (cancelled) return;
          if (selected?.kind === "agent") {
            setTimeline(res.items.filter((m) => m.role !== "tool"));
          }
          setLiveActivity(res.activity ?? []);
          setLiveAgentStatus(res.status);
        })
        .catch(() => {
          // ignore transient poll errors
        });
    };
    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activePollAgentId, selected?.kind, fetchMessages]);

  const appendImageBlobs = useCallback((files: Blob[]) => {
    for (const blob of files) {
      if (!blob.type.startsWith("image/")) continue;
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === "string" ? reader.result : "";
        const comma = result.indexOf(",");
        if (comma < 0) return;
        const data = result.slice(comma + 1);
        const mimeType = blob.type || "image/png";
        setPastedImages((prev) => [
          ...prev.slice(-7),
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            data,
            mimeType,
            previewUri: result,
          },
        ]);
      };
      reader.readAsDataURL(blob);
    }
  }, []);

  // Support Cmd/Ctrl+V pasting screenshots directly into the agent modal composer
  useEffect(() => {
    if (!selected || selected.kind !== "agent") return;
    const win = globalThis as unknown as {
      addEventListener?: (type: string, fn: (e: unknown) => void) => void;
      removeEventListener?: (type: string, fn: (e: unknown) => void) => void;
    };
    if (typeof win.addEventListener !== "function") return;
    const onPaste = (rawEvent: unknown) => {
      const evt = rawEvent as {
        clipboardData?: { items?: ArrayLike<{ type?: string; getAsFile?: () => Blob | null }> };
        preventDefault?: () => void;
      };
      const items = evt.clipboardData?.items;
      if (!items) return;
      const blobs: Blob[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item?.type?.startsWith("image/") && typeof item.getAsFile === "function") {
          const f = item.getAsFile();
          if (f) blobs.push(f);
        }
      }
      if (blobs.length > 0) {
        evt.preventDefault?.();
        appendImageBlobs(blobs);
      }
    };
    win.addEventListener("paste", onPaste);
    const onCompStart = () => {
      isComposingRef.current = true;
    };
    const onCompEnd = () => {
      isComposingRef.current = false;
      lastCompositionEndRef.current = Date.now();
    };
    win.addEventListener("compositionstart", onCompStart);
    win.addEventListener("compositionend", onCompEnd);
    return () => {
      win.removeEventListener?.("paste", onPaste);
      win.removeEventListener?.("compositionstart", onCompStart);
      win.removeEventListener?.("compositionend", onCompEnd);
    };
  }, [selected, appendImageBlobs]);

  const handlePickImage = useCallback(() => {
    const doc = (globalThis as unknown as { document?: { createElement?: (tag: string) => unknown } }).document;
    if (!doc?.createElement) return;
    const input = doc.createElement("input") as {
      type: string;
      accept: string;
      multiple: boolean;
      onchange: (() => void) | null;
      files?: ArrayLike<Blob> | null;
      click: () => void;
    };
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = () => {
      if (!input.files) return;
      const list: Blob[] = [];
      for (let i = 0; i < input.files.length; i++) {
        list.push(input.files[i]);
      }
      appendImageBlobs(list);
    };
    input.click();
  }, [appendImageBlobs]);

  // Live search historical Paseo sessions when "引用历史会话" picker is open
  useEffect(() => {
    if (openMenu !== "sessions" || !selected || selected.kind !== "agent") return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchSessions({ query: sessionQuery, excludeAgentId: selected.id })
        .then((res) => {
          if (!cancelled) setSessionResults(res.items);
        })
        .catch(() => {
          if (!cancelled) setSessionResults([]);
        });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [openMenu, sessionQuery, selected, searchSessions]);

  const query = search.trim().toLowerCase();

  const matchesAgent = useCallback(
    (a: BoardAgentCard) => {
      if (selectedProjectId !== "all" && a.projectId !== selectedProjectId) return false;
      if (!query) return true;
      return (
        a.title.toLowerCase().includes(query) ||
        a.workspaceName.toLowerCase().includes(query) ||
        a.projectName.toLowerCase().includes(query) ||
        a.provider.toLowerCase().includes(query)
      );
    },
    [selectedProjectId, query],
  );

  const matchesFeishu = useCallback(
    (f: BoardFeishuItem) => {
      if (!query) return true;
      return (
        f.chatName.toLowerCase().includes(query) ||
        f.draftText.toLowerCase().includes(query) ||
        f.messages.some(
          (m) =>
            m.senderName.toLowerCase().includes(query) ||
            m.content.toLowerCase().includes(query),
        )
      );
    },
    [query],
  );

  const data = useMemo(() => {
    const agents = snapshot?.agents ?? [];
    const attention: BoardAgentCard[] = [];
    const running: BoardAgentCard[] = [];
    const idle: BoardAgentCard[] = [];

    for (const a of agents) {
      if (!matchesAgent(a)) continue;
      if (a.requiresAttention) {
        attention.push(a);
      } else if (a.status === "running" || a.status === "initializing") {
        running.push(a);
      } else {
        const ts = Date.parse(a.updatedAt);
        if (a.pinned || withinTimeWindow(ts, timeWindow)) {
          idle.push(a);
        }
      }
    }

    const feishuPending = (snapshot?.feishuPending ?? []).filter(matchesFeishu);
    const feishuOutbound = (snapshot?.feishuOutbound ?? []).filter((o) => {
      if (!query) return true;
      return (
        o.chatName.toLowerCase().includes(query) ||
        o.questionText.toLowerCase().includes(query)
      );
    });
    const feishuAuto = (snapshot?.feishuAutoReplied ?? []).filter((f) => {
      if (!matchesFeishu(f)) return false;
      const ts = f.resolvedAt || f.updatedAt || f.createdAt;
      return withinTimeWindow(ts, timeWindow);
    });

    // Group auto-replied records by chat/person, preserving newest-first order
    const groupMap = new Map<
      string,
      { key: string; chatName: string; chatType: string; latestTs: number; items: BoardFeishuItem[] }
    >();
    for (const item of feishuAuto) {
      const key = item.chatId || item.chatName;
      const ts = item.resolvedAt || item.updatedAt || item.createdAt;
      const existing = groupMap.get(key);
      if (existing) {
        existing.items.push(item);
        if (ts > existing.latestTs) existing.latestTs = ts;
      } else {
        groupMap.set(key, {
          key,
          chatName: item.chatName,
          chatType: item.chatType,
          latestTs: ts,
          items: [item],
        });
      }
    }
    const feishuAutoGroups = Array.from(groupMap.values()).sort((a, b) => b.latestTs - a.latestTs);

    return { attention, running, idle, feishuPending, feishuOutbound, feishuAuto, feishuAutoGroups };
  }, [snapshot, matchesAgent, matchesFeishu, timeWindow, query]);

  const projectCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of snapshot?.agents ?? []) {
      map.set(a.projectId, (map.get(a.projectId) ?? 0) + 1);
    }
    return map;
  }, [snapshot]);

  const activeProjects = useMemo(() => {
    return (snapshot?.projects ?? []).filter((proj) => (projectCounts.get(proj.id) ?? 0) > 0);
  }, [snapshot, projectCounts]);

  const selectedAgent = useMemo(() => {
    if (!selected || selected.kind !== "agent") return null;
    return snapshot?.agents.find((a) => a.id === selected.id) ?? null;
  }, [selected, snapshot]);

  const selectedFeishu = useMemo(() => {
    if (!selected || selected.kind !== "feishu") return null;
    return (
      snapshot?.feishuAutoReplied.find((f) => f.id === selected.id) ??
      snapshot?.feishuPending.find((f) => f.id === selected.id) ??
      null
    );
  }, [selected, snapshot]);

  const handleOpenAgent = useCallback(
    (agentId: string) => {
      if (!agentId) return;
      if (navigation?.openAgent) {
        navigation.openAgent({ agentId });
      } else {
        toast.show("当前客户端不支持直接跳转 Tab", { variant: "warning" });
      }
    },
    [navigation, toast],
  );

  const handleOpenWorkspace = useCallback(
    (workspaceId: string) => {
      if (!workspaceId) return;
      if (navigation?.openWorkspace) {
        navigation.openWorkspace({ workspaceId });
      }
    },
    [navigation],
  );

  const handleSendReply = useCallback(async () => {
    if (
      !selectedAgent ||
      (!replyText.trim() && pastedImages.length === 0 && attachedSessions.length === 0) ||
      sending
    ) {
      return;
    }
    setSending(true);
    try {
      const res = await sendReply({
        agentId: selectedAgent.id,
        text: replyText.trim(),
        ...(selectedMode ? { sessionMode: selectedMode } : {}),
        ...(pastedImages.length > 0
          ? { images: pastedImages.map((img) => ({ data: img.data, mimeType: img.mimeType })) }
          : {}),
        ...(attachedSessions.length > 0
          ? { attachedSessionIds: attachedSessions.map((s) => s.id) }
          : {}),
      });
      if (res.ok) {
        setReplyText("");
        setComposerResetToken((n) => n + 1);
        setPastedImages([]);
        setAttachedSessions([]);
        setOpenMenu(null);
        setSelected(null);
        toast.show("已发送给 Agent", { variant: "success" });
      } else {
        toast.error(res.error || "发送失败");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "发送失败");
    } finally {
      setSending(false);
    }
  }, [selectedAgent, replyText, pastedImages, attachedSessions, selectedMode, sending, sendReply, toast]);

  const handlePermission = useCallback(
    async (agentId: string, requestId: string, behavior: "allow" | "deny") => {
      const res = await respondPerm({ agentId, requestId, behavior });
      if (res.ok) {
        toast.show(behavior === "allow" ? "已允许权限" : "已拒绝权限", { variant: "success" });
      } else {
        toast.error(res.error || "处理权限失败");
      }
    },
    [respondPerm, toast],
  );

  const handleDismissAttention = useCallback(
    async (agentId: string) => {
      const res = await dismissAttention({ agentId });
      if (res.ok) {
        if (selected?.kind === "agent" && selected.id === agentId) {
          setSelected(null);
        }
        toast.show("已移出待处理", { variant: "success" });
      }
    },
    [dismissAttention, selected, toast],
  );

  const handleArchive = useCallback(
    async (agentId: string) => {
      const res = await archiveAgent({ agentId });
      if (res.ok) {
        toast.show("已归档会话", { variant: "success" });
        if (selected?.kind === "agent" && selected.id === agentId) {
          setSelected(null);
        }
      } else {
        toast.error(res.error || "归档失败");
      }
    },
    [archiveAgent, toast, selected],
  );

  const handleMarkRead = useCallback(
    async (ids?: string[], all?: boolean) => {
      await markAutoRead({ ids, all });
      if (all) {
        toast.show("已将飞书自动回复全部标为已阅", { variant: "success" });
      }
    },
    [markAutoRead, toast],
  );

  const handleHoverRead = useCallback(
    (id: string) => {
      setLocalReadIds((prev) => {
        if (prev[id]) return prev;
        void markAutoRead({ ids: [id] });
        return { ...prev, [id]: true };
      });
    },
    [markAutoRead],
  );

  const handleSelectFeishu = useCallback(
    (item: BoardFeishuItem) => {
      setSelected({ kind: "feishu", id: item.id });
      setFeishuDraftEdit(item.draftText || "");
      setFeishuReviseText("");
      if (item.autoReplied && !item.isRead) {
        handleHoverRead(item.id);
      }
    },
    [handleHoverRead],
  );

  const runFeishuAction = useCallback(
    async (
      key: string,
      fn: () => Promise<{ ok: boolean; error?: string | null }>,
      successMsg: string,
      closeOnSuccess = false,
    ) => {
      setFeishuBusyIds((prev) => ({ ...prev, [key]: true }));
      try {
        const res = await fn();
        if (res.ok) {
          toast.show(successMsg, { variant: "success" });
          if (closeOnSuccess) setSelected(null);
          void refresh();
        } else {
          toast.show(res.error || "操作失败", { variant: "error" });
        }
      } catch (err) {
        toast.show(err instanceof Error ? err.message : "操作失败", { variant: "error" });
      } finally {
        setFeishuBusyIds((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    },
    [refresh, toast],
  );

  const handleFeishuApprove = useCallback(
    (item: BoardFeishuItem, overrideText?: string) => {
      const text = (overrideText ?? item.draftText).trim();
      if (!text) {
        toast.show("回复内容不能为空", { variant: "error" });
        return;
      }
      void runFeishuAction(
        item.id,
        () => feishuApprove({ id: item.id, draftText: text }),
        "已发送到飞书",
        selected?.kind === "feishu" && selected.id === item.id,
      );
    },
    [feishuApprove, runFeishuAction, selected, toast],
  );

  const handleFeishuReact = useCallback(
    (
      item: BoardFeishuItem,
      reactionType: "OK" | "THUMBSUP" | "DONE" | "THANKS" | "JIAYI" | "APPLAUSE" | "HEART" = "OK",
    ) => {
      void runFeishuAction(
        item.id,
        () =>
          feishuReact({
            id: item.id,
            reactionType,
            msgId: item.latestMsgId || undefined,
          }),
        `已贴表情 ${reactionType}`,
        selected?.kind === "feishu" && selected.id === item.id,
      );
    },
    [feishuReact, runFeishuAction, selected],
  );

  const handleFeishuIgnore = useCallback(
    (item: BoardFeishuItem) => {
      const isProc = item.status === "processing";
      void runFeishuAction(
        item.id,
        () =>
          feishuIgnore({
            id: item.id,
            reason: isProc ? "在看板手动取消排查" : "在看板手动忽略",
          }),
        isProc ? "已取消排查" : "已忽略草稿",
        selected?.kind === "feishu" && selected.id === item.id,
      );
    },
    [feishuIgnore, runFeishuAction, selected],
  );

  const handleFeishuRevise = useCallback(
    (item: BoardFeishuItem, instruction: string) => {
      const trimmed = instruction.trim();
      if (!trimmed) return;
      void runFeishuAction(
        item.id,
        async () => {
          const res = await feishuRevise({ id: item.id, instruction: trimmed });
          if (res.ok) setFeishuReviseText("");
          return res;
        },
        "已通知 AI 按要求重写草稿",
      );
    },
    [feishuRevise, runFeishuAction],
  );

  const handleFeishuDelete = useCallback(
    (item: BoardFeishuItem) => {
      void runFeishuAction(
        item.id,
        () => feishuDelete({ id: item.id }),
        "已删除记录",
        selected?.kind === "feishu" && selected.id === item.id,
      );
    },
    [feishuDelete, runFeishuAction, selected],
  );

  const handleFeishuUntrack = useCallback(
    (item: BoardOutboundItem) => {
      void runFeishuAction(
        `out_${item.id}`,
        () => feishuUntrack({ chatId: item.chatId, inquiryId: item.id }),
        "已停止追踪该飞书提问",
      );
    },
    [feishuUntrack, runFeishuAction],
  );

  // Only pending confirmations count toward the Feishu badge; auto-replies are passive feed only
  const feishuBadgeTotal = snapshot?.counts.feishuPending ?? 0;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          flex: 1,
          backgroundColor: p.canvasBg,
        },
        header: {
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: p.border,
          backgroundColor: p.headerBg,
          gap: 8,
        },
        headerTop: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 8,
        },
        titleRow: {
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        },
        title: {
          fontSize: 15,
          fontWeight: "700",
          color: p.text,
        },
        controlsRow: {
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          flexWrap: "wrap",
        },
        searchBox: {
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: p.columnBg,
          borderWidth: 1,
          borderColor: p.border,
          borderRadius: 7,
          paddingHorizontal: 8,
          height: 30,
          minWidth: 185,
          gap: 5,
        },
        searchInput: {
          flex: 1,
          fontSize: 12,
          color: p.text,
          paddingVertical: 0,
        },
        pill: {
          paddingHorizontal: 9,
          paddingVertical: 4,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: "transparent",
          backgroundColor: "transparent",
        },
        pillActive: {
          backgroundColor: p.feishuBrand.softBg,
          borderColor: p.feishuBrand.border,
        },
        pillText: {
          fontSize: 12,
          color: p.textMuted,
          fontWeight: "500",
        },
        pillTextActive: {
          color: p.feishuBrand.text,
          fontWeight: "600",
        },
        toggleBtn: {
          height: 30,
          paddingHorizontal: 10,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: p.border,
          backgroundColor: p.columnBg,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        },
        toggleBtnActive: {
          backgroundColor: p.feishuBrand.softBg,
          borderColor: p.feishuBrand.border,
        },
        badgeDot: {
          minWidth: 16,
          height: 16,
          borderRadius: 8,
          paddingHorizontal: 4,
          backgroundColor: p.feishuBrand.accent,
          alignItems: "center",
          justifyContent: "center",
        },
        badgeDotText: {
          fontSize: 10,
          fontWeight: "700",
          color: "#FFFFFF",
        },
        body: {
          flex: 1,
          flexDirection: "row",
        },
        boardArea: {
          flex: 1,
          flexDirection: "row",
          padding: 12,
          gap: 12,
        },
        column: {
          flex: 1,
          minWidth: 240,
          backgroundColor: p.columnBg,
          borderRadius: 11,
          borderWidth: 1,
          borderColor: p.border,
          overflow: "hidden",
        },
        columnHeader: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 12,
          paddingVertical: 9,
          borderBottomWidth: 1,
          borderBottomColor: p.border,
        },
        columnTitleRow: {
          flexDirection: "row",
          alignItems: "center",
          gap: 7,
        },
        columnTitle: {
          fontSize: 13,
          fontWeight: "700",
          color: p.text,
        },
        columnList: {
          padding: 9,
          gap: 8,
        },
        emptyText: {
          fontSize: 12,
          color: p.textSubtle,
          textAlign: "center",
          paddingVertical: 26,
        },
        rightPane: {
          width: isCompact ? "100%" : 360,
          borderLeftWidth: isCompact ? 0 : 1,
          borderLeftColor: p.border,
          backgroundColor: p.feishuRailBg,
          flexDirection: "column",
        },
        rightHeader: {
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: p.border,
          backgroundColor: p.headerBg,
          gap: 8,
        },
        feishuSectionHeader: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 12,
          paddingVertical: 7,
          borderBottomWidth: 1,
          borderBottomColor: p.border,
        },
        smallBtn: {
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: p.borderStrong,
          backgroundColor: p.columnBg,
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
        },
        smallBtnPrimary: {
          backgroundColor: p.feishuBrand.accent,
          borderColor: p.feishuBrand.accent,
        },
        smallBtnText: {
          fontSize: 11,
          fontWeight: "600",
          color: p.text,
        },
        smallBtnPrimaryText: {
          fontSize: 11,
          fontWeight: "600",
          color: "#FFFFFF",
        },
        drawerContent: {
          padding: 12,
          gap: 8,
        },
        sectionLabel: {
          fontSize: 11,
          fontWeight: "700",
          color: p.textSubtle,
          marginTop: 4,
        },
        quoteBox: {
          backgroundColor: p.cardBg,
          borderRadius: 8,
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderWidth: 1,
          borderColor: p.border,
        },
        replyBox: {
          backgroundColor: p.cardBg,
          borderRadius: 8,
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderWidth: 1,
          borderColor: p.border,
          borderLeftWidth: 3,
          borderLeftColor: p.feishuBrand.accent,
        },
        msgBubbleUser: {
          alignSelf: "flex-end",
          maxWidth: "88%",
          backgroundColor: p.feishuBrand.accent,
          borderRadius: 10,
          paddingHorizontal: 10,
          paddingVertical: 7,
        },
        msgBubbleAssistant: {
          alignSelf: "flex-start",
          maxWidth: "94%",
          backgroundColor: p.cardBg,
          borderWidth: 1,
          borderColor: p.border,
          borderRadius: 10,
          paddingHorizontal: 10,
          paddingVertical: 7,
        },
        msgBubbleTool: {
          alignSelf: "flex-start",
          backgroundColor: p.columnBg,
          borderRadius: 6,
          paddingHorizontal: 8,
          paddingVertical: 4,
        },
        composer: {
          borderTopWidth: 1,
          borderTopColor: p.border,
          padding: 10,
          backgroundColor: p.headerBg,
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 8,
        },
        composerInput: {
          flex: 1,
          minHeight: 34,
          maxHeight: 110,
          backgroundColor: p.columnBg,
          borderWidth: 1,
          borderColor: p.borderStrong,
          borderRadius: 8,
          paddingHorizontal: 10,
          paddingVertical: 6,
          fontSize: 13,
          color: p.text,
        },
        sendBtn: {
          height: 34,
          paddingHorizontal: 12,
          borderRadius: 8,
          backgroundColor: p.feishuBrand.accent,
          alignItems: "center",
          justifyContent: "center",
        },
      }),
    [p, isCompact],
  );

  const idleVisible = showAllIdle ? data.idle : data.idle.slice(0, 12);
  const idleHiddenCount = Math.max(0, data.idle.length - idleVisible.length);

  const agentColumns: Array<{
    key: AgentColKey;
    title: string;
    tone: BoardPalette["attention"];
    items: BoardAgentCard[];
    totalCount: number;
    emptyText: string;
    showArchive?: boolean;
  }> = [
    {
      key: "attention",
      title: "待处理",
      tone: p.attention,
      items: data.attention,
      totalCount: data.attention.length,
      emptyText: "目前没有需要你介入的会话",
    },
    {
      key: "running",
      title: "运行中",
      tone: p.running,
      items: data.running,
      totalCount: data.running.length,
      emptyText: "暂无运行中的会话",
    },
    {
      key: "idle",
      title: "最近活跃",
      tone: p.idle,
      items: idleVisible,
      totalCount: data.idle.length,
      emptyText: "该时间段内无活跃会话",
      showArchive: true,
    },
  ];

  const renderOutboundSideCard = (item: BoardOutboundItem) => {
    const busy = Boolean(feishuBusyIds[`out_${item.id}`]);
    return (
      <View
        key={item.id}
        style={{
          backgroundColor: p.feishuPending.softBg,
          borderRadius: 9,
          borderWidth: 1,
          borderColor: p.feishuPending.border,
          borderLeftWidth: 3,
          borderLeftColor: p.feishuPending.accent,
          paddingHorizontal: 10,
          paddingVertical: 8,
          gap: 5,
          opacity: busy ? 0.6 : 1,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: "700", color: p.text, flex: 1 }}>
            {item.chatName}
          </Text>
          <Text style={{ fontSize: 10, fontWeight: "600", color: p.feishuPending.text }}>等对方回</Text>
        </View>
        {item.questionText ? (
          <Text numberOfLines={2} style={{ fontSize: 12, color: p.textMuted }}>
            {item.questionText}
          </Text>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Pressable
            onPress={() => handleFeishuUntrack(item)}
            disabled={busy}
            style={{
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 5,
              borderWidth: 1,
              borderColor: p.borderStrong,
              backgroundColor: p.cardBg,
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: "600", color: p.textMuted }}>
              {busy ? "处理中..." : "停止追踪"}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  };

  // Split vertically: Top = Pending (pinned when non-empty), Bottom = Quiet grouped Auto-replied feed
  const renderFeishuSidebarContent = () => {
    const pendingTotal = data.feishuPending.length + data.feishuOutbound.length;

    return (
      <>
        <View style={styles.rightHeader}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="MessageSquare" size={14} color={p.textMuted} />
              <Text style={{ fontSize: 13, fontWeight: "700", color: p.text }}>飞书动态</Text>
            </View>
            {!isCompact ? (
              <Pressable onPress={() => setFeishuOpen(false)}>
                <Icon name="PanelRightClose" size={15} color={p.textMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Top Section: Pinned Pending Confirmations (only shown when non-empty) */}
        {pendingTotal > 0 ? (
          <View
            style={{
              maxHeight: "42%",
              borderBottomWidth: 1,
              borderBottomColor: p.borderStrong,
              backgroundColor: p.feishuPending.softBg,
            }}
          >
            <View style={styles.feishuSectionHeader}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: p.feishuPending.accent }} />
                <Text style={{ fontSize: 12, fontWeight: "700", color: p.feishuPending.text }}>
                  待你确认
                </Text>
              </View>
              <View
                style={{
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                  borderRadius: 999,
                  backgroundColor: p.feishuPending.accent,
                }}
              >
                <Text style={{ fontSize: 10, fontWeight: "700", color: "#FFFFFF" }}>
                  {pendingTotal}
                </Text>
              </View>
            </View>
            <ScrollView contentContainerStyle={styles.columnList}>
              {data.feishuPending.map((item) => (
                <FeishuPendingCard
                  key={item.id}
                  item={item}
                  selected={selected?.kind === "feishu" && selected.id === item.id}
                  busy={Boolean(feishuBusyIds[item.id])}
                  palette={p}
                  onSelect={() => handleSelectFeishu(item)}
                  onOpenAgent={() => handleOpenAgent(item.agentId)}
                  onApprove={() => handleFeishuApprove(item)}
                  onQuickReact={() => handleFeishuReact(item, "OK")}
                  onIgnore={() => handleFeishuIgnore(item)}
                />
              ))}
              {data.feishuOutbound.map(renderOutboundSideCard)}
            </ScrollView>
          </View>
        ) : null}

        {/* Bottom Section: Quiet Auto-Replied Event Feed grouped by chat/person (3 per group default) */}
        <View style={{ flex: 1 }}>
          <View style={styles.feishuSectionHeader}>
            <Text style={{ fontSize: 11, fontWeight: "600", color: p.textSubtle }}>
              已自动回复 · 按会话分组
            </Text>
            <Text style={{ fontSize: 11, color: p.textSubtle }}>
              {data.feishuAuto.length} 条
            </Text>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 10, gap: 10 }}>
            {data.feishuAutoGroups.length === 0 ? (
              <Text style={styles.emptyText}>该时间段内暂无自动回复记录</Text>
            ) : (
              data.feishuAutoGroups.map((group) => {
                const expanded = Boolean(expandedAutoGroups[group.key]);
                const visibleItems = expanded ? group.items : group.items.slice(0, 3);
                const hiddenCount = Math.max(0, group.items.length - 3);
                return (
                  <View
                    key={group.key}
                    style={{
                      backgroundColor: p.cardBg,
                      borderRadius: 9,
                      borderWidth: 1,
                      borderColor: p.border,
                      padding: 8,
                      gap: 4,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingHorizontal: 4,
                        paddingBottom: 5,
                        borderBottomWidth: 1,
                        borderBottomColor: p.border,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 3,
                            paddingHorizontal: 5,
                            paddingVertical: 1,
                            borderRadius: 4,
                            backgroundColor:
                              group.chatType === "p2p"
                                ? p.projectTones[1].bg
                                : p.projectTones[0].bg,
                          }}
                        >
                          <Icon
                            name={group.chatType === "p2p" ? "User" : "Users"}
                            size={10}
                            color={
                              group.chatType === "p2p"
                                ? p.projectTones[1].text
                                : p.projectTones[0].text
                            }
                          />
                          <Text
                            style={{
                              fontSize: 9,
                              fontWeight: "600",
                              color:
                                group.chatType === "p2p"
                                  ? p.projectTones[1].text
                                  : p.projectTones[0].text,
                            }}
                          >
                            {chatTypeLabel(group.chatType)}
                          </Text>
                        </View>
                        <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: "700", color: p.text, flexShrink: 1 }}>
                          {group.chatName}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 10, color: p.textSubtle }}>
                        {group.items.length} 条 · {formatRelativeTime(group.latestTs)}
                      </Text>
                    </View>

                    <View style={{ gap: 2 }}>
                      {visibleItems.map((item) => (
                        <FeishuAutoRow
                          key={item.id}
                          item={item}
                          selected={selected?.kind === "feishu" && selected.id === item.id}
                          isUnread={!item.isRead && !localReadIds[item.id]}
                          palette={p}
                          onSelect={() => handleSelectFeishu(item)}
                          onOpenAgent={() => handleOpenAgent(item.agentId)}
                          onHoverRead={() => handleHoverRead(item.id)}
                        />
                      ))}
                    </View>

                    {hiddenCount > 0 ? (
                      <Pressable
                        onPress={() =>
                          setExpandedAutoGroups((prev) => ({
                            ...prev,
                            [group.key]: !prev[group.key],
                          }))
                        }
                        style={{
                          paddingVertical: 5,
                          alignItems: "center",
                          borderTopWidth: 1,
                          borderTopColor: p.border,
                          marginTop: 2,
                        }}
                      >
                        <Text style={{ fontSize: 11, color: p.textMuted }}>
                          {expanded ? "收起" : `展开其余 ${hiddenCount} 条`}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </>
    );
  };

  const c = theme.colors;

  const renderDetailModal = () => {
    const isOpen = Boolean(selectedAgent || selectedFeishu);
    if (!isOpen) return null;

    const modalTitle = selectedAgent
      ? selectedAgent.title
      : selectedFeishu
        ? selectedFeishu.chatName
        : "";

    const canSend = Boolean(
      (replyText.trim() || pastedImages.length > 0 || attachedSessions.length > 0) && !sending,
    );
    enterSendRef.current = () => {
      if (canSend) void handleSendReply();
    };
    const activeModeObj = composerMeta?.modes.find((m) => m.id === selectedMode);
    const noOutlineStyle = { outlineStyle: "none", outlineWidth: 0 } as unknown as Record<string, unknown>;

    const modalBody = (
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : Platform.OS === "android" ? "height" : undefined}
        keyboardVerticalOffset={isCompact && Platform.OS === "ios" ? 72 : 0}
        style={{ flex: 1, flexDirection: "column", backgroundColor: c.surface0 }}
      >
        {/* Minimal Paseo-style Header */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            paddingHorizontal: isCompact ? 14 : 18,
            paddingVertical: isCompact ? 9 : 11,
            borderBottomWidth: 1,
            borderBottomColor: c.border,
            backgroundColor: c.surface0,
          }}
        >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
              {selectedAgent?.provider ? (
                <ProviderIcon provider={selectedAgent.provider} size={18} />
              ) : (
                <Icon name="MessageSquare" size={16} color={c.foregroundMuted} />
              )}
              <View style={{ flex: 1, gap: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "600", color: c.foreground, flexShrink: 1 }}>
                    {modalTitle}
                  </Text>
                  {selectedAgent ? (() => {
                    const effectiveStatus = liveAgentStatus ?? selectedAgent.status;
                    const isRun = effectiveStatus === "running" || effectiveStatus === "initializing" || sending;
                    const isErr = effectiveStatus === "error";
                    const isAttn = !isRun && selectedAgent.requiresAttention;
                    const pillTone = isRun
                      ? p.running
                      : isErr
                        ? { softBg: "rgba(239,68,68,0.12)", text: c.statusDanger, accent: c.statusDanger }
                        : isAttn
                          ? p.attention
                          : p.idle;
                    const pillLabel = isRun
                      ? effectiveStatus === "initializing"
                        ? "启动中"
                        : "运行中"
                      : isErr
                        ? "出错"
                        : isAttn
                          ? "待处理"
                          : "空闲";
                    return (
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 5,
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 999,
                          backgroundColor: pillTone.softBg,
                        }}
                      >
                        <View
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 3,
                            backgroundColor: pillTone.accent,
                          }}
                        />
                        <Text style={{ fontSize: 10, fontWeight: "700", color: pillTone.text }}>
                          {pillLabel}
                        </Text>
                      </View>
                    );
                  })() : null}
                </View>
                {selectedAgent ? (
                  <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted }}>
                    {selectedAgent.projectName} / {selectedAgent.workspaceName}
                  </Text>
                ) : selectedFeishu ? (
                  <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted }}>
                    {chatTypeLabel(selectedFeishu.chatType)} ·{" "}
                    {formatClock(
                      selectedFeishu.resolvedAt ||
                        selectedFeishu.updatedAt ||
                        selectedFeishu.createdAt,
                    )}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              {selectedAgent ? (
                <>
                  {selectedAgent.requiresAttention &&
                  selectedAgent.pendingPermissions.length === 0 &&
                  selectedAgent.status !== "error" ? (
                    <IconBtn
                      icon="Check"
                      label="标记已处理"
                      size={14}
                      boxSize={28}
                      color={p.running.text}
                      bg={p.running.softBg}
                      hoverBg={p.running.border}
                      tooltipBg={c.foreground}
                      tooltipText={c.surface0}
                      onPress={() => void handleDismissAttention(selectedAgent.id)}
                    />
                  ) : null}
                  <IconBtn
                    icon="ExternalLink"
                    label="定位 Tab"
                    size={14}
                    boxSize={28}
                    color={c.foreground}
                    hoverBg={c.surface2}
                    tooltipBg={c.foreground}
                    tooltipText={c.surface0}
                    onPress={() => {
                      handleOpenAgent(selectedAgent.id);
                      setSelected(null);
                    }}
                  />
                  <IconBtn
                    icon="Archive"
                    label="归档"
                    size={14}
                    boxSize={28}
                    color={c.foregroundMuted}
                    hoverBg={c.surface2}
                    tooltipBg={c.foreground}
                    tooltipText={c.surface0}
                    onPress={() => void handleArchive(selectedAgent.id)}
                  />
                </>
              ) : selectedFeishu ? (
                <>
                  {selectedFeishu.agentId ? (
                    <IconBtn
                      icon="ExternalLink"
                      label="定位会话"
                      size={14}
                      boxSize={28}
                      color={c.foreground}
                      hoverBg={c.surface2}
                      tooltipBg={c.foreground}
                      tooltipText={c.surface0}
                      onPress={() => {
                        handleOpenAgent(selectedFeishu.agentId);
                        setSelected(null);
                      }}
                    />
                  ) : null}
                  {selectedFeishu.draftText ? (
                    <IconBtn
                      icon="Copy"
                      label="复制回复"
                      size={14}
                      boxSize={28}
                      color={c.foregroundMuted}
                      hoverBg={c.surface2}
                      tooltipBg={c.foreground}
                      tooltipText={c.surface0}
                      onPress={() => {
                        void copyText(selectedFeishu.draftText);
                        toast.show("已复制回复内容", { variant: "success" });
                      }}
                    />
                  ) : null}
                  <IconBtn
                    icon="Trash2"
                    label="删除记录"
                    size={14}
                    boxSize={28}
                    color={c.foregroundMuted}
                    hoverBg={c.surface2}
                    tooltipBg={c.foreground}
                    tooltipText={c.surface0}
                    onPress={() => handleFeishuDelete(selectedFeishu)}
                  />
                </>
              ) : null}

              <IconBtn
                icon="X"
                label="关闭"
                size={15}
                boxSize={28}
                color={c.foregroundMuted}
                hoverBg={c.surface2}
                tooltipBg={c.foreground}
                tooltipText={c.surface0}
                onPress={() => setSelected(null)}
              />
            </View>
          </View>

          {selectedAgent ? (
            <>
              {/* Centered Paseo Chat-style Conversation Stream */}
              <ScrollView
                ref={chatScrollRef}
                style={{ flex: 1 }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                onScrollBeginDrag={() => {
                  userScrolledRef.current = true;
                }}
                onContentSizeChange={() => {
                  if (!userScrolledRef.current && lastMsgYRef.current !== null) {
                    scrollToLastMsgTop();
                  }
                }}
                contentContainerStyle={{
                  paddingHorizontal: isCompact ? 14 : 28,
                  paddingTop: isCompact ? 14 : 20,
                  paddingBottom: 16,
                  alignItems: "center",
                }}
              >
                <View style={{ width: "100%", maxWidth: 780, gap: 18 }}>
                  {selectedAgent.pendingPermissions.map((perm) => (
                    <View
                      key={perm.id}
                      style={{
                        backgroundColor: c.surface1,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: c.border,
                        borderLeftWidth: 3,
                        borderLeftColor: c.statusWarning,
                        padding: 14,
                        gap: 8,
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: "600", color: c.foreground }}>
                        待审批权限：{perm.title || perm.name}
                      </Text>
                      {perm.description ? (
                        <Text style={{ fontSize: 12, color: c.foregroundMuted, lineHeight: 18 }}>
                          {perm.description}
                        </Text>
                      ) : null}
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <Pressable
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 5,
                            borderRadius: 7,
                            backgroundColor: c.foreground,
                          }}
                          onPress={() => void handlePermission(selectedAgent.id, perm.id, "allow")}
                        >
                          <Text style={{ fontSize: 12, fontWeight: "600", color: c.surface0 }}>允许</Text>
                        </Pressable>
                        <Pressable
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 5,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: c.border,
                            backgroundColor: c.surface0,
                          }}
                          onPress={() => void handlePermission(selectedAgent.id, perm.id, "deny")}
                        >
                          <Text style={{ fontSize: 12, color: c.foregroundMuted }}>拒绝</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}

                  {timelineLoading ? (
                    <Text style={{ fontSize: 12, color: c.foregroundMuted, textAlign: "center", paddingVertical: 40 }}>
                      正在加载对话内容...
                    </Text>
                  ) : timeline.length === 0 ? (
                    <Text style={{ fontSize: 12, color: c.foregroundMuted, textAlign: "center", paddingVertical: 40 }}>
                      暂无对话内容
                    </Text>
                  ) : (
                    timeline.map((msg, idx) => {
                      const isLast = idx === timeline.length - 1;
                      const onLastLayout = isLast
                        ? (e: { nativeEvent: { layout: { y: number } } }) => {
                            lastMsgYRef.current = e.nativeEvent.layout.y;
                            if (!userScrolledRef.current) {
                              scheduleScrollToLastMsgTop();
                            }
                          }
                        : undefined;

                      if (msg.role === "user") {
                        return (
                          <View
                            key={msg.id}
                            onLayout={onLastLayout}
                            style={{
                              alignSelf: "flex-end",
                              maxWidth: "82%",
                              backgroundColor: c.surface2,
                              borderRadius: 16,
                              paddingHorizontal: 14,
                              paddingVertical: 9,
                            }}
                          >
                            <Markdown>{msg.text}</Markdown>
                          </View>
                        );
                      }
                      if (msg.role === "system") {
                        return (
                          <View
                            key={msg.id}
                            onLayout={onLastLayout}
                            style={{
                              backgroundColor: c.surface1,
                              borderRadius: 10,
                              borderWidth: 1,
                              borderColor: c.border,
                              borderLeftWidth: 3,
                              borderLeftColor: c.statusDanger,
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                            }}
                          >
                            <Text selectable style={{ fontSize: 12, color: c.statusDanger, lineHeight: 18 }}>
                              {msg.text}
                            </Text>
                          </View>
                        );
                      }
                      return (
                        <View
                          key={msg.id}
                          onLayout={onLastLayout}
                          style={{ width: "100%", paddingHorizontal: 2 }}
                        >
                          <Markdown>{msg.text}</Markdown>
                        </View>
                      );
                    })
                  )}

                  {(() => {
                    const effectiveStatus = liveAgentStatus ?? selectedAgent.status;
                    const isRunningNow =
                      sending || effectiveStatus === "running" || effectiveStatus === "initializing";
                    if (!isRunningNow) return null;
                    const latestStep = liveActivity[liveActivity.length - 1];
                    const headline =
                      effectiveStatus === "initializing"
                        ? "AI 正在启动会话..."
                        : latestStep?.kind === "tool"
                          ? `AI 运行中 · 正在执行 ${latestStep.label}`
                          : latestStep?.kind === "reasoning"
                            ? "AI 运行中 · 正在思考分析..."
                            : latestStep?.kind === "todo"
                              ? `AI 运行中 · ${latestStep.label}`
                              : "AI 正在思考并处理中...";
                    return (
                      <View
                        style={{
                          backgroundColor: p.running.softBg,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: p.running.border,
                          borderLeftWidth: 3,
                          borderLeftColor: p.running.accent,
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          gap: 6,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <View
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: 4,
                              backgroundColor: p.running.accent,
                            }}
                          />
                          <Text style={{ fontSize: 12, fontWeight: "700", color: p.running.text, flex: 1 }}>
                            {headline}
                          </Text>
                        </View>
                        {liveActivity.length > 0 ? (
                          <View style={{ gap: 4, paddingLeft: 14 }}>
                            {liveActivity.slice(-5).map((act) => {
                              const iconChar =
                                act.kind === "reasoning"
                                  ? "💭"
                                  : act.status === "failed"
                                    ? "✕"
                                    : act.status === "completed"
                                      ? "✓"
                                      : "⏳";
                              return (
                                <Text
                                  key={act.id}
                                  numberOfLines={2}
                                  style={{ fontSize: 11, color: c.foregroundMuted, lineHeight: 16 }}
                                >
                                  {iconChar} {act.label}
                                  {act.detail ? ` · ${act.detail}` : ""}
                                </Text>
                              );
                            })}
                          </View>
                        ) : (
                          <Text style={{ fontSize: 11, color: c.foregroundMuted, paddingLeft: 14 }}>
                            暂未输出文字回复，正在等待模型响应或工具执行...
                          </Text>
                        )}
                      </View>
                    );
                  })()}
                </View>
              </ScrollView>

              {/* Paseo Chat-style Floating Card Composer */}
              <View
                style={{
                  paddingHorizontal: isCompact ? 12 : 28,
                  paddingTop: 6,
                  paddingBottom: 16,
                  alignItems: "center",
                  backgroundColor: c.surface0,
                }}
              >
                <View style={{ width: "100%", maxWidth: 780, gap: 6 }}>
                  {/* "+" Attachment Popover Menu */}
                  {openMenu === "plus" ? (
                    <View
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: c.surface1,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: c.border,
                        padding: 6,
                        gap: 2,
                        minWidth: 190,
                      }}
                    >
                      <Pressable
                        onPress={() => {
                          setSessionQuery("");
                          setOpenMenu("sessions");
                        }}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: 7,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <Icon name="History" size={14} color={c.foregroundMuted} />
                        <Text style={{ fontSize: 12, fontWeight: "500", color: c.foreground }}>
                          引用历史会话
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setOpenMenu(null);
                          handlePickImage();
                        }}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: 7,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <Icon name="Image" size={14} color={c.foregroundMuted} />
                        <Text style={{ fontSize: 12, fontWeight: "500", color: c.foreground }}>
                          添加图片（或直接 ⌘V）
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {/* Historical Session Picker (same zero-wake logic as paseo-session-context) */}
                  {openMenu === "sessions" ? (
                    <View
                      style={{
                        backgroundColor: c.surface1,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: c.border,
                        maxHeight: 260,
                        overflow: "hidden",
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          borderBottomWidth: 1,
                          borderBottomColor: c.border,
                        }}
                      >
                        <Icon name="Search" size={13} color={c.foregroundMuted} />
                        <TextInput
                          value={sessionQuery}
                          onChangeText={setSessionQuery}
                          placeholder="搜索历史会话标题、目录或 ID..."
                          placeholderTextColor={c.foregroundMuted}
                          style={[
                            {
                              flex: 1,
                              fontSize: 12,
                              color: c.foreground,
                              paddingVertical: 0,
                              borderWidth: 0,
                            },
                            noOutlineStyle,
                          ]}
                        />
                        <Pressable onPress={() => setOpenMenu(null)}>
                          <Icon name="X" size={13} color={c.foregroundMuted} />
                        </Pressable>
                      </View>
                      <ScrollView contentContainerStyle={{ padding: 6, gap: 2 }}>
                        {sessionResults.length === 0 ? (
                          <Text style={{ fontSize: 12, color: c.foregroundMuted, padding: 10 }}>
                            没有匹配的历史会话
                          </Text>
                        ) : (
                          sessionResults.map((sess) => {
                            const added = attachedSessions.some((x) => x.id === sess.id);
                            return (
                              <Pressable
                                key={sess.id}
                                onPress={() => {
                                  if (!added) {
                                    setAttachedSessions((prev) => [...prev, sess]);
                                  }
                                  setOpenMenu(null);
                                }}
                                style={{
                                  paddingHorizontal: 10,
                                  paddingVertical: 6,
                                  borderRadius: 7,
                                  backgroundColor: added ? c.surface2 : "transparent",
                                  gap: 2,
                                }}
                              >
                                <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: "600", color: c.foreground }}>
                                  {sess.title}
                                </Text>
                                <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted }}>
                                  {sess.subtitle}
                                </Text>
                              </Pressable>
                            );
                          })
                        )}
                      </ScrollView>
                    </View>
                  ) : null}

                  {/* Popover Menu for Mode or Slash Commands / Skills */}
                  {openMenu === "mode" && composerMeta && composerMeta.modes.length > 0 ? (
                    <View
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: c.surface1,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: c.border,
                        padding: 6,
                        gap: 2,
                        minWidth: 180,
                      }}
                    >
                      {composerMeta.modes.map((m) => {
                        const active = m.id === selectedMode;
                        return (
                          <Pressable
                            key={m.id}
                            onPress={() => {
                              setSelectedMode(m.id);
                              setOpenMenu(null);
                            }}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 7,
                              backgroundColor: active ? c.surface2 : "transparent",
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 10,
                            }}
                          >
                            <Text style={{ fontSize: 12, fontWeight: active ? "600" : "400", color: c.foreground }}>
                              {m.label}
                            </Text>
                            {active ? <Icon name="Check" size={12} color={c.foreground} /> : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  {openMenu === "commands" && composerMeta ? (
                    <View
                      style={{
                        backgroundColor: c.surface1,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: c.border,
                        maxHeight: 210,
                        overflow: "hidden",
                      }}
                    >
                      <ScrollView contentContainerStyle={{ padding: 6, gap: 2 }}>
                        {composerMeta.commands.length === 0 ? (
                          <Text style={{ fontSize: 12, color: c.foregroundMuted, padding: 10 }}>
                            该会话暂无可用的技能或斜杠命令
                          </Text>
                        ) : (
                          composerMeta.commands.map((cmd) => (
                            <Pressable
                              key={cmd.name}
                              onPress={() => {
                                const prefix = cmd.name.startsWith("/") ? cmd.name : `/${cmd.name}`;
                                setComposerInsert((prev) => ({
                                  seq: (prev?.seq ?? 0) + 1,
                                  text: `${prefix} `,
                                }));
                                setOpenMenu(null);
                              }}
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderRadius: 7,
                                gap: 2,
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: "600", color: c.foreground }}>
                                {cmd.name.startsWith("/") ? cmd.name : `/${cmd.name}`}
                              </Text>
                              {cmd.description ? (
                                <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted }}>
                                  {cmd.description}
                                </Text>
                              ) : null}
                            </Pressable>
                          ))
                        )}
                      </ScrollView>
                    </View>
                  ) : null}

                  <View
                    style={{
                      width: "100%",
                      backgroundColor: c.surface1,
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: c.border,
                      paddingHorizontal: 14,
                      paddingTop: 11,
                      paddingBottom: 9,
                      gap: 8,
                    }}
                  >
                    {/* Attached Sessions & Pasted Image Previews */}
                    {(attachedSessions.length > 0 || pastedImages.length > 0) ? (
                      <View style={{ gap: 6 }}>
                        {attachedSessions.length > 0 ? (
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                            {attachedSessions.map((sess) => (
                              <View
                                key={sess.id}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 5,
                                  paddingHorizontal: 8,
                                  paddingVertical: 4,
                                  borderRadius: 7,
                                  backgroundColor: c.surface2,
                                  borderWidth: 1,
                                  borderColor: c.border,
                                  maxWidth: 260,
                                }}
                              >
                                <Icon name="History" size={12} color={c.foregroundMuted} />
                                <Text numberOfLines={1} style={{ fontSize: 11, color: c.foreground, flexShrink: 1 }}>
                                  {sess.title}
                                </Text>
                                <Pressable
                                  onPress={() =>
                                    setAttachedSessions((prev) => prev.filter((x) => x.id !== sess.id))
                                  }
                                >
                                  <Icon name="X" size={11} color={c.foregroundMuted} />
                                </Pressable>
                              </View>
                            ))}
                          </View>
                        ) : null}

                        {pastedImages.length > 0 ? (
                          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                            <View style={{ flexDirection: "row", gap: 8, paddingBottom: 2 }}>
                              {pastedImages.map((img) => (
                                <View
                                  key={img.id}
                                  style={{
                                    width: 64,
                                    height: 64,
                                    borderRadius: 8,
                                    overflow: "hidden",
                                    borderWidth: 1,
                                    borderColor: c.border,
                                    position: "relative",
                                  }}
                                >
                                  <Image
                                    source={{ uri: img.previewUri }}
                                    style={{ width: 64, height: 64 }}
                                    resizeMode="cover"
                                  />
                                  <Pressable
                                    onPress={() =>
                                      setPastedImages((prev) => prev.filter((x) => x.id !== img.id))
                                    }
                                    style={{
                                      position: "absolute",
                                      top: 3,
                                      right: 3,
                                      width: 18,
                                      height: 18,
                                      borderRadius: 9,
                                      backgroundColor: "rgba(0,0,0,0.65)",
                                      alignItems: "center",
                                      justifyContent: "center",
                                    }}
                                  >
                                    <Icon name="X" size={11} color="#FFFFFF" />
                                  </Pressable>
                                </View>
                              ))}
                            </View>
                          </ScrollView>
                        ) : null}
                      </View>
                    ) : null}

                    <IsolatedReplyInput
                      placeholder={isCompact ? "回复这条会话…" : "回复这条会话…（支持 ⌘V 粘贴图片）"}
                      placeholderColor={c.foregroundMuted}
                      textColor={c.foreground}
                      maxHeight={isCompact ? 100 : 140}
                      resetToken={composerResetToken}
                      insertPayload={composerInsert}
                      onTextChange={setReplyText}
                      onEnterSendRef={enterSendRef}
                      isComposingRef={isComposingRef}
                      lastCompositionEndRef={lastCompositionEndRef}
                    />

                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <View
                        style={{
                          flex: 1,
                          minWidth: 0,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        {/* Paseo-style "+" Attachment Button (Historical Sessions + Images) */}
                        <Pressable
                          onPress={() =>
                            setOpenMenu((m) => (m === "plus" || m === "sessions" ? null : "plus"))
                          }
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: 13,
                            backgroundColor:
                              openMenu === "plus" || openMenu === "sessions" ? c.surface0 : c.surface2,
                            borderWidth: openMenu === "plus" || openMenu === "sessions" ? 1 : 0,
                            borderColor: c.border,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Icon name="Plus" size={14} color={c.foregroundMuted} />
                        </Pressable>

                        {/* Slash Commands / Skills Picker */}
                        <Pressable
                          onPress={() => setOpenMenu((m) => (m === "commands" ? null : "commands"))}
                          style={{
                            height: 26,
                            paddingHorizontal: 7,
                            borderRadius: 7,
                            backgroundColor: openMenu === "commands" ? c.surface0 : c.surface2,
                            borderWidth: openMenu === "commands" ? 1 : 0,
                            borderColor: c.border,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <Icon name="Sparkles" size={12} color={c.foregroundMuted} />
                          <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted }}>
                            {isCompact ? "技能" : "技能 / 命令"}
                            {composerMeta && composerMeta.commands.length > 0
                              ? ` (${composerMeta.commands.length})`
                              : ""}
                          </Text>
                        </Pressable>

                        {/* Session Mode Picker */}
                        {composerMeta && composerMeta.modes.length > 0 ? (
                          <Pressable
                            onPress={() => setOpenMenu((m) => (m === "mode" ? null : "mode"))}
                            style={{
                              height: 26,
                              paddingHorizontal: 7,
                              borderRadius: 7,
                              backgroundColor: openMenu === "mode" ? c.surface0 : c.surface2,
                              borderWidth: openMenu === "mode" ? 1 : 0,
                              borderColor: c.border,
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 4,
                              maxWidth: isCompact ? 104 : 180,
                            }}
                          >
                            <Icon name="SlidersHorizontal" size={12} color={c.foregroundMuted} />
                            <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted, flexShrink: 1 }}>
                              {activeModeObj?.label || selectedMode || "模式"}
                            </Text>
                          </Pressable>
                        ) : null}

                        {!isCompact ? (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginLeft: 2, flexShrink: 1 }}>
                            {selectedAgent.provider ? (
                              <ProviderIcon provider={selectedAgent.provider} size={13} />
                            ) : null}
                            <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted, opacity: 0.8 }}>
                              {selectedAgent.model || selectedAgent.provider}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <Pressable
                        disabled={!canSend}
                        onPress={() => void handleSendReply()}
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          flexShrink: 0,
                          backgroundColor: canSend ? c.foreground : c.surface2,
                          alignItems: "center",
                          justifyContent: "center",
                          opacity: canSend ? 1 : 0.45,
                        }}
                      >
                        <Icon
                          name={sending ? "Loader" : "ArrowUp"}
                          size={15}
                          color={canSend ? c.surface0 : c.foregroundMuted}
                        />
                      </Pressable>
                    </View>
                  </View>
                </View>
              </View>
            </>
          ) : selectedFeishu ? (
            <ScrollView
              style={{ flex: 1 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={{
                paddingHorizontal: isCompact ? 14 : 28,
                paddingVertical: 20,
                alignItems: "center",
              }}
            >
              <View style={{ width: "100%", maxWidth: 780, gap: 14 }}>
                {selectedFeishu.status === "processing" ? (
                  <View
                    style={{
                      backgroundColor: p.running.softBg,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: p.running.border,
                      borderLeftWidth: 3,
                      borderLeftColor: p.running.accent,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      gap: 8,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                        <View
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 4,
                            backgroundColor: p.running.accent,
                          }}
                        />
                        <Text style={{ fontSize: 12, fontWeight: "700", color: p.running.text, flex: 1 }}>
                          AI 正在后台排查并起草回复，你可以随时取消本次排查
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => handleFeishuIgnore(selectedFeishu)}
                        disabled={Boolean(feishuBusyIds[selectedFeishu.id])}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: p.borderStrong,
                          backgroundColor: c.surface0,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: "700", color: c.foreground }}>
                          {feishuBusyIds[selectedFeishu.id] ? "取消中..." : "取消排查"}
                        </Text>
                      </Pressable>
                    </View>
                    {liveActivity.length > 0 ? (
                      <View style={{ gap: 4, paddingLeft: 16 }}>
                        {liveActivity.slice(-5).map((act) => {
                          const iconChar =
                            act.kind === "reasoning"
                              ? "💭"
                              : act.status === "failed"
                                ? "✕"
                                : act.status === "completed"
                                  ? "✓"
                                  : "⏳";
                          return (
                            <Text
                              key={act.id}
                              numberOfLines={2}
                              style={{ fontSize: 11, color: c.foregroundMuted, lineHeight: 16 }}
                            >
                              {iconChar} {act.label}
                              {act.detail ? ` · ${act.detail}` : ""}
                            </Text>
                          );
                        })}
                      </View>
                    ) : (
                      <Text style={{ fontSize: 11, color: c.foregroundMuted, paddingLeft: 16 }}>
                        正在等待后台助手拉取上下文或执行工具...
                      </Text>
                    )}
                  </View>
                ) : null}

                <Text style={{ fontSize: 11, fontWeight: "600", color: c.foregroundMuted }}>
                  {selectedFeishu.autoReplied
                    ? "AI 已自动回复"
                    : selectedFeishu.status === "pending"
                      ? "AI 拟定草稿（可直接编辑后发送）"
                      : "AI 拟定草稿"}
                </Text>

                {selectedFeishu.status === "pending" ? (
                  <View
                    style={{
                      backgroundColor: c.surface1,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: c.border,
                      padding: 12,
                      gap: 10,
                    }}
                  >
                    <TextInput
                      multiline
                      value={feishuDraftEdit}
                      onChangeText={setFeishuDraftEdit}
                      placeholder="输入或修改要发给对方的飞书回复..."
                      style={{
                        minHeight: 72,
                        fontSize: 13,
                        color: c.foreground,
                        lineHeight: 20,
                      }}
                    />
                    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                      <Pressable
                        onPress={() => handleFeishuApprove(selectedFeishu, feishuDraftEdit)}
                        disabled={Boolean(feishuBusyIds[selectedFeishu.id]) || !feishuDraftEdit.trim()}
                        style={{
                          paddingHorizontal: 14,
                          paddingVertical: 6,
                          borderRadius: 8,
                          backgroundColor: p.feishuBrand.accent,
                          opacity:
                            Boolean(feishuBusyIds[selectedFeishu.id]) || !feishuDraftEdit.trim() ? 0.5 : 1,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: "700", color: "#FFFFFF" }}>
                          {feishuBusyIds[selectedFeishu.id] ? "处理中..." : "确认发送"}
                        </Text>
                      </Pressable>
                      {(
                        [
                          { code: "OK", label: "👌 OK" },
                          { code: "THUMBSUP", label: "👍 赞" },
                          { code: "DONE", label: "✅ 完成" },
                          { code: "THANKS", label: "🙏 感谢" },
                        ] as const
                      ).map((r) => (
                        <Pressable
                          key={r.code}
                          onPress={() => handleFeishuReact(selectedFeishu, r.code)}
                          disabled={Boolean(feishuBusyIds[selectedFeishu.id])}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: c.border,
                            backgroundColor: c.surface0,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: "600", color: c.foreground }}>
                            {r.label}
                          </Text>
                        </Pressable>
                      ))}
                      <Pressable
                        onPress={() => handleFeishuIgnore(selectedFeishu)}
                        disabled={Boolean(feishuBusyIds[selectedFeishu.id])}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: c.border,
                          backgroundColor: c.surface0,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: c.foregroundMuted }}>
                          忽略
                        </Text>
                      </Pressable>
                    </View>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        borderTopWidth: 1,
                        borderTopColor: c.border,
                        paddingTop: 10,
                      }}
                    >
                      <TextInput
                        value={feishuReviseText}
                        onChangeText={setFeishuReviseText}
                        placeholder="输入修改要求让 AI 重写（如：更简短一点 / 补充下周上线）"
                        style={{
                          flex: 1,
                          fontSize: 12,
                          color: c.foreground,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: c.border,
                          backgroundColor: c.surface0,
                        }}
                      />
                      <Pressable
                        onPress={() => handleFeishuRevise(selectedFeishu, feishuReviseText)}
                        disabled={Boolean(feishuBusyIds[selectedFeishu.id]) || !feishuReviseText.trim()}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: p.borderStrong,
                          backgroundColor: c.surface0,
                          opacity:
                            Boolean(feishuBusyIds[selectedFeishu.id]) || !feishuReviseText.trim() ? 0.5 : 1,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: "600", color: c.foreground }}>
                          AI 重写
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View
                    style={{
                      backgroundColor: c.surface1,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: c.border,
                      padding: 14,
                    }}
                  >
                    <Markdown>{selectedFeishu.draftText || "（空）"}</Markdown>
                  </View>
                )}

                <Text style={{ fontSize: 11, fontWeight: "600", color: c.foregroundMuted }}>
                  对方来信 ({selectedFeishu.messages.length})
                </Text>
                {selectedFeishu.messages.length === 0 ? (
                  <View
                    style={{
                      backgroundColor: c.surface1,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: c.border,
                      padding: 12,
                    }}
                  >
                    <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
                      无触发来信（主动外发或定时跟进）
                    </Text>
                  </View>
                ) : (
                  selectedFeishu.messages.map((m, idx) => (
                    <View
                      key={m.msgId || String(idx)}
                      style={{
                        backgroundColor: c.surface1,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: c.border,
                        padding: 12,
                        gap: 4,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "600", color: c.foregroundMuted }}>
                        {m.senderName || "对方"}{" "}
                        {m.timestamp ? `· ${formatClock(m.timestamp)}` : ""}
                      </Text>
                      <Markdown>{m.content || "[非文本消息]"}</Markdown>
                    </View>
                  ))
                )}

                {selectedFeishu.reasoning ? (
                  <>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: c.foregroundMuted }}>
                      AI 判断依据
                    </Text>
                    <View
                      style={{
                        backgroundColor: c.surface1,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: c.border,
                        padding: 12,
                      }}
                    >
                      <Markdown>{selectedFeishu.reasoning}</Markdown>
                    </View>
                  </>
                ) : null}
              </View>
            </ScrollView>
          ) : null}
      </KeyboardAvoidingView>
    );

    if (isCompact) {
      return (
        <Modal
          title={modalTitle}
          open={isOpen}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <Modal.Content scrollable={false} style={{ flex: 1 }}>
            {modalBody}
          </Modal.Content>
        </Modal>
      );
    }

    return (
      <View
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          zIndex: 50,
        }}
      >
        <Pressable
          onPress={() => setSelected(null)}
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: "rgba(0, 0, 0, 0.48)",
          }}
        />
        <View
          style={{
            width: "80%",
            maxWidth: 1040,
            height: "86%",
            backgroundColor: c.surface0,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: c.border,
            overflow: "hidden",
            flexDirection: "column",
            shadowColor: "#000",
            shadowOpacity: 0.22,
            shadowRadius: 24,
            shadowOffset: { width: 0, height: 10 },
          }}
        >
          {modalBody}
        </View>
      </View>
    );
  };

  const showRightPane = !isCompact && feishuOpen;

  return (
    <View style={styles.root}>
      {/* Compact Header (Single row on PC: scrollable projects left + controls right; 2 rows on mobile) */}
      <View style={styles.header}>
        {!isCompact ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            {/* Left: Horizontally Scrollable Project Switcher */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flex: 1, minWidth: 0 }}
              contentContainerStyle={{ flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8 }}
            >
              <Pressable
                style={[styles.pill, selectedProjectId === "all" && styles.pillActive]}
                onPress={() => setSelectedProjectId("all")}
              >
                <Text style={[styles.pillText, selectedProjectId === "all" && styles.pillTextActive]}>
                  全部项目 ({snapshot?.agents.length ?? 0})
                </Text>
              </Pressable>
              {activeProjects.map((proj) => {
                const active = selectedProjectId === proj.id;
                return (
                  <Pressable
                    key={proj.id}
                    style={[styles.pill, active && styles.pillActive]}
                    onPress={() => setSelectedProjectId(proj.id)}
                  >
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>
                      {proj.name} ({projectCounts.get(proj.id) ?? 0})
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Right: Fixed Controls */}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
              <View style={styles.searchBox}>
                <Icon name="Search" size={13} color={p.textSubtle} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="搜索项目 / Tab / 飞书..."
                  placeholderTextColor={p.textSubtle}
                  style={[styles.searchInput, { outlineStyle: "none", outlineWidth: 0 } as unknown as Record<string, unknown>]}
                />
                {search ? (
                  <Pressable onPress={() => setSearch("")}>
                    <Icon name="X" size={12} color={p.textSubtle} />
                  </Pressable>
                ) : null}
              </View>

              {(["24h", "7d", "all"] as const).map((w) => (
                <Pressable
                  key={w}
                  style={[styles.pill, timeWindow === w && styles.pillActive]}
                  onPress={() => setTimeWindow(w)}
                >
                  <Text style={[styles.pillText, timeWindow === w && styles.pillTextActive]}>
                    {w === "24h" ? "今天" : w === "7d" ? "7天" : "全部"}
                  </Text>
                </Pressable>
              ))}

              <Pressable
                style={[styles.toggleBtn, feishuOpen && styles.toggleBtnActive]}
                onPress={() => setFeishuOpen((v) => !v)}
              >
                <Icon name="MessageSquare" size={13} color={p.feishuBrand.accent} />
                <Text style={{ fontSize: 12, fontWeight: "600", color: p.text }}>飞书</Text>
                {feishuBadgeTotal > 0 ? (
                  <View style={styles.badgeDot}>
                    <Text style={styles.badgeDotText}>
                      {feishuBadgeTotal > 99 ? "99+" : String(feishuBadgeTotal)}
                    </Text>
                  </View>
                ) : null}
              </Pressable>

              <Pressable style={styles.toggleBtn} onPress={() => void refresh()}>
                <Icon name="RefreshCw" size={13} color={p.textMuted} />
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <View style={styles.controlsRow}>
              <View style={[styles.searchBox, { flex: 1, minWidth: 120 }]}>
                <Icon name="Search" size={13} color={p.textSubtle} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="搜索项目 / Tab / 飞书..."
                  placeholderTextColor={p.textSubtle}
                  style={[styles.searchInput, { outlineStyle: "none", outlineWidth: 0 } as unknown as Record<string, unknown>]}
                />
                {search ? (
                  <Pressable onPress={() => setSearch("")}>
                    <Icon name="X" size={12} color={p.textSubtle} />
                  </Pressable>
                ) : null}
              </View>

              {(["24h", "7d", "all"] as const).map((w) => (
                <Pressable
                  key={w}
                  style={[styles.pill, timeWindow === w && styles.pillActive]}
                  onPress={() => setTimeWindow(w)}
                >
                  <Text style={[styles.pillText, timeWindow === w && styles.pillTextActive]}>
                    {w === "24h" ? "今天" : w === "7d" ? "7天" : "全部"}
                  </Text>
                </Pressable>
              ))}

              <Pressable style={styles.toggleBtn} onPress={() => void refresh()}>
                <Icon name="RefreshCw" size={13} color={p.textMuted} />
              </Pressable>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Pressable
                  style={[styles.pill, selectedProjectId === "all" && styles.pillActive]}
                  onPress={() => setSelectedProjectId("all")}
                >
                  <Text style={[styles.pillText, selectedProjectId === "all" && styles.pillTextActive]}>
                    全部项目 ({snapshot?.agents.length ?? 0})
                  </Text>
                </Pressable>
                {activeProjects.map((proj) => {
                  const active = selectedProjectId === proj.id;
                  return (
                    <Pressable
                      key={proj.id}
                      style={[styles.pill, active && styles.pillActive]}
                      onPress={() => setSelectedProjectId(proj.id)}
                    >
                      <Text style={[styles.pillText, active && styles.pillTextActive]}>
                        {proj.name} ({projectCounts.get(proj.id) ?? 0})
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </>
        )}

        {/* Mobile uses vertical accordion stream directly, no manual tab bar needed */}
      </View>

      {/* Main Layout */}
      <View style={styles.body}>
        {isCompact ? (
          loading && !snapshot ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <Text style={styles.emptyText}>正在加载工作台看板...</Text>
            </View>
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ padding: 10, gap: 10, paddingBottom: 24 }}
            >
              {/* 1. 待处理 (Default Expanded) */}
              <View
                style={{
                  backgroundColor: p.columnBg,
                  borderRadius: 11,
                  borderWidth: 1,
                  borderColor: p.border,
                  borderTopWidth: 2,
                  borderTopColor: p.attention.accent,
                  overflow: "hidden",
                }}
              >
                <Pressable
                  onPress={() =>
                    setMobileExpanded((prev) => ({ ...prev, attention: !prev.attention }))
                  }
                  style={[styles.columnHeader, { backgroundColor: p.attention.softBg }]}
                >
                  <View style={styles.columnTitleRow}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.attention.accent }} />
                    <Text style={styles.columnTitle}>待处理</Text>
                    <View
                      style={{
                        paddingHorizontal: 7,
                        paddingVertical: 1,
                        borderRadius: 999,
                        backgroundColor: p.cardBg,
                        borderWidth: 1,
                        borderColor: p.attention.border,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "700", color: p.attention.text }}>
                        {data.attention.length}
                      </Text>
                    </View>
                  </View>
                  <Icon
                    name={mobileExpanded.attention ? "ChevronDown" : "ChevronRight"}
                    size={15}
                    color={p.textMuted}
                  />
                </Pressable>
                {mobileExpanded.attention ? (
                  <View style={styles.columnList}>
                    {data.attention.length === 0 ? (
                      <Text style={[styles.emptyText, { paddingVertical: 14 }]}>
                        目前没有需要你介入的会话
                      </Text>
                    ) : (
                      data.attention.map((a) => (
                        <AgentCard
                          key={a.id}
                          agent={a}
                          selected={selected?.kind === "agent" && selected.id === a.id}
                          showDismiss
                          palette={p}
                          onSelect={() => setSelected({ kind: "agent", id: a.id })}
                          onOpenAgent={() => handleOpenAgent(a.id)}
                          onTogglePin={() => void togglePin({ agentId: a.id })}
                          onArchive={() => void handleArchive(a.id)}
                          onDismiss={() => void handleDismissAttention(a.id)}
                          onPermission={(reqId, beh) => void handlePermission(a.id, reqId, beh)}
                        />
                      ))
                    )}
                  </View>
                ) : null}
              </View>

              {/* 2. 飞书待确认 (Shown when non-empty, Default Expanded) */}
              {data.feishuPending.length + data.feishuOutbound.length > 0 ? (
                <View
                  style={{
                    backgroundColor: p.feishuPending.softBg,
                    borderRadius: 11,
                    borderWidth: 1,
                    borderColor: p.feishuPending.border,
                    borderTopWidth: 2,
                    borderTopColor: p.feishuPending.accent,
                    overflow: "hidden",
                  }}
                >
                  <Pressable
                    onPress={() =>
                      setMobileExpanded((prev) => ({
                        ...prev,
                        feishuPending: !prev.feishuPending,
                      }))
                    }
                    style={styles.columnHeader}
                  >
                    <View style={styles.columnTitleRow}>
                      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.feishuPending.accent }} />
                      <Text style={[styles.columnTitle, { color: p.feishuPending.text }]}>
                        飞书待确认
                      </Text>
                      <View
                        style={{
                          paddingHorizontal: 7,
                          paddingVertical: 1,
                          borderRadius: 999,
                          backgroundColor: p.feishuPending.accent,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "700", color: "#FFFFFF" }}>
                          {data.feishuPending.length + data.feishuOutbound.length}
                        </Text>
                      </View>
                    </View>
                    <Icon
                      name={mobileExpanded.feishuPending ? "ChevronDown" : "ChevronRight"}
                      size={15}
                      color={p.textMuted}
                    />
                  </Pressable>
                  {mobileExpanded.feishuPending ? (
                    <View style={styles.columnList}>
                      {data.feishuPending.map((item) => (
                        <FeishuPendingCard
                          key={item.id}
                          item={item}
                          selected={selected?.kind === "feishu" && selected.id === item.id}
                          busy={Boolean(feishuBusyIds[item.id])}
                          palette={p}
                          onSelect={() => handleSelectFeishu(item)}
                          onOpenAgent={() => handleOpenAgent(item.agentId)}
                          onApprove={() => void handleFeishuApprove(item)}
                          onQuickReact={() => void handleFeishuReact(item, "OK")}
                          onIgnore={() => void handleFeishuIgnore(item)}
                        />
                      ))}
                      {data.feishuOutbound.map(renderOutboundSideCard)}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* 3. 运行中 (Default Expanded) */}
              <View
                style={{
                  backgroundColor: p.columnBg,
                  borderRadius: 11,
                  borderWidth: 1,
                  borderColor: p.border,
                  borderTopWidth: 2,
                  borderTopColor: p.running.accent,
                  overflow: "hidden",
                }}
              >
                <Pressable
                  onPress={() =>
                    setMobileExpanded((prev) => ({ ...prev, running: !prev.running }))
                  }
                  style={[styles.columnHeader, { backgroundColor: p.running.softBg }]}
                >
                  <View style={styles.columnTitleRow}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.running.accent }} />
                    <Text style={styles.columnTitle}>运行中</Text>
                    <View
                      style={{
                        paddingHorizontal: 7,
                        paddingVertical: 1,
                        borderRadius: 999,
                        backgroundColor: p.cardBg,
                        borderWidth: 1,
                        borderColor: p.running.border,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "700", color: p.running.text }}>
                        {data.running.length}
                      </Text>
                    </View>
                  </View>
                  <Icon
                    name={mobileExpanded.running ? "ChevronDown" : "ChevronRight"}
                    size={15}
                    color={p.textMuted}
                  />
                </Pressable>
                {mobileExpanded.running ? (
                  <View style={styles.columnList}>
                    {data.running.length === 0 ? (
                      <Text style={[styles.emptyText, { paddingVertical: 14 }]}>
                        暂无运行中的会话
                      </Text>
                    ) : (
                      data.running.map((a) => (
                        <AgentCard
                          key={a.id}
                          agent={a}
                          selected={selected?.kind === "agent" && selected.id === a.id}
                          palette={p}
                          onSelect={() => setSelected({ kind: "agent", id: a.id })}
                          onOpenAgent={() => handleOpenAgent(a.id)}
                          onTogglePin={() => void togglePin({ agentId: a.id })}
                          onArchive={() => void handleArchive(a.id)}
                          onPermission={(reqId, beh) => void handlePermission(a.id, reqId, beh)}
                        />
                      ))
                    )}
                  </View>
                ) : null}
              </View>

              {/* 4. 飞书已自动回复 (Default Collapsed) */}
              <View
                style={{
                  backgroundColor: p.columnBg,
                  borderRadius: 11,
                  borderWidth: 1,
                  borderColor: p.border,
                  overflow: "hidden",
                }}
              >
                <Pressable
                  onPress={() =>
                    setMobileExpanded((prev) => ({ ...prev, feishuAuto: !prev.feishuAuto }))
                  }
                  style={styles.columnHeader}
                >
                  <View style={styles.columnTitleRow}>
                    <Icon name="MessageSquare" size={13} color={p.textMuted} />
                    <Text style={styles.columnTitle}>飞书已自动回复</Text>
                    <Text style={{ fontSize: 11, color: p.textSubtle }}>
                      {data.feishuAuto.length} 条
                    </Text>
                  </View>
                  <Icon
                    name={mobileExpanded.feishuAuto ? "ChevronDown" : "ChevronRight"}
                    size={15}
                    color={p.textMuted}
                  />
                </Pressable>
                {mobileExpanded.feishuAuto ? (
                  <View style={{ padding: 9, gap: 8 }}>
                    {data.feishuAutoGroups.length === 0 ? (
                      <Text style={[styles.emptyText, { paddingVertical: 14 }]}>
                        该时间段内暂无自动回复记录
                      </Text>
                    ) : (
                      data.feishuAutoGroups.map((group) => {
                        const expanded = Boolean(expandedAutoGroups[group.key]);
                        const visibleItems = expanded ? group.items : group.items.slice(0, 3);
                        const hiddenCount = Math.max(0, group.items.length - 3);
                        return (
                          <View
                            key={group.key}
                            style={{
                              backgroundColor: p.cardBg,
                              borderRadius: 9,
                              borderWidth: 1,
                              borderColor: p.border,
                              padding: 8,
                              gap: 4,
                            }}
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                paddingHorizontal: 4,
                                paddingBottom: 4,
                                borderBottomWidth: 1,
                                borderBottomColor: p.border,
                              }}
                            >
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 3,
                                    paddingHorizontal: 5,
                                    paddingVertical: 1,
                                    borderRadius: 4,
                                    backgroundColor:
                                      group.chatType === "p2p"
                                        ? p.projectTones[1].bg
                                        : p.projectTones[0].bg,
                                  }}
                                >
                                  <Icon
                                    name={group.chatType === "p2p" ? "User" : "Users"}
                                    size={10}
                                    color={
                                      group.chatType === "p2p"
                                        ? p.projectTones[1].text
                                        : p.projectTones[0].text
                                    }
                                  />
                                  <Text
                                    style={{
                                      fontSize: 9,
                                      fontWeight: "600",
                                      color:
                                        group.chatType === "p2p"
                                          ? p.projectTones[1].text
                                          : p.projectTones[0].text,
                                    }}
                                  >
                                    {chatTypeLabel(group.chatType)}
                                  </Text>
                                </View>
                                <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: "700", color: p.text, flexShrink: 1 }}>
                                  {group.chatName}
                                </Text>
                              </View>
                              <Text style={{ fontSize: 10, color: p.textSubtle }}>
                                {group.items.length} 条 · {formatRelativeTime(group.latestTs)}
                              </Text>
                            </View>
                            <View style={{ gap: 2 }}>
                              {visibleItems.map((item) => (
                                <FeishuAutoRow
                                  key={item.id}
                                  item={item}
                                  selected={selected?.kind === "feishu" && selected.id === item.id}
                                  isUnread={!item.isRead && !localReadIds[item.id]}
                                  palette={p}
                                  onSelect={() => handleSelectFeishu(item)}
                                  onOpenAgent={() => handleOpenAgent(item.agentId)}
                                  onHoverRead={() => handleHoverRead(item.id)}
                                />
                              ))}
                            </View>
                            {hiddenCount > 0 ? (
                              <Pressable
                                onPress={() =>
                                  setExpandedAutoGroups((prev) => ({
                                    ...prev,
                                    [group.key]: !prev[group.key],
                                  }))
                                }
                                style={{
                                  paddingVertical: 5,
                                  alignItems: "center",
                                  borderTopWidth: 1,
                                  borderTopColor: p.border,
                                  marginTop: 2,
                                }}
                              >
                                <Text style={{ fontSize: 11, color: p.textMuted }}>
                                  {expanded ? "收起" : `展开其余 ${hiddenCount} 条`}
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        );
                      })
                    )}
                  </View>
                ) : null}
              </View>

              {/* 5. 最近活跃 (Default Collapsed) */}
              <View
                style={{
                  backgroundColor: p.columnBg,
                  borderRadius: 11,
                  borderWidth: 1,
                  borderColor: p.border,
                  overflow: "hidden",
                }}
              >
                <Pressable
                  onPress={() =>
                    setMobileExpanded((prev) => ({ ...prev, idle: !prev.idle }))
                  }
                  style={styles.columnHeader}
                >
                  <View style={styles.columnTitleRow}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.idle.accent }} />
                    <Text style={styles.columnTitle}>最近活跃</Text>
                    <Text style={{ fontSize: 11, color: p.textSubtle }}>
                      {data.idle.length}
                    </Text>
                  </View>
                  <Icon
                    name={mobileExpanded.idle ? "ChevronDown" : "ChevronRight"}
                    size={15}
                    color={p.textMuted}
                  />
                </Pressable>
                {mobileExpanded.idle ? (
                  <View style={styles.columnList}>
                    {idleVisible.length === 0 ? (
                      <Text style={[styles.emptyText, { paddingVertical: 14 }]}>
                        该时间段内无活跃会话
                      </Text>
                    ) : (
                      <>
                        {idleVisible.map((a) => (
                          <AgentCard
                            key={a.id}
                            agent={a}
                            selected={selected?.kind === "agent" && selected.id === a.id}
                            showArchive
                            palette={p}
                            onSelect={() => setSelected({ kind: "agent", id: a.id })}
                            onOpenAgent={() => handleOpenAgent(a.id)}
                            onTogglePin={() => void togglePin({ agentId: a.id })}
                            onArchive={() => void handleArchive(a.id)}
                            onPermission={(reqId, beh) => void handlePermission(a.id, reqId, beh)}
                          />
                        ))}
                        {idleHiddenCount > 0 ? (
                          <Pressable
                            onPress={() => setShowAllIdle(true)}
                            style={{
                              paddingVertical: 8,
                              alignItems: "center",
                              borderRadius: 7,
                              borderWidth: 1,
                              borderColor: p.border,
                              backgroundColor: p.cardBg,
                            }}
                          >
                            <Text style={{ fontSize: 12, color: p.textMuted }}>
                              展开剩余 {idleHiddenCount} 个会话
                            </Text>
                          </Pressable>
                        ) : null}
                      </>
                    )}
                  </View>
                ) : null}
              </View>
            </ScrollView>
          )
        ) : (
          <>
            {loading && !snapshot ? (
              <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                <Text style={styles.emptyText}>正在加载工作台看板...</Text>
              </View>
            ) : (
              <View style={styles.boardArea}>
                {agentColumns.map((col) => (
                  <View
                    key={col.key}
                    style={[styles.column, { borderTopWidth: 2, borderTopColor: col.tone.accent }]}
                  >
                    <View style={[styles.columnHeader, { backgroundColor: col.tone.softBg }]}>
                      <View style={styles.columnTitleRow}>
                        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: col.tone.accent }} />
                        <Text style={styles.columnTitle}>{col.title}</Text>
                      </View>
                      <View
                        style={{
                          paddingHorizontal: 7,
                          paddingVertical: 1,
                          borderRadius: 999,
                          backgroundColor: p.cardBg,
                          borderWidth: 1,
                          borderColor: col.tone.border,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "700", color: col.tone.text }}>
                          {col.totalCount}
                        </Text>
                      </View>
                    </View>
                    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.columnList}>
                      {col.items.length === 0 ? (
                        <Text style={styles.emptyText}>{col.emptyText}</Text>
                      ) : (
                        <>
                          {col.items.map((a) => (
                            <AgentCard
                              key={a.id}
                              agent={a}
                              selected={selected?.kind === "agent" && selected.id === a.id}
                              showArchive={col.showArchive}
                              showDismiss={col.key === "attention"}
                              palette={p}
                              onSelect={() => setSelected({ kind: "agent", id: a.id })}
                              onOpenAgent={() => handleOpenAgent(a.id)}
                              onTogglePin={() => void togglePin({ agentId: a.id })}
                              onArchive={() => void handleArchive(a.id)}
                              onDismiss={() => void handleDismissAttention(a.id)}
                              onPermission={(reqId, beh) => void handlePermission(a.id, reqId, beh)}
                            />
                          ))}
                          {col.key === "idle" && idleHiddenCount > 0 ? (
                            <Pressable
                              onPress={() => setShowAllIdle(true)}
                              style={{
                                paddingVertical: 8,
                                alignItems: "center",
                                borderRadius: 7,
                                borderWidth: 1,
                                borderColor: p.border,
                                backgroundColor: p.cardBg,
                              }}
                            >
                              <Text style={{ fontSize: 12, color: p.textMuted }}>
                                展开剩余 {idleHiddenCount} 个会话
                              </Text>
                            </Pressable>
                          ) : null}
                        </>
                      )}
                    </ScrollView>
                  </View>
                ))}
              </View>
            )}

            {showRightPane ? (
              <View style={styles.rightPane}>
                {renderFeishuSidebarContent()}
              </View>
            ) : null}
          </>
        )}
      </View>

      {renderDetailModal()}
    </View>
  );
}
