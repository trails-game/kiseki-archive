import {
  ChronicleChapterId,
  computeSeptianSortKey,
  DEFAULT_HISTORY_ERAS,
  DEFAULT_HISTORY_REGIONS,
  deriveEraFromDate,
  formatSeptianDate,
  HistoryCategory,
  HistoryDataset,
  HistoryDensity,
  HistoryEntitySummary,
  HistoryEraDefinition,
  HistoryEraId,
  HistoryEventRecord,
  HistoryGameMilestone,
  HistoryImportance,
  HistoryRegionDefinition,
  HistoryRegionId,
  SeptianDate,
  SeptianEpoch,
  SeptianSeason,
} from '../types/history';

export interface ChronicleChapterDefinition {
  id: Exclude<ChronicleChapterId, 'all'>;
  label: string;
  rangeLabel: string;
  accent: string;
}

export const CHRONICLE_CHAPTERS: ChronicleChapterDefinition[] = [
  { id: 'ch_ancient_early', label: '古代~中近世', rangeLabel: '大崩坏前–S.1149', accent: '#c084fc' },
  { id: 'ch_post_orbal', label: '导力革命', rangeLabel: 'S.1150–1200', accent: '#38bdf8' },
  { id: 'ch_liberl', label: '利贝尔篇', rangeLabel: 'S.1201–1203', accent: '#34d399' },
  { id: 'ch_1204_1205', label: '克洛斯贝尔·闪ⅠⅡ', rangeLabel: 'S.1204–1205', accent: '#60a5fa' },
  { id: 'ch_1206', label: '巨硕黄昏', rangeLabel: 'S.1206 闪Ⅲ·Ⅳ', accent: '#f59e0b' },
  { id: 'ch_1207', label: '创之轨迹', rangeLabel: 'S.1207', accent: '#a78bfa' },
  { id: 'ch_1208', label: '黎之轨迹', rangeLabel: 'S.1208', accent: '#22d3ee' },
  { id: 'ch_1209', label: '黎Ⅱ·界之轨迹', rangeLabel: 'S.1209+', accent: '#fb7185' },
];

export interface ChronicleSubSection {
  id: string;
  title: string;
  subtitle?: string;
  game?: HistoryGameMilestone;
  eraId: HistoryEraId;
  accent: string;
  events: HistoryEventRecord[];
  milestoneCount: number;
}

export interface ChronicleFilterOptions {
  density: HistoryDensity;
  chapterId?: ChronicleChapterId;
  eraId: string; // 'all' or HistoryEraId
  regionId: string; // 'all' or HistoryRegionId
  gameId: string; // 'all' or game id
  category: string; // 'all' or HistoryCategory
  entityId: string; // '' or entity id
  searchQuery: string;
  includeDrafts?: boolean;
}

export interface ChronicleScrubberAnchor {
  id: string;
  label: string;
  sublabel?: string;
  eraId: HistoryEraId;
  count: number;
  accent: string;
}

export type StreamItem =
  | { kind: 'era'; id: string; era: HistoryEraDefinition; count: number }
  | { kind: 'year_anchor'; id: string; label: string; eraId: HistoryEraId }
  | { kind: 'game'; id: string; game: HistoryGameMilestone }
  | { kind: 'event'; id: string; event: HistoryEventRecord };

export interface ParallelTimeBucket {
  id: string;
  label: string;
  eraId: HistoryEraId;
  sortKey: number;
  columns: Record<HistoryRegionId, HistoryEventRecord[]>;
  continentalMilestones: HistoryEventRecord[];
}

export interface ChronicleHealthIssue {
  id: string;
  eventId: string;
  severity: 'warning' | 'info';
  code: 'game_year_mismatch' | 'missing_region' | 'unlinked_entities' | 'duplicate_body';
  message: string;
  suggestedEntityIds?: string[];
}

const VARIANT_NAME_TO_CANONICAL: Record<string, string> = {
  约书亚: '约修亚·布莱特',
  缇妲: '提妲·拉赛尔',
  特务支援科: '特务支援课',
  亚尔特里亚: '亚尔特利亚法典国',
  法典国: '亚尔特利亚法典国',
  托尔兹士官学校: '托尔兹军官学院',
  托尔兹士官学院: '托尔兹军官学院',
  托尔兹第二分校: '托尔兹第Ⅱ分校',
  结社: '噬身之蛇',
  铁血宰相: '吉利亚斯·奥斯本',
  克洛斯贝尔: '克洛斯贝尔自治州',
  利贝尔: '利贝尔王国',
  埃雷波尼亚: '埃雷波尼亚帝国',
  卡尔瓦德: '卡尔瓦德共和国',
  雷米菲利亚: '雷米菲利亚公国',
  诺森比亚: '诺森比亚自治州',
  诺桑比亚: '诺森比亚自治州',
  奥雷德: '奥雷德自治州',
  艾尔萨姆: '艾尔萨姆公国',
  马尔铎克: '马尔铎克综合警备公司',
  MK社: '马尔铎克综合警备公司',
  MK公司: '马尔铎克综合警备公司',
  爱普斯坦恩财团: '爱普斯坦财团',
  游击士协会: '游击士协会',
  星杯骑士团: '星杯骑士团',
  七耀教会: '七耀教会',
  亚克莱德事务所: '亚克莱德解决事务所',
  地下万事屋: '亚克莱德解决事务所',
  克洛德·爱普斯坦恩: '克洛德·爱普斯坦',
};

const GAME_EXPECTED_YEARS: Record<string, [number, number]> = {
  sora_fc: [1201, 1203],
  sora_sc: [1202, 1203],
  sora_3rd: [1203, 1204],
  zero: [1201, 1204],
  ao: [1204, 1205],
  sen1: [1204, 1204],
  sen2: [1204, 1205],
  sen3: [1205, 1206],
  sen4: [1206, 1207],
  hajimari: [1206, 1208],
  kuro1: [1208, 1208],
  kuro2: [1208, 1209],
  kai: [1209, 1210],
};

