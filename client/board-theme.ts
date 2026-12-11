import type { PluginScreenProps } from "@getpaseo/plugin/client";

export interface BoardPalette {
  isDark: boolean;
  canvasBg: string;
  headerBg: string;
  columnBg: string;
  cardBg: string;
  cardHoverBg: string;
  cardSelectedBg: string;
  feishuRailBg: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  // Column semantic tones
  attention: { accent: string; softBg: string; border: string; text: string };
  running: { accent: string; softBg: string; border: string; text: string };
  idle: { accent: string; softBg: string; border: string; text: string };
  // Feishu semantic tones
  feishuBrand: { accent: string; softBg: string; border: string; text: string };
  feishuPending: { accent: string; softBg: string; border: string; text: string };
  feishuAutoUnread: { accent: string; softBg: string; border: string; text: string };
  // Project tag palette
  projectTones: Array<{ bg: string; text: string; border: string }>;
}

function parseHexLuminance(color: string): number | null {
  const trimmed = color.trim();
  const hex = trimmed.startsWith("#") ? trimmed.slice(1) : "";
  if (hex.length === 3) {
    const r = Number.parseInt(hex[0] + hex[0], 16);
    const g = Number.parseInt(hex[1] + hex[1], 16);
    const b = Number.parseInt(hex[2] + hex[2], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  if (hex.length >= 6) {
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  const rgb = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgb) {
    const r = Number(rgb[1]);
    const g = Number(rgb[2]);
    const b = Number(rgb[3]);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  return null;
}

/**
 * Uses Paseo's native theme.colors for all base surfaces, borders, and typography
 * so the board matches the app's sidebar and native modals seamlessly in both
 * light and dark themes, while layering subtle semantic tints for hierarchy.
 */
export function buildBoardPalette(theme: PluginScreenProps["theme"]): BoardPalette {
  const c = theme.colors;
  const lum = parseHexLuminance(c.surface0);
  const isDark = lum !== null ? lum < 0.45 : true;

  if (isDark) {
    return {
      isDark: true,
      canvasBg: c.surface0,
      headerBg: c.surface0,
      columnBg: c.surface1,
      cardBg: c.surface0,
      cardHoverBg: c.surface2,
      cardSelectedBg: c.surface2,
      feishuRailBg: c.surface0,
      border: c.border,
      borderStrong: c.border,
      text: c.foreground,
      textMuted: c.foregroundMuted,
      textSubtle: c.foregroundMuted,
      attention: {
        accent: c.statusDanger,
        softBg: "rgba(244, 63, 94, 0.11)",
        border: "rgba(244, 63, 94, 0.30)",
        text: "#FDA4AF",
      },
      running: {
        accent: c.statusSuccess,
        softBg: "rgba(16, 185, 129, 0.11)",
        border: "rgba(16, 185, 129, 0.30)",
        text: "#6EE7B7",
      },
      idle: {
        accent: c.foregroundMuted,
        softBg: c.surface2,
        border: c.border,
        text: c.foregroundMuted,
      },
      feishuBrand: {
        accent: c.accent,
        softBg: "rgba(59, 130, 246, 0.12)",
        border: "rgba(59, 130, 246, 0.32)",
        text: "#93C5FD",
      },
      feishuPending: {
        accent: c.statusWarning,
        softBg: "rgba(245, 158, 11, 0.10)",
        border: "rgba(245, 158, 11, 0.32)",
        text: "#FCD34D",
      },
      feishuAutoUnread: {
        accent: c.accent,
        softBg: "rgba(56, 189, 248, 0.08)",
        border: "rgba(56, 189, 248, 0.28)",
        text: "#7DD3FC",
      },
      projectTones: [
        { bg: "rgba(99, 102, 241, 0.14)", text: "#A5B4FC", border: "rgba(99, 102, 241, 0.28)" },
        { bg: "rgba(20, 184, 166, 0.14)", text: "#5EEAD4", border: "rgba(20, 184, 166, 0.28)" },
        { bg: "rgba(245, 158, 11, 0.13)", text: "#FCD34D", border: "rgba(245, 158, 11, 0.26)" },
        { bg: "rgba(168, 85, 247, 0.14)", text: "#D8B4FE", border: "rgba(168, 85, 247, 0.28)" },
        { bg: "rgba(14, 165, 233, 0.14)", text: "#7DD3FC", border: "rgba(14, 165, 233, 0.28)" },
        { bg: "rgba(236, 72, 153, 0.13)", text: "#F9A8D4", border: "rgba(236, 72, 153, 0.26)" },
      ],
    };
  }

  return {
    isDark: false,
    canvasBg: c.surface0,
    headerBg: c.surface0,
    columnBg: c.surface1,
    cardBg: c.surface0,
    cardHoverBg: c.surface2,
    cardSelectedBg: c.surface2,
    feishuRailBg: c.surface0,
    border: c.border,
    borderStrong: c.border,
    text: c.foreground,
    textMuted: c.foregroundMuted,
    textSubtle: c.foregroundMuted,
    attention: {
      accent: c.statusDanger,
      softBg: "rgba(225, 29, 72, 0.08)",
      border: "rgba(225, 29, 72, 0.24)",
      text: "#BE123C",
    },
    running: {
      accent: c.statusSuccess,
      softBg: "rgba(5, 150, 105, 0.08)",
      border: "rgba(5, 150, 105, 0.24)",
      text: "#047857",
    },
    idle: {
      accent: c.foregroundMuted,
      softBg: c.surface2,
      border: c.border,
      text: c.foregroundMuted,
    },
    feishuBrand: {
      accent: c.accent,
      softBg: "rgba(51, 112, 255, 0.08)",
      border: "rgba(51, 112, 255, 0.24)",
      text: "#1D4ED8",
    },
    feishuPending: {
      accent: c.statusWarning,
      softBg: "rgba(217, 119, 6, 0.08)",
      border: "rgba(217, 119, 6, 0.25)",
      text: "#B45309",
    },
    feishuAutoUnread: {
      accent: c.accent,
      softBg: "rgba(2, 132, 199, 0.08)",
      border: "rgba(2, 132, 199, 0.24)",
      text: "#0369A1",
    },
    projectTones: [
      { bg: "rgba(79, 70, 229, 0.09)", text: "#4338CA", border: "rgba(79, 70, 229, 0.22)" },
      { bg: "rgba(15, 118, 110, 0.09)", text: "#0F766E", border: "rgba(15, 118, 110, 0.22)" },
      { bg: "rgba(180, 83, 9, 0.09)", text: "#B45309", border: "rgba(180, 83, 9, 0.22)" },
      { bg: "rgba(126, 34, 206, 0.09)", text: "#7E22CE", border: "rgba(126, 34, 206, 0.22)" },
      { bg: "rgba(3, 105, 161, 0.09)", text: "#0369A1", border: "rgba(3, 105, 161, 0.22)" },
      { bg: "rgba(190, 24, 93, 0.09)", text: "#BE185D", border: "rgba(190, 24, 93, 0.22)" },
    ],
  };
}

export function projectTone(palette: BoardPalette, name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return palette.projectTones[Math.abs(hash) % palette.projectTones.length];
}
