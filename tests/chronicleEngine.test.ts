import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSeptianSortKey,
  DEFAULT_HISTORY_ERAS,
  DEFAULT_HISTORY_REGIONS,
  formatSeptianDate,
  HistoryDataset,
  HistoryEntitySummary,
} from '../src/types/history';
import {
  CHRONICLE_CHAPTERS,
  detectMentionedEntityIds,
  filterAndGroupChronicle,
  getEventChapterId,
  parseQuickEntryText,
  parseSeptianDateToken,
  runChronicleHealthChecks,
} from '../src/engine/chronicleEngine';

const SAMPLE_ENTITIES: HistoryEntitySummary[] = [
  {
    id: 'estelle-bright',
    canonicalName: '艾丝蒂尔·布莱特',
    entityType: 'character',
    aliases: ['艾丝蒂尔'],
    arcs: ['sora'],
  },
  {
    id: 'joshua-bright',
    canonicalName: '约修亚·布莱特',
    entityType: 'character',
    aliases: ['约修亚'],
    arcs: ['sora'],
  },
  {
    id: 'ouroboros',
    canonicalName: '噬身之蛇',
    entityType: 'organization',
    aliases: ['结社'],
    arcs: ['sora', 'sen', 'kuro', 'kai'],
  },
  {
    id: 'erebonia',
    canonicalName: '埃雷波尼亚帝国',
    entityType: 'nation',
    arcs: ['sen'],
  },
  {
    id: 'crossbell',
    canonicalName: '克洛斯贝尔自治州',
    entityType: 'nation',
    arcs: ['zero_ao'],
  },
  {
    id: 'calvard',
    canonicalName: '卡尔瓦德共和国',
    entityType: 'nation',
    arcs: ['kuro'],
  },
  {
    id: 'crow-armbrust',
    canonicalName: '克洛·安布斯特',
    entityType: 'character',
    arcs: ['sen'],
  },
  {
    id: 'carl-regnitz',
    canonicalName: '卡尔·雷格尼兹',
    entityType: 'character',
    arcs: ['sen'],
  },
  {
    id: 'sheena-dirke',
    canonicalName: '希娜·迪尔克',
    entityType: 'character',
    arcs: ['kuro'],
  },
  {
    id: 'ries-argent',
    canonicalName: '莉丝·亚尔珍特',
    entityType: 'character',
    arcs: ['sora'],
  },
];

test('computeSeptianSortKey orders epochs, seasons, sortDayHint, and Kuro II causal rewinds cleanly', () => {
  const pre = computeSeptianSortKey({ epoch: 'pre_collapse', tieBreaker: 10 });
  const dark = computeSeptianSortKey({ epoch: 'dark_age', tieBreaker: 10 });
  const s81 = computeSeptianSortKey({ epoch: 'septian', year: 81, tieBreaker: 10 });
  const s1205Aug = computeSeptianSortKey({ epoch: 'septian', year: 1205, month: 8, tieBreaker: 10 });
  const s1205Aut = computeSeptianSortKey({ epoch: 'septian', year: 1205, season: 'autumn', tieBreaker: 10 });
  const s1205Oct = computeSeptianSortKey({ epoch: 'septian', year: 1205, month: 10, tieBreaker: 10 });
  const s1208Sep12 = computeSeptianSortKey({ epoch: 'septian', year: 1208, month: 9, day: 12, tieBreaker: 10 });
  const s1208SepMid = computeSeptianSortKey({ epoch: 'septian', year: 1208, month: 9, sortDayHint: 15, tieBreaker: 10 });
  const s1208Sep19 = computeSeptianSortKey({ epoch: 'septian', year: 1208, month: 9, day: 19, tieBreaker: 10 });

  assert.ok(pre < dark);
  assert.ok(dark < s81);
  assert.ok(s1205Aug < s1205Aut);
  assert.ok(s1205Aut < s1205Oct);
  assert.ok(s1208Sep12 < s1208SepMid);
  assert.ok(s1208SepMid < s1208Sep19);

  // Kuro II causal rewind: 3-22 branch 1 -> rewind to 3-21 branch 2 stays monotonic via sortDayHint=20
  const branch1 = computeSeptianSortKey({
    epoch: 'septian',
    year: 1209,
    month: 3,
    day: 22,
    sortDayHint: 20,
    branchLabel: '仅收集到3个创世',
    tieBreaker: 90,
  });
  const branch2 = computeSeptianSortKey({
    epoch: 'septian',
    year: 1209,
    month: 3,
    day: 21,
    sortDayHint: 20,
    branchLabel: '听从贝尔加德建议',
    tieBreaker: 110,
  });
  assert.ok(branch1 < branch2);
});

