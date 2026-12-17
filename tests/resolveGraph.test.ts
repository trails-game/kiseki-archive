import test from 'node:test';
import assert from 'node:assert/strict';
import { findShortestPath, FilterOptions, resolveGraph } from '../src/engine/resolveGraph';
import {
  ArcDefinition,
  ENTITY_TYPE_META,
  EntityRecord,
  EntityType,
  RELATION_CATEGORY_META,
  RelationCategory,
  RelationRecord,
} from '../src/types/graph';

const ALL_TYPES = Object.keys(ENTITY_TYPE_META) as EntityType[];
const ALL_CATEGORIES = Object.keys(RELATION_CATEGORY_META) as RelationCategory[];

const SAMPLE_ARCS: ArcDefinition[] = [
  { id: 'sora', name: '空之轨迹', shortName: '空轨', subtitle: '利贝尔篇', order: 10, accent: '#34d399' },
  { id: 'kuro', name: '黎之轨迹', shortName: '黎轨', subtitle: '共和国篇', order: 40, accent: '#38bdf8' },
  { id: 'kai', name: '界之轨迹', shortName: '界轨', subtitle: '赛姆利亚篇', order: 60, accent: '#a78bfa' },
];

const SAMPLE_ENTITIES: EntityRecord[] = [
  {
    id: 'calvard',
    canonicalName: '卡尔瓦德共和国',
    entityType: 'nation',
    arcs: ['kuro', 'kai'],
    bio: '塞姆利亚大陆中西部民主共和国。',
  },
  {
    id: 'arkride-office',
    canonicalName: '亚克莱德解决事务所',
    entityType: 'organization',
    nationId: 'calvard',
    arcs: ['kuro', 'kai'],
    bio: '伊帝斯旧市街地下万事屋。',
  },
  {
    id: 'van',
    canonicalName: '范恩',
    entityType: 'character',
    nationId: 'calvard',
    defaultGroupId: 'arkride-office',
    defaultTitle: '地下万事屋',
    arcs: ['kuro', 'kai'],
    bio: '亚克莱德解决事务所所长。',
    arcOverrides: {
      kai: {
        title: '事务所所长（界）',
      },
    },
  },
  {
    id: 'agnes',
    canonicalName: '亚妮艾丝',
    entityType: 'character',
    nationId: 'calvard',
    defaultGroupId: 'arkride-office',
    importance: 'supporting',
    arcs: ['kuro', 'kai'],
    bio: '亚拉密斯高等学校学生。',
  },
  {
    id: 'estelle',
    canonicalName: '艾丝蒂尔',
    entityType: 'character',
    arcs: ['sora'],
    bio: '利贝尔王国正游击士。',
  },
];

const SAMPLE_RELATIONS: RelationRecord[] = [
  {
    id: 'rel-van-office',
    source: 'van',
    target: 'arkride-office',
    category: 'membership',
    label: '所长',
    direction: 'directed',
    weight: 5,
    arcs: ['kuro', 'kai'],
  },
  {
    id: 'rel-agnes-van-kuro',
    source: 'agnes',
    target: 'van',
    category: 'ally',
    label: '委托人与助手',
    direction: 'bidirectional',
    weight: 4,
    arcs: ['kuro'],
  },
  {
    id: 'rel-agnes-van-kai',
    source: 'agnes',
    target: 'van',
    category: 'romance',
    label: '深切信赖与告白',
    direction: 'directed',
    weight: 5,
    arcs: ['kai'],
    supersedesId: 'rel-agnes-van-kuro',
  },
  {
    id: 'rel-parallel-1',
    source: 'arkride-office',
    target: 'calvard',
    category: 'membership',
    label: '位于首都伊帝斯',
    direction: 'directed',
    weight: 3,
    arcs: ['kuro', 'kai'],
  },
  {
    id: 'rel-parallel-2',
    source: 'calvard',
    target: 'arkride-office',
    category: 'ally',
    label: '灰色地带非正式协作',
    direction: 'bidirectional',
    weight: 2,
    arcs: ['kuro', 'kai'],
  },
];

