import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import styles from './Home.module.less';
import { useMcp } from '../../hooks/mcp';
import { callProjectTool, type Project } from '../../hooks/mcp/projects';
import { isDevPreview } from '../../dev-preview';

const previewProjects: Project[] = [
  { id: 'preview-project', title: '示例项目', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), schemaVersion: 1, dumpPath: '' },
];

function FolderIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H5a2 2 0 0 1-2-2Z" /></svg>;
}
export default function Home() {
  const navigate = useNavigate();
  const { client, status } = useMcp();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (isDevPreview) {
      setProjects(previewProjects);
      setLoading(false);
      return;
    }
    if (!client) return;
    let active = true;
    setLoading(true);
    setListError('');
    callProjectTool<Project[]>(client, 'lingstyle_projects_list').then((items) => {
      if (active) setProjects(items);
    }).catch((cause) => {
      if (active) setListError(cause instanceof Error ? cause.message : '加载项目失败');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, reload]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  function openDialog() {
    setTitle(''); setError('');
    dialogRef.current?.showModal();
    inputRef.current?.focus();
  }
  async function createProject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isDevPreview) {
      const project = { ...previewProjects[0], id: `preview-${Date.now()}`, title: title.trim() };
      setProjects((items) => [project, ...items]);
      dialogRef.current?.close();
      navigate(`/app?projectId=${encodeURIComponent(project.id)}`);
      return;
    }
    if (!title.trim() || !client || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const project = await callProjectTool<Project>(client, 'lingstyle_projects_create', { title: title.trim() });
      dialogRef.current?.close();
      navigate(`/app?projectId=${encodeURIComponent(project.id)}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : '创建项目失败，请重试。'); }
    finally { savingRef.current = false; setSaving(false); }
  }
  return (
    <main className={styles.page}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}><span className={styles.logo}>L</span>Lingstyle Design</div>
        <div className={styles.navItem}><FolderIcon />我的项目</div>
      </aside>
      <section className={styles.layout} aria-labelledby="projects-heading">
        <header className={styles.titleBar}>
          <h1 id="projects-heading">我的项目</h1>
          <button className={styles.addButton} type="button" onClick={openDialog} disabled={(!client && !isDevPreview) || loading || !!listError}><span aria-hidden="true">＋</span>添加项目</button>
        </header>
        <div className={styles.content}>
          <div className={styles.sectionHeading}>项目列表<span>{projects.length}</span></div>
          {!client && !isDevPreview ? <div className={styles.empty} role="status">{status === '浏览器预览' ? '请在插件面板中打开，以访问本机项目。' : status}</div>
            : listError ? <div className={styles.empty}><p className={styles.error} role="alert">{listError}</p><button className={styles.secondary} onClick={() => setReload((value) => value + 1)}>重试</button></div>
            : loading ? <div className={styles.empty} role="status">正在加载项目…</div>
            : projects.length ? <ul className={styles.projects}>
            {projects.map((project) => <li key={project.id}>
              <Link className={styles.project} to={`/app?projectId=${encodeURIComponent(project.id)}`}>
                <span className={styles.projectIcon}><FolderIcon /></span>
                <span className={styles.projectInfo}><strong>{project.title}</strong><span>创建于 {new Date(project.createdAt).toLocaleDateString('zh-CN')}</span></span>
                <span className={styles.arrow} aria-hidden="true">→</span>
              </Link>
            </li>)}
          </ul> : <div className={styles.empty}>
            <FolderIcon /><h2>还没有项目</h2><p>点击右上角「添加项目」，开始你的第一个项目。</p>
          </div>}
        </div>
      </section>
      <dialog ref={dialogRef} className={styles.dialog} aria-labelledby="add-project-title" onCancel={(event) => { if (saving) event.preventDefault(); }}>
        <form onSubmit={createProject}>
          <header className={styles.dialogHeader}><h2 id="add-project-title">添加项目</h2><button className={styles.close} type="button" aria-label="关闭" disabled={saving} onClick={() => dialogRef.current?.close()}>×</button></header>
          <div className={styles.dialogBody}>
            <label htmlFor="project-title">项目标题</label>
            <input ref={inputRef} id="project-title" name="title" placeholder="请输入项目标题" autoComplete="off" maxLength={120} disabled={saving} required value={title} onChange={(event) => { setTitle(event.target.value); setError(''); }} />
            {error && <p className={styles.error} role="alert">{error}</p>}
          </div>
          <footer className={styles.dialogFooter}>
            <button className={styles.secondary} type="button" disabled={saving} onClick={() => dialogRef.current?.close()}>取消</button>
            <button className={styles.primary} type="submit" disabled={!title.trim() || saving}>{saving ? '创建中…' : '确认'}</button>
          </footer>
        </form>
      </dialog>
    </main>
  );
}
