import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  List,
  Columns3,
  Sparkles,
  Layers,
  RotateCcw,
  Settings,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ChronicleChapterId,
  DEFAULT_HISTORY_ERAS,
  DEFAULT_HISTORY_REGIONS,
  HISTORY_CATEGORY_META,
  HistoryCategory,
  HistoryDataset,
  HistoryDensity,
  HistoryEntitySummary,
  HistoryRegionId,
  HistoryViewMode,
  HistoryViewerMountConfig,
} from '../types/history';
import { GraphDataset, isSafeHttpUrl, isSafeNavUrl } from '../types/graph';
import {
  CHRONICLE_CHAPTERS,
  ChronicleScrubberAnchor,
  filterAndGroupChronicle,
} from '../engine/chronicleEngine';
import { HistoryStreamView } from './HistoryStreamView';
import { HistoryParallelView } from './HistoryParallelView';
import { HistoryEventCard } from './HistoryEventCard';
import { HistoryEntityModal } from './HistoryEntityModal';

interface HistoryAppProps {
  config?: HistoryViewerMountConfig;
  hasSsrFallback?: boolean;
  onReady?: () => void;
}

const VALID_CHAPTER_IDS = new Set<string>([...CHRONICLE_CHAPTERS.map((c) => c.id), 'all']);

function isValidHistoryDataset(val: unknown): val is HistoryDataset {
  if (!val || typeof val !== 'object') return false;
  const r = val as Record<string, unknown>;
  return Array.isArray(r.events) && Array.isArray(r.eras) && Array.isArray(r.regions);
}

