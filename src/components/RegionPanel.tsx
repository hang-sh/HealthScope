import { useMemo, useState, type PointerEvent, type FocusEvent } from 'react';
import { geoArea, geoMercator, geoPath, interpolateRgb, line, scaleLinear } from 'd3';
import { BookOpen, MapPin, MousePointer2, X } from 'lucide-react';
import type { Data, PopulationRecord, Topic } from '../types';
import { number, sexLabel } from '../metrics';
import { useAnalysis } from '../store';
import { ChartTooltip, type ChartTip } from './ChartTooltip';
import './RegionPanel.css';

const REGION_NAMES: Record<string, string> = {
  north: '华北', northeast: '东北', east: '华东', central: '华中',
  south: '华南', southwest: '西南', northwest: '西北', west: '西部',
};
const SEVEN_ANCHORS: Record<string, [number, number]> = {
  north: [115, 41], northeast: [128, 46], east: [121, 31],
  central: [111.5, 32], south: [112, 23.4], southwest: [101, 28], northwest: [92, 40],
};
const THREE_ANCHORS: Record<string, [number, number]> = {
  east: [120, 32], central: [111, 36], west: [96, 34],
};
const METRIC_OPTIONS: Record<Topic, { id: string; label: string }[]> = {
  fitness: [{ id: 'regular_exercise', label: '经常锻炼' }, { id: 'weekly_exercise', label: '每周至少一次' }],
  activity: [{ id: 'insufficient_activity', label: '身体活动不足' }],
  physique: [{ id: 'physique_pass_rate', label: '体质合格率' }, { id: 'physique_good_rate', label: '体质优良率' }],
};
const TOPICS: { id: Topic; label: string }[] = [
  { id: 'fitness', label: '运动参与' }, { id: 'activity', label: '活动不足' }, { id: 'physique', label: '体质达标' },
];
const CONTEXT = {
  fitness: { source: 'fitness_2025', date: '2025轮次 · 2024年度资料', population: '7岁及以上 · 七大区' },
  activity: { source: 'activity_2018', date: '2018年调查', population: '18岁及以上 · 七大区' },
  physique: { source: 'physique_2025', date: '2025年监测', population: '监测总体 · 东中西三分区' },
};
const THREE_NAMES: Record<string, string> = { east: '东部', central: '中部', west: '西部' };
// Label positions keep markers legible at narrow column widths. Leader lines
// retain their geographic anchors; they do not imply province-level values.
const SEVEN_LABELS: Record<string, [number, number]> = {
  northwest: [120, 85], north: [270, 65], northeast: [400, 40],
  central: [255, 165], east: [400, 165], southwest: [120, 230], south: [285, 285],
};
const THREE_LABELS: Record<string, [number, number]> = {
  east: [390, 170], central: [270, 90], west: [130, 175],
};
const MAP_WIDTH = 500;
const MAP_HEIGHT = 325;

function orientFeature(feature: Data['geography']['features'][number]) {
  if (geoArea(feature) <= 2 * Math.PI) return feature;
  const geometry = feature.geometry;
  if (geometry.type === 'Polygon') {
    return { ...feature, geometry: { ...geometry, coordinates: geometry.coordinates.map((ring) => [...ring].reverse()) } };
  }
  if (geometry.type === 'MultiPolygon') {
    return { ...feature, geometry: { ...geometry, coordinates: geometry.coordinates.map((polygon) => polygon.map((ring) => [...ring].reverse())) } };
  }
  return feature;
}

