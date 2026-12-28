import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, RefreshCw } from 'lucide-react';
import { api, isDesktop, STUDIO_HOME_URL, STUDIO_TABS } from '../lib/bridge';
import type { StudioNav } from '../lib/types';

interface StudioPaneProps {
  initialUrl?: string;
}

export function StudioPane({ initialUrl }: StudioPaneProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const startUrl = initialUrl || STUDIO_HOME_URL;
  const [currentUrl, setCurrentUrl] = useState(startUrl);
  const [nav, setNav] = useState<StudioNav>({ url: startUrl, title: 'Google AI Studio', canGoBack: false });
  const boundsRef = useRef({ x: 0, y: 0, width: 0, height: 0 });

  const syncBounds = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    };
    const prev = boundsRef.current;
    if (
      prev.x === next.x &&
      prev.y === next.y &&
      prev.width === next.width &&
      prev.height === next.height
    ) {
      return;
    }
    boundsRef.current = next;
    void api.studio.setBounds({
      x: Math.round(next.x),
      y: Math.round(next.y),
      width: Math.max(1, Math.round(next.width)),
      height: Math.max(1, Math.round(next.height)),
    });
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    const unsub = api.studio.onNav((data) => {
      setNav(data);
      if (data.url) setCurrentUrl(data.url);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    void api.studio.show(startUrl).then(() => syncBounds());
    syncBounds();

    const el = wrapRef.current;
    const observer = new ResizeObserver(() => syncBounds());
    if (el) observer.observe(el);
    window.addEventListener('resize', syncBounds);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncBounds);
      void api.studio.hide();
    };
  }, [startUrl, syncBounds]);

  const switchTab = useCallback((url: string) => {
    setCurrentUrl(url);
    setNav((prev) => ({ ...prev, url, title: 'Google AI Studio' }));
    if (!isDesktop) {
      void api.studio.navigate(url);
      return;
    }
    void api.studio.navigate(url).then(() => syncBounds());
  }, [syncBounds]);

  const goExternal = useCallback(() => {
    void api.system.openExternal(currentUrl || STUDIO_HOME_URL);
  }, [currentUrl]);

  const activeTab = STUDIO_TABS.find((tab) => currentUrl.startsWith(tab.url))?.url;

  return (
    <div className="studio-pane">
      <div className="studio-bar">
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm"
          title="Geri"
          onClick={() => void api.studio.back()}
          disabled={!isDesktop || !nav.canGoBack}
        >
          <ArrowLeft size={15} />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm"
          title="Yenile"
          onClick={() => void api.studio.reload()}
          disabled={!isDesktop}
        >
          <RefreshCw size={14} />
        </button>
        {STUDIO_TABS.map((tab) => (
          <button
            key={tab.url}
            type="button"
            className={`studio-tab${activeTab === tab.url ? ' active' : ''}`}
            onClick={() => switchTab(tab.url)}
          >
            {tab.label}
          </button>
        ))}
        <span className="spacer" />
        <span className="studio-url" title={currentUrl}>
          {currentUrl.replace(/^https?:\/\//, '')}
        </span>
        <button type="button" className="btn btn-sm" onClick={goExternal}>
          <ExternalLink size={13} /> Tarayıcıda Aç
        </button>
      </div>

      <div
        className="studio-guide"
        style={{
          padding: '6px 12px',
          fontSize: 11.5,
          color: 'var(--text-2, #a1a1aa)',
          borderBottom: '1px solid var(--border, #2a2a33)',
          background: 'var(--bg-1, #111116)',
        }}
      >
        GitHub'dan içe aktarma: Build sayfasında yazı kutusunun solundaki <strong>+ (Add files)</strong>{' '}
        düğmesine basın. <strong>Import from GitHub</strong> penceresinde GitHub izni uygulama içinde açılır;
        izni orada onaylayın. <strong>"The caller does not have permission"</strong> sürerse Google AI Studio GitHub
        uygulamasını GitHub'dan kaldırıp aşağıdaki düğmeyle yeniden kurun. Yine olmazsa <strong>Upload files</strong>{' '}
        ile hazır ZIP dosyasını yükleyin.
        {isDesktop ? (
          <span className="action-row" style={{ marginTop: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                void api.studio.navigate('https://aistudio.google.com/auth/github').then(() => syncBounds());
              }}
            >
              GitHub bağlantısını yeniden kur
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void api.system.openExternal('https://github.com/settings/installations')}
            >
              GitHub uygulama kurulumları
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                const ok = window.confirm(
                  'AI Studio oturumu temizlenir ve Google hesabıyla yeniden giriş istenir. Devam edilsin mi?'
                );
                if (!ok) return;
                void api.studio.resetSession().then(() => syncBounds());
              }}
            >
              AI Studio oturumunu yenile (yeniden giriş)
            </button>
          </span>
        ) : null}
      </div>

      <div className="studio-frame" ref={wrapRef}>
        {!isDesktop ? (
          <div className="studio-placeholder">
            <strong>Google AI Studio</strong>
            <span>
              Gömülü AI Studio paneli masaüstü uygulamasında çalışır. Android sürümü AI Studio'yu
              tarayıcıda açar.
            </span>
            <button type="button" className="btn btn-primary" onClick={goExternal}>
              <ExternalLink size={14} /> AI Studio'yu Aç
            </button>
          </div>
        ) : (
          <div className="studio-placeholder">
            <div className="spinner large" />
            <span>Google AI Studio yükleniyor…</span>
            <span className="muted">Google hesabınızla giriş yapın.</span>
          </div>
        )}
      </div>
    </div>
  );
}
