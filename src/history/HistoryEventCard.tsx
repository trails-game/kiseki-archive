import React, { useState } from 'react';
import { GitBranch, Star, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import {
  formatSeptianDate,
  getHistoryCategoryMeta,
  HistoryEntitySummary,
  HistoryEventRecord,
  HistoryGameMilestone,
  HistoryRegionDefinition,
  HistoryRegionId,
} from '../types/history';
import { isSafeHttpUrl } from '../types/graph';

interface HistoryEventCardProps {
  event: HistoryEventRecord;
  regionMap: Map<HistoryRegionId, HistoryRegionDefinition>;
  gameMap: Map<string, HistoryGameMilestone>;
  entityMap: Map<string, HistoryEntitySummary>;
  searchQuery?: string;
  compact?: boolean;
  sameDateAsPrev?: boolean;
  forceExpanded?: boolean;
  hidePrimaryRegion?: HistoryRegionId;
  onSelectEntity?: (entityId: string) => void;
  onSelectRegion?: (regionId: HistoryRegionId) => void;
  onSelectGame?: (gameId: string) => void;
  onOpenImage?: (url: string, caption?: string) => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(text: string, query?: string): React.ReactNode {
  const q = query?.trim();
  if (!q) return text;
  const re = new RegExp(`(${escapeRegExp(q)})`, 'gi');
  const parts = text.split(re);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="kh-mark">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

/**
 * Safe inline Markdown renderer (**bold**, *italic*, `code`, [label](https://...))
 * with search highlighting and zero dangerouslySetInnerHTML.
 */
function renderInlineMarkdown(line: string, query?: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(
        <React.Fragment key={k++}>
          {renderHighlightedText(line.slice(lastIndex, match.index), query)}
        </React.Fragment>
      );
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(<strong key={k++}>{renderHighlightedText(raw.slice(2, -2), query)}</strong>);
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(<em key={k++}>{renderHighlightedText(raw.slice(1, -1), query)}</em>);
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code key={k++} className="kh-inline-code">
          {renderHighlightedText(raw.slice(1, -1), query)}
        </code>
      );
    } else if (raw.startsWith('[')) {
      const sep = raw.indexOf('](');
      const label = raw.slice(1, sep);
      const url = raw.slice(sep + 2, -1);
      if (isSafeHttpUrl(url)) {
        tokens.push(
          <a
            key={k++}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="kh-inline-link"
          >
            {renderHighlightedText(label, query)}
          </a>
        );
      } else {
        tokens.push(<React.Fragment key={k++}>{renderHighlightedText(label, query)}</React.Fragment>);
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push(
      <React.Fragment key={k++}>{renderHighlightedText(line.slice(lastIndex), query)}</React.Fragment>
    );
  }
  return tokens;
}

function renderSafeBody(bodyMd: string, query?: string): React.ReactNode {
  const lines = bodyMd.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listBuf: string[] = [];

  const flushList = (keyBase: number) => {
    if (listBuf.length === 0) return;
    blocks.push(
      <ul key={`ul-${keyBase}`} className="kh-body-list">
        {listBuf.map((item, i) => (
          <li key={i}>{renderInlineMarkdown(item, query)}</li>
        ))}
      </ul>
    );
    listBuf = [];
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList(idx);
      return;
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
      listBuf.push(trimmed.slice(2).trim());
    } else {
      flushList(idx);
      blocks.push(
        <p key={`p-${idx}`} className="kh-body-p">
          {renderInlineMarkdown(trimmed, query)}
        </p>
      );
    }
  });
  flushList(lines.length);
  return blocks;
}

const EntityChip: React.FC<{
  entity: HistoryEntitySummary;
  onClick?: (id: string) => void;
}> = ({ entity, onClick }) => {
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <button
      type="button"
      className={`kh-entity-chip kh-entity-type-${entity.entityType}`}
      onClick={() => onClick?.(entity.id)}
      title={`查看「${entity.canonicalName}」详情与相关历史`}
    >
      {entity.defaultAvatarUrl && !imgFailed && isSafeHttpUrl(entity.defaultAvatarUrl) ? (
        <img
          src={entity.defaultAvatarUrl}
          alt=""
          className="kh-entity-avatar"
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="kh-entity-dot" aria-hidden="true">
          {entity.canonicalName.slice(0, 1)}
        </span>
      )}
      <span className="kh-entity-name">{entity.canonicalName}</span>
    </button>
  );
};