export function ContextTrend({ data }: { data: Data }) {
  const [mode, setMode] = useState<'residence' | 'fitness' | 'physique'>('residence');
  const [fitnessMetric, setFitnessMetric] = useState('regular_exercise');
  const [physiqueMetric, setPhysiqueMetric] = useState('physique_pass_rate');
  const [timeTip, setTimeTip] = useState<ChartTip | null>(null);
  const showSources = useAnalysis((state) => state.showSources);
  const metric = mode === 'physique' ? physiqueMetric : fitnessMetric;
  const options = mode === 'physique' ? METRIC_OPTIONS.physique : METRIC_OPTIONS.fitness;
  const national = (mode === 'physique' ? data.physiqueRates : data.fitness).filter((record) => record.metricId === metric
    && !record.group.regionId && !record.group.residence && record.group.sex === 'all'
    && (mode === 'physique' || (record.group.ageMin === 7 && record.group.ageMax === null)));
  const residence = ['urban', 'rural'].map((key) => ({
    key, label: key === 'urban' ? '城镇' : '乡村',
    old: data.fitness.find((record) => record.metricId === metric && record.group.residence === key && record.surveyRoundId === '2020'),
    current: data.fitness.find((record) => record.metricId === metric && record.group.residence === key && record.surveyRoundId === '2025'),
  }));
  const values = residence.flatMap((item) => [item.old?.value, item.current?.value]).filter((value): value is number => value != null);
  const lo = values.length ? Math.floor((Math.min(...values) - 3) / 5) * 5 : 0;
  const hi = values.length ? Math.ceil((Math.max(...values) + 3) / 5) * 5 : 100;
  const dumbbellX = scaleLinear().domain([lo, hi]).range([70, 288]);
  const historic = [...national].sort((a, b) => Number(a.surveyRoundId) - Number(b.surveyRoundId));
  const yearX = scaleLinear().domain([mode === 'physique' ? 2000 : 2015, 2025]).range([42, 363]);
  const percentY = scaleLinear().domain([0, 100]).range([77, 13]);
  const historicPath = line<PopulationRecord>().defined((record) => record.value !== null).x((record) => yearX(Number(record.surveyRoundId))).y((record) => percentY(record.value!));
  const oldGap = residence[0].old?.value != null && residence[1].old?.value != null ? residence[0].old.value - residence[1].old.value : null;
  const currentGap = residence[0].current?.value != null && residence[1].current?.value != null ? residence[0].current.value - residence[1].current.value : null;
  function showTimeTip(target: EventTarget, x: number, y: number) {
    const id = target instanceof Element ? target.closest('[data-point-id]')?.getAttribute('data-point-id') : null;
    const record = [...data.fitness, ...data.physiqueRates].find((item) => item.id === id);
    if (!record || record.value == null) { setTimeTip(null); return; }
    const label = record.group.residence === 'urban' ? '城镇' : record.group.residence === 'rural' ? '乡村' : '全国';
    const pair = residence.find((item) => item.key === record.group.residence);
    const change = pair?.old?.value != null && pair.current?.value != null ? pair.current.value - pair.old.value : null;
    setTimeTip({ x, y, title: `${label} · ${record.surveyRoundId}轮次`, rows: [
      { label: options.find((option) => option.id === metric)?.label ?? '比例', value: `${number(record.value)}%` },
      ...(mode === 'residence' && change != null ? [{ label: '2020→2025轮次', value: `${change >= 0 ? '+' : '−'}${number(Math.abs(change))} 个百分点` }] : []),
      { label: '人群', value: mode === 'physique' ? '全国监测总体' : '7岁及以上' },
    ], note: mode === 'physique' ? '2023修订标准回溯的同口径历轮序列。' : mode === 'residence' ? '2025轮次的时期资料为2024年度。' : '2025轮次为2024年度资料；2015原始年龄口径有差异。' });
  }
  const timePointer = (event: PointerEvent<SVGSVGElement>) => showTimeTip(event.target, event.clientX, event.clientY);
  const timeFocus = (event: FocusEvent<SVGSVGElement>) => { const rect = event.target.getBoundingClientRect(); showTimeTip(event.target, rect.left, rect.bottom); };
  return <section id="trends" className="panel region-trend-panel" aria-labelledby="region-trend-title">
    <div className="panel-heading"><h2 id="region-trend-title">时间比较</h2><button className="source-button" onClick={() => showSources(mode === 'physique' ? ['physique_2025'] : ['fitness_2020', 'fitness_2025'])}><BookOpen size={14} />来源</button></div>
    <div className="region-trend-controls">
      <div className="segmented" aria-label="时间分析主题">
        {([['residence', '城乡两期'], ['fitness', '运动参与'], ['physique', '体质历轮']] as const).map(([key, label]) => <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>)}
      </div>
      <select aria-label="时间比较指标" value={metric} onChange={(event) => mode === 'physique' ? setPhysiqueMetric(event.target.value) : setFitnessMetric(event.target.value)}>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
    </div>
    <div className="region-trend-legend"><span>{mode === 'physique' ? '全国监测总体' : '7岁及以上'} · 比例（%）</span>{mode === 'residence' && <div><span><i className="old-point" />2020</span><span><i className="new-point" />2025轮次</span></div>}</div>
    {mode === 'residence' ? <>
      <svg className="region-trend-chart residence-dumbbell" onPointerMove={timePointer} onPointerLeave={() => setTimeTip(null)} onFocus={timeFocus} onBlur={() => setTimeTip(null)} viewBox="0 0 400 96" role="group" aria-label="城乡两期锻炼比例哑铃图，标注2020与2025轮次及百分点变化">
        {dumbbellX.ticks(4).map((tick) => <g key={tick}><line x1={dumbbellX(tick)} x2={dumbbellX(tick)} y1="12" y2="79" stroke="#eee4d8" strokeDasharray="2 3" /><text x={dumbbellX(tick)} y="94" textAnchor="middle">{tick}%</text></g>)}
        {residence.map((item, index) => {
          const old = item.old?.value;
          const current = item.current?.value;
          const cy = 18 + index * 40;
          const change = old != null && current != null ? current - old : null;
          return <g key={item.key}>
            <text x="8" y={cy + 4}>{item.label}</text>
            {old != null && current != null && <line x1={dumbbellX(old)} x2={dumbbellX(current)} y1={cy} y2={cy} stroke="#cb9c6b" strokeWidth="3" />}
            {([['2020', old], ['2025', current]] as const).map(([year, value]) => value != null && <g key={year} data-point-id={(year === '2020' ? item.old : item.current)?.id}>
              <circle cx={dumbbellX(value)} cy={cy} r="5" fill={year === '2020' ? 'var(--paper)' : '#d76a43'} stroke={year === '2020' ? '#98714c' : '#d76a43'} strokeWidth="2" role="img" tabIndex={0} aria-label={`${item.label}${year}轮次${value}%`}><title>{item.label} · {year}轮次 · {value}%</title></circle>
              <text className="region-trend-value" x={dumbbellX(value)} y={cy + (year === '2020' ? -10 : 19)} textAnchor="middle">{number(value)}%</text>
            </g>)}
            <text className="region-change-value" x="393" y={cy + 4} textAnchor="end">{change == null ? '暂无数据' : `${change < 0 ? '−' : change > 0 ? '+' : ''}${number(Math.abs(change))} 个百分点`}</text>
          </g>;
        })}
      </svg>
      <p className="region-gap-summary">城乡差距 <strong>{oldGap == null ? '—' : number(oldGap)} → {currentGap == null ? '—' : number(currentGap)} 个百分点</strong><span>2020 → 2025轮次</span></p>
    </> : <svg className="region-trend-chart national-history" onPointerMove={timePointer} onPointerLeave={() => setTimeTip(null)} onFocus={timeFocus} onBlur={() => setTimeTip(null)} viewBox="0 0 400 100" role="group" aria-label={mode === 'physique' ? '全国体质六轮历史趋势，按2023修订标准回溯' : '全国运动参与三个调查轮次点估计'}>
      {[0, 50, 100].map((tick) => <g key={tick}><line x1="42" x2="363" y1={percentY(tick)} y2={percentY(tick)} stroke="#eee4d8" strokeDasharray="3 4" /><text x="33" y={percentY(tick) + 4} textAnchor="end">{tick}</text></g>)}
      {mode === 'physique' && <path d={historicPath(historic) ?? ''} fill="none" stroke="#d76a43" strokeWidth="2" />}
      {historic.filter((record) => record.value != null).map((record) => {
        return <g key={record.id} data-point-id={record.id}>
          <circle cx={yearX(Number(record.surveyRoundId))} cy={percentY(record.value!)} r="4" fill={record.surveyRoundId === '2015' ? '#b9a58e' : '#d76a43'} stroke="var(--paper)" strokeWidth="1.5" role="img" tabIndex={0} aria-label={`${record.surveyRoundId}轮次${number(record.value!)}%`}><title>{record.surveyRoundId} · {record.value}%</title></circle>
          <text x={yearX(Number(record.surveyRoundId))} y={percentY(record.value!) - 9} textAnchor="middle" className="region-trend-value">{number(record.value!)}</text>
          <text x={yearX(Number(record.surveyRoundId))} y="96" textAnchor="middle">{record.surveyRoundId}{record.surveyRoundId === '2015' ? '*' : ''}</text>
        </g>;
      })}
    </svg>}
    <ChartTooltip tooltip={timeTip} />
    <p className="chart-note region-time-note">{mode === 'physique' ? '6轮实际监测点 · 2023修订标准同口径回溯。' : mode === 'residence' ? '两期点估计；2025轮次为2024年度资料。' : '* 2015为历史参考，原始年龄口径有差异；2025轮次为2024年度资料。'}</p>
  </section>;
}

