export type SeptianEpoch = 'pre_collapse' | 'dark_age' | 'septian';

export type SeptianSeason = 'spring' | 'summer' | 'autumn' | 'winter';

export type HistoryEraId = 'ancient' | 'early_septian' | 'post_orbal' | 'modern_arcs';

export type HistoryCategory =
  | 'sept_terrion'
  | 'war'
  | 'politics'
  | 'tech'
  | 'society'
  | 'story';

export type HistoryImportance = 'milestone' | 'major' | 'detail';

export type HistoryRegionId =
  | 'liberl'
  | 'crossbell'
  | 'erebonia'
  | 'calvard'
  | 'continental';

export type HistoryDensity = 'all' | 'milestones';

export type HistoryViewMode = 'stream' | 'parallel';

export type ChronicleChapterId =
  | 'ch_ancient_early'
  | 'ch_post_orbal'
  | 'ch_liberl'
  | 'ch_1204_1205'
  | 'ch_1206'
  | 'ch_1207'
  | 'ch_1208'
  | 'ch_1209'
  | 'all';

export interface SeptianDate {
  epoch: SeptianEpoch;
  year?: number;
  season?: SeptianSeason;
  month?: number;
  day?: number;
  time?: string;
  endYear?: number;
  endMonth?: number;
  endDay?: number;
  approx?: boolean;
  branchLabel?: string;
  displayOverride?: string;
  sortDayHint?: number;
  tieBreaker: number;
}

export interface HistoryEraDefinition {
  id: HistoryEraId;
  name: string;
  shortName: string;
  rangeLabel: string;
  order: number;
  accent: string;
}

export interface HistoryRegionDefinition {
  id: HistoryRegionId;
  name: string;
  shortName: string;
  order: number;
  accent: string;
}

export interface HistoryGameMilestone {
  id: string;
  title: string;
  subtitle?: string;
  yearLabel: string;
  eraId: HistoryEraId;
  regionId: HistoryRegionId;
  logoUrl?: string;
  accent: string;
  anchorSortKey: number;
  order: number;
}

export interface HistoryImageItem {
  url: string;
  caption?: string;
}

export interface HistoryEventRecord {
  id: string;
  date: SeptianDate;
  sortKey: number;
  eraId: HistoryEraId;
  title?: string;
  bodyMd: string;
  category: HistoryCategory;
  importance: HistoryImportance;
  regionIds: HistoryRegionId[];
  gameId?: string;
  entityIds: string[];
  images?: HistoryImageItem[];
  status?: 'published' | 'draft';
}

export interface HistoryDataset {
  schemaVersion: number;
  version: number;
  updatedAt: string;
  updatedBy?: string;
  eras: HistoryEraDefinition[];
  regions: HistoryRegionDefinition[];
  games: HistoryGameMilestone[];
  events: HistoryEventRecord[];
}

export interface HistoryViewerMountConfig {
  historyDataUrl?: string;
  historyFallbackUrl?: string;
  relationDataUrl?: string;
  relationFallbackUrl?: string;
  initialHistoryData?: HistoryDataset;
  mode?: 'full' | 'compact';
  defaultView?: HistoryViewMode;
  defaultDensity?: HistoryDensity;
  defaultChapter?: ChronicleChapterId;
  defaultEra?: string;
  defaultRegion?: string;
  defaultGame?: string;
  focusEntityId?: string;
  focusWpPostId?: number;
  limit?: number;
  fullHistoryPageUrl?: string;
  relationsPageUrl?: string;
  adminStudioUrl?: string;
}

export interface HistoryEntitySummary {
  id: string;
  canonicalName: string;
  nameEn?: string;
  entityType: string;
  defaultTitle?: string;
  defaultAvatarUrl?: string;
  wikiUrl?: string;
  wpPostId?: number;
  nationId?: string;
  aliases?: string[];
  arcs: string[];
  bio?: string;
}

export const HISTORY_EPOCH_META: Record<
  SeptianEpoch,
  { code: number; label: string; shortLabel: string }
> = {
  pre_collapse: { code: 0, label: '大崩坏以前（古代塞姆利亚）', shortLabel: '大崩坏前' },
  dark_age: { code: 1, label: '暗黑时代（七耀历以前）', shortLabel: '七耀历前' },
  septian: { code: 2, label: '七耀历 (S.)', shortLabel: '七耀历' },
};

