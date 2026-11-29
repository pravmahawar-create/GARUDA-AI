/**
 * 🦅 GARUDA OS — INSTITUTIONAL TRADING STUDIO DESIGN SYSTEM (CTP-08)
 * Institutional dark terminal color palette, typography & elevation rules
 */

export const THEME = {
  // Color Palette
  bgMain: "#0B0C0E",
  panelSecondary: "#121519",
  surfaceElevated: "#191E24",
  surfaceHover: "#20262E",
  borderSubtle: "#262B33",
  borderActive: "#3E4654",
  borderGold: "#D6A84F",

  // Brand Accents
  gold: "#D6A84F",
  goldDim: "rgba(214, 168, 79, 0.12)",
  goldHover: "#E5BC68",
  goldBorder: "rgba(214, 168, 79, 0.3)",

  // Financial States
  positive: "#10B981", // restrained emerald green
  positiveDim: "rgba(16, 185, 129, 0.12)",
  negative: "#EF4444", // restrained red
  negativeDim: "rgba(239, 68, 68, 0.12)",
  warning: "#F59E0B",
  warningDim: "rgba(245, 158, 11, 0.12)",
  info: "#38BDF8",
  infoDim: "rgba(56, 189, 248, 0.12)",

  // Typography Colors
  textPrimary: "#F8FAFC",
  textSecondary: "#94A3B8",
  textMuted: "#64748B",
  textGold: "#D6A84F",

  // Typography Families
  fontMono: "'JetBrains Mono', 'Fira Code', 'SF Mono', Consolas, monospace",
  fontSans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
};

export const BADGE_STYLES = {
  live: {
    bg: "rgba(56, 189, 248, 0.12)",
    border: "1px solid rgba(56, 189, 248, 0.3)",
    color: "#38BDF8",
    label: "LIVE DATA"
  },
  historical: {
    bg: "rgba(168, 85, 247, 0.12)",
    border: "1px solid rgba(168, 85, 247, 0.3)",
    color: "#C084FC",
    label: "HISTORICAL DATA"
  },
  synthetic: {
    bg: "rgba(245, 158, 11, 0.12)",
    border: "1px solid rgba(245, 158, 11, 0.3)",
    color: "#FBBF24",
    label: "SYNTHETIC DATA"
  },
  paper: {
    bg: "rgba(16, 185, 129, 0.12)",
    border: "1px solid rgba(16, 185, 129, 0.3)",
    color: "#34D399",
    label: "PAPER TRADING ONLY"
  },
  blocked: {
    bg: "rgba(239, 68, 68, 0.12)",
    border: "1px solid rgba(239, 68, 68, 0.3)",
    color: "#F87171",
    label: "BLOCKED / UNAVAILABLE"
  },
  critical: {
    bg: "rgba(220, 38, 38, 0.2)",
    border: "1px solid rgba(220, 38, 38, 0.5)",
    color: "#FCA5A5",
    label: "CRITICAL RISK"
  }
};
