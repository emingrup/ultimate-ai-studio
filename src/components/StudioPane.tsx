import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, RefreshCw, Wrench } from 'lucide-react';
import { api, isDesktop, STUDIO_HOME_URL, STUDIO_TABS } from '../lib/bridge';
import type { StudioNav } from '../lib/types';
import { Modal } from './Dialogs';

const AUTH_GITHUB_URL = 'https://aistudio.google.com/auth/github';

interface StudioPaneProps {
  initialUrl?: string;
}

export function StudioPane({ initialUrl }: StudioPaneProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const startUrl = initialUrl || STUDIO_HOME_URL;
  const [currentUrl, setCurrentUrl] = useState(startUrl);
  const [nav, setNav] = useState<StudioNav>({ url: startUrl, title: 'Google AI Studio', canGoBack: false });
  const [repairOpen, setRepairOpen] = useState(false);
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

  useEffect(() => {
    if (!isDesktop) return;
    if (repairOpen) {
      // Onarım penceresi gömülü görünümün altında kalmasın diye gizle.
      void api.studio.hide();
    } else {
      void api.studio.show().then(() => syncBounds());
    }
  }, [repairOpen, syncBounds]);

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

  const resetStudioSession = useCallback(() => {
    const ok = window.confirm(
      'AI Studio oturumu temizlenir ve Google hesabıyla yeniden giriş istenir. Devam edilsin mi?'
    );
    if (!ok) return false;
    void api.studio.resetSession().then(() => syncBounds());
    return true;
  }, [syncBounds]);

  const reconnectGithub = useCallback(() => {
    setRepairOpen(false);
    void api.studio.navigate(AUTH_GITHUB_URL).then(() => syncBounds());
  }, [syncBounds]);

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
        düğmesine basın, <strong>Import from GitHub</strong> seçin. <strong>"The caller does not have permission"</strong>{' '}
        hatası görürseniz <strong>İçe aktarma hatasını onar</strong> düğmesindeki adımları izleyin. Yine olmazsa{' '}
        <strong>Upload files</strong> ile hazır ZIP dosyasını yükleyin.
        {isDesktop ? (
          <span className="action-row" style={{ marginTop: 6 }}>
            <button type="button" className="btn btn-sm" onClick={() => setRepairOpen(true)}>
              <Wrench size={13} /> İçe aktarma hatasını onar
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void api.studio.navigate(AUTH_GITHUB_URL).then(() => syncBounds())}
            >
              GitHub bağlantısını yeniden kur
            </button>
            <button type="button" className="btn btn-sm" onClick={() => resetStudioSession()}>
              AI Studio oturumunu yenile (yeniden giriş)
            </button>
          </span>
        ) : null}
      </div>

      {repairOpen ? (
        <Modal
          title="GitHub içe aktarma hatasını onar"
          icon={<Wrench size={16} />}
          onClose={() => setRepairOpen(false)}
          wide
        >
          <div className="info-box" style={{ marginBottom: 12 }}>
            "The caller does not have permission" hatası Google tarafında eski ya da çoklu hesap
            bağlantısından gelir. Adımları sırayla yapın.
          </div>
          <ol className="steps" style={{ marginBottom: 12 }}>
            <li>GitHub'da <strong>Google AI Studio</strong> uygulamasını kaldırın ve yetkisini iptal edin.</li>
            <li>AI Studio oturumunu sıfırlayın. Böylece panele yalnızca tek Google hesabıyla giriş yaparsınız.</li>
            <li>AI Studio'ya giriş yapın.</li>
            <li><strong>GitHub'ı yeniden bağla</strong> düğmesine basın.</li>
            <li>Açılan GitHub sayfasında <strong>All repositories</strong> seçin ve onaylayın.</li>
            <li>Build sayfasında <strong>+ (Add files) → Import from GitHub</strong> ile repoyu içe aktarın.</li>
          </ol>
          <div className="action-row">
            <button
              type="button"
              className="btn"
              onClick={() => void api.system.openExternal('https://github.com/settings/installations')}
            >
              <ExternalLink size={14} /> 1. GitHub uygulamasını kaldır
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void api.system.openExternal('https://github.com/settings/apps/authorizations')}
            >
              <ExternalLink size={14} /> 2. GitHub yetkisini iptal et
            </button>
            <button type="button" className="btn" onClick={() => resetStudioSession()}>
              <RefreshCw size={14} /> 3. AI Studio oturumunu sıfırla
            </button>
            <button type="button" className="btn btn-primary" onClick={() => reconnectGithub()}>
              <ExternalLink size={14} /> 4. GitHub'ı yeniden bağla
            </button>
          </div>
        </Modal>
      ) : null}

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