export default function RegionPanel({ data }: { data: Data }) {
  const state = useAnalysis();
  const context = CONTEXT[state.topic];
  const [hovered, setHovered] = useState<string | null>(null);
  const [view, setView] = useState<'map' | 'ranking' | 'gap'>('map');
  const [tip, setTip] = useState<ChartTip | null>(null);
  const geography = useMemo(() => ({ ...data.geography, features: data.geography.features.map(orientFeature) }), [data.geography]);
  const projection = useMemo(() => geoMercator().fitExtent([[10, 7], [MAP_WIDTH - 10, MAP_HEIGHT - 8]], geography), [geography]);
  const path = geoPath(projection);
  const sourceRecords = { fitness: data.fitness, activity: data.activity, physique: data.physiqueRates }[state.topic];
  const records = sourceRecords.filter((record) => record.metricId === state.regionMetric && record.group.regionId
    && record.surveyRoundId === (state.topic === 'activity' ? '2018' : '2025')
    && (state.topic !== 'activity' || record.group.sex === state.regionSex));
  const anchors = state.topic === 'physique' ? THREE_ANCHORS : SEVEN_ANCHORS;
  const labels = state.topic === 'physique' ? THREE_LABELS : SEVEN_LABELS;
  const regionName = (id: string) => state.topic === 'physique' ? (THREE_NAMES[id] ?? id) : REGION_NAMES[id];
  const sorted = [...records].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const minimum = Math.min(...records.map((record) => record.value ?? 0));
  const maximum = Math.max(...records.map((record) => record.value ?? 0));
  const intensity = scaleLinear().domain([minimum, maximum]).range([0, 1]).clamp(true);
  const fill = (value: number) => interpolateRgb('#f9d685', '#ed8b61')(intensity(value));
  const selected = records.filter((record) => state.regionIds.includes(record.group.regionId!));
  const focus = records.find((record) => record.group.regionId === hovered) ?? selected[0];
  const selectionDifference = selected.length >= 2 ? Math.max(...selected.map((record) => record.value ?? 0)) - Math.min(...selected.map((record) => record.value ?? 0)) : null;

  const participation = Object.keys(SEVEN_ANCHORS).flatMap((id) => {
    const pair = data.fitness.filter((record) => record.surveyRoundId === '2025' && record.group.regionId === id);
    const weekly = pair.find((record) => record.metricId === 'weekly_exercise')?.value;
    const regular = pair.find((record) => record.metricId === 'regular_exercise')?.value;
    return weekly != null && regular != null ? [{ id, weekly, regular, gap: weekly - regular }] : [];
  }).sort((a, b) => b.gap - a.gap);
  const structureX = scaleLinear().domain([0, 100]).range([51, 280]);
  function showParticipation(item: typeof participation[number], x: number, y: number) {
    setHovered(item.id);
    setTip({ x, y, title: `${REGION_NAMES[item.id]} · 运动参与结构`, rows: [
      { label: '每周至少一次', value: `${number(item.weekly)}%` },
      { label: '经常锻炼', value: `${number(item.regular)}%` },
      { label: '两类比例之差', value: `${number(item.gap)} 个百分点` },
    ], note: '2025轮次（2024年度资料）· 7岁及以上。差值描述群体比例，不是个人转化率。' });
  }
  function showRegionTip(record: PopulationRecord, x: number, y: number) {
    setHovered(record.group.regionId!);
    const pair = participation.find((item) => item.id === record.group.regionId);
    setTip({ x, y, title: `${regionName(record.group.regionId!)} · ${METRIC_OPTIONS[state.topic].find((option) => option.id === state.regionMetric)?.label}`, rows: [
      { label: '比例', value: `${number(record.value!)}%` },
      ...(record.ci95 ? [{ label: '95%置信区间', value: `${number(record.ci95[0])}–${number(record.ci95[1])}%` }] : []),
      ...(state.topic === 'fitness' && pair ? [{ label: '参与与规律之差', value: `${number(pair.gap)} 个百分点` }] : []),
      { label: '统计范围', value: context.population },
    ], note: context.date });
  }

  return <section id="regions" className="panel region-map-panel" aria-labelledby="region-map-title">
      <div className="panel-heading">
        <h2 id="region-map-title"><MapPin size={19} />地区观察</h2>
        <div className="region-header-actions">
          {state.topic === 'activity' ? <select className="region-header-select" aria-label="地区统计性别" value={state.regionSex} onChange={(event) => state.setRegionSex(event.target.value as typeof state.regionSex)}>{(['all', 'female', 'male'] as const).map((sex) => <option key={sex} value={sex}>{sexLabel(sex)}</option>)}</select> : <select className="region-header-select" aria-label="地区指标" value={state.regionMetric} onChange={(event) => state.setRegionMetric(event.target.value)}>{METRIC_OPTIONS[state.topic].map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>}
          <div className="segmented region-display-tabs" aria-label="地区呈现方式"><button aria-pressed={view === 'map'} onClick={() => setView('map')}>地图</button><button aria-pressed={view === 'ranking'} onClick={() => setView('ranking')}>排名</button>{state.topic === 'fitness' && <button aria-pressed={view === 'gap'} onClick={() => setView('gap')}>结构</button>}</div><button className="source-button" onClick={() => state.showSources([context.source])}><BookOpen size={14} />来源</button></div>
      </div>
      <div className="segmented region-topic-tabs" aria-label="地区数据主题">
        {TOPICS.map((topic) => <button key={topic.id} aria-pressed={state.topic === topic.id} onClick={() => { setHovered(null); setTip(null); if (topic.id !== 'fitness' && view === 'gap') setView('map'); state.setTopic(topic.id); }}>{topic.label}</button>)}
      </div>
      <div className="region-context"><span>{context.date}</span><span>{context.population}</span></div>
      {view === 'gap' && <div className="region-structure-view">
        <div className="region-structure-legend"><span><i className="regular-dot" />经常锻炼</span><span><i className="weekly-dot" />每周至少一次</span><span>右侧为比例之差</span></div>
        <svg className="region-structure-chart" viewBox="0 0 400 168" role="group" aria-label="各大区每周参与和经常锻炼比例配对图，按两者差距排序" onPointerLeave={() => setTip(null)}>
          {[0, 25, 50, 75, 100].map((tick) => <g key={tick}><line x1={structureX(tick)} x2={structureX(tick)} y1="20" y2="157" stroke="#eee4d8" strokeDasharray="2 3"/><text x={structureX(tick)} y="12" textAnchor="middle">{tick}%</text></g>)}
          {participation.map((item, index) => {
            const cy = 31 + index * 20;
            const active = state.regionIds.includes(item.id);
            return <g key={item.id} className="region-structure-row" role="button" tabIndex={0} aria-pressed={active}
              aria-label={`${REGION_NAMES[item.id]}，每周参与${number(item.weekly)}%，经常锻炼${number(item.regular)}%，差${number(item.gap)}个百分点`}
              onClick={(event) => state.toggleRegion(item.id, event.shiftKey || event.ctrlKey || event.metaKey)}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); state.toggleRegion(item.id, event.shiftKey); } }}
              onPointerMove={(event) => showParticipation(item, event.clientX, event.clientY)} onPointerLeave={() => { setTip(null); setHovered(null); }}
              onFocus={(event) => { const rect = event.currentTarget.getBoundingClientRect(); showParticipation(item, rect.left + rect.width / 2, rect.top); }} onBlur={() => { setTip(null); setHovered(null); }}>
              <rect x="0" y={cy - 9} width="399" height="19" rx="4" fill={active ? '#f9e2cb' : hovered === item.id ? '#f8eee1' : 'transparent'} />
              <text x="4" y={cy + 4}>{REGION_NAMES[item.id]}</text>
              <line x1={structureX(item.regular)} x2={structureX(item.weekly)} y1={cy} y2={cy} stroke="#d7bc99" strokeWidth="3" />
              <circle cx={structureX(item.regular)} cy={cy} r="4" fill="#c85c36" />
              <circle cx={structureX(item.weekly)} cy={cy} r="4" fill="#fffdf9" stroke="#9e7549" strokeWidth="1.8" />
              <text x="393" y={cy + 4} textAnchor="end">{number(item.gap)} 个百分点</text>
            </g>;
          })}
        </svg>
        <p className="region-structure-note">同源、同人群的两类比例差；不表示个人流失率。</p>
      </div>}
      <div className="region-ranking" hidden={view !== 'ranking'} aria-label="地区比例排名">
        {sorted.map((record) => {
          const id = record.group.regionId!;
          const active = state.regionIds.includes(id);
          return <button key={record.id} className={`region-rank-row${active ? ' is-selected' : ''}`} aria-pressed={active}
            onClick={(event) => state.toggleRegion(id, event.shiftKey || event.ctrlKey || event.metaKey)}
            onPointerMove={(event) => showRegionTip(record, event.clientX, event.clientY)} onPointerLeave={() => { setHovered(null); setTip(null); }} onFocus={(event) => { const rect = event.currentTarget.getBoundingClientRect(); showRegionTip(record, rect.left, rect.bottom); }} onBlur={() => { setHovered(null); setTip(null); }}>
            <span className="region-rank-name">{regionName(id)}</span>
            <span className="region-rank-track"><span className="region-rank-bar" style={{ width: `${record.value ?? 0}%`, backgroundColor: active ? '#de7149' : fill(record.value ?? 0) }} />
              {record.ci95 && <span className="region-rank-ci" style={{ left: `${record.ci95[0]}%`, width: `${record.ci95[1] - record.ci95[0]}%` }} />}
            </span><strong>{number(record.value ?? 0)}<small>%</small></strong>
          </button>;
        })}
      </div>
      <div className="region-map-space" hidden={view !== 'map'}><div className="region-map-wrap">
        <svg className="region-china-map" viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} role="img" aria-label="中国行政区底图，大区标记显示该区统计值">
          {geography.features.map((feature, index) => <path key={`${feature.properties.adcode}-${index}`} d={path(feature) ?? ''} fill="#ead9c4" stroke="#c5af95" strokeWidth=".7" strokeLinejoin="round"><title>{feature.properties.name || '附属边界'}</title></path>)}
          {records.map((record) => {
            const id = record.group.regionId!;
            const anchor = anchors[id] && projection(anchors[id]);
            const label = labels[id];
            return anchor && label ? <g key={`leader-${id}`} aria-hidden="true">
              <line x1={anchor[0]} y1={anchor[1]} x2={label[0]} y2={label[1]} stroke="#b9977b" strokeWidth="1" />
              <circle cx={anchor[0]} cy={anchor[1]} r="2.5" fill="#b46c43" />
            </g> : null;
          })}
        </svg>
        {records.map((record) => {
          const id = record.group.regionId!;
          const coordinates = anchors[id];
          if (!coordinates) return null;
          const position = labels[id] ?? projection(coordinates);
          if (!position) return null;
          const active = state.regionIds.includes(id);
          return <button key={record.id} className={`region-map-marker${active ? ' is-selected' : ''}${hovered === id ? ' is-hovered' : ''}`}
            style={{ left: `${position[0] / MAP_WIDTH * 100}%`, top: `${position[1] / MAP_HEIGHT * 100}%`, backgroundColor: fill(record.value ?? 0) }}
            aria-pressed={active} aria-label={`${regionName(id)}，${number(record.value ?? 0)}%，点击选择地区`}
            onClick={(event) => state.toggleRegion(id, event.shiftKey || event.ctrlKey || event.metaKey)}
            onPointerMove={(event) => showRegionTip(record, event.clientX, event.clientY)} onPointerLeave={() => { setHovered(null); setTip(null); }} onFocus={(event) => { const rect = event.currentTarget.getBoundingClientRect(); showRegionTip(record, rect.left, rect.bottom); }} onBlur={() => { setHovered(null); setTip(null); }}>
            <span>{regionName(id)}</span><strong>{number(record.value ?? 0)}<small>%</small></strong>
          </button>;
        })}
      </div>
      </div>
      <div className="region-map-meta"><div className="region-map-key" hidden={view !== 'map'}><span>{number(minimum)}%</span><i /><span>{number(maximum)}%</span><span className="region-map-key-label">{state.topic === 'activity' ? '活动不足率' : '人数比例'}</span></div>
      <div className="region-selection-toolbar">
        <span><MousePointer2 size={13} />{state.regionIds.length ? `已选${state.regionIds.length}个地区` : '点击选择地区'}</span>
        <div><button className="region-multi-button" aria-pressed={state.multiSelect} onClick={state.setMultiSelect}>多选</button>
          {state.regionIds.length > 0 && <button className="region-clear-button" onClick={state.clearRegions} aria-label="清除地区选择"><X size={13} /></button>}</div>
      </div>
      </div>
      <div className="region-focus-details" hidden={view === 'gap' || (!focus && selectionDifference === null && state.topic !== 'activity')} aria-live="polite">
        {selectionDifference !== null
          ? <span>{view === 'gap' ? `所选地区${METRIC_OPTIONS.fitness.find((option) => option.id === state.regionMetric)?.label}最大差距` : '所选地区最大差距'} <strong>{number(selectionDifference)} 个百分点</strong></span>
          : focus
            ? <span><strong>{regionName(focus.group.regionId!)} {number(focus.value ?? 0)}%</strong>{focus.ci95 ? ` · 95%CI ${number(focus.ci95[0])}–${number(focus.ci95[1])}%` : ' · 大区统计'}</span>
            : <span>{state.topic === 'activity' ? '排名视图含95%置信区间' : '点击标记或排名比较大区'}</span>}
      </div>
      <ChartTooltip tooltip={tip} />
      <p className="chart-note" hidden={view === 'gap'}>{state.topic === 'physique' ? '大区统计 · 各分区为样本原始计算率' : '大区统计 · 省界仅作定位 · 覆盖大陆31省份'}</p>
  </section>;
}