const STOP_WORDS = new Set([
  '帝国',
  '王国',
  '共和国',
  '教会',
  '博士',
  '宰相',
  '大佐',
  '元帅',
  '会长',
  '理事',
  '总督',
  '议长',
  '市长',
  '总统',
  '女王',
  '皇子',
  '公主',
  '老师',
  '教官',
  '学院',
  '学校',
  '支部',
  '协会',
  '部队',
  '军团',
  '警察',
  '政府',
  '家族',
  '大陆',
  '都市',
  '基地',
  '要塞',
  '遗迹',
  '事件',
]);

const MASK_NON_ENTITY_TERMS = [
  '克洛斯贝尔自治州',
  '克洛斯贝尔',
  '卡尔瓦德共和国',
  '卡尔瓦德',
  '埃雷波尼亚帝国',
  '埃雷波尼亚',
  '利贝尔王国',
  '亚尔特利亚法典国',
  '亚尔特里亚',
  '雷米菲利亚公国',
  '雷米菲利亚',
  '诺森比亚自治州',
  '诺森比亚',
  '诺桑比亚',
  '奥雷德自治州',
  '奥雷德',
  '艾尔萨姆公国',
  '艾尔萨姆',
  '亚兰德尔',
  '塞莉丝',
  '菲莉丝',
  '莎希娜',
  '奈特哈尔',
  '克洛伊',
  '亚拉密斯',
  '米修拉姆',
  '乌尔斯拉',
  '雷克鲁斯',
  '阿斯兰',
  '罗兰·范德尔',
  '罗兰',
];

function isSafeMatchTerm(term: string): boolean {
  const trimmed = term.trim();
  if (trimmed.length < 2) return false;
  if (/^[A-Za-z0-9.\-_]+$/.test(trimmed) && trimmed.length < 3) return false;
  return !STOP_WORDS.has(trimmed);
}

export type CompiledEntityMatcher = (text: string, maxResults?: number) => string[];

/**
 * Compiles a longest-first span-consuming matcher once so batch health checks and
 * editor auto-tagging never link short given names inside longer place/person names
 * (e.g. '克洛' inside '克洛斯贝尔', '卡尔' inside '卡尔瓦德', '希娜' inside '莎希娜').
 */