export const HISTORY_SEASON_META: Record<
  SeptianSeason,
  { slot: number; label: string }
> = {
  spring: { slot: 7, label: '春' },
  summer: { slot: 13, label: '夏' },
  autumn: { slot: 19, label: '秋' },
  winter: { slot: 25, label: '冬' },
};

export const HISTORY_CATEGORY_META: Record<
  HistoryCategory,
  { label: string; color: string; bg: string }
> = {
  sept_terrion: {
    label: '至宝 · 异变',
    color: '#c084fc',
    bg: 'rgba(192, 132, 252, 0.16)',
  },
  war: {
    label: '战役 · 事变',
    color: '#fb7185',
    bg: 'rgba(251, 113, 133, 0.16)',
  },
  politics: {
    label: '政治 · 条约',
    color: '#fbbf24',
    bg: 'rgba(251, 191, 36, 0.16)',
  },
  tech: {
    label: '导力 · 科技',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.16)',
  },
  society: {
    label: '结社 · 暗跃',
    color: '#f472b6',
    bg: 'rgba(244, 114, 182, 0.16)',
  },
  story: {
    label: '正作 · 旅途',
    color: '#34d399',
    bg: 'rgba(52, 211, 153, 0.16)',
  },
};

export const HISTORY_IMPORTANCE_META: Record<
  HistoryImportance,
  { label: string; shortLabel: string; color: string }
> = {
  milestone: {
    label: '★ 历史转折点 (Milestone)',
    shortLabel: '转折点',
    color: '#fbbf24',
  },
  major: {
    label: '重要事件 (Major)',
    shortLabel: '重要',
    color: '#38bdf8',
  },
  detail: {
    label: '剧情细目 (Detail)',
    shortLabel: '细目',
    color: '#94a3b8',
  },
};

export const DEFAULT_HISTORY_ERAS: HistoryEraDefinition[] = [
  {
    id: 'ancient',
    name: '古代塞姆利亚 · 大崩坏前',
    shortName: '古代文明',
    rangeLabel: '大崩坏以前 ~ 大崩坏',
    order: 10,
    accent: '#c084fc',
  },
  {
    id: 'early_septian',
    name: '暗黑时代与七耀历中近世',
    shortName: '中近世',
    rangeLabel: '七耀历前 ~ S.1149',
    order: 20,
    accent: '#f59e0b',
  },
  {
    id: 'post_orbal',
    name: '导力革命与列强激荡',
    shortName: '导力革命后',
    rangeLabel: 'S.1150 ~ S.1200',
    order: 30,
    accent: '#38bdf8',
  },
  {
    id: 'modern_arcs',
    name: '七耀历激变期（正作时代）',
    shortName: '正作时代',
    rangeLabel: 'S.1201 ~ S.1209+',
    order: 40,
    accent: '#34d399',
  },
];

export const DEFAULT_HISTORY_REGIONS: HistoryRegionDefinition[] = [
  {
    id: 'liberl',
    name: '利贝尔王国',
    shortName: '利贝尔',
    order: 10,
    accent: '#34d399',
  },
  {
    id: 'crossbell',
    name: '克洛斯贝尔自治州',
    shortName: '克洛斯贝尔',
    order: 20,
    accent: '#60a5fa',
  },
  {
    id: 'erebonia',
    name: '埃雷波尼亚帝国',
    shortName: '埃雷波尼亚',
    order: 30,
    accent: '#f59e0b',
  },
  {
    id: 'calvard',
    name: '卡尔瓦德共和国',
    shortName: '卡尔瓦德',
    order: 40,
    accent: '#38bdf8',
  },
  {
    id: 'continental',
    name: '法典国 · 自由都市群 · 全大陆',
    shortName: '法典国 / 其他',
    order: 50,
    accent: '#a78bfa',
  },
];

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  const n = Math.trunc(val);
  return Math.max(min, Math.min(max, n));
}

/**
 * Deterministic numeric sort key identical across TypeScript, PHP, and Python.
 * Max value for S.9999-12-31#999 is 299,992,431,999 (well below JS MAX_SAFE_INTEGER).
 */
