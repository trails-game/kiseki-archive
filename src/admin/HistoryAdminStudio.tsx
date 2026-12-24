import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Save,
  Trash2,
  Sparkles,
  Copy,
  ArrowUp,
  ArrowDown,
  Download,
  Upload,
  AlertTriangle,
  RotateCcw,
  Image as ImageIcon,
  ExternalLink,
  Search,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import {
  computeSeptianSortKey,
  DEFAULT_HISTORY_ERAS,
  DEFAULT_HISTORY_REGIONS,
  deriveEraFromDate,
  formatSeptianDate,
  HISTORY_CATEGORY_META,
  HISTORY_EPOCH_META,
  HISTORY_IMPORTANCE_META,
  HISTORY_SEASON_META,
  HistoryCategory,
  HistoryDataset,
  HistoryEntitySummary,
  HistoryEraId,
  HistoryEventRecord,
  HistoryGameMilestone,
  HistoryImportance,
  HistoryRegionId,
  SeptianDate,
  SeptianEpoch,
  SeptianSeason,
} from '../types/history';
import {
  detectMentionedEntityIds,
  parseQuickEntryText,
  runChronicleHealthChecks,
  sortHistoryEvents,
} from '../engine/chronicleEngine';
import { isSafeHttpUrl, isSafeNavUrl } from '../types/graph';
import { HistoryEventCard } from '../history/HistoryEventCard';
import { WpAdminBootConfig } from './AdminStudio';

interface HistoryManifestInfo {
  currentVersion: number;
  updatedAt: string;
  updatedBy: string;
  file: string;
  fileUrl: string;
}

interface HistoryBackupEntry {
  file: string;
  version: number;
  timestamp: string;
  user: string;
  summary?: string;
  sizeKb: number;
}

type StudioTab = 'events' | 'batch' | 'games' | 'health';

const PAGE_SIZE = 40;

function createBlankEvent(): HistoryEventRecord {
  const date: SeptianDate = {
    epoch: 'septian',
    year: 1209,
    month: 7,
    day: 1,
    tieBreaker: 10,
  };
  return {
    id: `ev_${Date.now().toString(36)}`,
    date,
    sortKey: computeSeptianSortKey(date),
    eraId: deriveEraFromDate(date),
    title: '',
    bodyMd: '',
    category: 'story',
    importance: 'detail',
    regionIds: ['calvard'],
    gameId: 'kai',
    entityIds: [],
    images: [],
    status: 'published',
  };
}

function createBlankGame(): HistoryGameMilestone {
  return {
    id: `game_${Date.now().toString(36)}`,
    title: '',
    subtitle: '',
    yearLabel: 'S.1209',
    eraId: 'modern_arcs',
    regionId: 'calvard',
    logoUrl: '',
    accent: '#38bdf8',
    anchorSortKey: computeSeptianSortKey({ epoch: 'septian', year: 1209, month: 7, day: 1, tieBreaker: 0 }),
    order: 140,
  };
}

function stableEventFingerprint(ev: HistoryEventRecord | null): string {
  if (!ev) return '';
  return JSON.stringify({
    id: ev.id,
    date: ev.date,
    eraId: ev.eraId,
    title: ev.title ?? '',
    bodyMd: ev.bodyMd,
    category: ev.category,
    importance: ev.importance,
    regionIds: ev.regionIds,
    gameId: ev.gameId ?? '',
    entityIds: ev.entityIds,
    images: ev.images ?? [],
    status: ev.status ?? 'published',
  });
}

