import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Circle,
  Copy,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  Github,
  KeyRound,
  Layers,
  LogOut,
  Minus,
  PackageOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, isDesktop, STUDIO_HOME_URL } from './lib/bridge';
import type { AuthState, ProjectRecord, Repo, SystemInfo } from './lib/types';
import { StudioPane } from './components/StudioPane';
import {
  CreateRepoDialog,
  DeleteRepoDialog,
  EditRepoDialog,
  ImportDialog,
  RemoveProjectDialog,
} from './components/Dialogs';

type Section = 'repos' | 'studio' | 'projects' | 'settings';
type RepoFilter = 'all' | 'private' | 'public' | 'fork';

type DialogState =
  | { type: 'create' }
  | { type: 'edit'; repo: Repo }
  | { type: 'delete'; repo: Repo }
  | { type: 'import'; repo: Repo }
  | { type: 'removeProject'; project: ProjectRecord }
  | null;

const SECTION_TITLES: Record<Section, string> = {
  repos: 'GitHub Projeleri',
  studio: 'Google AI Studio',
  projects: 'İçe Aktarılanlar',
  settings: 'Ayarlar',
};

const FILTERS: { key: RepoFilter; label: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'private', label: 'Özel' },
  { key: 'public', label: 'Public' },
  { key: 'fork', label: 'Fork' },
];

