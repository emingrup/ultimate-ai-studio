import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  Copy,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Layers,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, isDesktop } from '../lib/bridge';
import type { ImportResult, ProjectRecord, Repo, RepoPatch } from '../lib/types';

/* ------------------------------------------------------------------ */
/* Shared modal shell                                                  */
/* ------------------------------------------------------------------ */

interface ModalProps {
  title: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

export function Modal({ title, icon, onClose, children, footer, wide }: ModalProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={wide ? 'modal wide' : 'modal'} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          {icon}
          <div className="modal-title">{title}</div>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} title="Kapat">
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Create repo                                                         */
/* ------------------------------------------------------------------ */

interface CreateRepoDialogProps {
  onClose: () => void;
  onCreated: (repo: Repo) => void;
}

export function CreateRepoDialog({ onClose, onCreated }: CreateRepoDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [autoInit, setAutoInit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    const clean = name.trim();
    if (!clean) {
      setError('Repo adı gerekli.');
      return;
    }
    setBusy(true);
    setError('');
    const res = await api.github.createRepo({ name: clean, description, private: isPrivate, autoInit });
    setBusy(false);
    if (!res.ok || !res.repo) {
      setError(res.error || 'Repo oluşturulamadı.');
      return;
    }
    onCreated(res.repo);
  };

  return (
    <Modal
      title="Yeni GitHub Projesi"
      icon={<Plus size={17} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>
            {busy ? <div className="spinner" /> : <Plus size={14} />} Oluştur
          </button>
        </>
      }
    >
      {error ? <div className="error-box">{error}</div> : null}
      <div className="field">
        <label className="field-label" htmlFor="create-name">
          Repo adı
        </label>
        <input
          id="create-name"
          className="input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="ultimate-ai-studio"
          autoFocus
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="create-desc">
          Açıklama
        </label>
        <input
          id="create-desc"
          className="input"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Kısa açıklama"
        />
      </div>
      <label className="checkbox-row" style={{ marginBottom: 8 }}>
        <input type="checkbox" checked={isPrivate} onChange={(event) => setIsPrivate(event.target.checked)} />
        Özel repo
      </label>
      <label className="checkbox-row">
        <input type="checkbox" checked={autoInit} onChange={(event) => setAutoInit(event.target.checked)} />
        README ile başlat
      </label>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Edit repo                                                           */
/* ------------------------------------------------------------------ */

interface EditRepoDialogProps {
  repo: Repo;
  onClose: () => void;
  onSaved: (repo: Repo) => void;
}

export function EditRepoDialog({ repo, onClose, onSaved }: EditRepoDialogProps) {
  const [name, setName] = useState(repo.name);
  const [description, setDescription] = useState(repo.description);
  const [homepage, setHomepage] = useState(repo.homepage);
  const [topics, setTopics] = useState(repo.topics.join(', '));
  const [isPrivate, setIsPrivate] = useState(repo.private);
  const [archived, setArchived] = useState(repo.archived);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    const clean = name.trim();
    if (!clean) {
      setError('Repo adı gerekli.');
      return;
    }
    const patch: RepoPatch = {
      name: clean,
      description,
      homepage,
      private: isPrivate,
      archived,
      topics: topics
        .split(',')
        .map((topic) => topic.trim())
        .filter(Boolean),
    };
    setBusy(true);
    setError('');
    const res = await api.github.updateRepo(repo.owner, repo.name, patch);
    setBusy(false);
    if (!res.ok || !res.repo) {
      setError(res.error || 'Repo güncellenemedi.');
      return;
    }
    onSaved(res.repo);
  };

  return (
    <Modal
      title="Projeyi Düzenle"
      icon={<Pencil size={16} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>
            {busy ? <div className="spinner" /> : <Pencil size={14} />} Kaydet
          </button>
        </>
      }
    >
      {error ? <div className="error-box">{error}</div> : null}
      <div className="field">
        <label className="field-label" htmlFor="edit-name">
          Repo adı
        </label>
        <input id="edit-name" className="input" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
        <span className="field-hint">Ad değişirse repo bağlantısı da değişir.</span>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="edit-desc">
          Açıklama
        </label>
        <textarea
          id="edit-desc"
          className="textarea"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Repo açıklaması"
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="edit-home">
          Web sitesi
        </label>
        <input
          id="edit-home"
          className="input"
          value={homepage}
          onChange={(event) => setHomepage(event.target.value)}
          placeholder="https://"
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="edit-topics">
          Konular
        </label>
        <input
          id="edit-topics"
          className="input"
          value={topics}
          onChange={(event) => setTopics(event.target.value)}
          placeholder="ai, studio, electron"
        />
        <span className="field-hint">Virgülle ayırın.</span>
      </div>
      <label className="checkbox-row" style={{ marginBottom: 8 }}>
        <input type="checkbox" checked={isPrivate} onChange={(event) => setIsPrivate(event.target.checked)} />
        Özel repo
      </label>
      <label className="checkbox-row">
        <input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} />
        Arşivle (salt okunur)
      </label>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Delete repo                                                         */
/* ------------------------------------------------------------------ */

interface DeleteRepoDialogProps {
  repo: Repo;
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteRepoDialog({ repo, onClose, onDeleted }: DeleteRepoDialogProps) {
  const [confirmName, setConfirmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = confirmName.trim() === repo.name;

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setError('');
    const res = await api.github.deleteRepo(repo.owner, repo.name);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Repo silinemedi.');
      return;
    }
    onDeleted();
  };

  return (
    <Modal
      title="Projeyi Sil"
      icon={<Trash2 size={16} color="#ff7b73" />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-danger" onClick={() => void submit()} disabled={busy || !ready}>
            {busy ? <div className="spinner" /> : <Trash2 size={14} />} Repoyu Sil
          </button>
        </>
      }
    >
      {error ? <div className="error-box">{error}</div> : null}
      <div className="error-box">
        <strong>{repo.fullName}</strong> kalıcı olarak silinecek. Kod, geçmiş ve yıldızlar gider. Bu işlem geri alınamaz.
      </div>
      <div className="field">
        <label className="field-label" htmlFor="delete-confirm">
          Onaylamak için repo adını yazın: <span className="mono">{repo.name}</span>
        </label>
        <input
          id="delete-confirm"
          className="input"
          value={confirmName}
          onChange={(event) => setConfirmName(event.target.value)}
          placeholder={repo.name}
          autoFocus
        />
        <span className="field-hint">Jetonun delete_repo kapsamı olmalı.</span>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Import repo into AI Studio                                          */
/* ------------------------------------------------------------------ */

interface ImportDialogProps {
  repo: Repo;
  onClose: () => void;
  onOpenStudio: () => void;
  onProjectsChanged: () => void;
  onToast: (message: string) => void;
}

export function ImportDialog({ repo, onClose, onOpenStudio, onProjectsChanged, onToast }: ImportDialogProps) {
  const [mode, setMode] = useState<'import' | 'mix'>('import');
  const [branches, setBranches] = useState<string[]>([repo.defaultBranch]);
  const [branch, setBranch] = useState(repo.defaultBranch);
  const [loadingBranches, setLoadingBranches] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await api.github.branches(repo.owner, repo.name);
      if (cancelled) return;
      if (res.ok && res.branches && res.branches.length > 0) {
        setBranches(res.branches);
        if (!res.branches.includes(repo.defaultBranch)) setBranch(res.branches[0]);
      }
      setLoadingBranches(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [repo.owner, repo.name, repo.defaultBranch]);

  const runImport = async () => {
    setBusy(true);
    setError('');
    const res = await api.projects.importRepo({ repo, mode, branch });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'İçe aktarma başarısız.');
      return;
    }
    setResult(res);
    onProjectsChanged();
    onToast(mode === 'mix' ? 'Repo mix ile klonlandı' : 'Repo klonlandı, ZIP hazırlandı');
  };

  const copyLink = async () => {
    await api.system.copy(repo.htmlUrl);
    onToast('Bağlantı kopyalandı');
  };

  const openFolder = async () => {
    const project: ProjectRecord | undefined = result?.project;
    if (!project) return;
    const res = await api.projects.openFolder(project.id);
    if (!res.ok) onToast(res.error || 'Klasör açılamadı');
  };

  const reset = () => {
    setResult(null);
    setError('');
  };

  return (
    <Modal
      title={`AI Studio'ya Aktar · ${repo.name}`}
      icon={<Sparkles size={17} />}
      onClose={onClose}
      wide
      footer={
        result ? (
          <>
            <button type="button" className="btn" onClick={reset}>
              <ArrowLeftRight size={14} /> Yeniden Seç
            </button>
            <button type="button" className="btn" onClick={() => void copyLink()}>
              <Copy size={14} /> Bağlantıyı Kopyala
            </button>
            <button type="button" className="btn btn-primary" onClick={onOpenStudio}>
              <Sparkles size={14} /> AI Studio'yu Aç
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              Vazgeç
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void runImport()} disabled={busy}>
              {busy ? <div className="spinner" /> : mode === 'mix' ? <Layers size={14} /> : <Upload size={14} />}
              {mode === 'mix' ? 'Mix ile Klonla' : 'İçe Aktar'}
            </button>
          </>
        )
      }
    >
      {error ? <div className="error-box">{error}</div> : null}

      {!result ? (
        <>
          <div className="mode-grid">
            <button
              type="button"
              className={`mode-card${mode === 'import' ? ' active' : ''}`}
              onClick={() => setMode('import')}
            >
              <span className="mode-card-title">
                <Upload size={15} /> Yeni proje olarak içe aktar
              </span>
              <span className="mode-card-desc">
                Repo klonlanır, ZIP dosyası hazırlanır. Repo bağlantısı panoya kopyalanır.
                AI Studio Build'de + menüsünden Import from GitHub ya da ZIP yükleme kullanılır.
              </span>
            </button>
            <button
              type="button"
              className={`mode-card${mode === 'mix' ? ' active' : ''}`}
              onClick={() => setMode('mix')}
            >
              <span className="mode-card-title">
                <Layers size={15} /> Mix ile klonla
              </span>
              <span className="mode-card-desc">
                Repo klonlanır. Dosyalar MIX.md içinde tek bağlamda birleştirilir. Bağlam panoya
                kopyalanır. AI Studio'da yapıştırıp uygulamayı klonlayın.
              </span>
            </button>
          </div>

          {!isDesktop ? (
            <div className="info-box" style={{ marginBottom: 12 }}>
              Tarayıcı veya Android modunda klonlama yapılmaz. Repo bağlantısı kopyalanır ve AI Studio
              yeni sekmede açılır. Mix için masaüstü uygulamasını kullanın.
            </div>
          ) : null}

          <div className="field">
            <label className="field-label" htmlFor="import-branch">
              <GitBranch size={12} style={{ verticalAlign: -1 }} /> Şube
            </label>
            <select
              id="import-branch"
              className="select"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              disabled={loadingBranches || busy}
            >
              {branches.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <span className="field-hint">
              {loadingBranches ? 'Şubeler yükleniyor…' : `${branches.length} şube bulundu.`}
            </span>
          </div>

          <div className="info-box">
            {mode === 'mix'
              ? 'Mix: repo dosyaları tek bir bağlam dosyasına dönüştürülür. Büyük ve ikili dosyalar atlanır.'
              : 'İçe aktarma: repo klonlanır ve ZIP hazırlanır. Build sayfasında + menüsünden Import from GitHub seçin. "The caller does not have permission" hatası görürseniz GitHub izin penceresini onaylayın ya da Upload files / Dosya yükle ile ZIP dosyasını seçin.'}
          </div>
          {mode === 'import' && isDesktop ? (
            <div className="action-row" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  void api.system.openExternal('https://github.com/apps/google-ai-studio/installations/new')
                }
              >
                <ExternalLink size={13} /> Google AI Studio GitHub uygulamasını kur
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="info-box" style={{ marginBottom: 12 }}>
            <strong>{result.project?.repoFullName}</strong> hazır. AI Studio panelini açın ve adımları izleyin.
          </div>
          <ol className="steps" style={{ marginBottom: 12 }}>
            {(result.steps || []).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {result.project?.path ? (
            <div className="field">
              <span className="field-label">Yerel klasör</span>
              <div className="path-box mono">{result.project.path}</div>
            </div>
          ) : null}
          {result.mixFile ? (
            <div className="field">
              <span className="field-label">Mix dosyası</span>
              <div className="path-box mono">{result.mixFile}</div>
            </div>
          ) : null}
          {result.zipFile ? (
            <div className="field">
              <span className="field-label">ZIP dosyası (AI Studio'ya yüklemek için)</span>
              <div className="path-box mono">{result.zipFile}</div>
              <div className="action-row" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    await api.system.copy(result.zipFile || '');
                    onToast('ZIP yolu kopyalandı');
                  }}
                >
                  <Copy size={13} /> ZIP Yolunu Kopyala
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const res = await api.system.showItem(result.zipFile || '');
                    if (!res.ok) onToast(res.error || 'Dosya gösterilemedi');
                  }}
                >
                  <FolderOpen size={13} /> ZIP'i Klasörde Göster
                </button>
              </div>
            </div>
          ) : null}
          {result.mixPreview ? (
            <div className="field">
              <span className="field-label">Mix bağlamı (önizleme)</span>
              <div className="mix-preview">{result.mixPreview}…</div>
            </div>
          ) : null}
          <div className="action-row">
            {result.project?.path ? (
              <button type="button" className="btn" onClick={() => void openFolder()}>
                <FolderOpen size={14} /> Klasörü Aç
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => void api.system.openExternal(repo.htmlUrl)}>
              <ExternalLink size={14} /> GitHub'da Aç
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Remove imported project record                                      */
/* ------------------------------------------------------------------ */

interface RemoveProjectDialogProps {
  project: ProjectRecord;
  onClose: () => void;
  onRemoved: () => void;
}

export function RemoveProjectDialog({ project, onClose, onRemoved }: RemoveProjectDialogProps) {
  const [busy, setBusy] = useState(false);

  const remove = useCallback(
    async (deleteFiles: boolean) => {
      setBusy(true);
      const res = await api.projects.remove(project.id, deleteFiles);
      setBusy(false);
      if (res.ok) onRemoved();
    },
    [onRemoved, project.id]
  );

  return (
    <Modal
      title="Proje Kaydını Kaldır"
      icon={<Trash2 size={16} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn" onClick={() => void remove(false)} disabled={busy}>
            Kaydı Sil
          </button>
          {project.path ? (
            <button type="button" className="btn btn-danger" onClick={() => void remove(true)} disabled={busy}>
              Klasörle Sil
            </button>
          ) : null}
        </>
      }
    >
      <div className="info-box">
        <strong>{project.repoFullName}</strong> kaydı listeden kaldırılır. GitHub reposu etkilenmez.
        {project.path ? ' İsterseniz yerel klon klasörünü de silebilirsiniz.' : ''}
      </div>
    </Modal>
  );
}

