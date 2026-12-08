import { useEffect, useRef, useState } from 'react';
import { Database, ExternalLink, RotateCcw, Sun, X } from 'lucide-react';
import { loadData } from './data';
import { useAnalysis } from './store';
import type { ImportedActivities } from './importActivities';
import type { Data } from './types';
import RegionPanel, { ContextTrend } from './components/RegionPanel';
import BodyPanel from './components/BodyPanel';
import IndividualPanel from './components/IndividualPanel';

function Sources({ data }: { data: Data }) {
  const ids = useAnalysis((state) => state.sourceIds);
  const showSources = useAnalysis((state) => state.showSources);
  const closeRef = useRef<HTMLButtonElement>(null);
  const open = ids.length > 0;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') showSources([]);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previous?.focus();
    };
  }, [open, showSources]);
  if (!open) return null;
  return (
    <aside className="source-drawer" aria-labelledby="source-title">
      <div className="source-drawer-heading">
        <h2 id="source-title">数据与参照来源</h2>
        <button ref={closeRef} className="icon-button" onClick={() => showSources([])} aria-label="关闭来源面板"><X size={18} /></button>
      </div>
      {data.sources.filter((source) => ids.includes(source.sourceId)).map((source) => (
        <article className="source-entry" key={source.sourceId}>
          <span className="source-kind">{data.personal.individuals.some(person => !person.isSynthetic && person.id === source.sourceId) ? '本地导入' : source.sourceId.startsWith('synthetic') ? '模拟个人案例' : '公开调查与标准'}</span>
          <h3>{source.title}</h3>
          <p>{source.extractionScope ?? source.description}</p>
          {source.url && <a href={source.url} target="_blank" rel="noreferrer">查看原文 <ExternalLink size={14} /></a>}
        </article>
      ))}
      <p className="chart-note">图表按各来源实际公布的人群和时间范围展示。个人活动来源见所选记录。</p>
    </aside>
  );
}

export default function App() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [activePanel, setActivePanel] = useState('regions');
  const [viewRevision, setViewRevision] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const personId = useAnalysis((state) => state.personId);
  const showSources = useAnalysis((state) => state.showSources);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    loadData(controller.signal).then((loaded) => {
      if (controller.signal.aborted) return;
      const first = loaded.personal.individuals[0];
      if (first) useAnalysis.getState().selectPerson(first);
      setData(loaded);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '本地数据读取失败');
    });
    return () => controller.abort();
  }, [attempt]);

  function importActivities(incoming: ImportedActivities) {
    setData(current => {
      if (!current) return current;
      const personal = current.personal;
      return { ...current, personal: {
        ...personal,
        individuals: [...personal.individuals, incoming.person],
        activities: [...personal.activities, ...incoming.activities],
        dailyCoverage: [...personal.dailyCoverage, ...incoming.dailyCoverage],
        activityTypes: { ...personal.activityTypes, ...incoming.activityTypes },
      }, sources: [...current.sources, { sourceId: incoming.person.id, title: incoming.person.label, description: '当前页面从本地 CSV 导入的个人活动记录。' }] };
    });
    useAnalysis.getState().selectPerson(incoming.person);
  }
  const person = data?.personal.individuals.find((candidate) => candidate.id === personId) ?? data?.personal.individuals[0];
  return (
    <div className="app-shell">
      <header className="app-header">
        <a className="brand" href="/" aria-label="HealthScope 首页">
          <span className="brand-symbol"><Sun size={27} strokeWidth={1.8} /></span>
          <span>HealthScope<small>中国居民运动健康</small></span>
        </a>
      </header>
      <main>
        <div className="workspace-heading">
          <div><h1>运动健康观察</h1><p>从群体差异出发，刷选活动周，追查参照与口径差异</p></div>
          <div className="workspace-controls">
        <button className="header-source" onClick={() => data && showSources(data.sources.map((source) => source.sourceId))} disabled={!data}>
          <Database size={16} /> 数据来源
        </button>
            <button className="reset-button" onClick={() => { useAnalysis.setState(useAnalysis.getInitialState()); if (data?.personal.individuals[0]) useAnalysis.getState().selectPerson(data.personal.individuals[0]); setActivePanel('regions'); setViewRevision((value) => value + 1); }}><RotateCcw size={15} /> 重置</button>
          </div>
        </div>
        <nav className="compact-view-nav" aria-label="切换分析视图">
          {([['regions', '地区地图'], ['trends', '时间比较'], ['physique', '体质对照'], ['individual', '个人活动']] as const).map(([id, label]) => <button key={id} aria-pressed={activePanel === id} onClick={() => setActivePanel(id)}>{label}</button>)}
        </nav>
        {error ? (
          <section className="load-state" role="alert"><h2>数据读取遇到问题</h2><p>{error}</p><button onClick={() => setAttempt((value) => value + 1)}>重新读取</button></section>
        ) : !data || !person ? (
          <section className="load-state" aria-live="polite"><Sun size={30} /><p>正在读取本地数据…</p></section>
        ) : (
          <div className="workspace-grid" key={viewRevision} data-active-panel={activePanel}>
            <RegionPanel data={data} />
            <ContextTrend data={data} />
            <div id="physique" className="workspace-column physique-column">{person.isSynthetic ? <BodyPanel data={data} person={person} /> : <section className="panel"><header className="panel-heading"><h2>体质对照</h2></header><p className="chart-note">当前 CSV 仅包含活动记录，暂无个人体测数据。</p></section>}</div>
            <div id="individual" className="workspace-column individual-column"><IndividualPanel key={person.id} data={data} person={person} onImport={importActivities} /></div>
          </div>
        )}
        <footer className="app-footer"><span>群体数据来自公开公报与调查，个人活动来自模拟案例或本地导入</span><span>地区统计、人群参照与个人日期分别保留来源口径</span></footer>
      </main>
      {data && <Sources data={data} />}
    </div>
  );
}