export function compileEntityMatcher(entities: HistoryEntitySummary[]): CompiledEntityMatcher {
  if (entities.length === 0) {
    return () => [];
  }

  const byCanonical = new Map<string, HistoryEntitySummary>();
  for (const ent of entities) {
    byCanonical.set(ent.canonicalName.replace(/・/g, '·'), ent);
  }

  const termOwners = new Map<string, Set<string | null>>();
  const termPriority = new Map<string, number>();

  const register = (rawTerm: string, ownerId: string | null, prio: number) => {
    const t = rawTerm.replace(/・/g, '·').trim();
    if (!isSafeMatchTerm(t)) return;
    let set = termOwners.get(t);
    if (!set) {
      set = new Set<string | null>();
      termOwners.set(t, set);
    }
    set.add(ownerId);
    if (prio > (termPriority.get(t) ?? -1)) {
      termPriority.set(t, prio);
    }
  };

  for (const [variant, canonical] of Object.entries(VARIANT_NAME_TO_CANONICAL)) {
    const ent = byCanonical.get(canonical);
    if (ent) register(variant, ent.id, 30);
  }

  for (const mt of MASK_NON_ENTITY_TERMS) {
    const exact = byCanonical.get(mt);
    if (exact) {
      register(mt, exact.id, 35);
    } else if (VARIANT_NAME_TO_CANONICAL[mt] && byCanonical.has(VARIANT_NAME_TO_CANONICAL[mt])) {
      register(mt, byCanonical.get(VARIANT_NAME_TO_CANONICAL[mt])!.id, 30);
    } else {
      termOwners.set(mt, new Set<string | null>([null]));
      termPriority.set(mt, 40);
    }
  }

  for (const ent of entities) {
    const cname = ent.canonicalName.replace(/・/g, '·');
    register(cname, ent.id, 40);
    if (Array.isArray(ent.aliases)) {
      for (const alias of ent.aliases) {
        register(alias, ent.id, 20);
      }
    }
    if (ent.entityType === 'character' && cname.includes('·')) {
      const firstPart = cname.split('·')[0].trim();
      if (!/^[A-Za-z0-9.\-_]+$/.test(firstPart)) {
        register(firstPart, ent.id, 10);
      }
    }
  }

  const compiled: Array<{ term: string; entityId: string | null; prio: number }> = [];
  for (const [term, owners] of termOwners.entries()) {
    const nonNull: string[] = [];
    let hasNull = false;
    for (const o of owners) {
      if (o === null) hasNull = true;
      else nonNull.push(o);
    }
    if (hasNull && nonNull.length === 0) {
      compiled.push({ term, entityId: null, prio: termPriority.get(term) ?? 0 });
    } else if (nonNull.length === 1) {
      compiled.push({ term, entityId: nonNull[0], prio: termPriority.get(term) ?? 0 });
    }
  }

  compiled.sort(
    (a, b) =>
      b.term.length - a.term.length ||
      b.prio - a.prio ||
      (a.term < b.term ? -1 : a.term > b.term ? 1 : 0)
  );

  return (text: string, maxResults = 14): string[] => {
    if (!text || !text.trim()) return [];
    let working = text.replace(/・/g, '·');
    const hits = new Map<string, number>();

    for (const item of compiled) {
      if (working.includes(item.term)) {
        if (item.entityId !== null) {
          const score = item.term.length + item.prio;
          if (score > (hits.get(item.entityId) ?? 0)) {
            hits.set(item.entityId, score);
          }
        }
        working = working.split(item.term).join('\u0000'.repeat(item.term.length));
      }
    }

    return [...hits.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .slice(0, maxResults)
      .map(([id]) => id);
  };
}

/**
 * Scans event text against canonical entity names, aliases, and common Trails spelling variants.
 */
export function detectMentionedEntityIds(
  text: string,
  entities: HistoryEntitySummary[],
  maxResults = 14
): string[] {
  return compileEntityMatcher(entities)(text, maxResults);
}

export function sortHistoryEvents(events: HistoryEventRecord[]): HistoryEventRecord[] {
  return [...events].sort((a, b) => {
    const ka = a.sortKey ?? computeSeptianSortKey(a.date);
    const kb = b.sortKey ?? computeSeptianSortKey(b.date);
    if (ka !== kb) return ka - kb;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function getScrubberBucketKey(ev: HistoryEventRecord): {
  key: string;
  label: string;
  sublabel?: string;
} {
  if (ev.date.epoch === 'pre_collapse') {
    return { key: 'anchor-ancient', label: '大崩坏前', sublabel: '古代文明' };
  }
  if (ev.date.epoch === 'dark_age') {
    return { key: 'anchor-dark-age', label: '暗黑时代', sublabel: '七耀历前' };
  }
  const y = ev.date.year ?? 0;
  if (y < 950) return { key: 'anchor-s1-949', label: 'S.1–949', sublabel: '七耀历早期' };
  if (y < 1100) return { key: 'anchor-s950-1099', label: 'S.950–1099', sublabel: '狮子战役后' };
  if (y < 1150) return { key: 'anchor-s1100-1149', label: 'S.1100–1149', sublabel: '革命前夜' };
  if (y < 1190) return { key: 'anchor-s1150-1189', label: 'S.1150–1189', sublabel: '导力革命' };
  if (y <= 1200) return { key: 'anchor-s1190-1200', label: 'S.1190–1200', sublabel: '百日战役前后' };
  if (y <= 1203) return { key: 'anchor-s1201-1203', label: 'S.1201–1203', sublabel: '利贝尔篇' };
  return { key: `anchor-s${y}`, label: `S.${y}年` };
}

export function getEventChapterId(ev: HistoryEventRecord): Exclude<ChronicleChapterId, 'all'> {
  if (ev.date.epoch !== 'septian') return 'ch_ancient_early';
  const y = ev.date.year ?? 0;
  if (y < 1150) return 'ch_ancient_early';
  if (y <= 1200) return 'ch_post_orbal';
  if (y <= 1203) return 'ch_liberl';
  if (y <= 1205) return 'ch_1204_1205';
  if (y === 1206) return 'ch_1206';
  if (y === 1207) return 'ch_1207';
  if (y === 1208) return 'ch_1208';
  return 'ch_1209';
}

function getEventSubSectionMeta(
  ev: HistoryEventRecord,
  gameMap: Map<string, HistoryGameMilestone>,
  eraMap: Map<HistoryEraId, HistoryEraDefinition>
): { id: string; title: string; subtitle?: string; game?: HistoryGameMilestone; accent: string } {
  const eraAccent = eraMap.get(ev.eraId)?.accent ?? '#38bdf8';

  if (ev.date.epoch === 'pre_collapse') {
    return {
      id: 'sec-pre-collapse',
      title: '大崩坏以前 · 古代塞姆利亚文明',
      subtitle: '七之至宝与古代文明',
      accent: '#c084fc',
    };
  }
  if (ev.date.epoch === 'dark_age') {
    return {
      id: 'sec-dark-age',
      title: '暗黑时代（七耀历以前）',
      subtitle: '七耀教会创立与重建',
      accent: '#f59e0b',
    };
  }

  const y = ev.date.year ?? 0;
  if (y < 501) {
    return { id: 'sec-s1-500', title: 'S.1 – S.500 · 诸国肇始', accent: '#f59e0b' };
  }
  if (y < 1000) {
    return { id: 'sec-s501-999', title: 'S.501 – S.999 · 狮子战役与中世', accent: '#f59e0b' };
  }
  if (y < 1150) {
    return { id: 'sec-s1000-1149', title: 'S.1000 – S.1149 · 共和革命与自治州成立', accent: '#f59e0b' };
  }
  if (y < 1180) {
    return { id: 'sec-s1150-1179', title: 'S.1150 – S.1179 · 导力革命黎明', accent: '#38bdf8' };
  }
  if (y < 1195) {
    return { id: 'sec-s1180-1194', title: 'S.1180 – S.1194 · 盐之桩、哈梅尔与百日战役', accent: '#38bdf8' };
  }
  if (y <= 1200) {
    return { id: 'sec-s1195-1200', title: 'S.1195 – S.1200 · 正作前夜', accent: '#38bdf8' };
  }

  const game = ev.gameId ? gameMap.get(ev.gameId) : undefined;
  const m = ev.date.month ?? 0;

  if (y <= 1203) {
    if (game) {
      return { id: `sec-game-${game.id}`, title: `${game.title}（${game.yearLabel}）`, subtitle: game.subtitle, game, accent: game.accent };
    }
    return { id: 'sec-1201-1203-pre', title: 'S.1201 – S.1203 · 利贝尔与大陆前奏', accent: '#34d399' };
  }

  if (y === 1204) {
    if (m <= 5) {
      return { id: 'sec-1204-h1', title: 'S.1204年 1–5月 · 特务支援课与教团事件 / Ⅶ班入学', game: game?.id === 'zero' || game?.id === 'sen1' ? game : undefined, accent: '#60a5fa' };
    }
    if (m <= 9) {
      return { id: 'sec-1204-q3', title: 'S.1204年 6–9月 · 西塞姆利亚通商会议与帝国暗流', accent: '#60a5fa' };
    }
    return { id: 'sec-1204-q4', title: 'S.1204年 10–12月 · 碧之大树与帝国内战爆发', accent: '#f59e0b' };
  }

  if (y === 1205) {
    return { id: 'sec-1205', title: 'S.1205年 · 帝国占领克洛斯贝尔与北方战役', game: game?.id === 'sen2' ? game : undefined, accent: '#f97316' };
  }

  if (y === 1206) {
    if (game?.id === 'sen4' || m >= 8 || (m === 7 && (ev.date.day ?? 0) >= 31)) {
      const sen4 = gameMap.get('sen4');
      return { id: 'sec-1206-sen4', title: 'S.1206年 8–9月 · 闪之轨迹Ⅳ（大地之龙与相克终结）', subtitle: sen4?.subtitle, game: sen4, accent: sen4?.accent ?? '#e11d48' };
    }
    if (m >= 6) {
      const sen3 = gameMap.get('sen3');
      return { id: 'sec-1206-sen3-late', title: 'S.1206年 6–7月 · 闪之轨迹Ⅲ（帝都夏至祭与巨硕黄昏）', subtitle: sen3?.subtitle, game: sen3, accent: sen3?.accent ?? '#fb7185' };
    }
    const sen3 = gameMap.get('sen3');
    return { id: 'sec-1206-sen3-early', title: 'S.1206年 1–5月 · 闪之轨迹Ⅲ（第Ⅱ分校成立与演习）', subtitle: sen3?.subtitle, game: sen3, accent: sen3?.accent ?? '#fb7185' };
  }

  if (y === 1207) {
    const haji = gameMap.get('hajimari');
    if (m <= 2) {
      return { id: 'sec-1207-pre', title: 'S.1207年 1–2月 · 克洛斯贝尔再独立前夕', accent: '#a78bfa' };
    }
    return { id: 'sec-1207-haji', title: 'S.1207年 3月后 · 创之轨迹（再独立事变与巴比伦）', subtitle: haji?.subtitle, game: haji, accent: haji?.accent ?? '#a78bfa' };
  }

  if (y === 1208) {
    const kuro1 = gameMap.get('kuro1');
    if (m <= 9) {
      return { id: 'sec-1208-early', title: 'S.1208年 1–9月 · 黎之轨迹（地下万事屋启程与煌都篇）', subtitle: kuro1?.subtitle, game: kuro1, accent: kuro1?.accent ?? '#38bdf8' };
    }
    return { id: 'sec-1208-late', title: 'S.1208年 10–12月 · 黎之轨迹（巴泽尔、奥拉西翁与泛魔化）', subtitle: kuro1?.subtitle, game: kuro1, accent: kuro1?.accent ?? '#38bdf8' };
  }

  // S.1209+
  if (game?.id === 'kai' || m >= 5) {
    const kai = gameMap.get('kai');
    return { id: 'sec-1209-kai', title: 'S.1209年 5–7月 · 界之轨迹（摘星者计划与大重置）', subtitle: kai?.subtitle, game: kai, accent: kai?.accent ?? '#c084fc' };
  }
  const kuro2 = gameMap.get('kuro2');
  if (m === 3 && (ev.date.sortDayHint === 20 || (ev.date.day ?? 0) >= 20)) {
    return { id: 'sec-1209-kuro2-act3', title: 'S.1209年 3月20–22日 · 黎之轨迹Ⅱ（第三部创世因果回溯）', subtitle: kuro2?.subtitle, game: kuro2, accent: kuro2?.accent ?? '#fb7185' };
  }
  if (m >= 4) {
    return { id: 'sec-1209-kuro2-epilogue', title: 'S.1209年 4月 · 黎之轨迹Ⅱ（学艺祭与摘星者公布）', subtitle: kuro2?.subtitle, game: kuro2, accent: kuro2?.accent ?? '#fb7185' };
  }
  return { id: 'sec-1209-kuro2-early', title: 'S.1209年 1–3月中旬 · 黎之轨迹Ⅱ（绯红魔装鬼与涅梅丝岛）', subtitle: kuro2?.subtitle, game: kuro2, accent: kuro2?.accent ?? '#fb7185' };
}

export function filterAndGroupChronicle(
  dataset: HistoryDataset,
  filters: ChronicleFilterOptions,
  entityLookup: Map<string, HistoryEntitySummary>
): {
  filteredEvents: HistoryEventRecord[];
  preChapterTotal: number;
  chapterCounts: Record<ChronicleChapterId, number>;
  subSections: ChronicleSubSection[];
  streamItems: StreamItem[];
  scrubberAnchors: ChronicleScrubberAnchor[];
  parallelBuckets: ParallelTimeBucket[];
  totalPublished: number;
  milestoneCount: number;
} {
  const eras = dataset.eras?.length ? dataset.eras : DEFAULT_HISTORY_ERAS;
  const regions = dataset.regions?.length ? dataset.regions : DEFAULT_HISTORY_REGIONS;
  const eraMap = new Map(eras.map((e) => [e.id, e]));
  const gameMap = new Map((dataset.games ?? []).map((g) => [g.id, g]));

  const sortedAll = sortHistoryEvents(
    (dataset.events ?? []).filter((ev) => filters.includeDrafts || ev.status !== 'draft')
  );
  const totalPublished = sortedAll.length;
  const milestoneCount = sortedAll.filter(
    (ev) => ev.importance === 'milestone' || ev.importance === 'major'
  ).length;

  const q = filters.searchQuery.trim().toLowerCase();

  const preChapterEvents = sortedAll.filter((ev) => {
    if (filters.density === 'milestones' && ev.importance === 'detail') {
      return false;
    }
    if (filters.eraId && filters.eraId !== 'all' && ev.eraId !== filters.eraId) {
      return false;
    }
    if (
      filters.regionId &&
      filters.regionId !== 'all' &&
      !ev.regionIds.includes(filters.regionId as HistoryRegionId)
    ) {
      return false;
    }
    if (filters.gameId && filters.gameId !== 'all' && ev.gameId !== filters.gameId) {
      return false;
    }
    if (filters.category && filters.category !== 'all' && ev.category !== filters.category) {
      return false;
    }
    if (filters.entityId && !ev.entityIds.includes(filters.entityId)) {
      return false;
    }
    if (q) {
      const dateTxt = formatSeptianDate(ev.date).toLowerCase();
      const titleTxt = (ev.title ?? '').toLowerCase();
      const bodyTxt = ev.bodyMd.toLowerCase();
      const branchTxt = (ev.date.branchLabel ?? '').toLowerCase();
      const gameTxt = (ev.gameId ? gameMap.get(ev.gameId)?.title ?? ev.gameId : '').toLowerCase();
      if (
        dateTxt.includes(q) ||
        titleTxt.includes(q) ||
        bodyTxt.includes(q) ||
        branchTxt.includes(q) ||
        gameTxt.includes(q)
      ) {
        return true;
      }
      for (const eid of ev.entityIds) {
        const ent = entityLookup.get(eid);
        if (!ent) continue;
        if (
          ent.canonicalName.toLowerCase().includes(q) ||
          (ent.nameEn && ent.nameEn.toLowerCase().includes(q)) ||
          (ent.aliases && ent.aliases.some((a) => a.toLowerCase().includes(q)))
        ) {
          return true;
        }
      }
      return false;
    }
    return true;
  });

  const chapterCounts: Record<ChronicleChapterId, number> = {
    ch_ancient_early: 0,
    ch_post_orbal: 0,
    ch_liberl: 0,
    ch_1204_1205: 0,
    ch_1206: 0,
    ch_1207: 0,
    ch_1208: 0,
    ch_1209: 0,
    all: preChapterEvents.length,
  };
  for (const ev of preChapterEvents) {
    chapterCounts[getEventChapterId(ev)] += 1;
  }

  const activeChapter = filters.chapterId ?? 'all';
  const filteredEvents =
    activeChapter === 'all'
      ? preChapterEvents
      : preChapterEvents.filter((ev) => getEventChapterId(ev) === activeChapter);

  // Build collapsible Sub-Sections & matching left scrubber anchors
  const subSectionMap = new Map<string, ChronicleSubSection>();
  const subSections: ChronicleSubSection[] = [];
  for (const ev of filteredEvents) {
    const meta = getEventSubSectionMeta(ev, gameMap, eraMap);
    let sec = subSectionMap.get(meta.id);
    if (!sec) {
      sec = {
        id: meta.id,
        title: meta.title,
        subtitle: meta.subtitle,
        game: meta.game,
        eraId: ev.eraId,
        accent: meta.accent,
        events: [],
        milestoneCount: 0,
      };
      subSectionMap.set(meta.id, sec);
      subSections.push(sec);
    }
    sec.events.push(ev);
    if (ev.importance === 'milestone') {
      sec.milestoneCount += 1;
    }
  }

  const scrubberAnchors: ChronicleScrubberAnchor[] = subSections.map((sec) => ({
    id: sec.id,
    label: sec.title.split('·')[0].trim(),
    sublabel: sec.title.includes('·') ? sec.title.split('·').slice(1).join('·').trim() : sec.subtitle,
    eraId: sec.eraId,
    count: sec.events.length,
    accent: sec.accent,
  }));

  // Preserve flat streamItems for callers/tests that inspect it
  const eraCounts = new Map<HistoryEraId, number>();
  for (const ev of filteredEvents) {
    eraCounts.set(ev.eraId, (eraCounts.get(ev.eraId) ?? 0) + 1);
  }
  const streamItems: StreamItem[] = [];
  let lastEra: HistoryEraId | null = null;
  let lastAnchorKey: string | null = null;
  const shownGames = new Set<string>();

  for (const ev of filteredEvents) {
    if (ev.eraId !== lastEra) {
      lastEra = ev.eraId;
      const eraDef = eraMap.get(ev.eraId);
      if (eraDef) {
        streamItems.push({
          kind: 'era',
          id: `era-${eraDef.id}`,
          era: eraDef,
          count: eraCounts.get(ev.eraId) ?? 0,
        });
      }
    }
    const bucket = getScrubberBucketKey(ev);
    if (bucket.key !== lastAnchorKey) {
      lastAnchorKey = bucket.key;
      streamItems.push({
        kind: 'year_anchor',
        id: bucket.key,
        label: bucket.label,
        eraId: ev.eraId,
      });
    }
    if (ev.gameId && !shownGames.has(ev.gameId)) {
      const gameDef = gameMap.get(ev.gameId);
      if (gameDef) {
        shownGames.add(ev.gameId);
        streamItems.push({
          kind: 'game',
          id: `game-${gameDef.id}`,
          game: gameDef,
        });
      }
    }
    streamItems.push({
      kind: 'event',
      id: ev.id,
      event: ev,
    });
  }

  // 2. Build Parallel Multi-Nation Swimlane Buckets
  const bucketMap = new Map<string, ParallelTimeBucket>();
  for (const ev of filteredEvents) {
    let bKey: string;
    let bLabel: string;
    if (ev.date.epoch === 'pre_collapse') {
      bKey = 'p-pre-collapse';
      bLabel = '大崩坏以前';
    } else if (ev.date.epoch === 'dark_age') {
      bKey = 'p-dark-age';
      bLabel = '暗黑时代';
    } else {
      const y = ev.date.year ?? 0;
      if (y < 1200) {
        bKey = `p-y-${y}`;
        bLabel = `S.${y}年`;
      } else if (ev.date.month) {
        bKey = `p-ym-${y}-${String(ev.date.month).padStart(2, '0')}`;
        bLabel = `S.${y}年${ev.date.month}月`;
      } else if (ev.date.season) {
        const sLabel =
          ev.date.season === 'spring'
            ? '春'
            : ev.date.season === 'summer'
              ? '夏'
              : ev.date.season === 'autumn'
                ? '秋'
                : '冬';
        bKey = `p-ys-${y}-${ev.date.season}`;
        bLabel = `S.${y}年${sLabel}`;
      } else {
        bKey = `p-y-${y}`;
        bLabel = `S.${y}年`;
      }
    }

    let bucket = bucketMap.get(bKey);
    if (!bucket) {
      const emptyCols = {} as Record<HistoryRegionId, HistoryEventRecord[]>;
      for (const reg of regions) {
        emptyCols[reg.id] = [];
      }
      bucket = {
        id: bKey,
        label: bLabel,
        eraId: ev.eraId,
        sortKey: ev.sortKey,
        columns: emptyCols,
        continentalMilestones: [],
      };
      bucketMap.set(bKey, bucket);
    }

    if (ev.regionIds.length >= 3 && ev.importance === 'milestone') {
      bucket.continentalMilestones.push(ev);
    } else {
      const primaryRegion: HistoryRegionId = ev.regionIds[0] ?? 'continental';
      if (!bucket.columns[primaryRegion]) {
        bucket.columns[primaryRegion] = [];
      }
      bucket.columns[primaryRegion].push(ev);
    }
  }

  const parallelBuckets = [...bucketMap.values()].sort((a, b) => a.sortKey - b.sortKey);

  return {
    filteredEvents,
    preChapterTotal: preChapterEvents.length,
    chapterCounts,
    subSections,
    streamItems,
    scrubberAnchors,
    parallelBuckets,
    totalPublished,
    milestoneCount,
  };
}

const REGION_LABEL_MAP: Record<string, HistoryRegionId> = {
  liberl: 'liberl',
  利贝尔: 'liberl',
  利贝尔王国: 'liberl',
  crossbell: 'crossbell',
  克洛斯贝尔: 'crossbell',
  克洛斯贝尔自治州: 'crossbell',
  erebonia: 'erebonia',
  埃雷波尼亚: 'erebonia',
  埃雷波尼亚帝国: 'erebonia',
  帝国: 'erebonia',
  calvard: 'calvard',
  卡尔瓦德: 'calvard',
  卡尔瓦德共和国: 'calvard',
  共和国: 'calvard',
  continental: 'continental',
  法典国: 'continental',
  全大陆: 'continental',
  大陆: 'continental',
  其他: 'continental',
};

const GAME_LABEL_MAP: Record<string, string> = {
  sora_fc: 'sora_fc',
  空之轨迹fc: 'sora_fc',
  空轨fc: 'sora_fc',
  sora_sc: 'sora_sc',
  空之轨迹sc: 'sora_sc',
  空轨sc: 'sora_sc',
  sora_3rd: 'sora_3rd',
  空之轨迹3rd: 'sora_3rd',
  空轨3rd: 'sora_3rd',
  zero: 'zero',
  零之轨迹: 'zero',
  零轨: 'zero',
  ao: 'ao',
  碧之轨迹: 'ao',
  碧轨: 'ao',
  sen1: 'sen1',
  闪之轨迹1: 'sen1',
  闪之轨迹ⅰ: 'sen1',
  闪轨1: 'sen1',
  sen2: 'sen2',
  闪之轨迹2: 'sen2',
  闪之轨迹ⅱ: 'sen2',
  闪轨2: 'sen2',
  sen3: 'sen3',
  闪之轨迹3: 'sen3',
  闪之轨迹ⅲ: 'sen3',
  闪轨3: 'sen3',
  sen4: 'sen4',
  闪之轨迹4: 'sen4',
  闪之轨迹ⅳ: 'sen4',
  闪轨4: 'sen4',
  hajimari: 'hajimari',
  创之轨迹: 'hajimari',
  创轨: 'hajimari',
  kuro1: 'kuro1',
  kuro: 'kuro1',
  黎之轨迹: 'kuro1',
  黎轨: 'kuro1',
  kuro2: 'kuro2',
  黎之轨迹2: 'kuro2',
  黎之轨迹ⅱ: 'kuro2',
  黎轨2: 'kuro2',
  kai: 'kai',
  界之轨迹: 'kai',
  界轨: 'kai',
};

const CATEGORY_LABEL_MAP: Record<string, HistoryCategory> = {
  sept_terrion: 'sept_terrion',
  至宝: 'sept_terrion',
  异变: 'sept_terrion',
  war: 'war',
  战役: 'war',
  战争: 'war',
  事变: 'war',
  politics: 'politics',
  政治: 'politics',
  条约: 'politics',
  tech: 'tech',
  导力: 'tech',
  科技: 'tech',
  society: 'society',
  结社: 'society',
  暗跃: 'society',
  story: 'story',
  正作: 'story',
  主线: 'story',
};

const IMPORTANCE_LABEL_MAP: Record<string, HistoryImportance> = {
  milestone: 'milestone',
  转折点: 'milestone',
  里程碑: 'milestone',
  major: 'major',
  重要: 'major',
  大事: 'major',
  detail: 'detail',
  细目: 'detail',
};

export function parseSeptianDateToken(raw: string, tieBreaker = 10): SeptianDate | null {
  const token = raw.trim();
  if (!token) return null;

  if (token.includes('大崩坏前') || token.includes('大崩坏以前') || token === 'pre_collapse') {
    return { epoch: 'pre_collapse', tieBreaker };
  }
  if (token.includes('暗黑时代') || token.includes('七耀历前') || token.includes('七耀历以前') || token === 'dark_age') {
    return { epoch: 'dark_age', tieBreaker };
  }

  let s = token.replace(/^S\.?/i, '').trim();
  let approx = false;
  if (s.startsWith('约') || s.startsWith('~')) {
    approx = true;
    s = s.slice(1).trim();
  }

  let time: string | undefined;
  const timeMatch = s.match(/\s+(\d{1,2}:\d{2})$/);
  if (timeMatch) {
    time = timeMatch[1];
    s = s.slice(0, timeMatch.index).trim();
  }

  // e.g. 1205年秋 or 1205秋
  const seasonMatch = s.match(/^(\d{1,4})年?(春|夏|秋|冬)$/);
  if (seasonMatch) {
    const seasonMap: Record<string, SeptianSeason> = {
      春: 'spring',
      夏: 'summer',
      秋: 'autumn',
      冬: 'winter',
    };
    return {
      epoch: 'septian',
      year: parseInt(seasonMatch[1], 10),
      season: seasonMap[seasonMatch[2]],
      approx: approx || undefined,
      time,
      tieBreaker,
    };
  }

  // 1. Explicit Year range: 1201-1203, 600-700年, 900年-1000年, 1150~1160
  const yearRange = s.match(/^(\d{1,4})年?[~～\-](\d{1,4})年?$/);
  if (yearRange) {
    const y1 = parseInt(yearRange[1], 10);
    const y2 = parseInt(yearRange[2], 10);
    const looksLikeYearRange =
      s.includes('年') ||
      s.includes('~') ||
      s.includes('～') ||
      yearRange[2].length >= 3 ||
      y2 > 12;
    if (looksLikeYearRange && y2 > y1) {
      return {
        epoch: 'septian',
        year: y1,
        endYear: y2,
        approx: approx || undefined,
        time,
        tieBreaker,
      };
    }
  }

  // 2. Explicit Month range: 1209-5月~6月, 1209年5月~6月
  const monthRange = s.match(/^(\d{1,4})(?:年|[-\/.])(\d{1,2})月?[~～\-](\d{1,2})月$/);
  if (monthRange) {
    const year = parseInt(monthRange[1], 10);
    const month = parseInt(monthRange[2], 10);
    const endMonth = parseInt(monthRange[3], 10);
    if (month < 1 || month > 12 || endMonth < 1 || endMonth > 12) return null;
    return {
      epoch: 'septian',
      year,
      month,
      endMonth,
      approx: approx || undefined,
      time,
      tieBreaker,
    };
  }

  // 3. Explicit Day range: 1206年6月17~19日, 1206年6月17-19日, 1209-3-21~22
  const dayRange = s.match(
    /^(\d{1,4})(?:年|[-\/.])(\d{1,2})(?:月|[-\/.])(\d{1,2})日?[~～\-](\d{1,2})日?$/
  );
  if (dayRange) {
    const year = parseInt(dayRange[1], 10);
    const month = parseInt(dayRange[2], 10);
    const day = parseInt(dayRange[3], 10);
    const endDay = parseInt(dayRange[4], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31 || endDay < 1 || endDay > 31) return null;
    return {
      epoch: 'septian',
      year,
      month,
      day,
      endDay,
      approx: approx || undefined,
      time,
      tieBreaker,
    };
  }

  // 4. Exact Y-M-D (requires explicit separators)
  const ymd = s.match(/^(\d{1,4})(?:年|[-\/.])(\d{1,2})(?:月|[-\/.])(\d{1,2})日?$/);
  if (ymd) {
    const year = parseInt(ymd[1], 10);
    const month = parseInt(ymd[2], 10);
    const day = parseInt(ymd[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return {
      epoch: 'septian',
      year,
      month,
      day,
      approx: approx || undefined,
      time,
      tieBreaker,
    };
  }

  // 5. Exact Y-M
  const ym = s.match(/^(\d{1,4})(?:年|[-\/.])(\d{1,2})月?$/);
  if (ym) {
    const year = parseInt(ym[1], 10);
    const month = parseInt(ym[2], 10);
    if (month < 1 || month > 12) return null;
    return {
      epoch: 'septian',
      year,
      month,
      approx: approx || undefined,
      time,
      tieBreaker,
    };
  }

  // 6. Exact Year
  const yOnly = s.match(/^(\d{1,4})年?$/);
  if (yOnly) {
    return {
      epoch: 'septian',
      year: parseInt(yOnly[1], 10),
      approx: approx || undefined,
      time,
      tieBreaker,
    };
  }

  return null;
}

export interface ParsedQuickEntryResult {
  events: HistoryEventRecord[];
  errors: { lineNumber: number; message: string; rawLine: string }[];
}

/**
 * Parses structured quick-entry lines:
 * `[1192-04-23] [埃雷波尼亚,利贝尔] [空轨SC] [milestone] [war] 哈梅尔惨案 | 详细描述...`
 */
export function parseQuickEntryText(
  rawText: string,
  entities: HistoryEntitySummary[],
  idPrefix = 'ev_quick'
): ParsedQuickEntryResult {
  const lines = rawText.split(/\r?\n/);
  const events: HistoryEventRecord[] = [];
  const errors: { lineNumber: number; message: string; rawLine: string }[] = [];
  const stamp = Date.now().toString(36);
  const matchEntities = compileEntityMatcher(entities);

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return;

    const tags: string[] = [];
    let rest = trimmed;
    while (rest.startsWith('[')) {
      const closeIdx = rest.indexOf(']');
      if (closeIdx === -1) break;
      tags.push(rest.slice(1, closeIdx).trim());
      rest = rest.slice(closeIdx + 1).trim();
    }

    if (tags.length === 0) {
      errors.push({
        lineNumber: idx + 1,
        message: '缺少日期标签，请以 [1209-07-12] 或 [大崩坏前] 开头。',
        rawLine: trimmed,
      });
      return;
    }

    const parsedDate = parseSeptianDateToken(tags[0], (idx + 1) * 10);
    if (!parsedDate) {
      errors.push({
        lineNumber: idx + 1,
        message: `无法解析日期标签 [${tags[0]}]，支持格式如 [1192-04-23]、[1205年秋]、[大崩坏前]。`,
        rawLine: trimmed,
      });
      return;
    }

    const regionIds: HistoryRegionId[] = [];
    let gameId: string | undefined;
    let importance: HistoryImportance = 'detail';
    let category: HistoryCategory = 'story';

    for (let t = 1; t < tags.length; t += 1) {
      const pieces = tags[t]
        .split(/[,，、/]/)
        .map((p) => p.trim())
        .filter(Boolean);
      for (const piece of pieces) {
        const lower = piece.toLowerCase();
        if (REGION_LABEL_MAP[piece] || REGION_LABEL_MAP[lower]) {
          const rid = REGION_LABEL_MAP[piece] ?? REGION_LABEL_MAP[lower];
          if (!regionIds.includes(rid)) regionIds.push(rid);
        } else if (GAME_LABEL_MAP[piece] || GAME_LABEL_MAP[lower]) {
          gameId = GAME_LABEL_MAP[piece] ?? GAME_LABEL_MAP[lower];
        } else if (IMPORTANCE_LABEL_MAP[piece] || IMPORTANCE_LABEL_MAP[lower]) {
          importance = IMPORTANCE_LABEL_MAP[piece] ?? IMPORTANCE_LABEL_MAP[lower];
        } else if (CATEGORY_LABEL_MAP[piece] || CATEGORY_LABEL_MAP[lower]) {
          category = CATEGORY_LABEL_MAP[piece] ?? CATEGORY_LABEL_MAP[lower];
        }
      }
    }

    let title: string | undefined;
    let bodyMd = rest;
    const sepIdx = rest.indexOf('|');
    if (sepIdx > 0) {
      title = rest.slice(0, sepIdx).trim();
      bodyMd = rest.slice(sepIdx + 1).trim();
    }

    if (!bodyMd) {
      errors.push({
        lineNumber: idx + 1,
        message: '事件正文不能为空。',
        rawLine: trimmed,
      });
      return;
    }

    const finalRegions: HistoryRegionId[] = regionIds.length > 0 ? regionIds : ['continental'];
    const entityIds = matchEntities(`${title ?? ''} ${bodyMd}`);
    const eraId = deriveEraFromDate(parsedDate);
    const sortKey = computeSeptianSortKey(parsedDate);

    events.push({
      id: `${idPrefix}_${stamp}_${idx + 1}`,
      date: parsedDate,
      sortKey,
      eraId,
      title: title || undefined,
      bodyMd,
      category,
      importance,
      regionIds: finalRegions,
      gameId,
      entityIds,
      status: 'published',
    });
  });

  return { events, errors };
}

export function runChronicleHealthChecks(
  dataset: HistoryDataset,
  entities: HistoryEntitySummary[]
): ChronicleHealthIssue[] {
  const issues: ChronicleHealthIssue[] = [];
  const seenBodies = new Map<string, string>();
  const matchEntities = compileEntityMatcher(entities);

  for (const ev of dataset.events ?? []) {
    if (!ev.regionIds || ev.regionIds.length === 0) {
      issues.push({
        id: `reg_${ev.id}`,
        eventId: ev.id,
        severity: 'warning',
        code: 'missing_region',
        message: `事件「${ev.title || ev.bodyMd.slice(0, 22)}」未设置任何国家/地域标签。`,
      });
    }

    if (ev.gameId && ev.date.epoch === 'septian' && typeof ev.date.year === 'number') {
      const bounds = GAME_EXPECTED_YEARS[ev.gameId];
      if (bounds && (ev.date.year < bounds[0] || ev.date.year > bounds[1])) {
        issues.push({
          id: `yr_${ev.id}`,
          eventId: ev.id,
          severity: 'warning',
          code: 'game_year_mismatch',
          message: `作品 ${ev.gameId} 常规年份为 S.${bounds[0]}–${bounds[1]}，当前事件标注为 S.${ev.date.year}年。`,
        });
      }
    }

    const normBody = ev.bodyMd.replace(/\s+/g, '').slice(0, 60);
    if (normBody.length >= 16) {
      const prevId = seenBodies.get(normBody);
      if (prevId && prevId !== ev.id) {
        issues.push({
          id: `dup_${ev.id}`,
          eventId: ev.id,
          severity: 'warning',
          code: 'duplicate_body',
          message: `正文与另一条事件 (${prevId}) 高度重复，请检查是否为跨国重复录入。`,
        });
      } else {
        seenBodies.set(normBody, ev.id);
      }
    }

    if (entities.length > 0) {
      const detected = matchEntities(`${ev.title ?? ''} ${ev.bodyMd}`, 10);
      const existing = new Set(ev.entityIds ?? []);
      const missing = detected.filter((eid) => !existing.has(eid));
      if (missing.length > 0) {
        issues.push({
          id: `ent_${ev.id}`,
          eventId: ev.id,
          severity: 'info',
          code: 'unlinked_entities',
          message: `正文提及 ${missing.length} 个未关联的人物/势力实体，可一键补充关联。`,
          suggestedEntityIds: missing,
        });
      }
    }
  }

  return issues;
}