function csvEscape(val: string, neutralizeFormula = false): string {
  let out = val;
  if (neutralizeFormula && /^[=+\-@\t\r]/.test(out)) {
    out = `'${out}`;
  }
  if (/[",\r\n]/.test(out)) {
    return `"${out.replace(/"/g, '""')}"`;
  }
  return out;
}

export const HistoryAdminStudio: React.FC<{ boot: WpAdminBootConfig }> = ({ boot }) => {
  const historyRestBase = boot.historyRestUrl || `${boot.restUrl}/history`;

  const [dataset, setDataset] = useState<HistoryDataset | null>(null);
  const [corruptError, setCorruptError] = useState<string | null>(null);
  const [manifest, setManifest] = useState<HistoryManifestInfo | null>(null);
  const [backups, setBackups] = useState<HistoryBackupEntry[]>([]);
  const [entities, setEntities] = useState<HistoryEntitySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [activeTab, setActiveTab] = useState<StudioTab>('events');

  // List filters
  const [searchQ, setSearchQ] = useState('');
  const [filterEra, setFilterEra] = useState('all');
  const [filterRegion, setFilterRegion] = useState('all');
  const [filterGame, setFilterGame] = useState('all');
  const [filterImp, setFilterImp] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterUnlinked, setFilterUnlinked] = useState(false);
  const [page, setPage] = useState(1);

  // Selected event draft
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [draftEvent, setDraftEvent] = useState<HistoryEventRecord | null>(null);
  const [baselineEventFp, setBaselineEventFp] = useState<string>('');
  const [entitySearch, setEntitySearch] = useState('');

  // Quick batch entry & import
  const [quickText, setQuickText] = useState(
    `# 格式：[日期] [地域,地域2] [作品] [milestone|major|detail] [类别] 标题（可选） | 正文内容\n` +
      `# 示例：\n` +
      `# [1209-07-15] [卡尔瓦德] [界之轨迹] [major] [story] 新事件标题 | 在伊帝斯发生的新剧情事件描述。`
  );
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');

  // Game milestone editor
  const [draftGame, setDraftGame] = useState<HistoryGameMilestone | null>(null);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const reconcileDraftAfterReplace = useCallback(
    (nextDataset: HistoryDataset | null, sourceLabel: string) => {
      if (!nextDataset || nextDataset.events.length === 0) {
        setSelectedEventId(null);
        setDraftEvent(null);
        setBaselineEventFp('');
        return;
      }
      if (!selectedEventId) {
        const first = nextDataset.events[0];
        setSelectedEventId(first.id);
        setDraftEvent(structuredClone(first));
        setBaselineEventFp(stableEventFingerprint(first));
        return;
      }
      const fresh = nextDataset.events.find((e) => e.id === selectedEventId);
      if (!fresh) {
        const first = nextDataset.events[0];
        setSelectedEventId(first.id);
        setDraftEvent(structuredClone(first));
        setBaselineEventFp(stableEventFingerprint(first));
        return;
      }
      const curDirty = draftEvent ? stableEventFingerprint(draftEvent) !== baselineEventFp : false;
      const freshFp = stableEventFingerprint(fresh);
      if (!curDirty) {
        setDraftEvent(structuredClone(fresh));
        setBaselineEventFp(freshFp);
      } else if (freshFp !== baselineEventFp) {
        // H4: Never silently overwrite another editor's update after refresh/conflict!
        const acceptServer = window.confirm(
          `${sourceLabel}检测到服务端事件「${fresh.id}」已被更新。\n点击「确定」载入服务端最新版本（放弃本地未保存草稿）；点击「取消」保留本地草稿以便手动合并。`
        );
        if (acceptServer) {
          setDraftEvent(structuredClone(fresh));
          setBaselineEventFp(freshFp);
        } else {
          setBaselineEventFp(freshFp);
        }
      }
    },
    [selectedEventId, draftEvent, baselineEventFp]
  );

  const fetchState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${historyRestBase}/admin/state`, {
        credentials: 'same-origin',
        headers: { 'X-WP-Nonce': boot.nonce },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || `HTTP ${res.status}`);
      setDataset(json.dataset ?? null);
      setCorruptError(json.corruptError ?? null);
      setManifest(json.manifest ?? null);
      setBackups(json.backups ?? []);
      setEntities(json.entitiesCatalog ?? []);
      if (json.dataset) {
        reconcileDraftAfterReplace(json.dataset as HistoryDataset, '刷新后');
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '加载编年史状态失败');
    } finally {
      setLoading(false);
    }
  }, [historyRestBase, boot.nonce, reconcileDraftAfterReplace, showToast]);

  useEffect(() => {
    fetchState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const postPatch = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!dataset) return null;
      setSaving(true);
      try {
        const res = await fetch(`${historyRestBase}/admin/patch`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-WP-Nonce': boot.nonce,
          },
          body: JSON.stringify({
            ...payload,
            baseVersion: dataset.version,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.message || `HTTP ${res.status}`);
        }
        setDataset(json.dataset);
        setManifest(json.manifest);
        setBackups(json.backups ?? []);
        return json.dataset as HistoryDataset;
      } catch (err) {
        showToast('err', err instanceof Error ? err.message : '保存失败');
        return null;
      } finally {
        setSaving(false);
      }
    },
    [dataset, historyRestBase, boot.nonce, showToast]
  );

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const eras = useMemo(() => dataset?.eras ?? DEFAULT_HISTORY_ERAS, [dataset]);
  const regions = useMemo(() => dataset?.regions ?? DEFAULT_HISTORY_REGIONS, [dataset]);
  const regionMap = useMemo(() => new Map(regions.map((r) => [r.id, r])), [regions]);
  const gameMap = useMemo(() => new Map((dataset?.games ?? []).map((g) => [g.id, g])), [dataset]);

  const sortedEvents = useMemo(
    () => (dataset ? sortHistoryEvents(dataset.events) : []),
    [dataset]
  );

  const filteredEvents = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return sortedEvents.filter((ev) => {
      if (filterEra !== 'all' && ev.eraId !== filterEra) return false;
      if (filterRegion !== 'all' && !ev.regionIds.includes(filterRegion as HistoryRegionId)) return false;
      if (filterGame !== 'all' && ev.gameId !== filterGame) return false;
      if (filterImp !== 'all' && ev.importance !== filterImp) return false;
      if (filterStatus !== 'all' && (ev.status ?? 'published') !== filterStatus) return false;
      if (filterUnlinked && ev.entityIds.length > 0) return false;
      if (q) {
        const hay = `${ev.id} ${formatSeptianDate(ev.date)} ${ev.title ?? ''} ${ev.bodyMd}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sortedEvents, searchQ, filterEra, filterRegion, filterGame, filterImp, filterStatus, filterUnlinked]);

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageEvents = useMemo(
    () => filteredEvents.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredEvents, safePage]
  );

  useEffect(() => {
    setPage(1);
  }, [searchQ, filterEra, filterRegion, filterGame, filterImp, filterStatus, filterUnlinked]);

  const isDirty = useMemo(() => {
    if (!draftEvent) return false;
    return stableEventFingerprint(draftEvent) !== baselineEventFp;
  }, [draftEvent, baselineEventFp]);

  useEffect(() => {
    if (!isDirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [isDirty]);

  const confirmDiscard = useCallback((): boolean => {
    if (!isDirty) return true;
    return window.confirm('当前事件有未保存修改，切换操作将放弃这些修改，确定继续吗？');
  }, [isDirty]);

  const selectEvent = useCallback(
    (ev: HistoryEventRecord) => {
      if (ev.id === selectedEventId) return;
      if (!confirmDiscard()) return;
      setSelectedEventId(ev.id);
      const clone = structuredClone(ev);
      setDraftEvent(clone);
      setBaselineEventFp(stableEventFingerprint(clone));
    },
    [selectedEventId, confirmDiscard]
  );

  // Compute chronological neighbor hint for current draftEvent
  const neighborHint = useMemo(() => {
    if (!draftEvent || sortedEvents.length === 0) return null;
    const sk = computeSeptianSortKey(draftEvent.date);
    const others = sortedEvents.filter((e) => e.id !== draftEvent.id);
    let prev: HistoryEventRecord | null = null;
    let next: HistoryEventRecord | null = null;
    for (const e of others) {
      if (e.sortKey <= sk) prev = e;
      else {
        next = e;
        break;
      }
    }
    return { prev, next, sortKey: sk };
  }, [draftEvent, sortedEvents]);

  const updateDraftDate = useCallback((patch: Partial<SeptianDate>) => {
    setDraftEvent((prev) => {
      if (!prev) return prev;
      const prevAutoEra = deriveEraFromDate(prev.date);
      const nextDate: SeptianDate = { ...prev.date, ...patch };
      if (nextDate.epoch !== 'septian') {
        delete nextDate.year;
        delete nextDate.month;
        delete nextDate.day;
        delete nextDate.season;
        delete nextDate.endYear;
        delete nextDate.endMonth;
        delete nextDate.endDay;
        delete nextDate.sortDayHint;
      } else if (nextDate.year === undefined) {
        nextDate.year = 1200;
      }
      if (nextDate.month) {
        delete nextDate.season;
      }
      // If user changed year or month without explicitly editing sortDayHint, clear stale sortDayHint (M4)
      if (
        ('year' in patch || 'month' in patch) &&
        !('sortDayHint' in patch) &&
        nextDate.sortDayHint !== undefined
      ) {
        delete nextDate.sortDayHint;
      }
      // Preserve manually overridden eraId unless previous eraId matched automatic derivation (L9)
      const nextEraId =
        prev.eraId === prevAutoEra ? deriveEraFromDate(nextDate) : prev.eraId;
      return {
        ...prev,
        date: nextDate,
        sortKey: computeSeptianSortKey(nextDate),
        eraId: nextEraId,
      };
    });
  }, []);

  const handleSaveEvent = async () => {
    if (!draftEvent) return;
    if (!draftEvent.bodyMd.trim()) {
      showToast('err', '事件正文不能为空。');
      return;
    }
    const payloadEv: HistoryEventRecord = {
      ...draftEvent,
      sortKey: computeSeptianSortKey(draftEvent.date),
      title: draftEvent.title?.trim() || undefined,
      gameId: draftEvent.gameId || undefined,
      images: (draftEvent.images ?? []).filter((im) => isSafeHttpUrl(im.url)),
    };
    const updated = await postPatch({
      action: 'upsert_event',
      event: payloadEv,
      summary: `编辑事件：${formatSeptianDate(payloadEv.date)} ${payloadEv.title || payloadEv.bodyMd.slice(0, 20)}`,
    });
    if (updated) {
      const saved = updated.events.find((e) => e.id === payloadEv.id) ?? payloadEv;
      setSelectedEventId(saved.id);
      setDraftEvent(structuredClone(saved));
      setBaselineEventFp(stableEventFingerprint(saved));
      showToast('ok', `已保存并发布至编年史 v${updated.version}`);
    }
  };

  const handleDeleteEvent = async (ev: HistoryEventRecord) => {
    if (!window.confirm(`确定删除事件「${formatSeptianDate(ev.date)} ${ev.title || ev.bodyMd.slice(0, 24)}」吗？`)) {
      return;
    }
    const updated = await postPatch({
      action: 'delete_event',
      eventId: ev.id,
      summary: `删除事件：${ev.id}`,
    });
    if (updated) {
      if (selectedEventId === ev.id) {
        const nextEv = updated.events[0] ?? null;
        setSelectedEventId(nextEv?.id ?? null);
        setDraftEvent(nextEv ? structuredClone(nextEv) : null);
        setBaselineEventFp(stableEventFingerprint(nextEv));
      }
      showToast('ok', `已删除事件并发布 v${updated.version}`);
    }
  };

  const handleNudgeTieBreaker = async (ev: HistoryEventRecord, direction: -1 | 1) => {
    if (!confirmDiscard()) return;
    const sameBucket = sortedEvents.filter(
      (e) =>
        e.date.epoch === ev.date.epoch &&
        (e.date.year ?? 0) === (ev.date.year ?? 0) &&
        (e.date.month ?? 0) === (ev.date.month ?? 0) &&
        (e.date.season ?? '') === (ev.date.season ?? '') &&
        (e.date.sortDayHint ?? e.date.day ?? 0) === (ev.date.sortDayHint ?? ev.date.day ?? 0)
    );
    const idx = sameBucket.findIndex((e) => e.id === ev.id);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= sameBucket.length) {
      showToast('ok', direction < 0 ? '已是该日期的首条事件' : '已是该日期的末条事件');
      return;
    }

    // Re-order within same-date group cleanly and persist in one atomic batch call (M5)
    const reordered = [...sameBucket];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    const patchedGroup: HistoryEventRecord[] = reordered.map((item, pos) => {
      const nextTie = Math.min(999, (pos + 1) * 10);
      const nextDate = { ...item.date, tieBreaker: nextTie };
      return {
        ...item,
        date: nextDate,
        sortKey: computeSeptianSortKey(nextDate),
      };
    });

    const updated = await postPatch({
      action: 'batch_upsert_events',
      events: patchedGroup,
      summary: `调整同日排序：${ev.id}`,
    });
    if (updated && selectedEventId) {
      const saved = updated.events.find((e) => e.id === selectedEventId);
      if (saved) {
        setDraftEvent(structuredClone(saved));
        setBaselineEventFp(stableEventFingerprint(saved));
      }
    }
  };

  const handleAutoDetectEntities = () => {
    if (!draftEvent) return;
    const found = detectMentionedEntityIds(`${draftEvent.title ?? ''} ${draftEvent.bodyMd}`, entities);
    const merged = Array.from(new Set([...(draftEvent.entityIds ?? []), ...found]));
    const addedCount = merged.length - (draftEvent.entityIds?.length ?? 0);
    setDraftEvent({ ...draftEvent, entityIds: merged });
    showToast(
      'ok',
      addedCount > 0 ? `已智能识别并补充 ${addedCount} 个关联人物/势力` : '未发现新的未关联人物/势力'
    );
  };

  const openMediaPicker = (onPick: (url: string) => void) => {
    const wpMedia = window.wp?.media;
    if (!wpMedia) {
      showToast('err', 'WordPress 媒体库不可用，请手动粘贴图片 URL。');
      return;
    }
    const frame = wpMedia({
      title: '选择编年史配图 / 作品 Logo',
      button: { text: '使用此图片' },
      multiple: false,
      library: { type: 'image' },
    });
    frame.on('select', () => {
      const sel = frame.state().get('selection').first()?.toJSON();
      if (sel?.url) onPick(sel.url);
    });
    frame.open();
  };

  // Filtered entity picker choices
  const entityPickerMatches = useMemo(() => {
    const q = entitySearch.trim().toLowerCase();
    if (!q) return entities.slice(0, 12);
    return entities
      .filter(
        (e) =>
          e.canonicalName.toLowerCase().includes(q) ||
          e.id.toLowerCase().includes(q) ||
          (e.aliases && e.aliases.some((a) => a.toLowerCase().includes(q)))
      )
      .slice(0, 14);
  }, [entities, entitySearch]);

  // Quick Batch Parser Preview
  const quickParsed = useMemo(
    () => parseQuickEntryText(quickText, entities),
    [quickText, entities]
  );

  const handleCommitQuickBatch = async () => {
    if (quickParsed.events.length === 0) {
      showToast('err', '没有可合入的有效事件。');
      return;
    }
    const updated = await postPatch({
      action: 'batch_upsert_events',
      events: quickParsed.events,
      summary: `批量快录 ${quickParsed.events.length} 条历史事件`,
    });
    if (updated) {
      showToast('ok', `成功合入 ${quickParsed.events.length} 条事件，当前版本 v${updated.version}`);
      setActiveTab('events');
    }
  };

  const handleExportJson = () => {
    if (!dataset) return;
    const blob = new Blob([JSON.stringify(dataset, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zemuria-history-v${dataset.version}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    if (!dataset) return;
    // Lossless schema export including time, approx, sortDayHint, and imagesJson (H5)
    const cols = [
      'id',
      'epoch',
      'year',
      'season',
      'month',
      'day',
      'time',
      'endYear',
      'endMonth',
      'endDay',
      'approx',
      'sortDayHint',
      'branchLabel',
      'displayOverride',
      'tieBreaker',
      'eraId',
      'category',
      'importance',
      'regionIds',
      'gameId',
      'entityIds',
      'title',
      'bodyMd',
      'imagesJson',
      'status',
    ];
    const lines = [cols.join(',')];
    for (const ev of sortedEvents) {
      const row = [
        csvEscape(ev.id),
        csvEscape(ev.date.epoch),
        csvEscape(String(ev.date.year ?? '')),
        csvEscape(ev.date.season ?? ''),
        csvEscape(String(ev.date.month ?? '')),
        csvEscape(String(ev.date.day ?? '')),
        csvEscape(ev.date.time ?? ''),
        csvEscape(String(ev.date.endYear ?? '')),
        csvEscape(String(ev.date.endMonth ?? '')),
        csvEscape(String(ev.date.endDay ?? '')),
        csvEscape(ev.date.approx ? '1' : ''),
        csvEscape(ev.date.sortDayHint !== undefined ? String(ev.date.sortDayHint) : ''),
        csvEscape(ev.date.branchLabel ?? '', true),
        csvEscape(ev.date.displayOverride ?? '', true),
        csvEscape(String(ev.date.tieBreaker ?? 10)),
        csvEscape(ev.eraId),
        csvEscape(ev.category),
        csvEscape(ev.importance),
        csvEscape(ev.regionIds.join('|')),
        csvEscape(ev.gameId ?? ''),
        csvEscape(ev.entityIds.join('|')),
        csvEscape(ev.title ?? '', true),
        csvEscape(ev.bodyMd, true),
        csvEscape(ev.images && ev.images.length > 0 ? JSON.stringify(ev.images) : ''),
        csvEscape(ev.status ?? 'published'),
      ];
      lines.push(row.join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zemuria-history-v${dataset.version}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    if (!dataset) return;
    const format = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
    const content = await file.text();
    if (importMode === 'replace' && !window.confirm('全量替换将覆盖当前全部编年史事件（系统会自动保留历史备份），确定继续吗？')) {
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${historyRestBase}/admin/import`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WP-Nonce': boot.nonce,
        },
        body: JSON.stringify({
          format,
          mode: importMode,
          content,
          baseVersion: dataset.version,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || `HTTP ${res.status}`);
      setDataset(json.dataset);
      setManifest(json.manifest);
      setBackups(json.backups ?? []);
      reconcileDraftAfterReplace(json.dataset as HistoryDataset, '导入后');
      showToast('ok', `导入成功，当前共 ${json.dataset.events.length} 条事件 (v${json.dataset.version})`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '导入失败');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreBackup = async (bk: HistoryBackupEntry) => {
    if (!window.confirm(`确定回滚至备份 ${bk.file} (v${bk.version}, ${bk.timestamp}) 吗？`)) return;
    setSaving(true);
    try {
      const bodyPayload: Record<string, unknown> = { backupFile: bk.file };
      if (dataset?.version) {
        bodyPayload.baseVersion = dataset.version;
      }
      const res = await fetch(`${historyRestBase}/admin/restore`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WP-Nonce': boot.nonce,
        },
        body: JSON.stringify(bodyPayload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || `HTTP ${res.status}`);
      setDataset(json.dataset);
      setCorruptError(null);
      setManifest(json.manifest);
      setBackups(json.backups ?? []);
      reconcileDraftAfterReplace(json.dataset as HistoryDataset, '回滚后');
      showToast('ok', `已回滚至 v${bk.version} 并发布新版本 v${json.dataset.version}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '回滚失败');
    } finally {
      setSaving(false);
    }
  };

  // Lazy health check: only run when the health tab is open (M10)
  const healthIssues = useMemo(
    () => (activeTab === 'health' && dataset ? runChronicleHealthChecks(dataset, entities) : []),
    [activeTab, dataset, entities]
  );

  const handleBatchAutoLinkMissing = async () => {
    if (!dataset) return;
    const unlinkedIssues = healthIssues.filter((i) => i.code === 'unlinked_entities' && i.suggestedEntityIds?.length);
    if (unlinkedIssues.length === 0) return;
    const evMap = new Map(dataset.events.map((e) => [e.id, e]));
    const patched: HistoryEventRecord[] = [];
    for (const iss of unlinkedIssues) {
      const ev = evMap.get(iss.eventId);
      if (!ev) continue;
      patched.push({
        ...ev,
        entityIds: Array.from(new Set([...ev.entityIds, ...(iss.suggestedEntityIds ?? [])])),
      });
    }
    const updated = await postPatch({
      action: 'batch_upsert_events',
      events: patched,
      summary: `时序体检：一键补充关联 ${patched.length} 条事件的人物/势力节点`,
    });
    if (updated) {
      showToast('ok', `已自动为 ${patched.length} 条事件补充人物/势力关联 (v${updated.version})`);
    }
  };

  const handleSaveGame = async () => {
    if (!draftGame || !draftGame.id.trim() || !draftGame.title.trim()) {
      showToast('err', '作品 ID 与名称不能为空。');
      return;
    }
    const updated = await postPatch({
      action: 'upsert_game',
      game: draftGame,
      summary: `保存作品节点：${draftGame.title}`,
    });
    if (updated) {
      showToast('ok', `已保存作品节点「${draftGame.title}」 (v${updated.version})`);
    }
  };

  const handleDeleteGame = async (g: HistoryGameMilestone) => {
    if (!window.confirm(`确定删除作品节点「${g.title}」吗？关联事件将保留但移除作品标签。`)) return;
    const updated = await postPatch({
      action: 'delete_game',
      gameId: g.id,
      summary: `删除作品节点：${g.title}`,
    });
    if (updated) {
      if (draftGame?.id === g.id) setDraftGame(null);
      showToast('ok', `已删除作品节点「${g.title}」`);
    }
  };

  if (loading) {
    return <div className="kr-admin-loading">正在加载塞姆利亚大陆编年史工坊…</div>;
  }

  if (!dataset) {
    return (
      <div className="kr-studio-wrap kha-wrap">
        {toast && (
          <div className={`kr-toast ${toast.kind}`}>
            <span>{toast.text}</span>
            <button type="button" className="kr-toast-close" onClick={() => setToast(null)}>
              ×
            </button>
          </div>
        )}
        <section className="kha-card-box">
          <h2>⚠️ 编年史主数据文件异常</h2>
          <p className="kha-muted">{corruptError || '未能加载编年史数据集。'}</p>
          <button type="button" className="kr-btn primary" onClick={fetchState}>
            重试加载
          </button>
          {backups.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <h3>应急恢复：从历史备份回滚</h3>
              <table className="widefat striped kha-table">
                <thead>
                  <tr>
                    <th>版本</th>
                    <th>时间</th>
                    <th>操作者</th>
                    <th>大小</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map((bk) => (
                    <tr key={bk.file}>
                      <td><strong>v{bk.version}</strong></td>
                      <td>{bk.timestamp}</td>
                      <td>{bk.user}</td>
                      <td>{bk.sizeKb} KB</td>
                      <td>
                        <button
                          type="button"
                          className="kr-btn primary"
                          disabled={saving}
                          onClick={() => handleRestoreBackup(bk)}
                        >
                          <RotateCcw size={13} /> 立即恢复此备份
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  const warningCount = healthIssues.filter((i) => i.severity === 'warning').length;

  return (
    <div className="kr-studio-wrap kha-wrap">
      {toast && (
        <div className={`kr-toast ${toast.kind}`}>
          <span>{toast.text}</span>
          <button type="button" className="kr-toast-close" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      )}

      {/* Top Header */}
      <header className="kha-header">
        <div className="kha-header-left">
          <h1>📜 塞姆利亚大陆编年史工坊</h1>
          <div className="kha-header-meta">
            <span>版本 v{dataset.version}</span>
            <span>·</span>
            <span>共 {dataset.events.length} 条事件 / {dataset.games.length} 部作品节点</span>
            <span>·</span>
            <span>已接入 {entities.length} 个关系图谱实体</span>
            {manifest?.updatedAt && (
              <>
                <span>·</span>
                <span>最近更新：{manifest.updatedAt} ({manifest.updatedBy})</span>
              </>
            )}
          </div>
        </div>

        <div className="kha-header-actions">
          {isSafeNavUrl(boot.relationStudioUrl) && (
            <a href={boot.relationStudioUrl} className="kr-btn secondary">
              🌌 切换至人物关系图工坊
            </a>
          )}
          {isSafeNavUrl(boot.frontendHistoryUrl) && (
            <a
              href={boot.frontendHistoryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="kr-btn primary"
            >
              打开前台编年史 <ExternalLink size={13} style={{ marginLeft: 4 }} />
            </a>
          )}
          <button type="button" className="kr-btn secondary" onClick={fetchState} disabled={saving}>
            <RefreshCw size={13} /> 刷新
          </button>
        </div>
      </header>

      {/* Tabs */}
      <nav className="kha-tabs">
        <button
          type="button"
          className={`kha-tab ${activeTab === 'events' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('events')}
        >
          编年史事件管理 ({dataset.events.length})
        </button>
        <button
          type="button"
          className={`kha-tab ${activeTab === 'batch' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('batch')}
        >
          批量文本快录 & 导入导出
        </button>
        <button
          type="button"
          className={`kha-tab ${activeTab === 'games' ? 'is-active' : ''}`}
          onClick={() => {
            setActiveTab('games');
            if (!draftGame && dataset.games.length > 0) {
              setDraftGame(structuredClone(dataset.games[0]));
            }
          }}
        >
          作品里程碑横幅 ({dataset.games.length})
        </button>
        <button
          type="button"
          className={`kha-tab ${activeTab === 'health' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('health')}
        >
          时序体检 & 历史备份 ({backups.length})
          {warningCount > 0 && <span className="kha-warn-badge">{warningCount}</span>}
        </button>
      </nav>

      {/* TAB 1: Split-pane Events Editor */}
      {activeTab === 'events' && (
        <div className="kha-split">
          {/* Left Pane: Filterable Chronological List */}
          <section className="kha-list-pane">
            <div className="kha-list-toolbar">
              <div className="kha-search-wrap">
                <Search size={14} />
                <input
                  type="search"
                  placeholder="搜索年份、标题、正文或 ID…"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="kr-btn primary"
                onClick={() => {
                  if (!confirmDiscard()) return;
                  const blank = createBlankEvent();
                  setSelectedEventId(blank.id);
                  setDraftEvent(blank);
                  setBaselineEventFp('');
                }}
              >
                <Plus size={14} /> 新建事件
              </button>
            </div>

            <div className="kha-filter-grid">
              <select value={filterEra} onChange={(e) => setFilterEra(e.target.value)}>
                <option value="all">全部时代</option>
                {eras.map((er) => (
                  <option key={er.id} value={er.id}>{er.shortName}</option>
                ))}
              </select>
              <select value={filterRegion} onChange={(e) => setFilterRegion(e.target.value)}>
                <option value="all">全部地域</option>
                {regions.map((rg) => (
                  <option key={rg.id} value={rg.id}>{rg.shortName}</option>
                ))}
              </select>
              <select value={filterGame} onChange={(e) => setFilterGame(e.target.value)}>
                <option value="all">全部作品</option>
                {dataset.games.map((g) => (
                  <option key={g.id} value={g.id}>{g.title}</option>
                ))}
              </select>
              <select value={filterImp} onChange={(e) => setFilterImp(e.target.value)}>
                <option value="all">全部重要度</option>
                <option value="milestone">★ 历史转折点</option>
                <option value="major">重要事件</option>
                <option value="detail">剧情细目</option>
              </select>
              <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
                <option value="all">全部状态</option>
                <option value="published">已发布</option>
                <option value="draft">草稿</option>
              </select>
              <label className="kha-inline-check">
                <input
                  type="checkbox"
                  checked={filterUnlinked}
                  onChange={(e) => setFilterUnlinked(e.target.checked)}
                />
                <span>仅看未关联实体</span>
              </label>
            </div>

            <div className="kha-list-summary">
              匹配 <strong>{filteredEvents.length}</strong> 条 · 第 {safePage} / {totalPages} 页
            </div>

            <div className="kha-event-list">
              {pageEvents.map((ev) => {
                const active = selectedEventId === ev.id;
                return (
                  <div
                    key={ev.id}
                    className={`kha-event-row ${active ? 'is-selected' : ''} ${ev.importance === 'milestone' ? 'is-milestone' : ''}`}
                    onClick={() => selectEvent(ev)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectEvent(ev);
                      }
                    }}
                  >
                    <div className="kha-row-top">
                      <span className="kha-row-date">{formatSeptianDate(ev.date)}</span>
                      {ev.importance === 'milestone' && <span className="kha-row-star">★</span>}
                      {ev.date.branchLabel && <span className="kha-row-branch">{ev.date.branchLabel}</span>}
                      <span className="kha-row-regs">
                        {ev.regionIds.map((r) => regionMap.get(r)?.shortName ?? r).join('·')}
                      </span>
                      <div className="kha-row-mini-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          title="同日顺序提前一位"
                          disabled={saving}
                          onClick={() => handleNudgeTieBreaker(ev, -1)}
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          title="同日顺序后移一位"
                          disabled={saving}
                          onClick={() => handleNudgeTieBreaker(ev, 1)}
                        >
                          <ArrowDown size={12} />
                        </button>
                      </div>
                    </div>
                    {ev.title && <div className="kha-row-title">{ev.title}</div>}
                    <div className="kha-row-snippet">{ev.bodyMd.slice(0, 76)}</div>
                    <div className="kha-row-foot">
                      <span>{ev.gameId ? gameMap.get(ev.gameId)?.title : '通史'}</span>
                      <span>关联实体 {ev.entityIds.length}</span>
                      {ev.status === 'draft' && <span className="kha-row-draft">草稿</span>}
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="kha-pager">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  上一页
                </button>
                <span>{safePage} / {totalPages}</span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  下一页
                </button>
              </div>
            )}
          </section>

          {/* Right Pane: Structured Event Form + Live Card Preview */}
          <section className="kha-editor-pane">
            {!draftEvent ? (
              <div className="kha-empty-editor">请在左侧选择一条历史事件，或点击「新建事件」。</div>
            ) : (
              <>
                <div className="kha-editor-bar">
                  <div className="kha-editor-id">
                    <strong>编辑事件</strong>
                    <code>{draftEvent.id}</code>
                    {isDirty && <span className="kha-dirty-dot">未保存修改</span>}
                  </div>
                  <div className="kha-editor-btns">
                    <button
                      type="button"
                      className="kr-btn secondary"
                      onClick={() => {
                        if (!confirmDiscard()) return;
                        const copy: HistoryEventRecord = {
                          ...structuredClone(draftEvent),
                          id: `ev_${Date.now().toString(36)}`,
                          date: {
                            ...draftEvent.date,
                            tieBreaker: Math.min(999, (draftEvent.date.tieBreaker ?? 10) + 10),
                          },
                        };
                        copy.sortKey = computeSeptianSortKey(copy.date);
                        setSelectedEventId(copy.id);
                        setDraftEvent(copy);
                        setBaselineEventFp('');
                      }}
                    >
                      <Copy size={13} /> 复制为新条
                    </button>
                    <button
                      type="button"
                      className="kr-btn danger"
                      disabled={saving}
                      onClick={() => handleDeleteEvent(draftEvent)}
                    >
                      <Trash2 size={13} /> 删除
                    </button>
                    <button
                      type="button"
                      className="kr-btn primary"
                      disabled={saving || !isDirty}
                      onClick={handleSaveEvent}
                    >
                      <Save size={14} /> {saving ? '保存中…' : '保存并发布'}
                    </button>
                  </div>
                </div>

                {/* Chronological Position Preview */}
                {neighborHint && (
                  <div className="kha-sort-hint">
                    <span>
                      自动时序定位：<strong>{formatSeptianDate(draftEvent.date)}</strong>
                      （sortKey: <code>{neighborHint.sortKey}</code>）
                    </span>
                    <div className="kha-sort-neighbors">
                      <span>
                        前一条：{neighborHint.prev ? `${formatSeptianDate(neighborHint.prev.date)} · ${(neighborHint.prev.title || neighborHint.prev.bodyMd).slice(0, 22)}` : '（首条）'}
                      </span>
                      <span>
                        后一条：{neighborHint.next ? `${formatSeptianDate(neighborHint.next.date)} · ${(neighborHint.next.title || neighborHint.next.bodyMd).slice(0, 22)}` : '（末条）'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Structured Date Form */}
                <fieldset className="kha-fieldset">
                  <legend>七耀历日期与时序排序</legend>
                  <div className="kha-form-grid cols-4">
                    <label>
                      <span>纪元</span>
                      <select
                        value={draftEvent.date.epoch}
                        onChange={(e) => updateDraftDate({ epoch: e.target.value as SeptianEpoch })}
                      >
                        {(Object.keys(HISTORY_EPOCH_META) as SeptianEpoch[]).map((ep) => (
                          <option key={ep} value={ep}>{HISTORY_EPOCH_META[ep].label}</option>
                        ))}
                      </select>
                    </label>

                    {draftEvent.date.epoch === 'septian' && (
                      <>
                        <label>
                          <span>年份 (S.)</span>
                          <input
                            type="number"
                            min={0}
                            max={9999}
                            value={draftEvent.date.year ?? ''}
                            onChange={(e) =>
                              updateDraftDate({
                                year: e.target.value === '' ? 0 : parseInt(e.target.value, 10),
                              })
                            }
                          />
                        </label>
                        <label>
                          <span>月份 (1–12，可空)</span>
                          <input
                            type="number"
                            min={1}
                            max={12}
                            placeholder="空=按年/季"
                            value={draftEvent.date.month ?? ''}
                            onChange={(e) =>
                              updateDraftDate({
                                month: e.target.value === '' ? undefined : parseInt(e.target.value, 10),
                              })
                            }
                          />
                        </label>
                        <label>
                          <span>日 (1–31，可空)</span>
                          <input
                            type="number"
                            min={1}
                            max={31}
                            placeholder="可选"
                            value={draftEvent.date.day ?? ''}
                            onChange={(e) =>
                              updateDraftDate({
                                day: e.target.value === '' ? undefined : parseInt(e.target.value, 10),
                              })
                            }
                          />
                        </label>
                        <label>
                          <span>季节（无月份时）</span>
                          <select
                            value={draftEvent.date.season ?? ''}
                            disabled={Boolean(draftEvent.date.month)}
                            onChange={(e) =>
                              updateDraftDate({
                                season: (e.target.value || undefined) as SeptianSeason | undefined,
                              })
                            }
                          >
                            <option value="">不指定</option>
                            {(Object.keys(HISTORY_SEASON_META) as SeptianSeason[]).map((sk) => (
                              <option key={sk} value={sk}>{HISTORY_SEASON_META[sk].label}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span>时刻（如 14:00）</span>
                          <input
                            type="text"
                            placeholder="可选"
                            value={draftEvent.date.time ?? ''}
                            onChange={(e) => updateDraftDate({ time: e.target.value || undefined })}
                          />
                        </label>
                        <label>
                          <span>结束年/月/日（可选）</span>
                          <div className="kha-inline-triple">
                            <input
                              type="number"
                              placeholder="年"
                              value={draftEvent.date.endYear ?? ''}
                              onChange={(e) =>
                                updateDraftDate({
                                  endYear: e.target.value === '' ? undefined : parseInt(e.target.value, 10),
                                })
                              }
                            />
                            <input
                              type="number"
                              placeholder="月"
                              value={draftEvent.date.endMonth ?? ''}
                              onChange={(e) =>
                                updateDraftDate({
                                  endMonth: e.target.value === '' ? undefined : parseInt(e.target.value, 10),
                                })
                              }
                            />
                            <input
                              type="number"
                              placeholder="日"
                              value={draftEvent.date.endDay ?? ''}
                              onChange={(e) =>
                                updateDraftDate({
                                  endDay: e.target.value === '' ? undefined : parseInt(e.target.value, 10),
                                })
                              }
                            />
                          </div>
                        </label>
                      </>
                    )}

                    {draftEvent.date.epoch === 'septian' && (
                      <label>
                        <span>
                          排序日覆写 (0–31，可空)
                          {draftEvent.date.sortDayHint !== undefined &&
                            draftEvent.date.sortDayHint !== draftEvent.date.day && (
                              <em style={{ color: '#b45309', marginLeft: 4 }}>已覆写排序日</em>
                            )}
                        </span>
                        <div className="kha-img-row" style={{ marginTop: 0 }}>
                          <input
                            type="number"
                            min={0}
                            max={31}
                            placeholder="用于中旬/因果回溯"
                            value={draftEvent.date.sortDayHint ?? ''}
                            onChange={(e) =>
                              updateDraftDate({
                                sortDayHint:
                                  e.target.value === '' ? undefined : parseInt(e.target.value, 10),
                              })
                            }
                          />
                          {draftEvent.date.sortDayHint !== undefined && (
                            <button
                              type="button"
                              className="kr-btn secondary"
                              onClick={() => updateDraftDate({ sortDayHint: undefined })}
                            >
                              清除
                            </button>
                          )}
                        </div>
                      </label>
                    )}

                    <label>
                      <span>同日排序权重 (0–999)</span>
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={draftEvent.date.tieBreaker}
                        onChange={(e) =>
                          updateDraftDate({
                            tieBreaker: e.target.value === '' ? 0 : parseInt(e.target.value, 10),
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="kha-form-grid cols-3" style={{ marginTop: 10 }}>
                    <label>
                      <span>分支/回溯标注（如 黎2因果回溯）</span>
                      <input
                        type="text"
                        placeholder="如：听从贝尔加德建议 / 伊帝斯"
                        value={draftEvent.date.branchLabel ?? ''}
                        onChange={(e) =>
                          updateDraftDate({ branchLabel: e.target.value || undefined })
                        }
                      />
                    </label>
                    <label>
                      <span>展示日期覆写（留空自动格式化）</span>
                      <input
                        type="text"
                        placeholder="如：S.1202年秋~1203年初"
                        value={draftEvent.date.displayOverride ?? ''}
                        onChange={(e) =>
                          updateDraftDate({ displayOverride: e.target.value || undefined })
                        }
                      />
                    </label>
                    <label className="kha-inline-check" style={{ alignSelf: 'end', paddingBottom: 8 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(draftEvent.date.approx)}
                        onChange={(e) => updateDraftDate({ approx: e.target.checked || undefined })}
                      />
                      <span>约略时间（前缀「约」）</span>
                    </label>
                  </div>
                </fieldset>

                {/* Classification & Content */}
                <fieldset className="kha-fieldset">
                  <legend>分类、列国归属与正文</legend>
                  <div className="kha-form-grid cols-4">
                    <label>
                      <span>时代</span>
                      <select
                        value={draftEvent.eraId}
                        onChange={(e) =>
                          setDraftEvent({ ...draftEvent, eraId: e.target.value as HistoryEraId })
                        }
                      >
                        {eras.map((er) => (
                          <option key={er.id} value={er.id}>{er.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>重要度（核心大事记筛选）</span>
                      <select
                        value={draftEvent.importance}
                        onChange={(e) =>
                          setDraftEvent({
                            ...draftEvent,
                            importance: e.target.value as HistoryImportance,
                          })
                        }
                      >
                        {(Object.keys(HISTORY_IMPORTANCE_META) as HistoryImportance[]).map((im) => (
                          <option key={im} value={im}>{HISTORY_IMPORTANCE_META[im].label}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>事件类别</span>
                      <select
                        value={draftEvent.category}
                        onChange={(e) =>
                          setDraftEvent({
                            ...draftEvent,
                            category: e.target.value as HistoryCategory,
                          })
                        }
                      >
                        {(Object.keys(HISTORY_CATEGORY_META) as HistoryCategory[]).map((ck) => (
                          <option key={ck} value={ck}>{HISTORY_CATEGORY_META[ck].label}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>关联作品</span>
                      <select
                        value={draftEvent.gameId ?? ''}
                        onChange={(e) =>
                          setDraftEvent({ ...draftEvent, gameId: e.target.value || undefined })
                        }
                      >
                        <option value="">通史 / 非单作限定</option>
                        {dataset.games.map((g) => (
                          <option key={g.id} value={g.id}>{g.title}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="kha-region-picker">
                    <span className="kha-field-label">国家 / 地域（首位为主列，支持多选跨国事件）：</span>
                    <div className="kha-region-pills">
                      {regions.map((rg) => {
                        const checked = draftEvent.regionIds.includes(rg.id);
                        return (
                          <button
                            key={rg.id}
                            type="button"
                            className={`kha-reg-toggle ${checked ? 'is-checked' : ''}`}
                            onClick={() => {
                              const next = checked
                                ? draftEvent.regionIds.filter((x) => x !== rg.id)
                                : [...draftEvent.regionIds, rg.id];
                              setDraftEvent({
                                ...draftEvent,
                                regionIds: next.length > 0 ? next : ['continental'],
                              });
                            }}
                          >
                            {checked ? '✓ ' : '+ '}
                            {rg.shortName}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="kha-form-grid cols-2" style={{ marginTop: 10 }}>
                    <label>
                      <span>事件标题（可选，推荐为转折点/大事记填写简短标题）</span>
                      <input
                        type="text"
                        placeholder="例如：哈梅尔惨案、导力革命开始"
                        value={draftEvent.title ?? ''}
                        onChange={(e) => setDraftEvent({ ...draftEvent, title: e.target.value })}
                      />
                    </label>
                    <label>
                      <span>发布状态</span>
                      <select
                        value={draftEvent.status ?? 'published'}
                        onChange={(e) =>
                          setDraftEvent({
                            ...draftEvent,
                            status: e.target.value === 'draft' ? 'draft' : 'published',
                          })
                        }
                      >
                        <option value="published">已发布（前台可见）</option>
                        <option value="draft">草稿（仅后台可见）</option>
                      </select>
                    </label>
                  </div>

                  <label className="kha-full-field" style={{ marginTop: 10 }}>
                    <span>事件正文（支持 **加粗**、*斜体*、无序列表 `- `、[链接](https://...)）</span>
                    <textarea
                      rows={5}
                      value={draftEvent.bodyMd}
                      onChange={(e) => setDraftEvent({ ...draftEvent, bodyMd: e.target.value })}
                    />
                  </label>

                  {/* Optional Images */}
                  <div className="kha-images-box">
                    <div className="kha-field-row">
                      <span className="kha-field-label">配图（可选）</span>
                      <button
                        type="button"
                        className="kr-btn secondary"
                        onClick={() =>
                          openMediaPicker((url) =>
                            setDraftEvent({
                              ...draftEvent,
                              images: [...(draftEvent.images ?? []), { url, caption: '' }],
                            })
                          )
                        }
                      >
                        <ImageIcon size={13} /> 从媒体库添加图片
                      </button>
                    </div>
                    {(draftEvent.images ?? []).map((im, idx) => (
                      <div key={idx} className="kha-img-row">
                        <input
                          type="url"
                          placeholder="https://..."
                          value={im.url}
                          onChange={(e) => {
                            const next = [...(draftEvent.images ?? [])];
                            next[idx] = { ...next[idx], url: e.target.value };
                            setDraftEvent({ ...draftEvent, images: next });
                          }}
                        />
                        <input
                          type="text"
                          placeholder="图片说明"
                          value={im.caption ?? ''}
                          onChange={(e) => {
                            const next = [...(draftEvent.images ?? [])];
                            next[idx] = { ...next[idx], caption: e.target.value };
                            setDraftEvent({ ...draftEvent, images: next });
                          }}
                        />
                        <button
                          type="button"
                          className="kr-btn danger"
                          onClick={() => {
                            const next = (draftEvent.images ?? []).filter((_, i) => i !== idx);
                            setDraftEvent({ ...draftEvent, images: next });
                          }}
                        >
                          移除
                        </button>
                      </div>
                    ))}
                  </div>
                </fieldset>

                {/* Entity Linker */}
                <fieldset className="kha-fieldset">
                  <legend>关联人物 / 势力 / 国家节点（同步关系图谱 {entities.length} 实体）</legend>
                  <div className="kha-entity-bar">
                    <input
                      type="search"
                      placeholder="搜索角色/组织/国家名称或别名以添加…"
                      value={entitySearch}
                      onChange={(e) => setEntitySearch(e.target.value)}
                    />
                    <button
                      type="button"
                      className="kr-btn secondary"
                      onClick={handleAutoDetectEntities}
                    >
                      <Sparkles size={13} /> 智能识别文中人物/势力
                    </button>
                  </div>

                  {entitySearch.trim() && (
                    <div className="kha-entity-suggestions">
                      {entityPickerMatches.map((ent) => {
                        const already = draftEvent.entityIds.includes(ent.id);
                        return (
                          <button
                            key={ent.id}
                            type="button"
                            disabled={already}
                            onClick={() => {
                              setDraftEvent({
                                ...draftEvent,
                                entityIds: [...draftEvent.entityIds, ent.id],
                              });
                              setEntitySearch('');
                            }}
                          >
                            {already ? '✓ ' : '+ '}
                            {ent.canonicalName} <small>({ent.entityType})</small>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="kha-linked-chips">
                    {draftEvent.entityIds.length === 0 ? (
                      <span className="kha-muted">暂未关联实体</span>
                    ) : (
                      draftEvent.entityIds.map((eid) => {
                        const ent = entityMap.get(eid);
                        return (
                          <span key={eid} className="kha-linked-chip">
                            {ent?.canonicalName ?? eid}
                            <button
                              type="button"
                              aria-label={`移除 ${eid}`}
                              onClick={() =>
                                setDraftEvent({
                                  ...draftEvent,
                                  entityIds: draftEvent.entityIds.filter((x) => x !== eid),
                                })
                              }
                            >
                              ×
                            </button>
                          </span>
                        );
                      })
                    )}
                  </div>
                </fieldset>

                {/* Live Frontend Card Preview */}
                <fieldset className="kha-fieldset">
                  <legend>前台实时卡片预览</legend>
                  <div className="kh-root" style={{ padding: 14 }}>
                    <HistoryEventCard
                      event={draftEvent}
                      regionMap={regionMap}
                      gameMap={gameMap}
                      entityMap={entityMap}
                      forceExpanded
                    />
                  </div>
                </fieldset>
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Batch Quick Entry & Import/Export */}
      {activeTab === 'batch' && (
        <div className="kha-panel-stack">
          <section className="kha-card-box">
            <h2>⚡ 批量文本快录（新作品更新利器）</h2>
            <p className="kha-muted">
              每行一条，支持标签：<code>[日期] [地域,地域2] [作品] [milestone|major|detail] [类别] 标题 | 正文</code>。系统自动解析日期排序并匹配关系图谱中的人物与势力实体。
            </p>
            <textarea
              className="kha-code-textarea"
              rows={8}
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
            />

            {quickParsed.errors.length > 0 && (
              <div className="kha-parse-errors">
                {quickParsed.errors.map((err, i) => (
                  <div key={i}>
                    第 {err.lineNumber} 行：{err.message}
                  </div>
                ))}
              </div>
            )}

            <div className="kha-batch-preview-bar">
              <span>
                已实时解析 <strong>{quickParsed.events.length}</strong> 条有效事件
              </span>
              <button
                type="button"
                className="kr-btn primary"
                disabled={saving || quickParsed.events.length === 0}
                onClick={handleCommitQuickBatch}
              >
                <CheckCircle2 size={14} /> 一键合入编年史（{quickParsed.events.length} 条）
              </button>
            </div>

            {quickParsed.events.length > 0 && (
              <table className="widefat striped kha-table">
                <thead>
                  <tr>
                    <th>解析日期</th>
                    <th>地域</th>
                    <th>作品</th>
                    <th>重要度</th>
                    <th>标题 / 正文</th>
                    <th>自动关联实体</th>
                  </tr>
                </thead>
                <tbody>
                  {quickParsed.events.map((ev) => (
                    <tr key={ev.id}>
                      <td>{formatSeptianDate(ev.date)}</td>
                      <td>{ev.regionIds.map((r) => regionMap.get(r)?.shortName ?? r).join('、')}</td>
                      <td>{ev.gameId ? gameMap.get(ev.gameId)?.title ?? ev.gameId : '—'}</td>
                      <td>{ev.importance}</td>
                      <td>
                        {ev.title && <strong>{ev.title}：</strong>}
                        {ev.bodyMd.slice(0, 80)}
                      </td>
                      <td>{ev.entityIds.map((id) => entityMap.get(id)?.canonicalName ?? id).join('、') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="kha-card-box">
            <h2>📦 JSON / CSV 备份导出与导入</h2>
            <div className="kha-io-row">
              <button type="button" className="kr-btn secondary" onClick={handleExportJson}>
                <Download size={14} /> 导出完整 JSON
              </button>
              <button type="button" className="kr-btn secondary" onClick={handleExportCsv}>
                <Download size={14} /> 导出无损 CSV
              </button>
              <select
                value={importMode}
                onChange={(e) => setImportMode(e.target.value === 'replace' ? 'replace' : 'merge')}
              >
                <option value="merge">导入模式：增量合并 (Merge)</option>
                <option value="replace">导入模式：全量替换 (Replace)</option>
              </select>
              <label className="kr-btn primary kha-file-btn">
                <Upload size={14} /> 导入 JSON / CSV 文件
                <input
                  type="file"
                  accept=".json,.csv"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: Game Milestones */}
      {activeTab === 'games' && (
        <div className="kha-split">
          <section className="kha-list-pane">
            <div className="kha-list-toolbar">
              <strong>作品横幅列表（{dataset.games.length}）</strong>
              <button
                type="button"
                className="kr-btn primary"
                onClick={() => setDraftGame(createBlankGame())}
              >
                <Plus size={14} /> 新增作品节点
              </button>
            </div>
            <div className="kha-event-list">
              {dataset.games.map((g) => (
                <div
                  key={g.id}
                  className={`kha-event-row ${draftGame?.id === g.id ? 'is-selected' : ''}`}
                  onClick={() => setDraftGame(structuredClone(g))}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDraftGame(structuredClone(g));
                    }
                  }}
                  role="button"
                  tabIndex={0}
                >
                  <div className="kha-row-top">
                    <strong style={{ color: g.accent }}>{g.title}</strong>
                    <span className="kha-row-date">{g.yearLabel}</span>
                  </div>
                  <div className="kha-row-foot">
                    <code>{g.id}</code>
                    <span>排序: {g.order}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="kha-editor-pane">
            {!draftGame ? (
              <div className="kha-empty-editor">请在左侧选择作品节点或新增。</div>
            ) : (
              <fieldset className="kha-fieldset">
                <legend>编辑作品节点</legend>
                <div className="kha-form-grid cols-2">
                  <label>
                    <span>作品 ID（英文 slug）</span>
                    <input
                      type="text"
                      value={draftGame.id}
                      onChange={(e) => setDraftGame({ ...draftGame, id: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>作品名称</span>
                    <input
                      type="text"
                      value={draftGame.title}
                      onChange={(e) => setDraftGame({ ...draftGame, title: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>副标题 / 英文名</span>
                    <input
                      type="text"
                      value={draftGame.subtitle ?? ''}
                      onChange={(e) => setDraftGame({ ...draftGame, subtitle: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>七耀历年份标注</span>
                    <input
                      type="text"
                      value={draftGame.yearLabel}
                      onChange={(e) => setDraftGame({ ...draftGame, yearLabel: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>主舞台地域</span>
                    <select
                      value={draftGame.regionId}
                      onChange={(e) =>
                        setDraftGame({ ...draftGame, regionId: e.target.value as HistoryRegionId })
                      }
                    >
                      {regions.map((rg) => (
                        <option key={rg.id} value={rg.id}>{rg.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>主题色 & 排序序号</span>
                    <div className="kha-inline-triple">
                      <input
                        type="color"
                        value={draftGame.accent}
                        onChange={(e) => setDraftGame({ ...draftGame, accent: e.target.value })}
                      />
                      <input
                        type="number"
                        value={draftGame.order}
                        onChange={(e) =>
                          setDraftGame({ ...draftGame, order: parseInt(e.target.value, 10) || 0 })
                        }
                      />
                    </div>
                  </label>
                </div>
                <label className="kha-full-field" style={{ marginTop: 10 }}>
                  <span>作品 Logo URL（可选）</span>
                  <div className="kha-img-row">
                    <input
                      type="url"
                      value={draftGame.logoUrl ?? ''}
                      onChange={(e) => setDraftGame({ ...draftGame, logoUrl: e.target.value })}
                    />
                    <button
                      type="button"
                      className="kr-btn secondary"
                      onClick={() => openMediaPicker((url) => setDraftGame({ ...draftGame, logoUrl: url }))}
                    >
                      媒体库选择
                    </button>
                  </div>
                </label>
                <div className="kha-editor-btns" style={{ marginTop: 14 }}>
                  <button type="button" className="kr-btn primary" disabled={saving} onClick={handleSaveGame}>
                    <Save size={14} /> 保存作品节点
                  </button>
                  <button
                    type="button"
                    className="kr-btn danger"
                    disabled={saving}
                    onClick={() => handleDeleteGame(draftGame)}
                  >
                    <Trash2 size={14} /> 删除
                  </button>
                </div>
              </fieldset>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: Chronology Health & Backups */}
      {activeTab === 'health' && (
        <div className="kha-panel-stack">
          <section className="kha-card-box">
            <div className="kha-field-row">
              <h2>🩺 时序与数据体检（共 {healthIssues.length} 条提示）</h2>
              {healthIssues.some((i) => i.code === 'unlinked_entities') && (
                <button
                  type="button"
                  className="kr-btn primary"
                  disabled={saving}
                  onClick={handleBatchAutoLinkMissing}
                >
                  <Sparkles size={14} /> 一键补充全部未关联实体
                </button>
              )}
            </div>
            {healthIssues.length === 0 ? (
              <p className="kha-ok-note">✅ 所有事件时序、地域标签与实体关联均健康无异常！</p>
            ) : (
              <table className="widefat striped kha-table">
                <thead>
                  <tr>
                    <th>级别</th>
                    <th>事件 ID</th>
                    <th>诊断说明</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {healthIssues.slice(0, 80).map((iss) => {
                    const ev = dataset.events.find((e) => e.id === iss.eventId);
                    return (
                      <tr key={iss.id}>
                        <td>
                          {iss.severity === 'warning' ? (
                            <span className="kha-sev-warn">
                              <AlertTriangle size={13} /> 告警
                            </span>
                          ) : (
                            <span className="kha-sev-info">提示</span>
                          )}
                        </td>
                        <td><code>{iss.eventId}</code></td>
                        <td>{iss.message}</td>
                        <td>
                          {ev && (
                            <button
                              type="button"
                              className="kr-btn secondary"
                              onClick={() => {
                                selectEvent(ev);
                                setActiveTab('events');
                              }}
                            >
                              定位编辑
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          <section className="kha-card-box">
            <h2>🕰️ 历史快照备份（自动滚动保留最近 30 个版本）</h2>
            {backups.length === 0 ? (
              <p className="kha-muted">尚无历史修改备份（首次保存修改后自动生成）。</p>
            ) : (
              <table className="widefat striped kha-table">
                <thead>
                  <tr>
                    <th>版本</th>
                    <th>备份时间 (UTC)</th>
                    <th>操作者</th>
                    <th>变更摘要</th>
                    <th>大小</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map((bk) => (
                    <tr key={bk.file}>
                      <td><strong>v{bk.version}</strong></td>
                      <td>{bk.timestamp}</td>
                      <td>{bk.user}</td>
                      <td>{bk.summary || '—'}</td>
                      <td>{bk.sizeKb} KB</td>
                      <td>
                        <button
                          type="button"
                          className="kr-btn secondary"
                          disabled={saving}
                          onClick={() => handleRestoreBackup(bk)}
                        >
                          <RotateCcw size={13} /> 回滚到此版本
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