test('formatSeptianDate produces standardized labels and respects displayOverride', () => {
  assert.equal(formatSeptianDate({ epoch: 'pre_collapse', tieBreaker: 10 }), '大崩坏以前');
  assert.equal(formatSeptianDate({ epoch: 'dark_age', tieBreaker: 10 }), '七耀历以前');
  assert.equal(
    formatSeptianDate({ epoch: 'septian', year: 1192, month: 4, day: 23, tieBreaker: 10 }),
    'S.1192年4月23日'
  );
  assert.equal(
    formatSeptianDate({ epoch: 'septian', year: 1205, season: 'autumn', tieBreaker: 10 }),
    'S.1205年秋'
  );
  assert.equal(
    formatSeptianDate({
      epoch: 'septian',
      year: 1209,
      month: 3,
      day: 21,
      endDay: 22,
      tieBreaker: 10,
    }),
    'S.1209年3月21日~22日'
  );
  assert.equal(
    formatSeptianDate({
      epoch: 'septian',
      year: 1209,
      month: 4,
      displayOverride: 'S.1209年4月下旬',
      tieBreaker: 10,
    }),
    'S.1209年4月下旬'
  );
});

test('detectMentionedEntityIds resolves canonical names without substring false positives (H3)', () => {
  const hits = detectMentionedEntityIds('艾丝蒂尔与约书亚挫败了结社在帝国的阴谋。', SAMPLE_ENTITIES);
  assert.ok(hits.includes('estelle-bright'));
  assert.ok(hits.includes('joshua-bright'));
  assert.ok(hits.includes('ouroboros'));

  // H3 regressions: 克洛斯贝尔 != 克洛, 卡尔瓦德 != 卡尔, 莎希娜 != 希娜, 塞莉丝/菲莉丝 != 莉丝
  const placeHits = detectMentionedEntityIds(
    '克洛斯贝尔警察与卡尔瓦德共和国交涉，莎希娜、塞莉丝、菲莉丝与奈特哈尔共同调查。',
    SAMPLE_ENTITIES
  );
  assert.ok(placeHits.includes('crossbell'));
  assert.ok(placeHits.includes('calvard'));
  assert.ok(!placeHits.includes('crow-armbrust'));
  assert.ok(!placeHits.includes('carl-regnitz'));
  assert.ok(!placeHits.includes('sheena-dirke'));
  assert.ok(!placeHits.includes('ries-argent'));
});

test('parseSeptianDateToken parses year ranges, month ranges, and day ranges accurately (H7)', () => {
  const yr = parseSeptianDateToken('1201-1203');
  assert.equal(yr?.year, 1201);
  assert.equal(yr?.endYear, 1203);
  assert.equal(yr?.month, undefined);

  const yr2 = parseSeptianDateToken('1150-1160');
  assert.equal(yr2?.year, 1150);
  assert.equal(yr2?.endYear, 1160);

  const dr = parseSeptianDateToken('1206年6月17~19日');
  assert.equal(dr?.year, 1206);
  assert.equal(dr?.month, 6);
  assert.equal(dr?.day, 17);
  assert.equal(dr?.endDay, 19);

  const mr = parseSeptianDateToken('1209-5月~6月');
  assert.equal(mr?.year, 1209);
  assert.equal(mr?.month, 5);
  assert.equal(mr?.endMonth, 6);
});

