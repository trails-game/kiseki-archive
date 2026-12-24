import React from 'react';
import ReactDOM from 'react-dom/client';
import { HistoryApp } from './HistoryApp';
import { HistoryViewerMountConfig } from '../types/history';
import './history.css';

declare global {
  interface Window {
    KisekiHistoryViewer?: {
      mount: (el: HTMLElement, config?: HistoryViewerMountConfig) => void;
      mountAll: () => void;
    };
    jQuery?: (target: unknown) => {
      on: (event: string, handler: () => void) => void;
    };
    elementorFrontend?: {
      hooks?: {
        addAction: (hook: string, cb: () => void) => void;
      };
    };
  }
}

/**
 * Mounts React into a sibling child node so server-rendered `.kh-ssr-fallback` stays
 * visible with zero layout shift until the interactive dataset finishes loading (M12).
 */
function mount(el: HTMLElement, config?: HistoryViewerMountConfig) {
  if (el.dataset.khMounted === '1') return;
  el.dataset.khMounted = '1';

  const ssrFallback = el.querySelector<HTMLElement>('.kh-ssr-fallback');
  let appHost = el.querySelector<HTMLElement>(':scope > .kh-app-mount');
  if (!appHost) {
    appHost = document.createElement('div');
    appHost.className = 'kh-app-mount';
    el.insertBefore(appHost, el.firstChild);
  }

  const handleReady = () => {
    ssrFallback?.remove();
  };

  ReactDOM.createRoot(appHost).render(
    <React.StrictMode>
      <HistoryApp config={config} hasSsrFallback={Boolean(ssrFallback)} onReady={handleReady} />
    </React.StrictMode>
  );
}

function mountAll() {
  const containers = document.querySelectorAll<HTMLElement>('.kiseki-history-mount');
  containers.forEach((el) => {
    let cfg: HistoryViewerMountConfig = {};
    if (el.dataset.config) {
      try {
        cfg = JSON.parse(el.dataset.config);
      } catch (e) {
        console.error('Invalid kiseki-history data-config:', e);
      }
    }
    mount(el, cfg);
  });
}

window.KisekiHistoryViewer = { mount, mountAll };

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountAll);
} else {
  mountAll();
}

// Re-mount widgets rendered dynamically inside Elementor preview / editor (L8)
if (typeof window !== 'undefined' && typeof window.jQuery === 'function') {
  window.jQuery(window).on('elementor/frontend/init', () => {
    window.elementorFrontend?.hooks?.addAction('frontend/element_ready/global', () => {
      mountAll();
    });
  });
}
