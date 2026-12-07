import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent } from 'react';
import { geoArea, geoMercator, geoPath, interpolateRgb, line, scaleLinear } from 'd3';
import type { MultiLineString, Position } from 'geojson';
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
const THREE_NAMES: Record<string, string> = { east: '东部', central: '中部', west: '西部' };

const SEVEN_ANCHORS: Record<string, [number, number]> = {
  north: [115, 41], northeast: [128, 46], east: [120, 31],
  central: [111.5, 31.5], south: [112, 23.4], southwest: [101, 28], northwest: [91, 40],
};
const THREE_ANCHORS: Record<string, [number, number]> = {
  east: [119.5, 31.5], central: [111.5, 34.5], west: [96, 34],
};

// All perimeter callout anchors stay outside mainland province bounds ([92..408, 7..315] in 500x325 viewBox)
const SEVEN_LABELS: Record<string, [number, number]> = {
  northwest: [66, 96],
  southwest: [70, 224],
  north: [256, 26],
  northeast: [434, 56],
  east: [434, 142],
  central: [434, 206],
  south: [364, 288],
};
const THREE_LABELS: Record<string, [number, number]> = {
  west: [68, 152],
  central: [256, 28],
  east: [434, 162],
};

// Mainland 31 provinces adcode -> 7-region and east-central-west mappings.
// HK (810000), MO (820000), TW (710000) remain unmapped (neutral fill); 100000_JD is auxiliary maritime boundary.
const SEVEN_PROVINCE_REGION: Record<string, string> = {
  '110000': 'north', '120000': 'north', '130000': 'north', '140000': 'north', '150000': 'north',
  '210000': 'northeast', '220000': 'northeast', '230000': 'northeast',
  '310000': 'east', '320000': 'east', '330000': 'east', '340000': 'east', '350000': 'east', '360000': 'east', '370000': 'east',
  '410000': 'central', '420000': 'central', '430000': 'central',
  '440000': 'south', '450000': 'south', '460000': 'south',
  '500000': 'southwest', '510000': 'southwest', '520000': 'southwest', '530000': 'southwest', '540000': 'southwest',
  '610000': 'northwest', '620000': 'northwest', '630000': 'northwest', '640000': 'northwest', '650000': 'northwest',
};

const THREE_PROVINCE_REGION: Record<string, string> = {
  '110000': 'east', '120000': 'east', '130000': 'east', '210000': 'east',
  '310000': 'east', '320000': 'east', '330000': 'east', '350000': 'east',
  '370000': 'east', '440000': 'east', '460000': 'east',
  '140000': 'central', '220000': 'central', '230000': 'central', '340000': 'central',
  '360000': 'central', '410000': 'central', '420000': 'central', '430000': 'central',
  '150000': 'west', '450000': 'west', '500000': 'west', '510000': 'west',
  '520000': 'west', '530000': 'west', '540000': 'west', '610000': 'west',
  '620000': 'west', '630000': 'west', '640000': 'west', '650000': 'west',
};

const METRIC_OPTIONS: Record<Topic, { id: string; label: string }[]> = {
  fitness: [{ id: 'regular_exercise', label: '经常锻炼' }, { id: 'weekly_exercise', label: '每周至少一次' }],
  activity: [{ id: 'insufficient_activity', label: '身体活动不足' }],
  physique: [{ id: 'physique_pass_rate', label: '体质合格率' }, { id: 'physique_good_rate', label: '体质优良率' }],
};

const TOPICS: { id: Topic; label: string }[] = [
  { id: 'fitness', label: '运动参与' },
  { id: 'activity', label: '活动不足' },
  { id: 'physique', label: '体质达标' },
];

const CONTEXT: Record<Topic, { source: string; shortMeta: string; population: string; date: string }> = {
  fitness: { source: 'fitness_2025', shortMeta: '2025 · 7岁+ · 七大区', population: '7岁及以上 · 七大区', date: '2025轮次 · 2024年度资料' },
  activity: { source: 'activity_2018', shortMeta: '2018 · 18岁+ · 七大区', population: '18岁及以上 · 七大区', date: '2018年调查' },
  physique: { source: 'physique_2025', shortMeta: '2025 · 监测总体 · 三分区', population: '监测总体 · 东中西三分区', date: '2025年监测' },
};

const TOPIC_THEME: Record<Topic, {
  stops: [string, string, string];
  solid: string;
  emphasis: string;
  directionText: string;
}> = {
  fitness: {
    stops: ['#f6e3be', '#e5a163', '#c85a32'],
    solid: '#c85a32',
    emphasis: '#6a2810',
    directionText: '越高参与越高',
  },
  activity: {
    stops: ['#f6e5e3', '#d98284', '#9e3547'],
    solid: '#a63a4c',
    emphasis: '#5c1824',
    directionText: '越高不足越严重',
  },
  physique: {
    stops: ['#e2eadf', '#8ab096', '#346b54'],
    solid: '#346b54',
    emphasis: '#1c4232',
    directionText: '越高达标越高',
  },
};

const DIR_UP_COLOR = '#c85a32';
const DIR_DOWN_COLOR = '#4d738a';
const MAP_WIDTH = 500;
const MAP_HEIGHT = 325;