test('parseQuickEntryText parses structured lines and flags malformed lines', () => {
  const raw = [
    '# comment',
    '[1192-04-23] [埃雷波尼亚,利贝尔] [空轨SC] [milestone] [war] 哈梅尔惨案 | 约书亚与莱恩哈特逃离哈梅尔。',
    '[bad-date] 正文',
  ].join('\n');

  const res = parseQuickEntryText(raw, SAMPLE_ENTITIES);
  assert.equal(res.events.length, 1);
  assert.equal(res.errors.length, 1);
  assert.equal(res.events[0].title, '哈梅尔惨案');
  assert.deepEqual(res.events[0].regionIds, ['erebonia', 'liberl']);
  assert.equal(res.events[0].gameId, 'sora_sc');
  assert.equal(res.events[0].importance, 'milestone');
  assert.equal(res.events[0].category, 'war');
  assert.ok(res.events[0].entityIds.includes('joshua-bright'));
});

test('filterAndGroupChronicle supports density toggle, stream anchors, and parallel swimlane buckets', () => {
  const dataset: HistoryDataset = {
    schemaVersion: 1,
    version: 1,
    updatedAt: '2026-12-23T00:00:00Z',
    eras: DEFAULT_HISTORY_ERAS,
    regions: DEFAULT_HISTORY_REGIONS,
    games: [
      {
        id: 'zero',
        title: '零之轨迹',
        yearLabel: 'S.1204',
        eraId: 'modern_arcs',
        regionId: 'crossbell',
        accent: '#60a5fa',
        anchorSortKey: computeSeptianSortKey({ epoch: 'septian', year: 1204, month: 1, tieBreaker: 10 }),
        order: 40,
      },
    ],
    events: [
      {
        id: 'ev_1',
        date: { epoch: 'septian', year: 1204, month: 8, day: 30, tieBreaker: 10 },
        sortKey: computeSeptianSortKey({ epoch: 'septian', year: 1204, month: 8, day: 30, tieBreaker: 10 }),
        eraId: 'modern_arcs',
        title: '西塞姆利亚通商会议',
        bodyMd: '四国首脑齐聚克洛斯贝尔召开通商会议。',
        category: 'politics',
        importance: 'milestone',
        regionIds: ['crossbell', 'erebonia', 'calvard', 'liberl'],
        gameId: 'zero',
        entityIds: ['erebonia'],
        status: 'published',
      },
      {
        id: 'ev_2',
        date: { epoch: 'septian', year: 1204, month: 8, day: 31, tieBreaker: 10 },
        sortKey: computeSeptianSortKey({ epoch: 'septian', year: 1204, month: 8, day: 31, tieBreaker: 10 }),
        eraId: 'modern_arcs',
        bodyMd: '结社相关细目行动。',
        category: 'society',
        importance: 'detail',
        regionIds: ['erebonia'],
        entityIds: ['ouroboros'],
        status: 'published',
      },
    ],
  };

  const entityMap = new Map(SAMPLE_ENTITIES.map((e) => [e.id, e]));

  const allRes = filterAndGroupChronicle(
    dataset,
    { density: 'all', eraId: 'all', regionId: 'all', gameId: 'all', category: 'all', entityId: '', searchQuery: '' },
    entityMap
  );
  assert.equal(allRes.filteredEvents.length, 2);
  assert.equal(allRes.parallelBuckets.length, 1);
  assert.equal(allRes.parallelBuckets[0].continentalMilestones.length, 1);
  assert.equal(allRes.parallelBuckets[0].columns.erebonia.length, 1);

  const mileRes = filterAndGroupChronicle(
    dataset,
    { density: 'milestones', eraId: 'all', regionId: 'all', gameId: 'all', category: 'all', entityId: '', searchQuery: '' },
    entityMap
  );
  assert.equal(mileRes.filteredEvents.length, 1);
  assert.equal(mileRes.filteredEvents[0].id, 'ev_1');

  const issues = runChronicleHealthChecks(dataset, SAMPLE_ENTITIES);
  assert.ok(Array.isArray(issues));
});

