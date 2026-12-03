import type {
  CaregiverRole,
  StoolColor,
  StoolTexture,
  WakeReason,
} from "./types";

export const BOTTLE_PRESETS = [60, 90, 120, 150, 180] as const;

export const STOOL_COLORS: ReadonlyArray<{ id: StoolColor; swatch: string }> = [
  { id: "yellow", swatch: "#E5B82E" },
  { id: "mustard", swatch: "#C89B24" },
  { id: "green", swatch: "#6E8B45" },
  { id: "brown", swatch: "#7D5236" },
  { id: "pale", swatch: "#DDD6C7" },
  { id: "red_streak", swatch: "#C44536" },
];

export const STOOL_SWATCH: Record<StoolColor, string> = {
  yellow: "#E5B82E",
  mustard: "#C89B24",
  green: "#6E8B45",
  brown: "#7D5236",
  pale: "#DDD6C7",
  red_streak: "#C44536",
};

export const STOOL_TEXTURES: readonly StoolTexture[] = [
  "soft",
  "seedy",
  "watery",
  "firm",
  "mucus",
];

export const WAKE_REASONS: readonly WakeReason[] = [
  "natural",
  "hungry",
  "diaper",
  "gas_moro",
  "put_down",
  "noise",
];

export const ROLES: readonly CaregiverRole[] = [
  "mom",
  "nanny",
  "dad",
  "grandparent",
  "other",
];
