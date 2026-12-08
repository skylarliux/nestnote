export type Locale = "zh" | "en";

export type NightModePref = "auto" | "on" | "off";

export type CaregiverRole = "mom" | "dad" | "nanny" | "grandparent" | "other";

export type ActivityType = "feeding" | "diaper" | "sleep";

export type FeedingMethod = "breast" | "bottle" | "formula" | "mixed";
export type BreastSide = "left" | "right" | "both";

export type DiaperKind = "wet" | "dirty" | "both";
export type StoolColor =
  | "yellow"
  | "mustard"
  | "green"
  | "brown"
  | "pale"
  | "red_streak";
export type StoolTexture = "soft" | "seedy" | "watery" | "firm" | "mucus";

export interface FeedingPayload {
  method: FeedingMethod;
  amountMl?: number; // for bottle / formula / mixed
  durationMin?: number; // for breast / mixed
  side?: BreastSide;
}

export interface DiaperPayload {
  kind: DiaperKind;
  stoolColor?: StoolColor;
  stoolTexture?: StoolTexture;
  urineAmount?: "light" | "normal" | "heavy";
}

export type WakeReason =
  | "natural"
  | "hungry"
  | "diaper"
  | "gas_moro"
  | "put_down"
  | "noise";

export interface SleepPayload {
  quality?: "calm" | "restless";
  location?: "crib" | "arms" | "stroller";
  wakeReason?: WakeReason;
}

export interface ActivityEditEntry {
  editedAt: string; // ISO string
  editorName: string;
  editorRole: CaregiverRole;
  summary: string;
}

export type SyncStatus = "local" | "syncing" | "synced" | "offline" | "error";

export type SyncErrorCode =
  | "invalid_pin"
  | "network"
  | "unauthorized"
  | "rate_limited"
  | "payload_too_large"
  | null;

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  startAt: string; // ISO string
  endAt?: string; // ISO string (optional for diaper or bottle)
  updatedAt?: string; // ISO string for Last-Write-Wins sync
  deletedAt?: string; // ISO string for soft-delete tombstone
  caregiverName: string;
  caregiverRole: CaregiverRole;
  note?: string;
  feeding?: FeedingPayload;
  diaper?: DiaperPayload;
  sleep?: SleepPayload;
  editHistory?: ActivityEditEntry[];
}

export type SupplementKey = "d3" | "ad" | "probiotics";

export interface SupplementLogItem {
  checked: boolean;
  updatedAt: string; // ISO string (LWW)
  caregiverName: string;
}

export type DailySupplementMap = Partial<Record<SupplementKey, SupplementLogItem>>;

export interface GrowthRecord {
  id: string;
  date: string; // YYYY-MM-DD
  weightKg: number;
  updatedAt: string; // ISO string
  deletedAt?: string; // 软删除墓碑
}

export interface BabyProfile {
  name: string;
  birthDate: string; // YYYY-MM-DD
  weightKg?: number;
  feedingPreference: FeedingMethod;
  supplementsByDate?: Record<string, DailySupplementMap>;
  growthLogs?: GrowthRecord[];
}

export interface CaregiverSession {
  familyCode: string;
  caregiverName: string;
  caregiverRole: CaregiverRole;
  familyPin?: string;
}

export interface SavedFamilyEntry {
  familyCode: string;
  babyName: string;
  caregiverRole: CaregiverRole;
  caregiverName: string;
  familyPin?: string;
  lastUsedAt: string; // ISO string
}

export type PwaInstallEnv =
  | "standalone"
  | "wechat-inapp"
  | "native-prompt"
  | "ios-safari"
  | "ios-other"
  | "android-oem"
  | "desktop-other";

export interface ActiveTimer {
  type: "sleep" | "breast";
  startedAt: string; // ISO string
  side?: BreastSide;
}

export interface HandoverNote {
  text: string;
  updatedAt: string; // ISO string
  authorName: string;
  authorRole: CaregiverRole;
}

export interface FamilyWorkspace {
  familyCode: string;
  baby: BabyProfile;
  babyUpdatedAt?: string;
  activities: ActivityEvent[];
  activeTimer: ActiveTimer | null;
  timerUpdatedAt?: string;
  handoverNote?: HandoverNote;
  handoverUpdatedAt?: string;
  updatedAt: string;
}

export interface SnapshotMergePreview {
  incomingCode: string;
  incomingBabyName: string;
  incomingActivityCount: number;
  newActivityCount: number;
  updatedCount: number;
  duplicateCount: number;
  hasIncomingTimer: boolean;
  hasIncomingHandoverNote: boolean;
  incomingWorkspace: FamilyWorkspace;
}

export interface PredictionItem {
  predictedAt: string; // ISO string
  minutesFromNow: number; // negative means overdue
  confidence: "high" | "medium" | "low";
  basisKey: string;
  basisParams: Record<string, string | number>;
  avgIntervalMin: number;
}

export interface HealthInsight {
  id: string;
  severity: "good" | "watch" | "caution";
  titleKey: string;
  detailKey: string;
  params?: Record<string, string | number>;
}

export interface DailyMetric {
  dateKey: string; // MM-DD
  isoDate: string; // YYYY-MM-DD
  totalMilkMl: number;
  feedingCount: number;
  wetDiaperCount: number;
  dirtyDiaperCount: number;
  sleepHours: number;
  isToday?: boolean;
  hasAnyLog?: boolean;
}

export type HealthRangePreset = "24h" | "3d" | "7d" | "14d" | "30d" | "custom";

export interface HealthDateRange {
  preset: HealthRangePreset;
  startDate: string; // YYYY-MM-DD (used when preset === "custom")
  endDate: string; // YYYY-MM-DD (used when preset === "custom")
}

export interface RangeMetrics {
  feedingCount: number;
  totalMilkMl: number;
  breastMinutes: number;
  wetDiapers: number;
  dirtyDiapers: number;
  sleepHours: number;
  sleepCount: number;
  avgDailyMilkMl: number;
  avgDailySleepHours: number;
  avgDailyWetDiapers: number;
}

export interface HealthSummary {
  ageDays: number;
  ageMonths: number;
  rangePreset: HealthRangePreset;
  rangeStartDate: string; // YYYY-MM-DD
  rangeEndDate: string; // YYYY-MM-DD
  dayCount: number;
  last24h: {
    feedingCount: number;
    totalMilkMl: number;
    breastMinutes: number;
    wetDiapers: number;
    dirtyDiapers: number;
    sleepHours: number;
  };
  rangeStats: RangeMetrics;
  dailyMetrics: DailyMetric[];
  stoolColors: Record<StoolColor, number>;
  wakeReasons: Record<WakeReason, number>;
  insights: HealthInsight[];
  lastBreastSide?: BreastSide;
}