test('getEventChapterId and filterAndGroupChronicle chapter segmentation & subSections work cleanly', () => {
  assert.equal(CHRONICLE_CHAPTERS.length, 8);
  assert.equal(
    getEventChapterId({
      id: 'c1',
      date: { epoch: 'pre_collapse', tieBreaker: 10 },
      sortKey: computeSeptianSortKey({ epoch: 'pre_collapse', tieBreaker: 10 }),
      eraId: 'ancient_collapse',
      bodyMd: '大崩坏',
      category: 'lore',
      importance: 'milestone',
      regionIds: ['continental'],
      entityIds: [],
      status: 'published',
    }),
    'ch_ancient_early'
  );
  assert.equal(
    getEventChapterId({
      id: 'c2',
      date: { epoch: 'septian', year: 1150, tieBreaker: 10 },
      sortKey: computeSeptianSortKey({ epoch: 'septian', year: 1150, tieBreaker: 10 }),
      eraId: 'post_orbal',
      bodyMd: '导力革命',
      category: 'orbal',
      importance: 'milestone',
      regionIds: ['continental'],
      entityIds: [],
      status: 'published',
    }),
    'ch_post_orbal'
  );
  assert.equal(
    getEventChapterId({
      id: 'c3',
      date: { epoch: 'septian', year: 1202, month: 3, tieBreaker: 10 },
      sortKey: computeSeptianSortKey({ epoch: 'septian', year: 1202, month: 3, tieBreaker: 10 }),
      eraId: 'modern_arcs',
      bodyMd: '利贝尔异变',
      category: 'incident',
      importance: 'milestone',
      regionIds: ['liberl'],
      gameId: 'sora_fc',
      entityIds: [],
      status: 'published',
    }),
    'ch_liberl'
  );
  assert.equal(
    getEventChapterId({
      id: 'c4',
      date: { epoch: 'septian', year: 1209, month: 5, tieBreaker: 10 },
      sortKey: computeSeptianSortKey({ epoch: 'septian', year: 1209, month: 5, tieBreaker: 10 }),
      eraId: 'calvard_arc',
      bodyMd: '星辰计划',
      category: 'orbal',
      importance: 'milestone',
      regionIds: ['calvard'],
      gameId: 'kai',
      entityIds: [],
      status: 'published',
    }),
    'ch_1209'
  );

  const dataset: HistoryDataset = {
    schemaVersion: 1,
    version: 1,
    updatedAt: '2026-12-23T00:00:00Z',
    eras: DEFAULT_HISTORY_ERAS,
    regions: DEFAULT_HISTORY_REGIONS,
    games: [
      {
        id: 'sora_fc',
        title: '空之轨迹 FC',
        yearLabel: 'S.1202',
        eraId: 'modern_arcs',
        regionId: 'liberl',
        accent: '#34d399',
        anchorSortKey: computeSeptianSortKey({ epoch: 'septian', year: 1202, month: 1, tieBreaker: 10 }),
        order: 10,
      },
      {
        id: 'zero',
        title: '零之轨迹',
        yearLabel: 'S.1204',
        eraId: 'modern_arcs',
        regionId: 'crossbell',
        accent: '#60a5fa',
        anchorSortKey: computeSeptianSortKey({ epoch: 'septian', year: 1204, month: 1, tieBreaker: 10 }),
        order: 40,
      },
    ],
    events: [
      {
        id: 'ev_ancient',
        date: { epoch: 'pre_collapse', tieBreaker: 10 },
        sortKey: computeSeptianSortKey({ epoch: 'pre_collapse', tieBreaker: 10 }),
        eraId: 'ancient_collapse',
        title: '大崩坏',
        bodyMd: '古代塞姆利亚文明毁灭。',
        category: 'lore',
        importance: 'milestone',
        regionIds: ['continental'],
        entityIds: [],
        status: 'published',
      },
      {
        id: 'ev_fc_1',
        date: { epoch: 'septian', year: 1202, month: 3, day: 10, tieBreaker: 10 },
        sortKey: computeSeptianSortKey({ epoch: 'septian', year: 1202, month: 3, day: 10, tieBreaker: 10 }),
        eraId: 'modern_arcs',
        title: '成为准游击士',
        bodyMd: '艾丝蒂尔与约修亚成为准游击士。',
        category: 'character',
        importance: 'milestone',
        regionIds: ['liberl'],
        gameId: 'sora_fc',
        entityIds: ['estelle-bright', 'joshua-bright'],
        status: 'published',
      },
      {
        id: 'ev_fc_2',
        date: { epoch: 'septian', year: 1202, month: 3, day: 11, tieBreaker: 10 },
        sortKey: computeSeptianSortKey({ epoch: 'septian', year: 1202, month: 3, day: 11, tieBreaker: 10 }),
        eraId: 'modern_arcs',
        bodyMd: '柏斯地区巡查细目。',
        category: 'incident',
        importance: 'detail',
        regionIds: ['liberl'],
        gameId: 'sora_fc',
        entityIds: [],
        status: 'published',
      },
      {
        id: 'ev_zero_1',
        date: { epoch: 'septian', year: 1204, month: 1, tieBreaker: 10 },
        sortKey: computeSeptianSortKey({ epoch: 'septian', year: 1204, month: 1, tieBreaker: 10 }),
        eraId: 'modern_arcs',
        title: '特务支援课成立',
        bodyMd: '克洛斯贝尔警察局设立特务支援课。',
        category: 'politics',
        importance: 'milestone',
        regionIds: ['crossbell'],
        gameId: 'zero',
        entityIds: ['crossbell'],
        status: 'published',
      },
    ],
  };

  const entityMap = new Map(SAMPLE_ENTITIES.map((e) => [e.id, e]));

  const liberlRes = filterAndGroupChronicle(
    dataset,
    {
      density: 'all',
      chapterId: 'ch_liberl',
      eraId: 'all',
      regionId: 'all',
      gameId: 'all',
      category: 'all',
      entityId: '',
      searchQuery: '',
    },
    entityMap
  );
  assert.equal(liberlRes.preChapterTotal, 4);
  assert.equal(liberlRes.chapterCounts.ch_ancient_early, 1);
  assert.equal(liberlRes.chapterCounts.ch_liberl, 2);
  assert.equal(liberlRes.chapterCounts.ch_1204_1205, 1);
  assert.equal(liberlRes.chapterCounts.ch_1209, 0);
  assert.equal(liberlRes.filteredEvents.length, 2);
  assert.equal(liberlRes.subSections.length, 1);
  assert.equal(liberlRes.subSections[0].game?.id, 'sora_fc');
  assert.equal(liberlRes.subSections[0].events.length, 2);
  assert.equal(liberlRes.subSections[0].milestoneCount, 1);
  assert.equal(liberlRes.scrubberAnchors.length, 1);

  const allRes = filterAndGroupChronicle(
    dataset,
    {
      density: 'all',
      chapterId: 'all',
      eraId: 'all',
      regionId: 'all',
      gameId: 'all',
      category: 'all',
      entityId: '',
      searchQuery: '',
    },
    entityMap
  );
  assert.equal(allRes.filteredEvents.length, 4);
  assert.equal(allRes.subSections.length, 3);
});