function makeFilters(overrides: Partial<FilterOptions> = {}): FilterOptions {
  return {
    selectedArcs: ['kuro'],
    maxImportanceTier: 'minor',
    enabledEntityTypes: new Set(ALL_TYPES),
    enabledCategories: new Set(ALL_CATEGORIES),
    collapsedGroupIds: new Set(),
    ...overrides,
  };
}

test('enforces strict arc boundaries and chronological arcOverrides', () => {
  const kuroGraph = resolveGraph(
    SAMPLE_ARCS,
    SAMPLE_ENTITIES,
    SAMPLE_RELATIONS,
    makeFilters({ selectedArcs: ['kuro'] })
  );
  assert.equal(kuroGraph.nodeMap.has('estelle'), false);
  assert.equal(kuroGraph.nodeMap.get('van')?.title, '地下万事屋');

  const multiGraph = resolveGraph(
    SAMPLE_ARCS,
    SAMPLE_ENTITIES,
    SAMPLE_RELATIONS,
    makeFilters({ selectedArcs: ['kai', 'kuro'] })
  );
  assert.equal(multiGraph.nodeMap.get('van')?.title, '事务所所长（界）');
});

test('collapses superseded relations and attaches priorLabel metadata in multi-arc view', () => {
  const multiGraph = resolveGraph(
    SAMPLE_ARCS,
    SAMPLE_ENTITIES,
    SAMPLE_RELATIONS,
    makeFilters({ selectedArcs: ['kuro', 'kai'] })
  );
  const linkIds = new Set(multiGraph.links.map((l) => l.id));
  assert.equal(linkIds.has('rel-agnes-van-kuro'), false);
  assert.equal(linkIds.has('rel-agnes-van-kai'), true);

  const evolved = multiGraph.links.find((l) => l.id === 'rel-agnes-van-kai');
  assert.equal(evolved?.priorLabel, '委托人与助手');
});

test('assigns opposite world-space bow and 3D rotation to parallel multi-edges', () => {
  const graph = resolveGraph(SAMPLE_ARCS, SAMPLE_ENTITIES, SAMPLE_RELATIONS, makeFilters());
  const parallel = graph.links.filter(
    (l) => l.id === 'rel-parallel-1' || l.id === 'rel-parallel-2'
  );
  assert.equal(parallel.length, 2);
  const canonicalBow = parallel.map(
    (l) => l.curvature * (l.sourceId <= l.targetId ? 1 : -1)
  );
  assert.notEqual(canonicalBow[0], canonicalBow[1]);
  assert.notEqual(parallel[0].curveRotation, parallel[1].curveRotation);
});

test('scopes egoSubgraphCenterId to 1-hop neighborhood and returns empty when inactive in arc', () => {
  const inactiveEgo = resolveGraph(
    SAMPLE_ARCS,
    SAMPLE_ENTITIES,
    SAMPLE_RELATIONS,
    makeFilters({ selectedArcs: ['sora'], egoSubgraphCenterId: 'van' })
  );
  assert.equal(inactiveEgo.nodes.length, 0);
  assert.equal(inactiveEgo.links.length, 0);

  const activeEgo = resolveGraph(
    SAMPLE_ARCS,
    SAMPLE_ENTITIES,
    SAMPLE_RELATIONS,
    makeFilters({ selectedArcs: ['kuro'], egoSubgraphCenterId: 'agnes' })
  );
  const ids = new Set(activeEgo.nodes.map((n) => n.id));
  assert.deepEqual(ids, new Set(['agnes', 'van']));
  assert.equal(activeEgo.nodeMap.get('van')?.degree, 1);
});

test('findShortestPath discovers shortest BFS chain across active graph', () => {
  const graph = resolveGraph(SAMPLE_ARCS, SAMPLE_ENTITIES, SAMPLE_RELATIONS, makeFilters());
  const path = findShortestPath(graph, 'agnes', 'calvard');
  assert.ok(path);
  assert.deepEqual(path.nodeIds, ['agnes', 'van', 'arkride-office', 'calvard']);
  assert.equal(path.linkIds.length, 3);
});