export function computeSeptianSortKey(date: SeptianDate): number {
  const epochCode = HISTORY_EPOCH_META[date.epoch]?.code ?? 2;
  const yearVal = clampInt(date.year ?? 0, 0, 9999);
  let monthSlot = 0;
  if (typeof date.month === 'number' && Number.isFinite(date.month) && date.month >= 1 && date.month <= 12) {
    monthSlot = Math.trunc(date.month) * 2;
  } else if (date.season && date.season in HISTORY_SEASON_META) {
    monthSlot = HISTORY_SEASON_META[date.season].slot;
  }
  const daySource =
    typeof date.sortDayHint === 'number' && Number.isFinite(date.sortDayHint)
      ? date.sortDayHint
      : date.day ?? 0;
  const dayVal = clampInt(daySource, 0, 31);
  const tieVal = clampInt(date.tieBreaker ?? 0, 0, 999);

  return (
    epochCode * 100_000_000_000 +
    yearVal * 10_000_000 +
    monthSlot * 100_000 +
    dayVal * 1_000 +
    tieVal
  );
}

export function deriveEraFromDate(date: SeptianDate): HistoryEraId {
  if (date.epoch === 'pre_collapse') return 'ancient';
  if (date.epoch === 'dark_age') return 'early_septian';
  const y = date.year ?? 0;
  if (y < 1150) return 'early_septian';
  if (y <= 1200) return 'post_orbal';
  return 'modern_arcs';
}

export function formatSeptianDate(date: SeptianDate): string {
  if (date.displayOverride && date.displayOverride.trim()) {
    return date.displayOverride.trim();
  }
  const approxPrefix = date.approx ? '约' : '';
  if (date.epoch === 'pre_collapse') {
    return `${approxPrefix}大崩坏以前`;
  }
  if (date.epoch === 'dark_age') {
    return `${approxPrefix}七耀历以前`;
  }

  const y = typeof date.year === 'number' && Number.isFinite(date.year) ? Math.trunc(date.year) : 0;
  let out = `${approxPrefix}S.${y}年`;
  if (typeof date.month === 'number' && date.month >= 1 && date.month <= 12) {
    out += `${Math.trunc(date.month)}月`;
    if (typeof date.day === 'number' && date.day >= 1 && date.day <= 31) {
      out += `${Math.trunc(date.day)}日`;
    }
  } else if (date.season && date.season in HISTORY_SEASON_META) {
    out += HISTORY_SEASON_META[date.season].label;
  }

  if (typeof date.endYear === 'number' && date.endYear > y) {
    out += `~${Math.trunc(date.endYear)}年`;
    if (typeof date.endMonth === 'number' && date.endMonth >= 1 && date.endMonth <= 12) {
      out += `${Math.trunc(date.endMonth)}月`;
      if (typeof date.endDay === 'number' && date.endDay >= 1 && date.endDay <= 31) {
        out += `${Math.trunc(date.endDay)}日`;
      }
    }
  } else if (
    typeof date.endMonth === 'number' &&
    date.endMonth >= 1 &&
    date.endMonth <= 12 &&
    date.endMonth !== date.month
  ) {
    out += `~${Math.trunc(date.endMonth)}月`;
    if (typeof date.endDay === 'number' && date.endDay >= 1 && date.endDay <= 31) {
      out += `${Math.trunc(date.endDay)}日`;
    }
  } else if (
    typeof date.endDay === 'number' &&
    date.endDay >= 1 &&
    date.endDay <= 31 &&
    date.endDay !== date.day
  ) {
    out += `~${Math.trunc(date.endDay)}日`;
  }

  if (date.time && date.time.trim()) {
    out += ` ${date.time.trim()}`;
  }
  return out;
}

export function getHistoryCategoryMeta(cat?: string | null) {
  return (
    (cat ? HISTORY_CATEGORY_META[cat as HistoryCategory] : undefined) ??
    HISTORY_CATEGORY_META.story
  );
}

export function getHistoryImportanceMeta(imp?: string | null) {
  return (
    (imp ? HISTORY_IMPORTANCE_META[imp as HistoryImportance] : undefined) ??
    HISTORY_IMPORTANCE_META.detail
  );
}
