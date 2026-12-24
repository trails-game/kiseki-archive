import React from 'react';
import { ParallelTimeBucket } from '../engine/chronicleEngine';
import {
  HistoryEntitySummary,
  HistoryGameMilestone,
  HistoryRegionDefinition,
  HistoryRegionId,
} from '../types/history';
import { HistoryEventCard } from './HistoryEventCard';

interface HistoryParallelViewProps {
  buckets: ParallelTimeBucket[];
  regions: HistoryRegionDefinition[];
  regionMap: Map<HistoryRegionId, HistoryRegionDefinition>;
  gameMap: Map<string, HistoryGameMilestone>;
  entityMap: Map<string, HistoryEntitySummary>;
  searchQuery: string;
  onSelectEntity: (entityId: string) => void;
  onSelectRegion: (regionId: HistoryRegionId) => void;
  onSelectGame: (gameId: string) => void;
  onOpenImage: (url: string, caption?: string) => void;
}

export const HistoryParallelView: React.FC<HistoryParallelViewProps> = React.memo(({
  buckets,
  regions,
  regionMap,
  gameMap,
  entityMap,
  searchQuery,
  onSelectEntity,
  onSelectRegion,
  onSelectGame,
  onOpenImage,
}) => {
  if (buckets.length === 0) {
    return (
      <div className="kh-empty-state">
        <p>当前筛选条件下没有可并行对照的历史事件。</p>
      </div>
    );
  }

  return (
    <div className="kh-parallel-wrap">
      <div className="kh-parallel-hint">
        列国并行对照按七耀历年/月横向对齐；移动端可左右滑动查看各国同步历史。
      </div>
      <div className="kh-parallel-scroller">
        <div className="kh-parallel-table">
          <div className="kh-parallel-head">
            <div className="kh-parallel-time-col kh-parallel-head-cell">时间轴</div>
            {regions.map((reg) => (
              <div
                key={reg.id}
                className="kh-parallel-region-col kh-parallel-head-cell"
                style={{ borderBottomColor: reg.accent }}
              >
                <span className="kh-parallel-dot" style={{ background: reg.accent }} />
                <span>{reg.shortName}</span>
              </div>
            ))}
          </div>

          {buckets.map((bucket) => (
            <div key={bucket.id} className="kh-parallel-bucket" id={bucket.id}>
              {bucket.continentalMilestones.length > 0 && (
                <div className="kh-parallel-span-row">
                  <div className="kh-parallel-time-col kh-parallel-time-cell">
                    <span className="kh-parallel-time-label">{bucket.label}</span>
                    <span className="kh-parallel-span-tag">跨国大事件</span>
                  </div>
                  <div className="kh-parallel-span-content">
                    {bucket.continentalMilestones.map((ev) => (
                      <HistoryEventCard
                        key={ev.id}
                        event={ev}
                        regionMap={regionMap}
                        gameMap={gameMap}
                        entityMap={entityMap}
                        searchQuery={searchQuery}
                        compact
                        onSelectEntity={onSelectEntity}
                        onSelectRegion={onSelectRegion}
                        onSelectGame={onSelectGame}
                        onOpenImage={onOpenImage}
                      />
                    ))}
                  </div>
                </div>
              )}

              {regions.some((r) => (bucket.columns[r.id]?.length ?? 0) > 0) && (
                <div className="kh-parallel-row">
                  <div className="kh-parallel-time-col kh-parallel-time-cell">
                    <span className="kh-parallel-time-label">{bucket.label}</span>
                  </div>
                  {regions.map((reg) => {
                    const colEvents = bucket.columns[reg.id] ?? [];
                    return (
                      <div key={reg.id} className="kh-parallel-region-col kh-parallel-cell">
                        {colEvents.length === 0 ? (
                          <div className="kh-parallel-empty-cell" aria-hidden="true" />
                        ) : (
                          colEvents.map((ev) => (
                            <HistoryEventCard
                              key={ev.id}
                              event={ev}
                              regionMap={regionMap}
                              gameMap={gameMap}
                              entityMap={entityMap}
                              searchQuery={searchQuery}
                              compact
                              hidePrimaryRegion={reg.id}
                              onSelectEntity={onSelectEntity}
                              onSelectRegion={onSelectRegion}
                              onSelectGame={onSelectGame}
                              onOpenImage={onOpenImage}
                            />
                          ))
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});
HistoryParallelView.displayName = 'HistoryParallelView';