function useContainerSize<T extends HTMLElement>(fallbackWidth = 380, fallbackHeight = 120) {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: fallbackWidth, height: fallbackHeight });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = (w: number, h: number) => {
      if (w <= 0 || h <= 0) return;
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    const rect = el.getBoundingClientRect();
    update(Math.round(rect.width), Math.round(rect.height));

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(Math.round(entry.contentRect.width), Math.round(entry.contentRect.height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return [ref, size] as const;
}

function getProvinceRegionId(adcode: string | number, topic: Topic): string | null {
  const code = String(adcode);
  return topic === 'physique' ? (THREE_PROVINCE_REGION[code] ?? null) : (SEVEN_PROVINCE_REGION[code] ?? null);
}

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

function nicePercentDomain(values: number[], pad = 4, minSpan = 15): [number, number] {
  if (!values.length) return [0, 100];
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  let lo = Math.max(0, Math.floor((rawMin - pad) / 5) * 5);
  let hi = Math.min(100, Math.ceil((rawMax + pad) / 5) * 5);
  if (hi - lo < minSpan) {
    const mid = (lo + hi) / 2;
    lo = Math.max(0, Math.floor((mid - minSpan / 2) / 5) * 5);
    hi = Math.min(100, lo + minSpan);
    if (hi - lo < minSpan) lo = Math.max(0, hi - minSpan);
  }
  return [lo, hi];
}

function formatSignedPp(value: number, compact = false) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${number(Math.abs(value))}${compact ? '' : ' pp'}`;
}

function niceEvenTicks(lo: number, hi: number): number[] {
  const span = hi - lo;
  const step = span <= 20 ? 5 : span <= 45 ? 10 : 15;
  const first = Math.ceil(lo / step) * step;
  const ticks: number[] = [];
  for (let v = first; v <= hi; v += step) ticks.push(v);
  return ticks;
}

function flipTooltipX(container: HTMLElement | null, x: number) {
  const rect = container?.getBoundingClientRect();
  return rect && x > rect.left + rect.width * 0.5 ? Math.max(8, x - 280) : x;
}

export function ContextTrend({ data }: { data: Data }) {
  const topic = useAnalysis((state) => state.topic);
  const regionMetric = useAnalysis((state) => state.regionMetric);
  const showSources = useAnalysis((state) => state.showSources);

  const [mode, setMode] = useState<'residence' | 'fitness' | 'physique'>('residence');
  const [fitnessMetric, setFitnessMetric] = useState('regular_exercise');
  const [physiqueMetric, setPhysiqueMetric] = useState('physique_pass_rate');
  const [timeTip, setTimeTip] = useState<ChartTip | null>(null);

  const arrowUpId = useId();
  const arrowDownId = useId();
  const trendSectionRef = useRef<HTMLElement>(null);
  const [trendWrapRef, trendSize] = useContainerSize<HTMLDivElement>(380, 96);

  const prevTopicRef = useRef(topic);
  const prevMetricRef = useRef(regionMetric);

  useEffect(() => {
    const topicChanged = prevTopicRef.current !== topic;
    const metricChanged = prevMetricRef.current !== regionMetric;
    prevTopicRef.current = topic;
    prevMetricRef.current = regionMetric;

    if (!topicChanged && !metricChanged) return;

    if (topic === 'physique') {
      setMode('physique');
      if (regionMetric === 'physique_pass_rate' || regionMetric === 'physique_good_rate') {
        setPhysiqueMetric(regionMetric);
      }
    } else if (topic === 'fitness') {
      if (regionMetric === 'regular_exercise' || regionMetric === 'weekly_exercise') {
        setFitnessMetric(regionMetric);
      }
      if (topicChanged) {
        setMode((current) => (current === 'physique' ? 'residence' : current));
      }
    }
  }, [topic, regionMetric]);

  const metric = mode === 'physique' ? physiqueMetric : fitnessMetric;
  const options = mode === 'physique' ? METRIC_OPTIONS.physique : METRIC_OPTIONS.fitness;

  const national = useMemo(
    () => (mode === 'physique' ? data.physiqueRates : data.fitness).filter(
      (record) => record.metricId === metric
        && !record.group.regionId && !record.group.residence
        && (mode === 'physique'
          ? record.group.population === 'monitored_population' && record.group.sex === 'all'
          : record.group.sex === 'all' && record.group.ageMin === 7 && record.group.ageMax === null),
    ),
    [data.fitness, data.physiqueRates, metric, mode],
  );

  const residence = useMemo(
    () => ['urban', 'rural'].map((key) => ({
      key,
      label: key === 'urban' ? '城镇' : '乡村',
      old: data.fitness.find((record) => record.metricId === metric && record.group.residence === key && record.surveyRoundId === '2020' && (record.group.sex == null || record.group.sex === 'all')),
      current: data.fitness.find((record) => record.metricId === metric && record.group.residence === key && record.surveyRoundId === '2025' && (record.group.sex == null || record.group.sex === 'all')),
    })),
    [data.fitness, metric],
  );

  const chartW = Math.max(240, trendSize.width);
  const chartH = Math.max(84, trendSize.height);
  const compactWidth = chartW < 310;

  const historic = useMemo(
    () => [...national]
      .filter((record): record is PopulationRecord & { value: number } => record.value != null)
      .sort((a, b) => Number(a.surveyRoundId) - Number(b.surveyRoundId)),
    [national],
  );
  const rec2020 = historic.find((record) => record.surveyRoundId === '2020');
  const rec2025 = historic.find((record) => record.surveyRoundId === '2025');
  const firstHist = historic[0];
  const lastHist = historic[historic.length - 1];

  const dumbbellValues = [
    ...residence.flatMap((item) => [item.old?.value, item.current?.value]),
    rec2025?.value,
  ].filter((value): value is number => value != null);
  const [dumbbellLo, dumbbellHi] = nicePercentDomain(dumbbellValues, 3, 15);
  const dumbbellLeft = 42;
  const dumbbellRight = compactWidth ? chartW - 46 : chartW - 64;
  const dumbbellX = scaleLinear().domain([dumbbellLo, dumbbellHi]).range([dumbbellLeft, dumbbellRight]);

  const [histLo, histHi] = nicePercentDomain(historic.map((record) => record.value), 3, 15);
  const yearX = scaleLinear().domain([mode === 'physique' ? 2000 : 2015, 2025]).range([40, chartW - 22]);
  const percentY = scaleLinear().domain([histLo, histHi]).range([chartH - 22, 20]);
  const yTicks = niceEvenTicks(histLo, histHi);

  const trendColor = mode === 'physique' ? '#346b54' : DIR_UP_COLOR;
  const historicPath = line<PopulationRecord & { value: number }>()
    .x((record) => yearX(Number(record.surveyRoundId)))
    .y((record) => percentY(record.value));

  const histDelta = mode === 'fitness'
    ? (rec2020 && rec2025 ? { label: '2020→2025', diff: rec2025.value - rec2020.value } : null)
    : (firstHist && lastHist && firstHist !== lastHist ? { label: `${firstHist.surveyRoundId}→${lastHist.surveyRoundId}`, diff: lastHist.value - firstHist.value } : null);

  const oldGap = residence[0].old?.value != null && residence[1].old?.value != null ? residence[0].old.value - residence[1].old.value : null;
  const currentGap = residence[0].current?.value != null && residence[1].current?.value != null ? residence[0].current.value - residence[1].current.value : null;
  const gapDelta = oldGap != null && currentGap != null ? currentGap - oldGap : null;

  function showTimeTip(target: EventTarget, x: number, y: number) {
    const id = target instanceof Element ? target.closest('[data-point-id]')?.getAttribute('data-point-id') : null;
    const record = [...data.fitness, ...data.physiqueRates].find((item) => item.id === id);
    if (!record || record.value == null) { setTimeTip(null); return; }
    const label = record.group.residence === 'urban' ? '城镇' : record.group.residence === 'rural' ? '乡村' : '全国';
    const pair = residence.find((item) => item.key === record.group.residence);
    const change = pair?.old?.value != null && pair.current?.value != null ? pair.current.value - pair.old.value : null;
    const populationText = mode === 'physique'
      ? '全国监测总体'
      : mode === 'fitness' && record.surveyRoundId === '2015'
        ? '原始口径与2020/2025不同'
        : '7岁及以上';
    setTimeTip({
      x: flipTooltipX(trendSectionRef.current, x),
      y,
      title: `${label} · ${record.surveyRoundId}轮次`,
      rows: [
        { label: options.find((option) => option.id === metric)?.label ?? '比例', value: `${number(record.value)}%` },
        ...(mode === 'residence' && change != null ? [{ label: '2020→2025轮次', value: `${change >= 0 ? '+' : '−'}${number(Math.abs(change))} 个百分点` }] : []),
        { label: '人群', value: populationText },
      ],
      note: mode === 'physique'
        ? '2023修订标准回溯的同口径历轮序列。'
        : mode === 'residence'
          ? '2025轮次的时期资料为2024年度。'
          : '2025轮次为2024年度资料；2015原始年龄口径有差异。',
    });
  }

  const timePointer = (event: PointerEvent<SVGSVGElement>) => showTimeTip(event.target, event.clientX, event.clientY);
  const timeFocus = (event: FocusEvent<SVGSVGElement>) => {
    const rect = event.target.getBoundingClientRect();
    showTimeTip(event.target, rect.left, rect.bottom);
  };

  const trendThemeStyle = { '--t-solid': trendColor } as CSSProperties;
  const hasTruncatedAxis = mode === 'residence' ? dumbbellLo > 0 : histLo > 0;
  const axisSuffix = hasTruncatedAxis ? (mode === 'residence' ? ' · 横轴未从0起' : ' · 纵轴未从0起') : '';
  const trendNote = mode === 'physique'
    ? `6轮实际监测点 · 2023修订标准同口径回溯${axisSuffix}`
    : mode === 'residence'
      ? `两期点估计 · 2025轮次为2024年度资料${axisSuffix}`
      : `* 2015原始年龄口径有差异，未与2020连线 · 2025为2024年度资料${axisSuffix}`;

  return (
    <section
      id="trends"
      ref={trendSectionRef}
      className="panel region-trend-panel"
      aria-labelledby="region-trend-title"
      style={trendThemeStyle}
    >
      <div className="panel-heading">
        <h2 id="region-trend-title">时间比较</h2>
        <div className="region-trend-heading-right">
          <div className="region-inline-pills" role="group" aria-label="时间比较指标">
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={metric === option.id}
                onClick={() => (mode === 'physique' ? setPhysiqueMetric(option.id) : setFitnessMetric(option.id))}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            className="source-button"
            aria-label="查看时间比较数据来源"
            onClick={() => showSources(mode === 'physique' ? ['physique_2025'] : ['fitness_2020', 'fitness_2025'])}
          >
            <BookOpen size={14} /><span>来源</span>
          </button>
        </div>
      </div>

      <div className="region-trend-controls">
        <div className="segmented" aria-label="时间分析主题">
          {([['residence', '城乡两期'], ['fitness', '运动参与'], ['physique', '体质历轮']] as const).map(([key, label]) => (
            <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>
          ))}
        </div>
        <div className="region-trend-legend">
          {mode === 'residence' ? (
            <div>
              <span><i className="old-point" />2020</span>
              <span><i className="new-point is-up" />2025上升</span>
              <span><i className="new-point is-down" />2025下降</span>
            </div>
          ) : (
            <span className="region-trend-scope">
              {mode === 'physique' ? '全国监测总体 · %' : '7岁及以上 · %'}
              {histDelta && (
                <span className={`region-delta-text ${histDelta.diff >= 0 ? 'is-up' : 'is-down'}`}>
                  {histDelta.label} {formatSignedPp(histDelta.diff)}
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      <div ref={trendWrapRef} className="region-trend-chart-wrap">
        {mode === 'residence' ? (
          <svg
            className="region-trend-chart residence-dumbbell"
            width={chartW}
            height={chartH}
            viewBox={`0 0 ${chartW} ${chartH}`}
            onPointerMove={timePointer}
            onPointerLeave={() => setTimeTip(null)}
            onFocus={timeFocus}
            onBlur={() => setTimeTip(null)}
            role="group"
            aria-label="城乡两期锻炼比例哑铃图，标注2020与2025轮次及百分点变化"
          >
            <defs>
              <marker id={arrowUpId} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto">
                <path d="M1,1.5 L6.5,4 L1,6.5 z" fill={DIR_UP_COLOR} />
              </marker>
              <marker id={arrowDownId} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto">
                <path d="M1,1.5 L6.5,4 L1,6.5 z" fill={DIR_DOWN_COLOR} />
              </marker>
            </defs>
            {dumbbellX.ticks(4).map((tick) => (
              <g key={tick}>
                <line x1={dumbbellX(tick)} x2={dumbbellX(tick)} y1="15" y2={chartH - 16} stroke="#eee4d8" strokeDasharray="2 3" />
                <text x={dumbbellX(tick)} y={chartH - 4} textAnchor="middle">{tick}%</text>
              </g>
            ))}
            {rec2025 && (
              <g aria-hidden="true">
                <line
                  x1={dumbbellX(rec2025.value)}
                  x2={dumbbellX(rec2025.value)}
                  y1="14"
                  y2={chartH - 16}
                  stroke="#8e7c6d"
                  strokeWidth="1.15"
                  strokeDasharray="3 3"
                  opacity="0.65"
                />
                <text x={dumbbellX(rec2025.value)} y="10" textAnchor="middle" className="region-national-label" fill="#7c6858">
                  2025全国 {number(rec2025.value)}%
                </text>
              </g>
            )}
            {residence.map((item, index) => {
              const old = item.old?.value;
              const current = item.current?.value;
              const rowSpan = Math.max(28, (chartH - 34) / 2);
              const cy = 19 + rowSpan * (index + 0.48);
              const change = old != null && current != null ? current - old : null;
              const isUp = change == null || change >= 0;
              const dirColor = isUp ? DIR_UP_COLOR : DIR_DOWN_COLOR;
              const xOld = old != null ? dumbbellX(old) : null;
              const xNew = current != null ? dumbbellX(current) : null;
              const shorten = xOld != null && xNew != null && Math.abs(xNew - xOld) > 9 ? (xNew > xOld ? -5.5 : 5.5) : 0;

              return (
                <g key={item.key}>
                  <text x="4" y={cy + 3.5} className="region-dumbbell-label">{item.label}</text>
                  {xOld != null && xNew != null && (
                    <line
                      x1={xOld}
                      x2={xNew + shorten}
                      y1={cy}
                      y2={cy}
                      stroke={dirColor}
                      strokeWidth="2.4"
                      markerEnd={Math.abs(xNew - xOld) > 9 ? `url(#${isUp ? arrowUpId : arrowDownId})` : undefined}
                    />
                  )}
                  {([['2020', old], ['2025', current]] as const).map(([year, value]) => {
                    if (value == null) return null;
                    const cx = dumbbellX(value);
                    const isNew = year === '2025';
                    const labelY = isNew ? cy + 15 : cy - 8;
                    return (
                      <g key={year} data-point-id={(isNew ? item.current : item.old)?.id}>
                        <circle
                          cx={cx}
                          cy={cy}
                          r={isNew ? 4.6 : 4}
                          fill={isNew ? dirColor : 'var(--paper)'}
                          stroke={isNew ? dirColor : '#8e6b4a'}
                          strokeWidth="1.8"
                          role="img"
                          tabIndex={0}
                          aria-label={`${item.label}${year}轮次${value}%`}
                        >
                          <title>{item.label} · {year}轮次 · {value}%</title>
                        </circle>
                        <text className={isNew ? 'region-trend-value' : 'region-trend-old-value'} x={cx} y={labelY} textAnchor="middle">
                          {number(value)}%
                        </text>
                      </g>
                    );
                  })}
                  {change != null ? (
                    <text className="region-change-plain" x={chartW - 4} y={cy + 3.5} textAnchor="end" fill={dirColor}>
                      {formatSignedPp(change, compactWidth)}
                    </text>
                  ) : (
                    <text className="region-change-value" x={chartW - 4} y={cy + 3.5} textAnchor="end">暂无</text>
                  )}
                </g>
              );
            })}
          </svg>
        ) : (
          <svg
            className="region-trend-chart national-history"
            width={chartW}
            height={chartH}
            viewBox={`0 0 ${chartW} ${chartH}`}
            onPointerMove={timePointer}
            onPointerLeave={() => setTimeTip(null)}
            onFocus={timeFocus}
            onBlur={() => setTimeTip(null)}
            role="group"
            aria-label={mode === 'physique' ? '全国体质六轮历史趋势，按2023修订标准回溯' : '全国运动参与三个调查轮次点估计'}
          >
            {yTicks.map((tick) => (
              <g key={tick}>
                <line x1="36" x2={chartW - 14} y1={percentY(tick)} y2={percentY(tick)} stroke="#eee4d8" strokeDasharray="3 4" />
                <text x="32" y={percentY(tick) + 3.5} textAnchor="end">{tick}%</text>
              </g>
            ))}
            {mode === 'physique' ? (
              <path d={historicPath(historic) ?? ''} fill="none" stroke={trendColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <>
                <g aria-hidden="true">
                  <line x1={yearX(2017.5)} x2={yearX(2017.5)} y1="14" y2={chartH - 18} stroke="#dfd2c3" strokeDasharray="2 3" />
                  <text x={yearX(2017.5)} y="11" textAnchor="middle" className="region-axis-origin-note">口径变化</text>
                </g>
                {rec2020 && rec2025 && (
                  <line
                    x1={yearX(2020)} y1={percentY(rec2020.value)}
                    x2={yearX(2025)} y2={percentY(rec2025.value)}
                    stroke={trendColor} strokeWidth="2.4" strokeLinecap="round"
                  />
                )}
              </>
            )}
            {historic.map((record) => {
              const is2015 = mode === 'fitness' && record.surveyRoundId === '2015';
              const cx = yearX(Number(record.surveyRoundId));
              const cy = percentY(record.value);
              return (
                <g key={record.id} data-point-id={record.id}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={is2015 ? 4 : 4.6}
                    fill={is2015 ? 'var(--paper)' : trendColor}
                    stroke={is2015 ? '#9e886f' : 'var(--paper)'}
                    strokeWidth={is2015 ? 1.8 : 1.6}
                    role="img"
                    tabIndex={0}
                    aria-label={`${record.surveyRoundId}轮次${number(record.value)}%`}
                  >
                    <title>{record.surveyRoundId} · {record.value}%</title>
                  </circle>
                  <text x={cx} y={cy - 8} textAnchor="middle" className={is2015 ? 'region-trend-old-value' : 'region-trend-value'}>
                    {number(record.value)}%
                  </text>
                  <text x={cx} y={chartH - 5} textAnchor="middle">{record.surveyRoundId}{is2015 ? '*' : ''}</text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {mode === 'residence' && (
        <div className="region-gap-summary">
          <span>城乡差距</span>
          <strong>{oldGap == null ? '—' : number(oldGap)} → {currentGap == null ? '—' : number(currentGap)} 个百分点</strong>
          {gapDelta != null && (
            <span className={`region-gap-delta ${gapDelta >= 0 ? 'is-up' : 'is-down'}`}>
              {gapDelta >= 0 ? `+${number(gapDelta)} pp 扩大` : `−${number(Math.abs(gapDelta))} pp 缩小`}
            </span>
          )}
        </div>
      )}

      <ChartTooltip tooltip={timeTip} />
      <p className="chart-note region-time-note" title={trendNote}>{trendNote}</p>
    </section>
  );
}

export default function RegionPanel({ data }: { data: Data }) {
  const state = useAnalysis();
  const context = CONTEXT[state.topic];
  const theme = TOPIC_THEME[state.topic];
  const [hovered, setHovered] = useState<string | null>(null);
  const [probe, setProbe] = useState<{ id?: string; province: string } | null>(null);
  const [view, setView] = useState<'map' | 'ranking' | 'gap'>('map');
  const [tip, setTip] = useState<ChartTip | null>(null);

  const panelRef = useRef<HTMLElement>(null);
  const [rankWrapRef, rankSize] = useContainerSize<HTMLDivElement>(380, 190);
  const [structWrapRef, structSize] = useContainerSize<HTMLDivElement>(380, 166);

  const geography = useMemo(
    () => ({ ...data.geography, features: data.geography.features.map(orientFeature) }),
    [data.geography],
  );
  const projection = useMemo(
    () => geoMercator().fitExtent([[10, 7], [MAP_WIDTH - 10, MAP_HEIGHT - 8]], geography),
    [geography],
  );
  const path = useMemo(() => geoPath(projection), [projection]);

  const regionBorder = useMemo(() => {
    const owners = new Map<string, Set<string>>();
    const segments = new Map<string, [Position, Position]>();
    for (const feature of geography.features) {
      const rid = getProvinceRegionId(feature.properties.adcode, state.topic);
      if (!rid) continue;
      const geometry = feature.geometry;
      const polygons = geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates
          : [];
      for (const polygon of polygons) {
        for (const ring of polygon) {
          for (let i = 1; i < ring.length; i += 1) {
            const p1 = ring[i - 1];
            const p2 = ring[i];
            const key = [p1, p2].map((pt) => `${pt[0].toFixed(4)},${pt[1].toFixed(4)}`).sort().join('|');
            let set = owners.get(key);
            if (!set) {
              set = new Set();
              owners.set(key, set);
              segments.set(key, [p1, p2]);
            }
            set.add(rid);
          }
        }
      }
    }
    const interRegionLines: Position[][] = [];
    for (const [key, set] of owners) {
      if (set.size > 1) {
        const seg = segments.get(key);
        if (seg) interRegionLines.push(seg);
      }
    }
    const multiLine: MultiLineString = { type: 'MultiLineString', coordinates: interRegionLines };
    return path(multiLine) ?? '';
  }, [geography, path, state.topic]);

  const sourceRecords = { fitness: data.fitness, activity: data.activity, physique: data.physiqueRates }[state.topic];

  const records = useMemo(() => {
    const filtered = sourceRecords.filter(
      (record) => record.metricId === state.regionMetric
        && Boolean(record.group.regionId)
        && record.value != null
        && !record.group.residence
        && record.surveyRoundId === (state.topic === 'activity' ? '2018' : '2025')
        && (state.topic === 'activity'
          ? record.group.sex === state.regionSex
          : state.topic === 'fitness'
            ? record.group.sex === 'all' && record.group.ageMin === 7 && record.group.ageMax === null
            : (record.group.sex == null || record.group.sex === 'all')),
    );
    const ids = filtered.map((record) => record.group.regionId);
    console.assert(new Set(ids).size === ids.length, 'Duplicate regionId in RegionPanel records');
    return filtered;
  }, [sourceRecords, state.topic, state.regionMetric, state.regionSex]);

  const natComparable = state.topic !== 'physique';
  const nationalRecord = useMemo(() => {
    if (state.topic === 'fitness') {
      return data.fitness.find(
        (record) => record.metricId === state.regionMetric
          && record.surveyRoundId === '2025'
          && !record.group.regionId && !record.group.residence
          && record.group.sex === 'all' && record.group.ageMin === 7 && record.group.ageMax === null,
      ) ?? null;
    }
    if (state.topic === 'activity') {
      return data.activity.find(
        (record) => record.metricId === 'insufficient_activity'
          && record.surveyRoundId === '2018'
          && !record.group.regionId && !record.group.residence
          && !record.group.sedentaryHours && !record.group.shortSleep
          && !record.group.education && !record.group.incomeCny && !record.group.occupation
          && record.group.sex === state.regionSex && record.group.ageMin === 18 && record.group.ageMax === null,
      ) ?? null;
    }
    return data.physiqueRates.find(
      (record) => record.metricId === state.regionMetric
        && record.surveyRoundId === '2025'
        && !record.group.regionId && !record.group.residence
        && record.group.population === 'monitored_population'
        && record.group.sex === 'all',
    ) ?? null;
  }, [data, state.topic, state.regionMetric, state.regionSex]);

  const recordByRegion = useMemo(
    () => new Map(records.map((record) => [record.group.regionId!, record])),
    [records],
  );

  const anchors = state.topic === 'physique' ? THREE_ANCHORS : SEVEN_ANCHORS;
  const labels = state.topic === 'physique' ? THREE_LABELS : SEVEN_LABELS;
  const regionName = (id: string) => (state.topic === 'physique' ? (THREE_NAMES[id] ?? id) : (REGION_NAMES[id] ?? id));

  const sorted = useMemo(
    () => [...records].sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity)),
    [records],
  );

  const values = records.map((record) => record.value).filter((value): value is number => value != null);
  const minimum = values.length ? Math.min(...values) : 0;
  const maximum = values.length ? Math.max(...values) : 100;

  const [colorLo, colorHi] = nicePercentDomain(values, 2, 10);
  const intensity = scaleLinear().domain([colorLo, colorHi === colorLo ? colorLo + 1 : colorHi]).range([0, 1]).clamp(true);
  const colorInterpolator = scaleLinear<string>()
    .domain([0, 0.5, 1])
    .range(theme.stops)
    .interpolate(interpolateRgb);
  const fill = (value: number) => colorInterpolator(intensity(value));
  const minMarkerPct = Math.max(0, Math.min(100, ((minimum - colorLo) / (colorHi - colorLo || 1)) * 100));
  const maxMarkerPct = Math.max(0, Math.min(100, ((maximum - colorLo) / (colorHi - colorLo || 1)) * 100));

  const selected = records.filter((record) => state.regionIds.includes(record.group.regionId!));
  const selectionSorted = [...selected].sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  const selectionDifference = selectionSorted.length >= 2
    ? (selectionSorted[0].value ?? 0) - (selectionSorted[selectionSorted.length - 1].value ?? 0)
    : null;

  const participation = useMemo(
    () => Object.keys(SEVEN_ANCHORS).flatMap((id) => {
      const pair = data.fitness.filter(
        (record) => record.surveyRoundId === '2025'
          && record.group.regionId === id
          && !record.group.residence
          && record.group.sex === 'all'
          && record.group.ageMin === 7
          && record.group.ageMax === null,
      );
      const weekly = pair.find((record) => record.metricId === 'weekly_exercise')?.value;
      const regular = pair.find((record) => record.metricId === 'regular_exercise')?.value;
      return weekly != null && regular != null ? [{ id, weekly, regular, gap: weekly - regular }] : [];
    }).sort((a, b) => b.weekly - a.weekly),
    [data.fitness],
  );

  const nationalRegular2025 = useMemo(
    () => data.fitness.find(
      (r) => r.metricId === 'regular_exercise' && r.surveyRoundId === '2025'
        && !r.group.regionId && !r.group.residence && r.group.sex === 'all' && r.group.ageMin === 7 && r.group.ageMax === null,
    )?.value ?? null,
    [data.fitness],
  );
  const nationalWeekly2025 = useMemo(
    () => data.fitness.find(
      (r) => r.metricId === 'weekly_exercise' && r.surveyRoundId === '2025'
        && !r.group.regionId && !r.group.residence && r.group.sex === 'all' && r.group.ageMin === 7 && r.group.ageMax === null,
    )?.value ?? null,
    [data.fitness],
  );

  const structW = Math.max(240, structSize.width);
  const structH = Math.max(120, structSize.height);
  const [structLo, structHi] = nicePercentDomain(
    [
      ...participation.flatMap((item) => [item.regular, item.weekly]),
      ...(nationalRegular2025 != null ? [nationalRegular2025] : []),
      ...(nationalWeekly2025 != null ? [nationalWeekly2025] : []),
    ],
    4,
    25,
  );
  const structureX = scaleLinear().domain([structLo, structHi]).range([44, structW - 58]);
  const structRowStep = Math.min(22, Math.max(15, (structH - 32) / Math.max(1, participation.length)));

  const rankW = Math.max(240, rankSize.width);
  const rankH = Math.max(120, rankSize.height);
  const showDiffCol = natComparable && rankW >= 320;
  const rankNumbers = [
    ...records.flatMap((record) => [record.value, ...(record.ci95 ?? [])]).filter((value): value is number => value != null),
    ...(nationalRecord?.value != null ? [nationalRecord.value] : []),
  ];
  const [rankLo, rankHi] = nicePercentDomain(rankNumbers, 4, 15);
  const rankLeft = 64;
  const rankRight = showDiffCol ? rankW - 76 : rankW - 46;
  const rankX = scaleLinear().domain([rankLo, rankHi]).range([rankLeft, rankRight]);
  const rankTopPad = 20;
  const rankBottomPad = 18;
  const rankRowStep = Math.min(27, Math.max(17, (rankH - rankTopPad - rankBottomPad) / Math.max(1, sorted.length)));

  const hasCiOverlap = state.topic === 'activity' && sorted.some((record, index) => {
    const next = sorted[index + 1];
    return Boolean(record.ci95 && next?.ci95 && record.ci95[0] <= next.ci95[1]);
  });

  const nationalGap2025 = nationalWeekly2025 != null && nationalRegular2025 != null
    ? nationalWeekly2025 - nationalRegular2025
    : null;
  const gapValues = participation.map((item) => item.gap);
  const gapMin = gapValues.length ? Math.min(...gapValues) : 0;
  const gapMax = gapValues.length ? Math.max(...gapValues) : 0;

  function clearHover() {
    setHovered(null);
    setProbe(null);
    setTip(null);
  }

  function showParticipation(item: typeof participation[number], x: number, y: number) {
    setHovered(item.id);
    setProbe(null);
    setTip({
      x: flipTooltipX(panelRef.current, x),
      y,
      title: `${REGION_NAMES[item.id]} · 运动参与结构`,
      rows: [
        { label: '每周至少一次', value: `${number(item.weekly)}%` },
        { label: '经常锻炼', value: `${number(item.regular)}%` },
        { label: '两类比例之差', value: `${number(item.gap)} 个百分点` },
      ],
      note: '2025轮次（2024年度资料）· 非个人转化率。',
    });
  }

  function showRegionTip(record: PopulationRecord, x: number, y: number, provinceName?: string) {
    const id = record.group.regionId!;
    setHovered(id);
    if (view === 'map') {
      setTip(null);
      setProbe({ id, province: provinceName ?? '' });
      return;
    }
    setProbe(null);
    const pair = participation.find((item) => item.id === id);
    const metricLabel = METRIC_OPTIONS[state.topic].find((option) => option.id === state.regionMetric)?.label ?? '比例';
    const natDiff = natComparable && nationalRecord?.value != null && record.value != null
      ? record.value - nationalRecord.value
      : null;
    setTip({
      x: flipTooltipX(panelRef.current, x),
      y,
      title: `${regionName(id)} · ${metricLabel}`,
      rows: [
        { label: state.topic === 'activity' ? `${sexLabel(state.regionSex)}比例` : '大区比例', value: `${number(record.value!)}%` },
        ...(natDiff != null ? [{ label: '较全国总体率', value: `${natDiff >= 0 ? '+' : '−'}${number(Math.abs(natDiff))} 个百分点` }] : []),
        ...(record.ci95 ? [{ label: '95%置信区间', value: `${number(record.ci95[0])}–${number(record.ci95[1])}%` }] : []),
        ...(state.topic === 'fitness' && pair ? [{ label: '参与与规律之差', value: `${number(pair.gap)} 个百分点` }] : []),
      ],
      note: `${context.date} · 点击可选中大区`,
    });
  }

  function showUnmappedTip(provinceName: string, x: number, y: number) {
    setHovered(null);
    if (view === 'map') {
      setTip(null);
      setProbe({ province: provinceName });
      return;
    }
    setProbe(null);
    setTip({
      x: flipTooltipX(panelRef.current, x),
      y,
      title: provinceName,
      rows: [{ label: '统计覆盖', value: '暂未纳入' }],
      note: '本次统计覆盖大陆31省份。',
    });
  }

  const hasSelection = state.regionIds.length > 0;
  const legendGradient = `linear-gradient(90deg, ${theme.stops[0]}, ${theme.stops[1]}, ${theme.stops[2]})`;
  const panelStyle = { '--r-solid': theme.solid, '--r-emphasis': theme.emphasis } as CSSProperties;

  const insightTop = sorted[0];
  const insightBottom = sorted[sorted.length - 1];
  const insightSpread = insightTop?.value != null && insightBottom?.value != null ? insightTop.value - insightBottom.value : null;
  const defaultInsight = insightTop?.value != null && insightBottom?.value != null && insightTop !== insightBottom
    ? `${regionName(insightTop.group.regionId!)}最高 ${number(insightTop.value)}% · ${regionName(insightBottom.group.regionId!)}最低 ${number(insightBottom.value)}%${insightSpread != null ? ` · 极差 ${number(insightSpread)} pp` : ''}${hasCiOverlap ? ' · CI多有重叠' : ''}`
    : '点击省份或标签选大区';

  const footerNote = view === 'gap'
    ? `各区差距稳定在 ${number(gapMin)}–${number(gapMax)} pp · 非个人流失率${structLo > 0 ? ' · 横轴未从0起' : ''}`
    : view === 'ranking'
      ? `${rankLo > 0 ? '横轴未从0起 · ' : ''}${hasCiOverlap ? 'CI重叠处名次不作显著区分 · ' : ''}${state.topic === 'physique' ? '三分区样本原始率（全国为加权参照）' : '点击列表项可多选对比'}`
      : state.topic === 'physique'
        ? '三分区样本原始率 · 大陆31省 · 点击选分区'
        : '七大区 · 粗线为大区界 · 大陆31省';
  const footerNoteTitle = view === 'gap'
    ? '同源、同人群的两类比例差；各区差距稳定在 28.6–32.3 个百分点，不表示个人流失率。'
    : state.topic === 'physique'
      ? '三分区为样本原始计算率（全国总体为人口加权率），底图保留港澳台轮廓但不纳入本次统计。'
      : '七大区统计，粗线为大区边界，浅线为省界；点击任意省份可选中所属大区。';

  const probeRecord = probe?.id ? recordByRegion.get(probe.id) ?? null : null;
  const probePair = probe?.id ? participation.find((item) => item.id === probe.id) ?? null : null;

  return (
    <section id="regions" ref={panelRef} className="panel region-map-panel" aria-labelledby="region-map-title" style={panelStyle}>
      <div className="panel-heading">
        <h2 id="region-map-title"><MapPin size={17} />地区观察</h2>
        <div className="region-header-actions">
          <div className="segmented region-display-tabs" aria-label="地区呈现方式">
            <button aria-pressed={view === 'map'} onClick={() => { clearHover(); setView('map'); }}>地图</button>
            <button aria-pressed={view === 'ranking'} onClick={() => { clearHover(); setView('ranking'); }}>排名</button>
            {state.topic === 'fitness' && <button aria-pressed={view === 'gap'} onClick={() => { clearHover(); setView('gap'); }}>结构</button>}
          </div>
          <button className="source-button" aria-label="查看地区观察数据来源" onClick={() => state.showSources([context.source])}>
            <BookOpen size={14} /><span>来源</span>
          </button>
        </div>
      </div>

      <div className="segmented region-topic-tabs" aria-label="地区数据主题">
        {TOPICS.map((topic) => (
          <button
            key={topic.id}
            aria-pressed={state.topic === topic.id}
            onClick={() => {
              clearHover();
              if (topic.id !== 'fitness' && view === 'gap') setView('map');
              state.setTopic(topic.id);
            }}
          >
            {topic.label}
          </button>
        ))}
      </div>

      <div className="region-subbar">
        <div className="region-inline-pills" role="group" aria-label={state.topic === 'activity' ? '地区统计性别' : '地区指标'}>
          {state.topic === 'activity'
            ? (['all', 'female', 'male'] as const).map((sex) => (
              <button key={sex} type="button" aria-pressed={state.regionSex === sex} onClick={() => state.setRegionSex(sex)}>
                {sex === 'all' ? '全部性别' : sex === 'female' ? '女性' : '男性'}
              </button>
            ))
            : METRIC_OPTIONS[state.topic].map((option) => (
              <button key={option.id} type="button" aria-pressed={state.regionMetric === option.id} onClick={() => state.setRegionMetric(option.id)}>
                {option.label}
              </button>
            ))}
        </div>
        <span className="region-context-badge">{context.shortMeta}</span>
      </div>

      {view === 'gap' && (
        <div className="region-structure-view">
          <div className="region-structure-legend">
            <span><i className="regular-dot" />经常锻炼</span>
            <span><i className="weekly-dot" />每周至少一次</span>
            <span className="region-structure-legend-right">两类比例之差（pp）</span>
          </div>
          <div ref={structWrapRef} className="region-structure-wrap">
            <svg
              className="region-structure-chart"
              width={structW}
              height={structH}
              viewBox={`0 0 ${structW} ${structH}`}
              role="group"
              aria-label="各大区每周参与和经常锻炼比例配对图，按两者差距排序"
              onPointerLeave={() => { setTip(null); setHovered(null); }}
            >
              {structureX.ticks(5).map((tick) => (
                <g key={tick}>
                  <line x1={structureX(tick)} x2={structureX(tick)} y1="16" y2={structH - 14} stroke="#eee4d8" strokeDasharray="2 3" />
                  <text x={structureX(tick)} y="10" textAnchor="middle">{tick}%</text>
                </g>
              ))}
              {nationalRegular2025 != null && (
                <g aria-hidden="true">
                  <line x1={structureX(nationalRegular2025)} x2={structureX(nationalRegular2025)} y1="16" y2={structH - 14} stroke={theme.solid} strokeWidth="1" strokeDasharray="3 3" opacity="0.65" />
                  <text x={structureX(nationalRegular2025)} y={structH - 3} textAnchor="middle" fill={theme.solid} className="region-national-label">全国经常 {number(nationalRegular2025)}%</text>
                </g>
              )}
              {nationalWeekly2025 != null && (
                <g aria-hidden="true">
                  <line x1={structureX(nationalWeekly2025)} x2={structureX(nationalWeekly2025)} y1="16" y2={structH - 14} stroke="#8e6b4a" strokeWidth="1" strokeDasharray="3 3" opacity="0.65" />
                  <text x={structureX(nationalWeekly2025)} y={structH - 3} textAnchor="middle" fill="#7c6858" className="region-national-label">全国每周 {number(nationalWeekly2025)}%</text>
                </g>
              )}
              {participation.map((item, index) => {
                const cy = 20 + structRowStep * (index + 0.5);
                const active = state.regionIds.includes(item.id);
                const isHover = hovered === item.id;
                const dimmed = hasSelection && !active && !isHover;
                return (
                  <g
                    key={item.id}
                    className={`region-structure-row${active ? ' is-selected' : ''}${isHover ? ' is-hovered' : ''}`}
                    style={{ opacity: dimmed ? 0.42 : 1 }}
                    role="button"
                    tabIndex={0}
                    aria-pressed={active}
                    aria-label={`${REGION_NAMES[item.id]}，每周参与${number(item.weekly)}%，经常锻炼${number(item.regular)}%，差${number(item.gap)}个百分点`}
                    onClick={(event) => state.toggleRegion(item.id, event.shiftKey || event.ctrlKey || event.metaKey)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        state.toggleRegion(item.id, event.shiftKey);
                      }
                    }}
                    onPointerMove={(event) => showParticipation(item, event.clientX, event.clientY)}
                    onPointerLeave={clearHover}
                    onFocus={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      showParticipation(item, rect.left + rect.width / 2, rect.top);
                    }}
                    onBlur={clearHover}
                  >
                    <rect className="region-row-bg" x="1" y={cy - structRowStep * 0.44} width={structW - 2} height={structRowStep * 0.88} rx="5" />
                    <text x="6" y={cy + 3.5} className="region-chart-label">{REGION_NAMES[item.id]}</text>
                    <line x1={structureX(item.regular)} x2={structureX(item.weekly)} y1={cy} y2={cy} stroke="#d4b38b" strokeWidth="2.8" strokeLinecap="round" />
                    <circle cx={structureX(item.regular)} cy={cy} r="4" fill={theme.solid} />
                    <circle cx={structureX(item.weekly)} cy={cy} r="4" fill="#fffdf9" stroke="#8e6b4a" strokeWidth="1.7" />
                    <text
                      x={structW - 6}
                      y={cy + 3.5}
                      textAnchor="end"
                      className={`region-chart-num${nationalGap2025 != null && item.gap <= nationalGap2025 ? ' is-muted' : ''}`}
                    >
                      {number(item.gap)} pp
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {view === 'ranking' && (
        <div className="region-ranking-container">
          <div ref={rankWrapRef} className="region-ranking-wrap">
            <svg
              className="region-ranking-svg"
              width={rankW}
              height={rankH}
              viewBox={`0 0 ${rankW} ${rankH}`}
              role="group"
              aria-label={state.topic === 'activity' ? '各大区身体活动不足率及95%置信区间误差棒图' : '各大区比例点图排名'}
              onPointerLeave={() => { setHovered(null); setTip(null); }}
            >
              {rankX.ticks(4).map((tick) => (
                <g key={tick}>
                  <line x1={rankX(tick)} x2={rankX(tick)} y1="16" y2={rankH - 14} stroke="#efe6da" strokeDasharray="2 3" />
                  <text x={rankX(tick)} y="10" textAnchor="middle" className="region-axis-tick">{tick}%</text>
                </g>
              ))}

              {nationalRecord?.value != null && (
                <g className="region-national-ref">
                  <line
                    x1={rankX(nationalRecord.value)}
                    x2={rankX(nationalRecord.value)}
                    y1="15"
                    y2={rankH - 14}
                    stroke={natComparable ? theme.solid : '#8e7c6d'}
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                    opacity="0.75"
                  />
                  <text
                    x={Math.min(rankRight - 24, Math.max(rankLeft + 24, rankX(nationalRecord.value)))}
                    y={rankH - 3}
                    textAnchor="middle"
                    fill={natComparable ? theme.solid : '#7c6858'}
                    className="region-national-label"
                  >
                    {natComparable ? `全国 ${number(nationalRecord.value)}%` : `全国(加权参照) ${number(nationalRecord.value)}%`}
                  </text>
                </g>
              )}

              {sorted.map((record, index) => {
                const id = record.group.regionId!;
                const val = record.value!;
                const cy = rankTopPad + rankRowStep * (index + 0.5);
                const active = state.regionIds.includes(id);
                const isHover = hovered === id;
                const dimmed = hasSelection && !active && !isHover;
                const dotColor = fill(val);
                const natDiff = natComparable && nationalRecord?.value != null ? val - nationalRecord.value : null;

                return (
                  <g
                    key={record.id}
                    className={`region-rank-svg-row${active ? ' is-selected' : ''}${isHover ? ' is-hovered' : ''}`}
                    style={{ opacity: dimmed ? 0.42 : 1 }}
                    role="button"
                    tabIndex={0}
                    aria-pressed={active}
                    aria-label={`${regionName(id)}，${number(val)}%`}
                    onClick={(event) => state.toggleRegion(id, event.shiftKey || event.ctrlKey || event.metaKey)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        state.toggleRegion(id, event.shiftKey);
                      }
                    }}
                    onPointerMove={(event) => showRegionTip(record, event.clientX, event.clientY)}
                    onPointerLeave={clearHover}
                    onFocus={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      showRegionTip(record, rect.left, rect.bottom);
                    }}
                    onBlur={clearHover}
                  >
                    <rect className="region-row-bg" x="1" y={cy - rankRowStep * 0.44} width={rankW - 2} height={rankRowStep * 0.88} rx="5" />
                    <text x="12" y={cy + 3.5} textAnchor="middle" className={`region-rank-index${hasCiOverlap ? ' is-muted' : ''}`}>
                      {index + 1}
                    </text>
                    <text x="24" y={cy + 3.5} className="region-chart-label">{regionName(id)}</text>

                    <line x1={rankLeft} x2={rankRight} y1={cy} y2={cy} stroke="#efe6da" strokeWidth="1.2" />

                    {state.topic === 'activity' && record.ci95 ? (
                      <g>
                        <line x1={rankX(record.ci95[0])} x2={rankX(record.ci95[1])} y1={cy} y2={cy} stroke={theme.emphasis} strokeWidth="1.6" opacity="0.78" />
                        <line x1={rankX(record.ci95[0])} x2={rankX(record.ci95[0])} y1={cy - 3.5} y2={cy + 3.5} stroke={theme.emphasis} strokeWidth="1.4" opacity="0.78" />
                        <line x1={rankX(record.ci95[1])} x2={rankX(record.ci95[1])} y1={cy - 3.5} y2={cy + 3.5} stroke={theme.emphasis} strokeWidth="1.4" opacity="0.78" />
                        <circle cx={rankX(val)} cy={cy} r="4.8" fill={dotColor} stroke="#fffdf9" strokeWidth="1.5" />
                      </g>
                    ) : (
                      <circle cx={rankX(val)} cy={cy} r="4.8" fill={dotColor} stroke="#fffdf9" strokeWidth="1.5" />
                    )}

                    <text x={showDiffCol ? rankW - 34 : rankW - 6} y={cy + 3.5} textAnchor="end" className="region-chart-num">
                      {number(val)}%
                    </text>
                    {showDiffCol && natDiff != null && (
                      <text x={rankW - 4} y={cy + 3.5} textAnchor="end" className="region-rank-diff">
                        {natDiff >= 0 ? '+' : '−'}{number(Math.abs(natDiff))}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      <div className="region-map-space" hidden={view !== 'map'}>
        <div className="region-map-wrap">
          <svg className="region-china-map" viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} role="img" aria-label="中国行政区底图，按大区着色并支持点击省份选择大区">
            {geography.features.map((feature, index) => {
              const adcode = String(feature.properties.adcode ?? '');
              if (adcode === '100000_JD') {
                return (
                  <path
                    key={`jd-${index}`}
                    d={path(feature) ?? ''}
                    fill="none"
                    stroke="#bfa991"
                    strokeWidth="0.9"
                    pointerEvents="none"
                  />
                );
              }
              const regionId = getProvinceRegionId(adcode, state.topic);
              const record = regionId ? recordByRegion.get(regionId) : undefined;
              const provinceName = feature.properties.name || '行政区';

              if (!regionId || !record || record.value == null) {
                return (
                  <path
                    key={`${adcode}-${index}`}
                    d={path(feature) ?? ''}
                    className="region-province is-unmapped"
                    fill="#eee8df"
                    stroke="#d2c6b7"
                    strokeWidth="0.6"
                    strokeLinejoin="round"
                    onPointerMove={(event) => showUnmappedTip(provinceName, event.clientX, event.clientY)}
                    onPointerLeave={clearHover}
                  />
                );
              }

              const active = state.regionIds.includes(regionId);
              const isHover = hovered === regionId;
              const dimmed = hasSelection && !active && !isHover;

              return (
                <path
                  key={`${adcode}-${index}`}
                  d={path(feature) ?? ''}
                  className={`region-province${active ? ' is-selected' : ''}${isHover ? ' is-hovered' : ''}`}
                  fill={fill(record.value)}
                  fillOpacity={dimmed ? 0.34 : isHover || active ? 1 : 0.9}
                  stroke={active ? theme.emphasis : isHover ? theme.solid : '#fffbf4'}
                  strokeOpacity={active || isHover ? 1 : 0.72}
                  strokeWidth={active ? 1.05 : isHover ? 0.85 : 0.45}
                  strokeLinejoin="round"
                  onClick={(event) => state.toggleRegion(regionId, event.shiftKey || event.ctrlKey || event.metaKey)}
                  onPointerMove={(event) => showRegionTip(record, event.clientX, event.clientY, provinceName)}
                  onPointerLeave={clearHover}
                />
              );
            })}

            {regionBorder && (
              <path
                d={regionBorder}
                fill="none"
                stroke="#6d5643"
                strokeWidth="1.25"
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity="0.72"
                pointerEvents="none"
              />
            )}

            {records.map((record) => {
              const id = record.group.regionId!;
              const anchor = anchors[id] && projection(anchors[id]);
              const label = labels[id];
              const active = state.regionIds.includes(id);
              const isHover = hovered === id;
              const dimmed = hasSelection && !active && !isHover;
              return anchor && label ? (
                <g key={`leader-${id}`} aria-hidden="true" style={{ opacity: dimmed ? 0.25 : 0.92 }}>
                  <line
                    x1={anchor[0]}
                    y1={anchor[1]}
                    x2={label[0]}
                    y2={label[1]}
                    stroke={active || isHover ? theme.emphasis : '#8d7560'}
                    strokeWidth={active || isHover ? '1.3' : '0.85'}
                    strokeDasharray={active || isHover ? undefined : '2.5 2'}
                  />
                  <circle cx={anchor[0]} cy={anchor[1]} r={active || isHover ? '3' : '2.2'} fill={active || isHover ? theme.emphasis : '#fffdf9'} stroke={theme.emphasis} strokeWidth="1.2" />
                </g>
              ) : null;
            })}
          </svg>

          {records.map((record) => {
            const id = record.group.regionId!;
            const coordinates = anchors[id];
            if (!coordinates || record.value == null) return null;
            const position = labels[id] ?? projection(coordinates);
            if (!position) return null;
            const active = state.regionIds.includes(id);
            const isHover = hovered === id;
            const dimmed = hasSelection && !active && !isHover;
            const swatch = fill(record.value);

            return (
              <button
                key={record.id}
                className={`region-map-marker${active ? ' is-selected' : ''}${isHover ? ' is-hovered' : ''}${dimmed ? ' is-dimmed' : ''}`}
                style={{
                  left: `${(position[0] / MAP_WIDTH) * 100}%`,
                  top: `${(position[1] / MAP_HEIGHT) * 100}%`,
                  borderColor: active ? theme.emphasis : isHover ? theme.solid : undefined,
                }}
                aria-pressed={active}
                aria-label={`${regionName(id)}，${number(record.value)}%，点击选择地区`}
                onClick={(event) => state.toggleRegion(id, event.shiftKey || event.ctrlKey || event.metaKey)}
                onPointerMove={(event) => showRegionTip(record, event.clientX, event.clientY)}
                onPointerLeave={clearHover}
                onFocus={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  showRegionTip(record, rect.left, rect.bottom);
                }}
                onBlur={clearHover}
              >
                <span className="region-marker-head">
                  <i style={{ backgroundColor: swatch }} />
                  {regionName(id)}
                </span>
                <strong>{number(record.value)}<small>%</small></strong>
              </button>
            );
          })}
        </div>
      </div>

      <div className="region-map-meta">
        <div className="region-selection-toolbar">
          {probe ? (
            <span className="region-select-hint is-probe" aria-live="off">
              <strong>{probe.id ? regionName(probe.id) : probe.province}</strong>
              {probe.id && probe.province && <em>（{probe.province}）</em>}
              {probeRecord?.value != null ? (
                <>
                  {` ${number(probeRecord.value)}%`}
                  {natComparable && nationalRecord?.value != null ? ` · 较全国 ${formatSignedPp(probeRecord.value - nationalRecord.value)}` : ''}
                  {probeRecord.ci95
                    ? ` · CI ${number(probeRecord.ci95[0])}–${number(probeRecord.ci95[1])}%`
                    : state.topic === 'fitness' && probePair
                      ? ` · 参与差 ${number(probePair.gap)} pp`
                      : ''}
                </>
              ) : (
                ' · 暂未纳入统计'
              )}
            </span>
          ) : selected.length === 0 ? (
            <span className="region-select-hint" title={defaultInsight}>
              <MousePointer2 size={12} />
              {defaultInsight}
            </span>
          ) : (
            <div className="region-selected-chips" aria-live="polite">
              {selectionSorted.map((record) => {
                const id = record.group.regionId!;
                return (
                  <button
                    key={id}
                    type="button"
                    className="region-chip"
                    onClick={() => state.toggleRegion(id, true)}
                    aria-label={`移除${regionName(id)}`}
                  >
                    <span>{regionName(id)} <b>{number(record.value ?? 0)}%</b></span>
                    <X size={11} />
                  </button>
                );
              })}
              {selectionDifference !== null && (
                <span className="region-spread-pill">极差 {number(selectionDifference)} pp</span>
              )}
              {natComparable && selectionSorted.length === 1 && nationalRecord?.value != null && selectionSorted[0].value != null && (
                <span className="region-spread-pill">
                  较全国 {selectionSorted[0].value - nationalRecord.value >= 0 ? '+' : '−'}{number(Math.abs(selectionSorted[0].value - nationalRecord.value))} pp
                </span>
              )}
            </div>
          )}

          <div className="region-toolbar-buttons">
            <button className="region-multi-button" aria-pressed={state.multiSelect} onClick={state.setMultiSelect}>多选</button>
            {state.regionIds.length > 0 && (
              <button className="region-clear-button" onClick={state.clearRegions} aria-label="清除地区选择">
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="region-map-footer">
          <p className="chart-note region-footer-note" title={footerNoteTitle}>{footerNote}</p>
          <div className="region-map-key" hidden={view !== 'map'}>
            <span>{number(colorLo)}%</span>
            <span className="region-map-key-bar" style={{ background: legendGradient }} title={`实际观测范围 ${number(minimum)}%–${number(maximum)}%`}>
              <i style={{ left: `${minMarkerPct}%` }} />
              <i style={{ left: `${maxMarkerPct}%` }} />
            </span>
            <span>{number(colorHi)}%</span>
            <span className="region-unmapped-key"><em />未纳入</span>
          </div>
        </div>
      </div>

      <ChartTooltip tooltip={tip} />
    </section>
  );
}