async function fetchJsonWithFallback(primaryUrl: string, fallbackUrl?: string): Promise<unknown> {
  try {
    const res = await fetch(primaryUrl, { credentials: 'same-origin' });
    if (res.ok) return await res.json();
    if (!fallbackUrl || fallbackUrl === primaryUrl) {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (err) {
    if (!fallbackUrl || fallbackUrl === primaryUrl) throw err;
  }
  const fbRes = await fetch(fallbackUrl!, { credentials: 'same-origin' });
  if (!fbRes.ok) throw new Error(`HTTP ${fbRes.status}`);
  return await fbRes.json();
}

/**
 * Isolated scrollspy TOC scrubber for the active chapter's sub-sections (M9).
 */
const ChronicleScrubber: React.FC<{
  anchors: ChronicleScrubberAnchor[];
  containerRef: React.RefObject<HTMLDivElement | null>;
  variant: 'desktop' | 'mobile';
}> = React.memo(({ anchors, containerRef, variant }) => {
  const [activeAnchor, setActiveAnchor] = useState<string>(anchors[0]?.id ?? '');

  useEffect(() => {
    setActiveAnchor(anchors[0]?.id ?? '');
  }, [anchors]);

  useEffect(() => {
    if (anchors.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const nodes = containerRef.current?.querySelectorAll<HTMLElement>('[data-kh-anchor]');
    if (!nodes || nodes.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((en) => en.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          const aid = visible[0].target.getAttribute('data-kh-anchor');
          if (aid) setActiveAnchor((prev) => (prev === aid ? prev : aid));
        }
      },
      { rootMargin: '-12% 0px -70% 0px', threshold: 0 }
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [anchors, containerRef]);

  const scrollToAnchor = useCallback((anchorId: string) => {
    setActiveAnchor(anchorId);
    const el = document.getElementById(anchorId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  if (variant === 'mobile') {
    if (anchors.length <= 1) return null;
    return (
      <nav className="kh-mobile-scrubber" aria-label="本卷小节快速跳转">
        {anchors.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`kh-scrubber-chip ${activeAnchor === a.id ? 'is-active' : ''}`}
            onClick={() => scrollToAnchor(a.id)}
          >
            <span>{a.label}</span>
            <em>{a.count}</em>
          </button>
        ))}
      </nav>
    );
  }

  if (anchors.length <= 1) return null;
  return (
    <aside className="kh-desktop-scrubber" aria-label="本卷目录">
      <div className="kh-scrubber-title">本卷目录</div>
      <ul className="kh-scrubber-list">
        {anchors.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              className={`kh-scrubber-item ${activeAnchor === a.id ? 'is-active' : ''}`}
              onClick={() => scrollToAnchor(a.id)}
            >
              <span className="kh-scrubber-dot" style={{ background: a.accent }} />
              <span className="kh-scrubber-text">
                <strong>{a.label}</strong>
                {a.sublabel && <small>{a.sublabel}</small>}
              </span>
              <span className="kh-scrubber-badge">{a.count}</span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="kh-top-btn"
        onClick={() => containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      >
        <ArrowUp size={13} /> 返回顶部
      </button>
    </aside>
  );
});
ChronicleScrubber.displayName = 'ChronicleScrubber';

export const HistoryApp: React.FC<HistoryAppProps> = ({
  config,
  hasSsrFallback = false,
  onReady,
}) => {
  const mode = config?.mode === 'compact' ? 'compact' : 'full';
  const urlParams = useMemo(
    () => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()),
    []
  );

  const [dataset, setDataset] = useState<HistoryDataset | null>(
    config?.initialHistoryData && isValidHistoryDataset(config.initialHistoryData)
      ? config.initialHistoryData
      : null
  );
  const [entities, setEntities] = useState<HistoryEntitySummary[]>([]);
  const [relationsLoaded, setRelationsLoaded] = useState(false);
  const [loading, setLoading] = useState(!dataset);
  const [error, setError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<HistoryViewMode>(() => {
    if (mode === 'compact') return 'stream';
    const uv = urlParams.get('kh_view');
    if (uv === 'parallel' || uv === 'stream') return uv;
    return config?.defaultView === 'parallel' ? 'parallel' : 'stream';
  });

  const [density, setDensity] = useState<HistoryDensity>(() => {
    if (mode === 'compact') return 'all';
    const ud = urlParams.get('kh_density');
    if (ud === 'milestones' || ud === 'all') return ud;
    return config?.defaultDensity === 'milestones' ? 'milestones' : 'all';
  });

  const [eraId, setEraId] = useState<string>(() => {
    if (mode === 'full' && urlParams.get('kh_era')) return urlParams.get('kh_era')!;
    return config?.defaultEra || 'all';
  });

  const [regionId, setRegionId] = useState<string>(() => {
    if (mode === 'full' && urlParams.get('kh_region')) return urlParams.get('kh_region')!;
    return config?.defaultRegion || 'all';
  });

  const [gameId, setGameId] = useState<string>(() => {
    if (mode === 'full' && urlParams.get('kh_game')) return urlParams.get('kh_game')!;
    return config?.defaultGame || 'all';
  });

  const [category, setCategory] = useState<string>('all');

  const [entityId, setEntityId] = useState<string>(() => {
    if (mode === 'full' && urlParams.get('kh_entity')) return urlParams.get('kh_entity')!;
    return config?.focusEntityId || '';
  });

  const [searchQuery, setSearchQuery] = useState<string>(() => {
    if (mode === 'full' && urlParams.get('kh_q')) return urlParams.get('kh_q')!;
    return '';
  });
  const deferredSearch = useDeferredValue(searchQuery);

  const defaultInitialChapter: ChronicleChapterId = useMemo(() => {
    if (mode === 'compact') return 'all';
    const uch = urlParams.get('kh_chapter');
    if (uch && VALID_CHAPTER_IDS.has(uch)) return uch as ChronicleChapterId;
    if (config?.defaultChapter && VALID_CHAPTER_IDS.has(config.defaultChapter)) {
      return config.defaultChapter;
    }
    if (
      urlParams.get('kh_q') ||
      urlParams.get('kh_entity') ||
      urlParams.get('kh_game') ||
      urlParams.get('kh_era')
    ) {
      return 'all';
    }
    return config?.defaultView === 'parallel' ? 'ch_1204_1205' : 'ch_ancient_early';
  }, [mode, urlParams, config?.defaultChapter, config?.defaultView]);

  const [chapterId, setChapterId] = useState<ChronicleChapterId>(defaultInitialChapter);
  const [filtersOpen, setFiltersOpen] = useState<boolean>(() =>
    Boolean(
      mode === 'full' &&
        (urlParams.get('kh_era') ||
          urlParams.get('kh_region') ||
          urlParams.get('kh_game') ||
          urlParams.get('kh_entity'))
    )
  );
  const [modalEntityId, setModalEntityId] = useState<string | null>(null);
  const [lightboxImg, setLightboxImg] = useState<{ url: string; caption?: string } | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const chapterTabsRef = useRef<HTMLElement | null>(null);
  const lightboxCloseRef = useRef<HTMLButtonElement | null>(null);

  // Dynamically measure fixed/sticky host headers (The7 sticky navbar, floating mobile menu button, WP admin bar)
  // so .kh-desktop-scrubber and .kh-mobile-scrubber stick cleanly below them without overlap.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let rafId = 0;
    let transitionTimer: number | null = null;
    let lastTop = -1;

    const syncStickyTop = () => {
      const rootEl = rootRef.current;
      if (!rootEl) return;
      let maxBottom = 0;
      const candidates = document.querySelectorAll<HTMLElement>(
        '#wpadminbar, #phantom, .masthead.sticky-on, .dt-mobile-header.sticky-on, .dt-mobile-menu-icon.floating-btn, .floating-mobile-menu-icon, .elementor-sticky--active'
      );
      candidates.forEach((el) => {
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return;
        if (st.position !== 'fixed' && st.position !== 'sticky') return;
        const boxEl = el.querySelector<HTMLElement>('.header-bar') || el;
        const rect = boxEl.getBoundingClientRect();
        const isFloatingMobileMenu =
          el.classList.contains('dt-mobile-menu-icon') || el.classList.contains('floating-btn');
        if (!isFloatingMobileMenu && rect.width < window.innerWidth * 0.5) return;
        if (rect.height > 0 && rect.height < 160 && rect.top >= -10 && rect.top <= 60) {
          if (rect.bottom > maxBottom) maxBottom = rect.bottom;
        }
      });
      const pad = window.innerWidth <= 960 ? 6 : 12;
      const nextTop = Math.ceil(maxBottom) + pad;
      if (nextTop !== lastTop) {
        lastTop = nextTop;
        rootEl.style.setProperty('--kh-sticky-top', `${nextTop}px`);
        if (transitionTimer !== null) window.clearTimeout(transitionTimer);
        transitionTimer = window.setTimeout(() => {
          transitionTimer = null;
          syncStickyTop();
        }, 340);
      }
    };

    const scheduleSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncStickyTop();
      });
    };

    syncStickyTop();
    window.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('resize', scheduleSync, { passive: true });
    return () => {
      window.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (transitionTimer !== null) window.clearTimeout(transitionTimer);
    };
  }, [loading, mode]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const histUrl = config?.historyDataUrl || './data/history.latest.json';
      const relUrl = config?.relationDataUrl || './data/zemuria.latest.json';

      try {
        const histPromise = dataset
          ? Promise.resolve(dataset)
          : fetchJsonWithFallback(histUrl, config?.historyFallbackUrl);

        const relPromise = fetchJsonWithFallback(relUrl, config?.relationFallbackUrl).catch(() => null);

        const [histJson, relJson] = await Promise.all([histPromise, relPromise]);
        if (cancelled) return;

        if (!isValidHistoryDataset(histJson)) {
          throw new Error('编年史数据格式无效');
        }

        const validEras = new Set((histJson.eras ?? DEFAULT_HISTORY_ERAS).map((e) => e.id));
        const validRegs = new Set((histJson.regions ?? DEFAULT_HISTORY_REGIONS).map((r) => r.id));
        const validGames = new Set((histJson.games ?? []).map((g) => g.id));
        setEraId((prev) => (prev === 'all' || validEras.has(prev as never) ? prev : 'all'));
        setRegionId((prev) => (prev === 'all' || validRegs.has(prev as never) ? prev : 'all'));
        setGameId((prev) => (prev === 'all' || validGames.has(prev) ? prev : 'all'));

        setDataset(histJson);

        if (relJson && typeof relJson === 'object' && Array.isArray((relJson as GraphDataset).entities)) {
          const list: HistoryEntitySummary[] = (relJson as GraphDataset).entities.map((e) => ({
            id: e.id,
            canonicalName: e.canonicalName,
            nameEn: e.nameEn,
            entityType: e.entityType,
            defaultTitle: e.defaultTitle,
            defaultAvatarUrl: e.defaultAvatarUrl,
            wikiUrl: e.wikiUrl,
            wpPostId: e.wpPostId,
            nationId: e.nationId,
            aliases: e.aliases,
            arcs: e.arcs ?? [],
            bio: e.bio,
          }));
          setEntities(list);

          if (!entityId && config?.focusWpPostId) {
            const matched = list.find((e) => e.wpPostId === config.focusWpPostId);
            if (matched) {
              setEntityId(matched.id);
            }
          }
        }
        setRelationsLoaded(true);
        setLoading(false);
        onReady?.();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '加载编年史数据失败');
          setRelationsLoaded(true);
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.historyDataUrl, config?.relationDataUrl]);

  // Auto-scope across all chapters when searching or filtering by entity/game/era
  const crossChapterActive = Boolean(
    deferredSearch.trim() || entityId || gameId !== 'all' || eraId !== 'all'
  );
  const effectiveChapterId: ChronicleChapterId =
    mode === 'compact' || crossChapterActive ? 'all' : chapterId;

  // Horizontally center the active chapter tab inside .kh-chapter-tabs on chapter changes (without vertical page jump)
  useEffect(() => {
    const nav = chapterTabsRef.current;
    if (!nav) return;
    const activeTab = nav.querySelector<HTMLElement>('.kh-ch-tab.is-active');
    if (!activeTab) return;
    const targetLeft = Math.max(
      0,
      activeTab.offsetLeft - (nav.clientWidth - activeTab.offsetWidth) / 2
    );
    if (nav.scrollWidth > nav.clientWidth + 2) {
      nav.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }
  }, [effectiveChapterId]);

  // Sync URL query params via replaceState in full mode
  useEffect(() => {
    if (mode !== 'full' || !dataset || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const setOrDel = (key: string, val: string, def: string) => {
      if (val && val !== def) params.set(key, val);
      else params.delete(key);
    };
    setOrDel('kh_view', viewMode, config?.defaultView === 'parallel' ? 'parallel' : 'stream');
    setOrDel('kh_density', density, config?.defaultDensity === 'milestones' ? 'milestones' : 'all');
    setOrDel('kh_chapter', crossChapterActive ? '' : chapterId, 'ch_ancient_early');
    setOrDel('kh_era', eraId, 'all');
    setOrDel('kh_region', regionId, 'all');
    setOrDel('kh_game', gameId, 'all');
    setOrDel('kh_entity', entityId, '');
    setOrDel('kh_q', searchQuery.trim(), '');

    const nextQs = params.toString();
    const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }, [
    mode,
    dataset,
    viewMode,
    density,
    chapterId,
    crossChapterActive,
    eraId,
    regionId,
    gameId,
    entityId,
    searchQuery,
    config?.defaultView,
    config?.defaultDensity,
  ]);

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const eras = useMemo(() => (dataset?.eras?.length ? dataset.eras : DEFAULT_HISTORY_ERAS), [dataset]);
  const regions = useMemo(
    () => (dataset?.regions?.length ? dataset.regions : DEFAULT_HISTORY_REGIONS),
    [dataset]
  );
  const regionMap = useMemo(() => new Map(regions.map((r) => [r.id, r])), [regions]);
  const gameMap = useMemo(
    () => new Map((dataset?.games ?? []).map((g) => [g.id, g])),
    [dataset]
  );

  const result = useMemo(() => {
    if (!dataset) {
      return {
        filteredEvents: [],
        preChapterTotal: 0,
        chapterCounts: {
          ch_ancient_early: 0,
          ch_post_orbal: 0,
          ch_liberl: 0,
          ch_1204_1205: 0,
          ch_1206: 0,
          ch_1207: 0,
          ch_1208: 0,
          ch_1209: 0,
          all: 0,
        } as Record<ChronicleChapterId, number>,
        subSections: [],
        streamItems: [],
        scrubberAnchors: [],
        parallelBuckets: [],
        totalPublished: 0,
        milestoneCount: 0,
      };
    }
    return filterAndGroupChronicle(
      dataset,
      {
        density,
        chapterId: effectiveChapterId,
        eraId,
        regionId,
        gameId,
        category,
        entityId,
        searchQuery: deferredSearch,
      },
      entityMap
    );
  }, [
    dataset,
    density,
    effectiveChapterId,
    eraId,
    regionId,
    gameId,
    category,
    entityId,
    deferredSearch,
    entityMap,
  ]);

  const modalEntityEventCount = useMemo(() => {
    if (!modalEntityId || !dataset) return 0;
    return dataset.events.filter(
      (ev) => ev.status !== 'draft' && ev.entityIds.includes(modalEntityId)
    ).length;
  }, [modalEntityId, dataset]);

  useEffect(() => {
    if (!lightboxImg) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lightboxCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImg(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocus?.focus();
    };
  }, [lightboxImg]);

  const activeFilterCount =
    (eraId !== 'all' ? 1 : 0) +
    (regionId !== 'all' ? 1 : 0) +
    (gameId !== 'all' ? 1 : 0) +
    (category !== 'all' ? 1 : 0) +
    (entityId !== '' ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0 || searchQuery.trim() !== '';

  const resetFilters = useCallback(() => {
    setEraId('all');
    setRegionId('all');
    setGameId('all');
    setCategory('all');
    setEntityId('');
    setSearchQuery('');
  }, []);

  const selectChapter = useCallback((nextCh: ChronicleChapterId, scrollToTop = false) => {
    setChapterId(nextCh);
    // Clear single-game/era lock when explicitly picking a chapter tab so the chosen chapter is shown
    setEraId('all');
    setGameId('all');
    if (scrollToTop) {
      rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleSwitchViewMode = useCallback(
    (nextMode: HistoryViewMode) => {
      setViewMode(nextMode);
      // When switching into Parallel Swimlanes from ancient sparse era, jump straight to S.1204–1205 where nations run in parallel
      if (nextMode === 'parallel' && chapterId === 'ch_ancient_early' && !crossChapterActive) {
        setChapterId('ch_1204_1205');
      }
    },
    [chapterId, crossChapterActive]
  );

  const handleSelectEntity = useCallback((eid: string) => {
    setModalEntityId(eid);
  }, []);

  const handleSelectRegion = useCallback((rid: HistoryRegionId) => {
    setRegionId((prev) => (prev === rid ? 'all' : rid));
  }, []);

  const handleSelectGame = useCallback((gid: string) => {
    setGameId((prev) => (prev === gid ? 'all' : gid));
  }, []);

  const handleOpenImage = useCallback((url: string, caption?: string) => {
    if (isSafeHttpUrl(url)) {
      setLightboxImg({ url, caption });
    }
  }, []);

  if (loading) {
    if (hasSsrFallback) return null;
    return (
      <div className="kh-root kh-loading-box">
        <div className="kh-spinner" />
        <span>正在加载塞姆利亚大陆编年史…</span>
      </div>
    );
  }

  if (error || !dataset) {
    if (hasSsrFallback) return null;
    return (
      <div className="kh-root kh-error-box">
        <strong>编年史加载失败</strong>
        <p>{error ?? '未知错误'}</p>
      </div>
    );
  }

  const lightboxNode = lightboxImg && (
    <div
      className="kh-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={lightboxImg.caption || '图片预览'}
      onClick={() => setLightboxImg(null)}
    >
      <div className="kh-lightbox-inner" onClick={(e) => e.stopPropagation()}>
        <button
          ref={lightboxCloseRef}
          type="button"
          className="kh-lightbox-close"
          aria-label="关闭大图预览"
          onClick={() => setLightboxImg(null)}
        >
          <X size={20} />
        </button>
        <img src={lightboxImg.url} alt={lightboxImg.caption ?? ''} />
        {lightboxImg.caption && <p>{lightboxImg.caption}</p>}
      </div>
    </div>
  );

  if (mode === 'compact') {
    const requestedEntityFocus = Boolean(config?.focusEntityId || config?.focusWpPostId);
    const unresolvedFocus = requestedEntityFocus && relationsLoaded && !entityId;
    const limit = config?.limit && config.limit > 0 ? config.limit : 10;
    const shown = unresolvedFocus ? [] : result.filteredEvents.slice(0, limit);
    const activeEntity = entityId ? entityMap.get(entityId) : undefined;
    const fullBase = isSafeNavUrl(config?.fullHistoryPageUrl) ? config!.fullHistoryPageUrl! : '/history/';
    const fullHref = entityId
      ? `${fullBase}${fullBase.includes('?') ? '&' : '?'}kh_entity=${encodeURIComponent(entityId)}`
      : fullBase;

    return (
      <section className="kh-root kh-compact-root" ref={rootRef}>
        <div className="kh-compact-header">
          <div>
            <h3 className="kh-compact-title">
              📜 {activeEntity ? `「${activeEntity.canonicalName}」相关大陆编年史` : '塞姆利亚大陆编年史'}
            </h3>
            <span className="kh-compact-sub">
              {unresolvedFocus
                ? '当前词条暂未在编年史中关联事件'
                : `共 ${result.filteredEvents.length} 条相关历史记录`}
            </span>
          </div>
          <a href={fullHref} className="kh-compact-more-link">
            <span>查看完整编年史</span>
            <ChevronRight size={14} />
          </a>
        </div>

        {shown.length === 0 ? (
          <div className="kh-empty-state is-compact">暂无相关编年史记录。</div>
        ) : (
          <div className="kh-compact-list">
            {shown.map((ev) => (
              <HistoryEventCard
                key={ev.id}
                event={ev}
                regionMap={regionMap}
                gameMap={gameMap}
                entityMap={entityMap}
                compact
                onSelectEntity={handleSelectEntity}
                onOpenImage={handleOpenImage}
              />
            ))}
          </div>
        )}

        <HistoryEntityModal
          entity={modalEntityId ? entityMap.get(modalEntityId) ?? null : null}
          eventCount={modalEntityEventCount}
          relationsPageUrl={config?.relationsPageUrl}
          onClose={() => setModalEntityId(null)}
          onFilterByEntity={(eid) => {
            window.location.href = `${fullBase}${fullBase.includes('?') ? '&' : '?'}kh_entity=${encodeURIComponent(eid)}`;
          }}
        />
        {lightboxNode}
      </section>
    );
  }

  const activeEntityObj = entityId ? entityMap.get(entityId) : undefined;
  const safeAdminUrl = isSafeNavUrl(config?.adminStudioUrl) ? config!.adminStudioUrl! : null;

  const activeChapterIdx = CHRONICLE_CHAPTERS.findIndex((c) => c.id === effectiveChapterId);
  const prevChapter = activeChapterIdx > 0 ? CHRONICLE_CHAPTERS[activeChapterIdx - 1] : null;
  const nextChapter =
    activeChapterIdx >= 0 && activeChapterIdx < CHRONICLE_CHAPTERS.length - 1
      ? CHRONICLE_CHAPTERS[activeChapterIdx + 1]
      : null;

  return (
    <div className="kh-root kh-full-root" ref={rootRef}>
      {/* Slim 2-Row Compact Header */}
      <header className="kh-header">
        <div className="kh-header-row1">
          <div className="kh-brand-compact">
            <h2 className="kh-title">塞姆利亚大陆编年史</h2>
            <span className="kh-stat-pill">
              共 <strong>{result.totalPublished}</strong> 条 · 当前显示{' '}
              <strong className="kh-accent-num">{result.filteredEvents.length}</strong> 条
            </span>
          </div>

          <div className="kh-header-actions">
            <div className="kh-segmented" role="group" aria-label="阅读密度切换">
              <button
                type="button"
                aria-pressed={density === 'milestones'}
                className={`kh-seg-btn ${density === 'milestones' ? 'is-active is-gold' : ''}`}
                onClick={() => setDensity('milestones')}
              >
                <Sparkles size={13} />
                <span>核心大事记</span>
                <em className="kh-seg-count">{result.milestoneCount}</em>
              </button>
              <button
                type="button"
                aria-pressed={density === 'all'}
                className={`kh-seg-btn ${density === 'all' ? 'is-active' : ''}`}
                onClick={() => setDensity('all')}
              >
                <Layers size={13} />
                <span>全量事件</span>
                <em className="kh-seg-count">{result.totalPublished}</em>
              </button>
            </div>

            <div className="kh-segmented" role="group" aria-label="视图模式切换">
              <button
                type="button"
                aria-pressed={viewMode === 'stream'}
                className={`kh-seg-btn ${viewMode === 'stream' ? 'is-active' : ''}`}
                onClick={() => handleSwitchViewMode('stream')}
              >
                <List size={13} />
                <span>编年通史</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'parallel'}
                className={`kh-seg-btn ${viewMode === 'parallel' ? 'is-active' : ''}`}
                onClick={() => handleSwitchViewMode('parallel')}
              >
                <Columns3 size={13} />
                <span>列国并行</span>
              </button>
            </div>

            {safeAdminUrl && (
              <a href={safeAdminUrl} className="kh-studio-link" title="打开编年史管理工坊">
                <Settings size={13} />
                <span>工坊</span>
              </a>
            )}
          </div>
        </div>

        {/* Row 2: Search + Collapsible Advanced Filter Toggle */}
        <div className="kh-toolbar">
          <div className="kh-search-box">
            <Search size={14} className="kh-search-icon" />
            <input
              type="search"
              className="kh-search-input"
              aria-label="搜索历史事件、年份、角色或组织"
              placeholder="全卷搜索历史事件、年份、角色或组织（如：哈梅尔、1150、爱普斯坦）…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="kh-clear-btn"
                aria-label="清空搜索"
                onClick={() => setSearchQuery('')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="kh-toolbar-right">
            <button
              type="button"
              className={`kh-filter-toggle-btn ${filtersOpen || activeFilterCount > 0 ? 'is-open' : ''}`}
              onClick={() => setFiltersOpen((o) => !o)}
              aria-expanded={filtersOpen}
            >
              <SlidersHorizontal size={13} />
              <span>
                筛选{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </span>
            </button>

            {hasActiveFilters && (
              <button type="button" className="kh-reset-btn" onClick={resetFilters}>
                <RotateCcw size={13} />
                <span>重置</span>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Advanced Filters Drawer (Closed by Default) */}
        {filtersOpen && (
          <div className="kh-chips-area">
            <div className="kh-chip-row">
              <span className="kh-chip-row-label">列国</span>
              <button
                type="button"
                aria-pressed={regionId === 'all'}
                className={`kh-pill ${regionId === 'all' ? 'is-active' : ''}`}
                onClick={() => setRegionId('all')}
              >
                全大陆
              </button>
              {regions.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={regionId === r.id}
                  className={`kh-pill ${regionId === r.id ? 'is-active' : ''}`}
                  style={regionId === r.id ? { borderColor: r.accent, color: r.accent } : undefined}
                  onClick={() => handleSelectRegion(r.id)}
                >
                  <span className="kh-pill-dot" style={{ background: r.accent }} />
                  {r.shortName}
                </button>
              ))}
            </div>

            <div className="kh-chip-row">
              <span className="kh-chip-row-label">条件</span>
              <select
                className="kh-select"
                aria-label="按时代筛选"
                value={eraId}
                onChange={(e) => setEraId(e.target.value)}
              >
                <option value="all">全部时代</option>
                {eras.map((er) => (
                  <option key={er.id} value={er.id}>
                    {er.shortName} ({er.rangeLabel})
                  </option>
                ))}
              </select>

              <select
                className="kh-select"
                aria-label="按关联作品筛选"
                value={gameId}
                onChange={(e) => setGameId(e.target.value)}
              >
                <option value="all">全部作品</option>
                {dataset.games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title} ({g.yearLabel})
                  </option>
                ))}
              </select>

              <select
                className="kh-select"
                aria-label="按事件类别筛选"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="all">全部类别</option>
                {(Object.keys(HISTORY_CATEGORY_META) as HistoryCategory[]).map((ck) => (
                  <option key={ck} value={ck}>
                    {HISTORY_CATEGORY_META[ck].label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Active Entity Banner (shown even when filter drawer is closed) */}
        {entityId && (
          <div className="kh-active-entity-banner">
            <span>
              当前聚焦实体：
              <strong>{activeEntityObj?.canonicalName ?? entityId}</strong>（跨卷匹配{' '}
              {result.filteredEvents.length} 条记录）
            </span>
            <button
              type="button"
              className="kh-active-entity-clear"
              onClick={() => setEntityId('')}
            >
              <X size={13} /> 取消实体筛选
            </button>
          </div>
        )}

        {/* 8-Chapter Period Tabs Bar */}
        <nav
          ref={chapterTabsRef}
          className="kh-chapter-tabs"
          role="tablist"
          aria-label="编年史分卷切换"
        >
          {CHRONICLE_CHAPTERS.map((ch) => {
            const count = result.chapterCounts[ch.id] ?? 0;
            const isActive = effectiveChapterId === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`kh-ch-tab ${isActive ? 'is-active' : ''} ${count === 0 ? 'is-empty' : ''}`}
                style={isActive ? { borderColor: ch.accent } : undefined}
                onClick={() => selectChapter(ch.id)}
              >
                <span className="kh-ch-tab-top">
                  <strong>{ch.label}</strong>
                  <em>{count}</em>
                </span>
                <span className="kh-ch-tab-range">{ch.rangeLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            role="tab"
            aria-selected={effectiveChapterId === 'all'}
            className={`kh-ch-tab is-all-tab ${effectiveChapterId === 'all' ? 'is-active' : ''}`}
            onClick={() => selectChapter('all')}
          >
            <span className="kh-ch-tab-top">
              <strong>全卷连读</strong>
              <em>{result.preChapterTotal}</em>
            </span>
            <span className="kh-ch-tab-range">全时期总览</span>
          </button>
        </nav>
      </header>

      {/* Mobile Sticky Horizontal Sub-Section Scrubber */}
      {viewMode === 'stream' && (
        <ChronicleScrubber
          anchors={result.scrubberAnchors}
          containerRef={rootRef}
          variant="mobile"
        />
      )}

      {/* Main Workspace */}
      <div className={`kh-workspace ${viewMode === 'parallel' ? 'is-parallel' : 'is-stream'}`}>
        {viewMode === 'stream' && (
          <ChronicleScrubber
            anchors={result.scrubberAnchors}
            containerRef={rootRef}
            variant="desktop"
          />
        )}

        <main className="kh-main-pane">
          {viewMode === 'stream' ? (
            <HistoryStreamView
              subSections={result.subSections}
              regionMap={regionMap}
              gameMap={gameMap}
              entityMap={entityMap}
              searchQuery={deferredSearch}
              onSelectEntity={handleSelectEntity}
              onSelectRegion={handleSelectRegion}
              onSelectGame={handleSelectGame}
              onOpenImage={handleOpenImage}
            />
          ) : (
            <HistoryParallelView
              buckets={result.parallelBuckets}
              regions={regions}
              regionMap={regionMap}
              gameMap={gameMap}
              entityMap={entityMap}
              searchQuery={deferredSearch}
              onSelectEntity={handleSelectEntity}
              onSelectRegion={handleSelectRegion}
              onSelectGame={handleSelectGame}
              onOpenImage={handleOpenImage}
            />
          )}

          {/* Bottom Chapter Pagination Bar */}
          {activeChapterIdx >= 0 && (
            <nav className="kh-chapter-pager" aria-label="分卷翻页">
              <button
                type="button"
                className="kh-pager-btn"
                disabled={!prevChapter}
                onClick={() => prevChapter && selectChapter(prevChapter.id, true)}
              >
                <ChevronLeft size={15} />
                <span>
                  {prevChapter ? `上一卷：${prevChapter.label}` : '已是首卷'}
                </span>
              </button>

              <span className="kh-pager-pos">
                第 {activeChapterIdx + 1} / {CHRONICLE_CHAPTERS.length} 卷 ·{' '}
                {CHRONICLE_CHAPTERS[activeChapterIdx].label}
              </span>

              <button
                type="button"
                className="kh-pager-btn"
                disabled={!nextChapter}
                onClick={() => nextChapter && selectChapter(nextChapter.id, true)}
              >
                <span>
                  {nextChapter ? `下一卷：${nextChapter.label}` : '已是末卷'}
                </span>
                <ChevronRight size={15} />
              </button>
            </nav>
          )}
        </main>
      </div>

      {/* Entity Quick Drawer Modal */}
      <HistoryEntityModal
        entity={modalEntityId ? entityMap.get(modalEntityId) ?? null : null}
        eventCount={modalEntityEventCount}
        relationsPageUrl={config?.relationsPageUrl}
        onClose={() => setModalEntityId(null)}
        onFilterByEntity={(eid) => {
          setEntityId(eid);
          setEraId('all');
          setRegionId('all');
          setGameId('all');
          setCategory('all');
          setDensity('all');
        }}
      />

      {lightboxNode}
    </div>
  );
};