function formatDate(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatSize(sizeKb: number): string {
  if (!sizeKb) return '—';
  if (sizeKb >= 1024) return `${(sizeKb / 1024).toFixed(1)} MB`;
  return `${sizeKb} KB`;
}

export default function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [section, setSection] = useState<Section>('repos');
  const [studioUrl, setStudioUrl] = useState(STUDIO_HOME_URL);

  const [repos, setRepos] = useState<Repo[]>([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [reposError, setReposError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RepoFilter>('all');
  const [selectedFullName, setSelectedFullName] = useState<string | null>(null);

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setToast(null);
      toastTimer.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const loadRepos = useCallback(async () => {
    setReposLoading(true);
    setReposError('');
    const res = await api.github.listRepos();
    setReposLoading(false);
    if (!res.ok) {
      setReposError(res.error || 'Repolar yüklenemedi.');
      return;
    }
    setRepos(res.repos || []);
  }, []);

  const refreshProjects = useCallback(async () => {
    const res = await api.projects.list();
    if (res.ok) setProjects(res.projects);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await api.github.status();
      if (cancelled) return;
      setAuth(res);
      if (res.authenticated) {
        void loadRepos();
        void refreshProjects();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadRepos, refreshProjects]);

  useEffect(() => {
    if (section === 'settings') void api.system.info().then(setSysInfo);
  }, [section]);

  const handleLogin = useCallback(
    async (token: string) => {
      setAuthBusy(true);
      setAuthError('');
      let res: Awaited<ReturnType<typeof api.github.login>>;
      try {
        res = await api.github.login(token);
      } catch (err) {
        setAuthBusy(false);
        setAuthError(`Giriş yapılamadı: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
      setAuthBusy(false);
      if (!res.ok || !res.authenticated) {
        setAuthError(res.error || 'Giriş başarısız.');
        return;
      }
      setAuth(res);
      setSection('repos');
      notify(`Hoş geldin, ${res.user?.name || res.user?.login || 'kullanıcı'}`);
      void loadRepos();
      void refreshProjects();
    },
    [loadRepos, notify, refreshProjects]
  );

  const handleLogout = useCallback(async () => {
    await api.github.logout();
    setAuth({ authenticated: false });
    setRepos([]);
    setProjects([]);
    setSelectedFullName(null);
    setQuery('');
    setSection('repos');
    notify('GitHub oturumu kapatıldı');
  }, [notify]);

  const filteredRepos = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return repos
      .filter((repo) => {
        if (filter === 'private' && !repo.private) return false;
        if (filter === 'public' && repo.private) return false;
        if (filter === 'fork' && !repo.fork) return false;
        if (!q) return true;
        const haystack = [repo.name, repo.fullName, repo.description, repo.language, ...repo.topics]
          .join(' ')
          .toLocaleLowerCase('tr-TR');
        return haystack.includes(q);
      })
      .sort((a, b) => (b.pushedAt || b.updatedAt).localeCompare(a.pushedAt || a.updatedAt));
  }, [repos, query, filter]);

  const selectedRepo = useMemo(
    () => repos.find((repo) => repo.fullName === selectedFullName) || null,
    [repos, selectedFullName]
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (auth && auth.authenticated) {
          event.preventDefault();
          setSection('repos');
          window.setTimeout(() => searchRef.current?.focus(), 30);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [auth]);

  const openStudio = useCallback((url?: string) => {
    setStudioUrl(url || STUDIO_HOME_URL);
    setSection('studio');
  }, []);

  const openExternal = useCallback(async (url: string) => {
    const res = await api.system.openExternal(url);
    if (!res.ok) notify(res.error || 'Bağlantı açılamadı');
  }, [notify]);

  const copyText = useCallback(
    async (text: string, label = 'Kopyalandı') => {
      await api.system.copy(text);
      notify(label);
    },
    [notify]
  );

  const selectSection = useCallback(
    (next: Section) => {
      setSection(next);
      if (next !== 'studio') void api.studio.hide();
    },
    []
  );

  /* ------------------------- Content ------------------------- */

  let content: React.ReactNode;

  if (section === 'studio') {
    content = <StudioPane key={studioUrl} initialUrl={studioUrl} />;
  } else if (!auth) {
    content = (
      <div className="empty">
        <div className="spinner large" />
        <span>Hazırlanıyor…</span>
      </div>
    );
  } else if (!auth.authenticated) {
    content = <AuthScreen onLogin={handleLogin} busy={authBusy} error={authError || auth.error || ''} />;
  } else if (section === 'repos') {
    content = (
      <div className="page">
        <div className="page-header">
          <div>
            <h1 className="page-title">GitHub Projeleri</h1>
            <p className="page-desc">
              {repos.length} repo · Hesap: {auth.user?.login}
              {auth.source === 'env' ? ' · Kaynak: GITHUB_TOKEN' : ''}
            </p>
          </div>
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => void loadRepos()} disabled={reposLoading}>
            {reposLoading ? <div className="spinner" /> : <RefreshCw size={14} />} Yenile
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setDialog({ type: 'create' })}>
            <Plus size={14} /> Yeni Repo
          </button>
        </div>

        <div className="toolbar">
          {FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`chip${filter === item.key ? ' active' : ''}`}
              onClick={() => setFilter(item.key)}
            >
              {item.label}
            </button>
          ))}
          <span className="spacer" />
          {query.trim() ? <span className="muted">{filteredRepos.length} sonuç</span> : null}
        </div>

        {reposError ? (
          <div className="error-box" style={{ marginBottom: 0 }}>
            <AlertCircle size={13} style={{ verticalAlign: -2 }} /> {reposError}
          </div>
        ) : null}

        <div className="repos-layout">
          <div className="pane">
            <div className="pane-head">
              <FolderGit2 size={14} /> Projeler
              <span className="spacer" />
              <span className="badge">{filteredRepos.length}</span>
            </div>
            <div className="pane-scroll">
              {reposLoading && repos.length === 0 ? (
                <div className="empty">
                  <div className="spinner large" />
                  <span>Repolar yükleniyor…</span>
                </div>
              ) : filteredRepos.length === 0 ? (
                <div className="empty">
                  <strong>Repo bulunamadı</strong>
                  <span>Aramayı değiştirin veya yeni repo oluşturun.</span>
                </div>
              ) : (
                filteredRepos.map((repo) => (
                  <button
                    key={repo.id}
                    type="button"
                    className={`repo-item${selectedRepo?.id === repo.id ? ' active' : ''}`}
                    onClick={() => setSelectedFullName(repo.fullName)}
                  >
                    <img className="repo-avatar" src={repo.ownerAvatar} alt="" loading="lazy" />
                    <div className="repo-item-body">
                      <div className="repo-item-name">
                        {repo.name}
                        {repo.private ? <span className="badge">Özel</span> : null}
                        {repo.archived ? <span className="badge yellow">Arşiv</span> : null}
                        {repo.fork ? <span className="badge purple">Fork</span> : null}
                      </div>
                      <div className="repo-item-desc">{repo.description || 'Açıklama yok'}</div>
                      <div className="repo-item-meta">
                        {repo.language ? (
                          <span>
                            <Circle size={7} fill="#8e8e93" /> {repo.language}
                          </span>
                        ) : null}
                        <span>
                          <Star size={11} /> {repo.stars}
                        </span>
                        <span>{formatDate(repo.pushedAt || repo.updatedAt)}</span>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="pane">
            {selectedRepo ? (
              <>
                <div className="pane-head">
                  <Github size={14} /> Proje Detayı
                  <span className="spacer" />
                  <span className={`badge ${selectedRepo.private ? 'yellow' : 'green'}`}>
                    {selectedRepo.private ? 'Özel' : 'Public'}
                  </span>
                </div>
                <div className="detail-body">
                  <div className="detail-head">
                    <img src={selectedRepo.ownerAvatar} alt="" />
                    <div style={{ minWidth: 0 }}>
                      <div className="detail-name">{selectedRepo.name}</div>
                      <div className="detail-full">{selectedRepo.fullName}</div>
                    </div>
                  </div>
                  <div className="detail-desc">{selectedRepo.description || 'Açıklama yok.'}</div>

                  <div className="meta-grid">
                    <div className="meta-cell">
                      <div className="meta-key">Dil</div>
                      <div className="meta-val">{selectedRepo.language || '—'}</div>
                    </div>
                    <div className="meta-cell">
                      <div className="meta-key">Yıldız</div>
                      <div className="meta-val">{selectedRepo.stars}</div>
                    </div>
                    <div className="meta-cell">
                      <div className="meta-key">Fork</div>
                      <div className="meta-val">{selectedRepo.forks}</div>
                    </div>
                    <div className="meta-cell">
                      <div className="meta-key">Boyut</div>
                      <div className="meta-val">{formatSize(selectedRepo.sizeKb)}</div>
                    </div>
                    <div className="meta-cell">
                      <div className="meta-key">Son güncelleme</div>
                      <div className="meta-val">{formatDate(selectedRepo.pushedAt || selectedRepo.updatedAt)}</div>
                    </div>
                    <div className="meta-cell">
                      <div className="meta-key">Varsayılan dal</div>
                      <div className="meta-val">{selectedRepo.defaultBranch}</div>
                    </div>
                  </div>

                  {selectedRepo.topics.length > 0 ? (
                    <div className="topic-list">
                      {selectedRepo.topics.map((topic) => (
                        <span className="badge" key={topic}>
                          {topic}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <div className="action-row">
                    <button
                      type="button"
                      className="btn btn-primary btn-lg"
                      onClick={() => setDialog({ type: 'import', repo: selectedRepo })}
                    >
                      <Sparkles size={15} /> AI Studio'ya İçe Aktar
                    </button>
                    <button
                      type="button"
                      className="btn btn-lg"
                      onClick={() => setDialog({ type: 'edit', repo: selectedRepo })}
                    >
                      <Pencil size={14} /> Düzenle
                    </button>
                    <button type="button" className="btn btn-lg" onClick={() => void openExternal(selectedRepo.htmlUrl)}>
                      <ExternalLink size={14} /> GitHub'da Aç
                    </button>
                    <button
                      type="button"
                      className="btn btn-lg"
                      onClick={() => void copyText(selectedRepo.cloneUrl, 'Klon bağlantısı kopyalandı')}
                    >
                      <Copy size={14} /> Klon Bağlantısı
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-lg"
                      onClick={() => setDialog({ type: 'delete', repo: selectedRepo })}
                    >
                      <Trash2 size={14} /> Sil
                    </button>
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <span className="field-label">Klon bağlantısı</span>
                    <div className="path-box mono">{selectedRepo.cloneUrl}</div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="pane-head">
                  <Github size={14} /> Proje Detayı
                </div>
                <div className="empty">
                  <strong>Bir proje seçin</strong>
                  <span>Detayları görün, düzenleyin, silin veya AI Studio'ya aktarın.</span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  } else if (section === 'projects') {
    content = (
      <div className="page">
        <div className="page-header">
          <div>
            <h1 className="page-title">İçe Aktarılanlar</h1>
            <p className="page-desc">AI Studio için klonlanan repolar ve mix bağlamları.</p>
          </div>
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => void refreshProjects()}>
            <RefreshCw size={14} /> Yenile
          </button>
        </div>

        {projects.length === 0 ? (
          <div className="pane" style={{ flex: 1 }}>
            <div className="empty">
              <PackageOpen size={26} />
              <strong>Henüz proje yok</strong>
              <span>GitHub Projeleri bölümünden bir repo seçin ve AI Studio'ya İçe Aktar düğmesine basın.</span>
              <button type="button" className="btn btn-primary" onClick={() => selectSection('repos')}>
                <FolderGit2 size={14} /> GitHub Projelerine Git
              </button>
            </div>
          </div>
        ) : (
          <div className="project-list">
            {projects.map((project) => (
              <div className="project-row" key={project.id}>
                <div className="project-main">
                  <div className="project-name">
                    {project.name}
                    {project.mode === 'mix' ? (
                      <span className="badge purple">
                        <Layers size={10} /> Mix
                      </span>
                    ) : (
                      <span className="badge blue">
                        <Upload size={10} /> İçe Aktarıldı
                      </span>
                    )}
                    <span className="badge">{project.branch}</span>
                  </div>
                  <div className="project-path">
                    {project.repoFullName} · {formatDate(project.createdAt)}
                    {project.path ? ` · ${project.path}` : ''}
                  </div>
                </div>
                <div className="project-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      void api.system.copy(project.htmlUrl);
                      notify('Repo bağlantısı kopyalandı');
                      openStudio(STUDIO_HOME_URL);
                    }}
                  >
                    <Sparkles size={13} /> AI Studio'da Aç
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!project.path}
                    onClick={async () => {
                      const res = await api.projects.openFolder(project.id);
                      if (!res.ok) notify(res.error || 'Klasör açılamadı');
                    }}
                  >
                    <FolderOpen size={13} /> Klasör
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    title="GitHub'da aç"
                    onClick={() => void openExternal(project.htmlUrl)}
                  >
                    <ExternalLink size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    title="Kaldır"
                    onClick={() => setDialog({ type: 'removeProject', project })}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  } else {
    content = (
      <div className="page">
        <div className="page-header">
          <div>
            <h1 className="page-title">Ayarlar</h1>
            <p className="page-desc">Hesap, uygulama ve kısayollar.</p>
          </div>
        </div>
        <div className="settings-grid">
          <div className="card">
            <div className="card-title">
              <Github size={15} /> GitHub Hesabı
            </div>
            <div className="account" style={{ marginBottom: 12 }}>
              {auth.user?.avatarUrl ? <img src={auth.user.avatarUrl} alt="" className="avatar" /> : null}
              <div style={{ minWidth: 0 }}>
                <div className="account-name">{auth.user?.name || auth.user?.login}</div>
                <div className="account-sub">{auth.user?.login}</div>
              </div>
            </div>
            <div className="kv">
              <span className="kv-key">Jeton kaynağı</span>
              <span className="kv-val">{auth.source === 'env' ? 'GITHUB_TOKEN' : 'Şifreli cihaz kaydı'}</span>
            </div>
            <div className="kv">
              <span className="kv-key">Kapsamlar</span>
              <span className="kv-val mono">{auth.scopes || '—'}</span>
            </div>
            <div className="action-row" style={{ marginTop: 12 }}>
              <button type="button" className="btn btn-danger" onClick={() => void handleLogout()}>
                <LogOut size={14} /> Çıkış Yap
              </button>
              <button type="button" className="btn" onClick={() => void openExternal('https://github.com/settings/tokens')}>
                <KeyRound size={14} /> Jetonları Yönet
              </button>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              <Settings size={15} /> Uygulama
            </div>
            <div className="kv">
              <span className="kv-key">Sürüm</span>
              <span className="kv-val">{sysInfo?.version || '1.0.0'}</span>
            </div>
            <div className="kv">
              <span className="kv-key">Platform</span>
              <span className="kv-val">{sysInfo?.platform || api.platform}</span>
            </div>
            <div className="kv">
              <span className="kv-key">Çalışma modu</span>
              <span className="kv-val">{isDesktop ? 'Masaüstü (Electron)' : 'Tarayıcı / Android'}</span>
            </div>
            <div className="kv">
              <span className="kv-key">Veri klasörü</span>
              <span className="kv-val mono">{sysInfo?.userData || '—'}</span>
            </div>
            <div className="kv">
              <span className="kv-key">Çalışma alanı</span>
              <span className="kv-val mono">{sysInfo?.workspace || '—'}</span>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              <Sparkles size={15} /> AI Studio Akışı
            </div>
            <div className="kv">
              <span className="kv-key">Panel</span>
              <span className="kv-val">Gömülü WebContentsView</span>
            </div>
            <div className="kv">
              <span className="kv-key">Oturum</span>
              <span className="kv-val">Kalıcı Google oturumu</span>
            </div>
            <div className="kv">
              <span className="kv-key">İçe aktarma</span>
              <span className="kv-val">Klon + pano bağlantısı</span>
            </div>
            <div className="kv">
              <span className="kv-key">Mix</span>
              <span className="kv-val">Tek bağlam dosyası (MIX.md)</span>
            </div>
            <div className="action-row" style={{ marginTop: 12 }}>
              <button type="button" className="btn btn-primary" onClick={() => openStudio(STUDIO_HOME_URL)}>
                <Sparkles size={14} /> AI Studio'yu Aç
              </button>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              <KeyRound size={15} /> Kısayollar
            </div>
            <div className="kv">
              <span className="kv-key">Repo araması</span>
              <span className="kv-val mono">⌘K / Ctrl+K</span>
            </div>
            <div className="kv">
              <span className="kv-key">Pencereyi kapat</span>
              <span className="kv-val mono">Esc (iletişim kutusu)</span>
            </div>
            <div className="kv">
              <span className="kv-key">Repoları göster</span>
              <span className="kv-val">GitHub REST API</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------- Shell ------------------------- */

  return (
    <div className="app">
      <header className="titlebar">
        <div className="traffic-lights">
          <button type="button" className="traffic red" title="Kapat" onClick={() => void api.window.close()} />
          <button type="button" className="traffic yellow" title="Küçült" onClick={() => void api.window.minimize()} />
          <button
            type="button"
            className="traffic green"
            title="Büyüt"
            onClick={() => void api.window.toggleMaximize()}
          />
        </div>
        <div className="titlebar-title">{SECTION_TITLES[section]}</div>
        <span className="spacer" />
        {section === 'repos' && auth?.authenticated ? (
          <div className="titlebar-search">
            <Search size={14} />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Repo ara: ad, dil, konu…"
              aria-label="Repo ara"
            />
            <kbd>⌘K</kbd>
          </div>
        ) : null}
        <div className="window-controls">
          <button type="button" className="win-btn" title="Küçült" onClick={() => void api.window.minimize()}>
            <Minus size={15} />
          </button>
          <button
            type="button"
            className="win-btn"
            title="Büyüt"
            onClick={() => void api.window.toggleMaximize()}
          >
            <Square size={12} />
          </button>
          <button type="button" className="win-btn close" title="Kapat" onClick={() => void api.window.close()}>
            <X size={15} />
          </button>
        </div>
      </header>

      <div className="body">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-logo">
              <Sparkles size={17} />
            </div>
            <div>
              <div className="brand-name">Ultimate AI</div>
              <div className="brand-sub">Studio · GitHub</div>
            </div>
          </div>

          <div className="nav-label">Çalışma Alanı</div>
          <button
            type="button"
            className={`nav-item${section === 'repos' ? ' active' : ''}`}
            onClick={() => selectSection('repos')}
          >
            <FolderGit2 size={15} /> GitHub Projeleri
            {auth?.authenticated ? <span className="nav-count">{repos.length}</span> : null}
          </button>
          <button
            type="button"
            className={`nav-item${section === 'studio' ? ' active' : ''}`}
            onClick={() => selectSection('studio')}
          >
            <Sparkles size={15} /> Google AI Studio
          </button>
          <button
            type="button"
            className={`nav-item${section === 'projects' ? ' active' : ''}`}
            onClick={() => selectSection('projects')}
          >
            <PackageOpen size={15} /> İçe Aktarılanlar
            {projects.length > 0 ? <span className="nav-count">{projects.length}</span> : null}
          </button>

          <div className="nav-label">Sistem</div>
          <button
            type="button"
            className={`nav-item${section === 'settings' ? ' active' : ''}`}
            onClick={() => selectSection('settings')}
          >
            <Settings size={15} /> Ayarlar
          </button>

          <div className="sidebar-footer">
            {auth?.authenticated && auth.user ? (
              <div className="account">
                {auth.user.avatarUrl ? <img src={auth.user.avatarUrl} alt="" /> : <div className="avatar" />}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="account-name">{auth.user.name || auth.user.login}</div>
                  <div className="account-sub">@{auth.user.login}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon btn-sm"
                  title="Çıkış yap"
                  onClick={() => void handleLogout()}
                >
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <div className="account-sub">GitHub bağlı değil</div>
            )}
          </div>
        </aside>

        <main className="main">{content}</main>
      </div>

      {dialog?.type === 'create' ? (
        <CreateRepoDialog
          onClose={() => setDialog(null)}
          onCreated={(repo) => {
            setRepos((prev) => [repo, ...prev]);
            setSelectedFullName(repo.fullName);
            setDialog(null);
            notify('Repo oluşturuldu');
          }}
        />
      ) : null}

      {dialog?.type === 'edit' ? (
        <EditRepoDialog
          repo={dialog.repo}
          onClose={() => setDialog(null)}
          onSaved={(repo) => {
            setRepos((prev) => prev.map((item) => (item.id === repo.id ? repo : item)));
            setSelectedFullName(repo.fullName);
            setDialog(null);
            notify('Repo güncellendi');
          }}
        />
      ) : null}

      {dialog?.type === 'delete' ? (
        <DeleteRepoDialog
          repo={dialog.repo}
          onClose={() => setDialog(null)}
          onDeleted={() => {
            const target = dialog.repo;
            setRepos((prev) => prev.filter((item) => item.id !== target.id));
            setSelectedFullName((current) => (current === target.fullName ? null : current));
            setDialog(null);
            notify('Repo silindi');
          }}
        />
      ) : null}

      {dialog?.type === 'import' ? (
        <ImportDialog
          repo={dialog.repo}
          onClose={() => setDialog(null)}
          onOpenStudio={() => {
            setDialog(null);
            openStudio(STUDIO_HOME_URL);
          }}
          onProjectsChanged={() => void refreshProjects()}
          onToast={notify}
        />
      ) : null}

      {dialog?.type === 'removeProject' ? (
        <RemoveProjectDialog
          project={dialog.project}
          onClose={() => setDialog(null)}
          onRemoved={() => {
            setDialog(null);
            void refreshProjects();
            notify('Proje kaydı kaldırıldı');
          }}
        />
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Auth screen                                                         */
/* ------------------------------------------------------------------ */

interface AuthScreenProps {
  onLogin: (token: string) => Promise<void>;
  busy: boolean;
  error: string;
}

function AuthScreen({ onLogin, busy, error }: AuthScreenProps) {
  const [token, setToken] = useState('');
  const submit = () => {
    if (token.trim() && !busy) void onLogin(token);
  };

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-logo">
          <Sparkles size={26} />
        </div>
        <h1 className="auth-title">GitHub ile bağlan</h1>
        <p className="auth-desc">
          Ultimate AI Studio, GitHub REST API'ye doğrudan bağlanır. Repolarınızı görüntüleyin,
          düzenleyin, silin ve Google AI Studio'ya aktarın.
        </p>
        <ol className="auth-steps">
          <li>
            <a
              href="https://github.com/settings/tokens/new?scopes=repo,workflow,delete_repo&description=Ultimate%20AI%20Studio"
              target="_blank"
              rel="noreferrer"
            >
              github.com/settings/tokens
            </a>{' '}
            sayfasında klasik token oluşturun.
          </li>
          <li>
            Kapsamlar: <span className="mono">repo</span>, <span className="mono">workflow</span>,{' '}
            <span className="mono">delete_repo</span>.
          </li>
          <li>Jetonu aşağıya yapıştırın. Jeton bu cihazda şifreli saklanır.</li>
        </ol>
        {error ? <div className="error-box">{error}</div> : null}
        <div className="field">
          <label className="field-label" htmlFor="gh-token">
            <KeyRound size={12} style={{ verticalAlign: -1 }} /> GitHub Kişisel Erişim Jetonu
          </label>
          <input
            id="gh-token"
            className="input mono"
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="ghp_… veya github_pat_…"
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit();
            }}
            autoFocus
          />
        </div>
        <button
          type="button"
          className="btn btn-primary btn-lg"
          style={{ width: '100%' }}
          onClick={submit}
          disabled={busy || !token.trim()}
        >
          {busy ? <div className="spinner" /> : <Github size={16} />} GitHub ile Giriş Yap
        </button>
        <p className="muted" style={{ marginTop: 12, fontSize: 11.5 }}>
          Masaüstü uygulaması GITHUB_TOKEN ortam değişkenini de kullanır. Tarayıcı modunda jeton
          localStorage içinde tutulur.
        </p>
      </div>
    </div>
  );
}
