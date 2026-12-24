import React, { useEffect, useRef, useState } from 'react';
import { X, Filter, ExternalLink, Network } from 'lucide-react';
import { HistoryEntitySummary } from '../types/history';
import { getEntityTypeMeta, isSafeHttpUrl, isSafeNavUrl } from '../types/graph';

interface HistoryEntityModalProps {
  entity: HistoryEntitySummary | null;
  eventCount: number;
  relationsPageUrl?: string;
  onClose: () => void;
  onFilterByEntity: (entityId: string) => void;
}

export const HistoryEntityModal: React.FC<HistoryEntityModalProps> = ({
  entity,
  eventCount,
  relationsPageUrl,
  onClose,
  onFilterByEntity,
}) => {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [entity?.id, entity?.defaultAvatarUrl]);

  useEffect(() => {
    if (!entity) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocus?.focus();
    };
  }, [entity, onClose]);

  if (!entity) return null;

  const typeMeta = getEntityTypeMeta(entity.entityType);
  const safeWikiUrl = isSafeHttpUrl(entity.wikiUrl) ? entity.wikiUrl : null;
  const safeRelationsBase = isSafeNavUrl(relationsPageUrl) ? relationsPageUrl : '/relations/';
  const relationDeepLink = `${safeRelationsBase}${safeRelationsBase.includes('?') ? '&' : '?'}kr_focus=${encodeURIComponent(entity.id)}`;

  return (
    <div className="kh-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={entity.canonicalName}>
      <div className="kh-modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="kh-modal-header">
          <span
            className="kh-modal-type-pill"
            style={{ color: typeMeta.color, background: typeMeta.badgeBg }}
          >
            {typeMeta.label}
          </span>
          <button
            ref={closeBtnRef}
            type="button"
            className="kh-icon-btn"
            onClick={onClose}
            aria-label="关闭实体详情"
          >
            <X size={16} />
          </button>
        </div>

        <div className="kh-modal-hero">
          <div className="kh-modal-avatar" style={{ borderColor: typeMeta.color }}>
            {entity.defaultAvatarUrl && !avatarFailed && isSafeHttpUrl(entity.defaultAvatarUrl) ? (
              <img
                src={entity.defaultAvatarUrl}
                alt={entity.canonicalName}
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <span>{entity.canonicalName.slice(0, 2)}</span>
            )}
          </div>
          <div className="kh-modal-titles">
            <h3>{entity.canonicalName}</h3>
            {entity.nameEn && <div className="kh-modal-en">{entity.nameEn}</div>}
            {entity.defaultTitle && <div className="kh-modal-role">{entity.defaultTitle}</div>}
          </div>
        </div>

        {entity.bio && <p className="kh-modal-bio">{entity.bio}</p>}

        <div className="kh-modal-actions">
          <button
            type="button"
            className="kh-btn kh-btn-primary"
            onClick={() => {
              onFilterByEntity(entity.id);
              onClose();
            }}
          >
            <Filter size={14} />
            <span>仅看相关历史事件（{eventCount} 条）</span>
          </button>

          <a
            href={relationDeepLink}
            target="_blank"
            rel="noopener noreferrer"
            className="kh-btn kh-btn-secondary"
          >
            <Network size={14} />
            <span>在人物关系图谱中定位</span>
            <ExternalLink size={13} />
          </a>

          {safeWikiUrl && (
            <a
              href={safeWikiUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="kh-btn kh-btn-ghost"
            >
              <span>打开百科词条</span>
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