export const HistoryEventCard: React.FC<HistoryEventCardProps> = React.memo(
  ({
    event,
    regionMap,
    gameMap,
    entityMap,
    searchQuery,
    compact = false,
    sameDateAsPrev = false,
    forceExpanded = false,
    hidePrimaryRegion,
    onSelectEntity,
    onSelectRegion,
    onSelectGame,
    onOpenImage,
  }) => {
    const [bodyExpanded, setBodyExpanded] = useState(false);
    const [showAllEntities, setShowAllEntities] = useState(false);

    const dateLabel = formatSeptianDate(event.date);
    const catMeta = getHistoryCategoryMeta(event.category);
    const game = event.gameId ? gameMap.get(event.gameId) : undefined;
    const isMilestone = event.importance === 'milestone';
    const isMajor = event.importance === 'major';

    const visibleRegions = hidePrimaryRegion
      ? event.regionIds.filter((rid) => rid !== hidePrimaryRegion)
      : event.regionIds;

    const resolvedEntities = (event.entityIds ?? [])
      .map((eid) => entityMap.get(eid))
      .filter((e): e is HistoryEntitySummary => Boolean(e));

    const hasSearch = Boolean(searchQuery?.trim());
    const isLongDetail =
      !forceExpanded &&
      !hasSearch &&
      event.importance === 'detail' &&
      (event.bodyMd.length > 135 || event.bodyMd.includes('\n'));
    const isClamped = isLongDetail && !bodyExpanded;

    const defaultEntityCap = isMilestone ? 5 : compact ? 3 : 3;
    const displayedEntities = showAllEntities
      ? resolvedEntities
      : resolvedEntities.slice(0, defaultEntityCap);
    const hiddenEntityCount = Math.max(0, resolvedEntities.length - displayedEntities.length);

    // Compact mode (used inside Parallel Swimlanes & Compact Wiki Embeds)
    if (compact) {
      return (
        <article
          className={`kh-card is-compact ${isMilestone ? 'is-milestone' : isMajor ? 'is-major' : 'is-detail'}`}
          data-event-id={event.id}
        >
          <div className="kh-card-meta">
            <time className={`kh-date-pill ${isMilestone ? 'is-milestone' : ''}`}>
              {isMilestone && <Star size={11} className="kh-date-star" />}
              {renderHighlightedText(dateLabel, searchQuery)}
            </time>
            {event.date.branchLabel && (
              <span className="kh-branch-pill" title="剧情分支 / 创世因果回溯">
                <GitBranch size={10} />
                {renderHighlightedText(event.date.branchLabel, searchQuery)}
              </span>
            )}
            <span className="kh-cat-pill" style={{ color: catMeta.color, background: catMeta.bg }}>
              {catMeta.label}
            </span>
            {visibleRegions.map((rid) => {
              const r = regionMap.get(rid);
              if (!r) return null;
              const label = hidePrimaryRegion ? `↔ ${r.shortName}` : r.shortName;
              return onSelectRegion ? (
                <button
                  key={rid}
                  type="button"
                  className="kh-region-pill"
                  style={{ borderColor: `${r.accent}55`, color: r.accent }}
                  onClick={() => onSelectRegion(rid)}
                >
                  {label}
                </button>
              ) : (
                <span
                  key={rid}
                  className="kh-region-pill is-static"
                  style={{ borderColor: `${r.accent}55`, color: r.accent }}
                >
                  {label}
                </span>
              );
            })}
          </div>

          {event.title && (
            <h3 className="kh-card-title is-compact">
              {isMilestone && <Sparkles size={13} className="kh-title-sparkle" />}
              {renderHighlightedText(event.title, searchQuery)}
            </h3>
          )}

          <div className={`kh-card-body ${isClamped ? 'is-clamped' : ''}`}>
            {renderSafeBody(event.bodyMd, searchQuery)}
          </div>
          {isLongDetail && (
            <button
              type="button"
              className="kh-clamp-btn"
              onClick={() => setBodyExpanded((v) => !v)}
            >
              {bodyExpanded ? (
                <>
                  收起 <ChevronUp size={12} />
                </>
              ) : (
                <>
                  展开全文 <ChevronDown size={12} />
                </>
              )}
            </button>
          )}

          {resolvedEntities.length > 0 && (
            <div className="kh-inline-entities">
              {displayedEntities.map((ent) => (
                <EntityChip key={ent.id} entity={ent} onClick={onSelectEntity} />
              ))}
              {hiddenEntityCount > 0 && (
                <button
                  type="button"
                  className="kh-entity-more-btn"
                  onClick={() => setShowAllEntities(true)}
                >
                  +{hiddenEntityCount}
                </button>
              )}
            </div>
          )}
        </article>
      );
    }

    // High-density 2-Column Horizontal Ledger Row (Default Stream View)
    const showDeduplicatedDate = sameDateAsPrev && !isMilestone && !event.date.branchLabel;

    return (
      <article
        className={`kh-ledger-row ${isMilestone ? 'is-milestone' : isMajor ? 'is-major' : 'is-detail'} ${showDeduplicatedDate ? 'is-same-date' : ''}`}
        data-event-id={event.id}
      >
        <div className="kh-ledger-date-col">
          {showDeduplicatedDate ? (
            <span className="kh-same-date-mark" title={dateLabel}>
              ↳
            </span>
          ) : (
            <time className={`kh-date-pill ${isMilestone ? 'is-milestone' : ''}`}>
              {isMilestone && <Star size={11} className="kh-date-star" />}
              {renderHighlightedText(dateLabel, searchQuery)}
            </time>
          )}
          {event.date.branchLabel && (
            <span className="kh-branch-pill kh-ledger-branch" title="剧情分支 / 创世因果回溯">
              <GitBranch size={10} />
              {renderHighlightedText(event.date.branchLabel, searchQuery)}
            </span>
          )}
        </div>

        <div className="kh-ledger-main">
          {event.title && (
            <h3 className="kh-ledger-title">
              {isMilestone && <Sparkles size={14} className="kh-title-sparkle" />}
              {renderHighlightedText(event.title, searchQuery)}
            </h3>
          )}

          <div className={`kh-card-body ${isClamped ? 'is-clamped' : ''}`}>
            {renderSafeBody(event.bodyMd, searchQuery)}
          </div>

          {isLongDetail && (
            <button
              type="button"
              className="kh-clamp-btn"
              onClick={() => setBodyExpanded((v) => !v)}
            >
              {bodyExpanded ? (
                <>
                  收起全文 <ChevronUp size={12} />
                </>
              ) : (
                <>
                  展开全文 <ChevronDown size={12} />
                </>
              )}
            </button>
          )}

          {event.images && event.images.length > 0 && (
            <div className="kh-card-images">
              {event.images.map((img, i) =>
                isSafeHttpUrl(img.url) ? (
                  <figure key={i} className="kh-card-figure">
                    <button
                      type="button"
                      className="kh-img-btn"
                      onClick={() => onOpenImage?.(img.url, img.caption)}
                    >
                      <img src={img.url} alt={img.caption ?? ''} loading="lazy" />
                    </button>
                    {img.caption && <figcaption>{img.caption}</figcaption>}
                  </figure>
                ) : null
              )}
            </div>
          )}

          {/* Compact single-line trailing tags + inline entity chips */}
          <div className="kh-ledger-foot">
            <span className="kh-cat-pill" style={{ color: catMeta.color, background: catMeta.bg }}>
              {catMeta.label}
            </span>

            {visibleRegions.map((rid) => {
              const r = regionMap.get(rid);
              if (!r) return null;
              return onSelectRegion ? (
                <button
                  key={rid}
                  type="button"
                  className="kh-region-pill"
                  style={{ borderColor: `${r.accent}55`, color: r.accent }}
                  onClick={() => onSelectRegion(rid)}
                  title={`筛选「${r.name}」相关事件`}
                >
                  {r.shortName}
                </button>
              ) : (
                <span
                  key={rid}
                  className="kh-region-pill is-static"
                  style={{ borderColor: `${r.accent}55`, color: r.accent }}
                >
                  {r.shortName}
                </span>
              );
            })}

            {game &&
              (onSelectGame ? (
                <button
                  type="button"
                  className="kh-game-pill"
                  style={{ borderColor: `${game.accent}55`, color: game.accent }}
                  onClick={() => onSelectGame(game.id)}
                  title={`筛选《${game.title}》全部事件`}
                >
                  {game.title}
                </button>
              ) : (
                <span
                  className="kh-game-pill is-static"
                  style={{ borderColor: `${game.accent}55`, color: game.accent }}
                >
                  {game.title}
                </span>
              ))}

            {event.status === 'draft' && <span className="kh-draft-pill">草稿</span>}

            {displayedEntities.map((ent) => (
              <EntityChip key={ent.id} entity={ent} onClick={onSelectEntity} />
            ))}
            {hiddenEntityCount > 0 && (
              <button
                type="button"
                className="kh-entity-more-btn"
                onClick={() => setShowAllEntities(true)}
                title="展开全部关联人物与势力"
              >
                +{hiddenEntityCount} 关联
              </button>
            )}
          </div>
        </div>
      </article>
    );
  }
);
HistoryEventCard.displayName = 'HistoryEventCard';
