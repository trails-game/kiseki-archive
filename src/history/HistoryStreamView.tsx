import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Star } from 'lucide-react';
import { ChronicleSubSection } from '../engine/chronicleEngine';
import {
  formatSeptianDate,
  HistoryEntitySummary,
  HistoryGameMilestone,
  HistoryRegionDefinition,
  HistoryRegionId,
} from '../types/history';
import { isSafeHttpUrl } from '../types/graph';
import { HistoryEventCard } from './HistoryEventCard';

interface HistoryStreamViewProps {
  subSections: ChronicleSubSection[];
  regionMap: Map<HistoryRegionId, HistoryRegionDefinition>;
  gameMap: Map<string, HistoryGameMilestone>;
  entityMap: Map<string, HistoryEntitySummary>;
  searchQuery: string;
  onSelectEntity: (entityId: string) => void;
  onSelectRegion: (regionId: HistoryRegionId) => void;
  onSelectGame: (gameId: string) => void;
  onOpenImage: (url: string, caption?: string) => void;
}

const GameMiniLogo: React.FC<{ game: HistoryGameMilestone }> = ({ game }) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (!game.logoUrl || failed || !isSafeHttpUrl(game.logoUrl)) return null;
  return (
    <img
      src={game.logoUrl}
      alt={game.title}
      className="kh-sec-game-logo"
      style={
        loaded
          ? undefined
          : { opacity: 0, width: 1, minWidth: 0, padding: 0, background: 'transparent' }
      }
      loading="lazy"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
    />
  );
};

export const HistoryStreamView: React.FC<HistoryStreamViewProps> = React.memo(
  ({
    subSections,
    regionMap,
    gameMap,
    entityMap,
    searchQuery,
    onSelectEntity,
    onSelectRegion,
    onSelectGame,
    onOpenImage,
  }) => {
    const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

    // Reset collapsed state when switching chapters or searching
    useEffect(() => {
      if (searchQuery.trim()) {
        setCollapsedIds(new Set());
      }
    }, [searchQuery]);

    const sectionKey = subSections.map((s) => s.id).join(',');
    useEffect(() => {
      setCollapsedIds(new Set());
    }, [sectionKey]);

    if (subSections.length === 0) {
      return (
        <div className="kh-empty-state">
          <p>当前筛选条件下没有匹配的历史事件。</p>
        </div>
      );
    }

    const allCollapsed =
      subSections.length > 0 && subSections.every((s) => collapsedIds.has(s.id));

    const toggleSection = (id: string) => {
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    };

    const toggleAll = () => {
      if (allCollapsed) {
        setCollapsedIds(new Set());
      } else {
        setCollapsedIds(new Set(subSections.map((s) => s.id)));
      }
    };

    return (
      <div className="kh-sections-wrap">
        {subSections.length > 1 && (
          <div className="kh-sections-bar">
            <span className="kh-sections-bar-info">
              共 {subSections.length} 个阶段小节（点击小节标题可折叠或展开）
            </span>
            <button type="button" className="kh-collapse-all-btn" onClick={toggleAll}>
              {allCollapsed ? (
                <>
                  <ChevronsUpDown size={13} />
                  <span>展开全部小节</span>
                </>
              ) : (
                <>
                  <ChevronsDownUp size={13} />
                  <span>折叠全部小节</span>
                </>
              )}
            </button>
          </div>
        )}

        {subSections.map((sec) => {
          const isCollapsed = collapsedIds.has(sec.id);
          return (
            <section
              key={sec.id}
              id={sec.id}
              data-kh-anchor={sec.id}
              className={`kh-subsection ${isCollapsed ? 'is-collapsed' : ''}`}
            >
              <div
                className="kh-subsection-head"
                style={{ borderLeftColor: sec.accent }}
              >
                <button
                  type="button"
                  className="kh-subsection-toggle"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleSection(sec.id)}
                >
                  {isCollapsed ? (
                    <ChevronRight size={16} className="kh-sub-chev" />
                  ) : (
                    <ChevronDown size={16} className="kh-sub-chev" />
                  )}
                  <span className="kh-subsection-title">{sec.title}</span>
                  <span className="kh-subsection-badges">
                    <span className="kh-sub-count">{sec.events.length} 条</span>
                    {sec.milestoneCount > 0 && (
                      <span className="kh-sub-mile">
                        <Star size={10} /> {sec.milestoneCount}
                      </span>
                    )}
                  </span>
                </button>

                {sec.game && (
                  <div className="kh-subsection-game-right">
                    <GameMiniLogo game={sec.game} />
                    <button
                      type="button"
                      className="kh-game-filter-btn"
                      onClick={() => onSelectGame(sec.game!.id)}
                    >
                      仅看本作
                    </button>
                  </div>
                )}
              </div>

              {!isCollapsed && (
                <div className="kh-ledger-list">
                  {sec.events.map((ev, idx) => {
                    const prev = idx > 0 ? sec.events[idx - 1] : null;
                    const sameDate =
                      prev !== null && formatSeptianDate(prev.date) === formatSeptianDate(ev.date);
                    return (
                      <HistoryEventCard
                        key={ev.id}
                        event={ev}
                        regionMap={regionMap}
                        gameMap={gameMap}
                        entityMap={entityMap}
                        searchQuery={searchQuery}
                        sameDateAsPrev={sameDate}
                        onSelectEntity={onSelectEntity}
                        onSelectRegion={onSelectRegion}
                        onSelectGame={onSelectGame}
                        onOpenImage={onOpenImage}
                      />
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    );
  }
);
HistoryStreamView.displayName = 'HistoryStreamView';
