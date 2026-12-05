import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { interpolateRgb, max, scaleBand, scaleLinear } from 'd3';
import { addDays, aerobicMinutes, inRange, number, sexLabel, shortDate, weeklyMetrics } from '../metrics';
import { useAnalysis } from '../store';
import type { Activity, Coverage, Data, DateRange, Person, WeeklyMetrics } from '../types';
import { ChartTooltip, svgCoordinates } from './ChartTooltip';
import type { ChartTip } from './ChartTooltip';
import './IndividualPanel.css';

const scenarioLabels: Record<string, string> = {
  'synthetic-a': '规律锻炼，有氧量较少',
  'synthetic-b': '运动集中在周末',
  'synthetic-c': '多次短时活动',
  'synthetic-d': '力量练习为主',
  'synthetic-e': '有氧与力量相结合',
  'synthetic-f': '职业活动与休闲锻炼',
};
const domainLabels = { work: '职业', transport: '交通', leisure: '休闲' };
const intensityLabels = { light: '低强度', moderate: '中等强度', vigorous: '高强度' };
const heatColor = interpolateRgb('#f8eddd', '#e77a48');

interface WeekDrag {
  pointerId: number;
  anchor: number;
}

function WeekChart({ weeks, events, range, onSelect }: {
  weeks: WeeklyMetrics[];
  events: Activity[];
  range: DateRange;
  onSelect: (range: DateRange) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<WeekDrag | null>(null);
  const anchorRef = useRef(0);
  const [preview, setPreview] = useState<[number, number] | null>(null);
  const [tooltip, setTooltip] = useState<ChartTip | null>(null);
  const x = scaleBand().domain(weeks.map((week) => week.start)).range([25, 320]).padding(0.28);
  const y = scaleLinear().domain([0, Math.max(300, max(weeks, (week) => Math.max(week.aerobic, week.survey)) ?? 0)]).range([78, 13]);
  const rangeIndices = weeks.flatMap((week, index) => week.start <= range[1] && week.end >= range[0] ? [index] : []);
  const selectedBounds = preview ?? (rangeIndices.length ? [rangeIndices[0], rangeIndices[rangeIndices.length - 1]] : null);

  function cancelBrush() {
    const active = dragRef.current;
    dragRef.current = null;
    setPreview(null);
    setTooltip(null);
    if (active && svgRef.current?.hasPointerCapture(active.pointerId)) {
      svgRef.current.releasePointerCapture(active.pointerId);
    }
  }

  useEffect(() => {
    const handleBlur = () => cancelBrush();
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('blur', handleBlur);
      const active = dragRef.current;
      dragRef.current = null;
      if (active && svgRef.current?.hasPointerCapture(active.pointerId)) {
        svgRef.current.releasePointerCapture(active.pointerId);
      }
    };
  }, []);

  function indexFromPointer(svg: SVGSVGElement, clientX: number, clientY: number) {
    const [position] = svgCoordinates(svg, clientX, clientY);
    const index = Math.round((position - (x(weeks[0].start) ?? 25) - x.bandwidth() / 2) / x.step());
    return Math.max(0, Math.min(weeks.length - 1, index));
  }

  function showWeekTip(index: number, clientX: number, clientY: number) {
    const week = weeks[index];
    const selected = events.filter((event) => event.date >= week.start && event.date <= week.end);
    const shortAerobic = selected.filter((event) => event.durationMin < 10 && event.isAerobic && event.intensity !== 'light');
    const domainRows = (['work', 'transport', 'leisure'] as const).map((domain) => {
      const domainEvents = selected.filter((event) => event.domain === domain);
      return {
        label: domainLabels[domain],
        aerobic: aerobicMinutes(domainEvents),
        survey: domainEvents.reduce((sum, event) => sum + (event.intensity !== 'light' && event.durationMin >= 10 ? event.durationMin * (event.intensity === 'vigorous' ? 2 : 1) : 0), 0),
      };
    });
    const domainText = (metric: 'aerobic' | 'survey') => domainRows.filter((domain) => domain[metric] > 0).map((domain) => `${domain.label} ${number(domain[metric])}`).join(' · ') || '0';
    setTooltip({
      x: clientX, y: clientY,
      title: `${shortDate(week.start)}–${shortDate(week.end)} · 模拟周记录`,
      rows: [
        { label: '有氧等效', value: `${number(week.aerobic)} 分钟` },
        { label: '2018调查口径', value: `${number(week.survey)} 分钟` },
        { label: '力量练习', value: `${week.strengthDays} 天` },
        { label: '经常锻炼', value: week.regular ? '符合分类' : '未达到分类' },
        { label: '短于10分钟有氧', value: `${shortAerobic.length} 次 · ${number(aerobicMinutes(shortAerobic))} 等效分钟` },
        { label: '有氧领域分解', value: domainText('aerobic') },
        { label: '调查领域分解', value: domainText('survey') },
      ],
      note: '调查口径计入单次至少10分钟的中高强度活动；有氧累计按活动标记计入短活动。',
    });
  }

  function beginBrush(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || dragRef.current || !event.isPrimary) return;
    const [positionX, positionY] = svgCoordinates(event.currentTarget, event.clientX, event.clientY);
    if (positionX < 18 || positionX > 327 || positionY < 3 || positionY > 105) return;
    const index = indexFromPointer(event.currentTarget, event.clientX, event.clientY);
    const anchor = event.shiftKey && rangeIndices.length ? rangeIndices[0] : index;
    dragRef.current = { pointerId: event.pointerId, anchor };
    anchorRef.current = anchor;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.querySelectorAll<SVGGElement>('[data-week-index]')[index]?.focus();
    setPreview([Math.min(anchor, index), Math.max(anchor, index)]);
    showWeekTip(index, event.clientX, event.clientY);
    event.preventDefault();
  }

  function movePointer(event: ReactPointerEvent<SVGSVGElement>) {
    const active = dragRef.current;
    if (active && active.pointerId !== event.pointerId) return;
    const index = indexFromPointer(event.currentTarget, event.clientX, event.clientY);
    if (active) {
      setPreview([Math.min(active.anchor, index), Math.max(active.anchor, index)]);
    }
    const [positionX, positionY] = svgCoordinates(event.currentTarget, event.clientX, event.clientY);
    if (positionX >= 18 && positionX <= 327 && positionY >= 3 && positionY <= 105) {
      showWeekTip(index, event.clientX, event.clientY);
    } else {
      setTooltip(null);
    }
  }

  function finishBrush(event: ReactPointerEvent<SVGSVGElement>) {
    const active = dragRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const index = indexFromPointer(event.currentTarget, event.clientX, event.clientY);
    dragRef.current = null;
    setPreview(null);
    onSelect([weeks[Math.min(active.anchor, index)].start, weeks[Math.max(active.anchor, index)].end]);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return <>
    <svg ref={svgRef} className={`personal-week-chart${preview ? ' is-brushing' : ''}`} viewBox="0 0 340 105" role="group" aria-label="八周有氧与调查活动量，横向拖动刷选完整周，Shift点击或方向键可扩展选择"
      onPointerDown={beginBrush} onPointerMove={movePointer} onPointerUp={finishBrush}
      onPointerCancel={cancelBrush} onLostPointerCapture={() => { if (dragRef.current) cancelBrush(); }}
      onPointerLeave={() => { if (!dragRef.current) setTooltip(null); }}>
      {selectedBounds && <rect className="personal-week-selection" pointerEvents="none" x={(x(weeks[selectedBounds[0]].start) ?? 25) - 5} y="8" width={(x(weeks[selectedBounds[1]].start) ?? 25) - (x(weeks[selectedBounds[0]].start) ?? 25) + x.bandwidth() + 10} height="75" rx="5" />}
      <line x1="25" x2="320" y1={y(150)} y2={y(150)} className="personal-goal-line" />
      <text x="25" y={y(150) - 6} className="personal-chart-caption">150</text>
      <line x1="25" x2="320" y1="78" y2="78" className="personal-chart-axis" />
      {weeks.map((week, index) => {
        const selected = !!selectedBounds && index >= selectedBounds[0] && index <= selectedBounds[1];
        const position = x(week.start) ?? 0;
        const barWidth = (x.bandwidth() - 3) / 2;
        return <g key={week.start} data-week-index={index} className={`personal-week-target${selected ? ' is-selected' : ''}`} role="button" tabIndex={0} aria-pressed={selected}
          aria-label={`${shortDate(week.start)}至${shortDate(week.end)}，有氧${week.aerobic}、调查口径${week.survey}等效分钟`}
          onClick={(event) => {
            if (event.detail === 0) onSelect([week.start, week.end]);
          }}
          onFocus={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            showWeekTip(index, box.left + box.width / 2, box.top);
          }}
          onBlur={() => { if (!dragRef.current) setTooltip(null); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              const anchor = event.shiftKey && rangeIndices.length ? rangeIndices[0] : index;
              anchorRef.current = anchor;
              onSelect([weeks[Math.min(anchor, index)].start, weeks[Math.max(anchor, index)].end]);
            }
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              const next = Math.max(0, Math.min(weeks.length - 1, index + (event.key === 'ArrowLeft' ? -1 : 1)));
              const targets = svgRef.current?.querySelectorAll<SVGGElement>('[data-week-index]');
              targets?.[next]?.focus();
              if (event.shiftKey) {
                const anchor = rangeIndices.includes(anchorRef.current) ? anchorRef.current : index;
                onSelect([weeks[Math.min(anchor, next)].start, weeks[Math.max(anchor, next)].end]);
              } else {
                anchorRef.current = next;
              }
            }
          }}>
          <rect x={position - 3} y="8" width={x.bandwidth() + 6} height="77" rx="5" className="personal-week-hit" />
          {week.aerobic > 0 ? <rect x={position} y={y(week.aerobic)} width={barWidth} height={78 - y(week.aerobic)} rx="2.5" className="personal-week-bar personal-aerobic-bar" /> : <circle cx={position + barWidth / 2} cy="78" r="2" className="personal-week-bar personal-aerobic-bar" />}
          {week.survey > 0 ? <rect x={position + barWidth + 3} y={y(week.survey)} width={barWidth} height={78 - y(week.survey)} rx="2.5" className="personal-week-bar personal-survey-bar" /> : <circle cx={position + barWidth * 1.5 + 3} cy="78" r="2" className="personal-week-bar personal-survey-bar" />}
          <text x={position + x.bandwidth() / 2} y="98" textAnchor="middle" className="personal-chart-date">{shortDate(week.start)}</text>
        </g>;
      })}
    </svg>
    <ChartTooltip tooltip={tooltip} />
  </>;
}

const activityDomains = ['work', 'transport', 'leisure'] as const;
const domainColors = { work: '#c19a52', transport: '#f0b46e', leisure: '#e87950' };
const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日'];

function DailyDistribution({ events, fullWeeks, range, coverage }: {
  events: Activity[];
  fullWeeks: WeeklyMetrics[];
  range: DateRange;
  coverage: Map<string, Coverage>;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [tooltip, setTooltip] = useState<ChartTip | null>(null);
  const [dayPage, setDayPage] = useState({ scope: '', index: 0 });
  const averaged = fullWeeks.length > 0;
  const selectedDates: string[] = [];
  if (!averaged) {
    for (let date = range[0]; date <= range[1]; date = addDays(date, 1)) selectedDates.push(date);
  }
  const scope = `${range[0]}|${range[1]}`;
  const pageCount = Math.max(1, Math.ceil(selectedDates.length / 12));
  const currentPage = dayPage.scope === scope ? Math.min(dayPage.index, pageCount - 1) : 0;
  const dateGroups = averaged
    ? weekdayLabels.map((_, index) => fullWeeks.map((week) => addDays(week.start, index)))
    : selectedDates.slice(currentPage * 12, (currentPage + 1) * 12).map((date) => [date]);
  const bins = dateGroups.map((dates, index) => {
    const selected = events.filter((event) => dates.includes(event.date));
    const divisor = averaged ? fullWeeks.length : 1;
    const domains = activityDomains.map((domain) => ({
      domain,
      known: dates.every((date) => coverage.get(date)?.domainsCovered.includes(domain)),
      minutes: selected.filter((event) => event.domain === domain).reduce((sum, event) => sum + event.durationMin, 0) / divisor,
    }));
    const complete = dates.every((date) => coverage.get(date)?.domainsCovered.length === 3);
    const noActivity = dates.every((date) => coverage.get(date)?.status === 'confirmed_no_activity');
    return { dates, label: averaged ? weekdayLabels[index] : shortDate(dates[0]), domains, total: domains.reduce((sum, domain) => sum + domain.minutes, 0), count: selected.length, complete, noActivity };
  });
  const x = scaleBand().domain(bins.map((_, index) => String(index))).range([26, 330]).padding(bins.length > 7 ? 0.35 : 0.42);
  const y = scaleLinear().domain([0, Math.max(30, max(bins, (bin) => bin.total) ?? 0)]).nice(3).range([103, 9]);

  function showTip(index: number, clientX: number, clientY: number) {
    const bin = bins[index];
    setTooltip({
      x: clientX, y: clientY,
      title: averaged ? `星期${bin.label} · ${fullWeeks.length}个完整周均值` : `${bin.dates[0]} · 当日活动`,
      rows: [
        ...bin.domains.map(({ domain, minutes, known }) => ({ label: `${domainLabels[domain]}活动`, value: `${number(minutes)} ${known ? '原始分钟' : '已记录分钟'}${averaged ? '/日' : ''}` })),
        { label: '活动总时长', value: `${number(bin.total)} ${bin.complete ? '原始分钟' : '已记录分钟'}${averaged ? '/日' : ''}` },
        { label: '活动记录', value: averaged ? `${bin.count} 条合计 · 日均 ${number(bin.count / fullWeeks.length)} 条` : `${bin.count} 条` },
        { label: '记录覆盖', value: !bin.complete ? '部分领域或日期未记录' : bin.noActivity ? '已确认无活动' : '三领域完整记录' },
      ],
      note: '按原始活动时长相加，包含低强度与力量练习，不按强度折算；与上方有氧等效分钟口径不同。',
    });
  }

  return <div className="personal-distribution">
    <div className="personal-subheading"><h3>周内活动分布</h3><span>原始分钟/日</span></div>
    <div className="personal-domain-legend">{activityDomains.map((domain) => <span key={domain}><i style={{ backgroundColor: domainColors[domain] }} />{domainLabels[domain]}</span>)}<span className="personal-distribution-basis">{averaged ? `${fullWeeks.length}个完整周均值` : '所选日期逐日累计'}</span></div>
    <div className="personal-distribution-chart-wrap">
      <svg ref={svgRef} className="personal-distribution-chart" viewBox="0 0 340 125" role="group" aria-label={averaged ? '周一至周日平均原始活动时长，按职业、交通、休闲堆叠；可用左右方向键查看每日详情' : '所选日期每日原始活动时长，按职业、交通、休闲堆叠；可用左右方向键查看每日详情'} onPointerLeave={() => setTooltip(null)}>
        {y.ticks(3).map((tick) => <g key={tick} aria-hidden="true"><line x1="26" x2="330" y1={y(tick)} y2={y(tick)} className="personal-distribution-grid" /><text x="21" y={y(tick) + 3} textAnchor="end" className="personal-distribution-tick">{number(tick, 0)}</text></g>)}
        {bins.map((bin, index) => {
          let accumulated = 0;
          const position = x(String(index)) ?? 26;
          return <g key={bin.dates.join('|')} data-day-index={index} className="personal-distribution-day" tabIndex={0} role="graphics-symbol" aria-label={`${averaged ? `星期${bin.label}日均` : bin.dates[0]}原始活动${number(bin.total)}分钟，${!bin.complete ? '记录不完整' : bin.noActivity ? '已确认无活动' : '记录完整'}`}
            onPointerEnter={(event) => showTip(index, event.clientX, event.clientY)} onPointerMove={(event) => showTip(index, event.clientX, event.clientY)}
            onFocus={(event) => { const box = event.currentTarget.getBoundingClientRect(); showTip(index, box.left + box.width / 2, box.top); }} onBlur={() => setTooltip(null)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                const next = Math.max(0, Math.min(bins.length - 1, index + (event.key === 'ArrowLeft' ? -1 : 1)));
                svgRef.current?.querySelectorAll<SVGGElement>('[data-day-index]')[next]?.focus();
              }
            }}>
            <rect x={position - 5} y="5" width={x.bandwidth() + 10} height="102" rx="3" className="personal-distribution-hit" />
            {bin.domains.map(({ domain, minutes }) => {
              const lower = accumulated;
              accumulated += minutes;
              return minutes > 0 ? <rect key={domain} x={position} y={y(accumulated)} width={x.bandwidth()} height={y(lower) - y(accumulated)} fill={domainColors[domain]} /> : null;
            })}
            {bin.total === 0 && (bin.complete ? <line x1={position + 1} x2={position + x.bandwidth() - 1} y1={y(0) - 1} y2={y(0) - 1} className="personal-distribution-zero" /> : <text x={position + x.bandwidth() / 2} y={y(0) - 5} textAnchor="middle" className="personal-distribution-unknown">?</text>)}
            {!bin.complete && bin.total > 0 && <text x={position + x.bandwidth() / 2} y={y(bin.total) - 4} textAnchor="middle" className="personal-distribution-unknown">?</text>}
            <text x={position + x.bandwidth() / 2} y="120" textAnchor="middle" className="personal-distribution-label">{bin.label}</text>
          </g>;
        })}
      </svg>
    </div>
    {!averaged && pageCount > 1 && <div className="personal-day-pagination"><button disabled={currentPage === 0} onClick={() => { setDayPage({ scope, index: currentPage - 1 }); setTooltip(null); }}>前12天</button><span>{currentPage + 1}/{pageCount}</span><button disabled={currentPage === pageCount - 1} onClick={() => { setDayPage({ scope, index: currentPage + 1 }); setTooltip(null); }}>后12天</button></div>}
    <ChartTooltip tooltip={tooltip} />
  </div>;
}

export default function IndividualPanel({ data, person }: { data: Data; person: Person }) {
  const [view, setView] = useState<'stats' | 'calendar' | 'records'>('stats');
  const [eventPage, setEventPage] = useState({ scope: '', index: 0 });
  const range = useAnalysis((state) => state.range);
  const setRange = useAnalysis((state) => state.setRange);
  const selectPerson = useAnalysis((state) => state.selectPerson);
  const showSources = useAnalysis((state) => state.showSources);
  const personEvents = useMemo(() => data.personal.activities.filter((event) => event.individualId === person.id), [data, person.id]);
  const weeks = useMemo(() => weeklyMetrics(data, person, data.personal.dateRange), [data, person]);
  const selectedWeeks = useMemo(() => weeklyMetrics(data, person, range), [data, person, range]);
  const fullWeeks = selectedWeeks.filter((week) => week.full);
  const completeCount = fullWeeks.length;
  const partialCount = selectedWeeks.length - completeCount;
  const displayedWeeks = completeCount ? fullWeeks : selectedWeeks;
  const divisor = completeCount || 1;
  const aerobic = displayedWeeks.reduce((sum, week) => sum + week.aerobic, 0) / divisor;
  const strength = displayedWeeks.reduce((sum, week) => sum + week.strengthDays, 0) / divisor;
  const survey = displayedWeeks.reduce((sum, week) => sum + week.survey, 0) / divisor;
  const regularCount = fullWeeks.filter((week) => week.regular).length;
  const aerobicCount = fullWeeks.filter((week) => week.aerobic >= 150).length;
  const strengthCount = fullWeeks.filter((week) => week.strengthDays >= 2).length;
  const insufficientCount = fullWeeks.filter((week) => week.survey < 150).length;
  const selectedEvents = personEvents.filter((event) => inRange(event.date, range)).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  const coverage = useMemo(() => new Map(data.personal.dailyCoverage.filter((record) => record.individualId === person.id).map((record) => [record.date, record])), [data, person.id]);
  const dates = useMemo(() => {
    const result: string[] = [];
    for (let day = data.personal.dateRange[0]; day <= data.personal.dateRange[1]; day = addDays(day, 1)) result.push(day);
    return result;
  }, [data.personal.dateRange]);
  const allCovered = range[0] >= data.personal.dateRange[0] && range[1] <= data.personal.dateRange[1]
    && dates.filter((day) => inRange(day, range)).every((day) => coverage.get(day)?.domainsCovered.length === 3);
  const durationLabel = completeCount ? `${completeCount}个完整周${partialCount ? '（排除不完整周）' : ''}` : '不完整周 · 实际累计';
  const eventScope = `${person.id}|${range[0]}|${range[1]}`;
  const pageSize = 4;
  const pageCount = Math.max(1, Math.ceil(selectedEvents.length / pageSize));
  const currentPage = eventPage.scope === eventScope ? Math.min(eventPage.index, pageCount - 1) : 0;
  const visibleEvents = selectedEvents.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  function turnEventPage(index: number) {
    setEventPage({ scope: eventScope, index });
  }

  function clampDate(value: string) {
    if (value < data.personal.dateRange[0]) return data.personal.dateRange[0];
    if (value > data.personal.dateRange[1]) return data.personal.dateRange[1];
    return value;
  }

  function changeStart(value: string) {
    if (!value) return;
    const start = clampDate(value);
    setRange([start, start > range[1] ? start : range[1]]);
  }
  function changeEnd(value: string) {
    if (!value) return;
    const end = clampDate(value);
    setRange([end < range[0] ? end : range[0], end]);
  }

  return (
    <section className="panel individual-panel" id="individuals" aria-labelledby="individual-heading">
      <header className="panel-heading">
        <h2 id="individual-heading">个人活动</h2>
        <button className="source-button" onClick={() => showSources([data.personal.source.sourceId, 'guideline_2021', 'activity_2018'])}>来源</button>
      </header>
      <div className="personal-profile">
        <label className="personal-case-label" htmlFor="personal-case-select">模拟案例</label>
        <select id="personal-case-select" title={person.description} value={person.id} onChange={(event) => {
          const selected = data.personal.individuals.find((candidate) => candidate.id === event.target.value);
          if (selected) selectPerson(selected);
        }}>
          {data.personal.individuals.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label} · {candidate.ageYears}岁 · {sexLabel(candidate.sex)}</option>)}
        </select>
        <p className="personal-scenario" title={person.description}>{scenarioLabels[person.id] ?? person.description}</p>
      </div>

      <div className="personal-date-fields">
        <label><span className="field-label">开始日期</span><input type="date" value={range[0]} min={data.personal.dateRange[0]} max={data.personal.dateRange[1]} onInput={(event) => changeStart(event.currentTarget.value)} onChange={(event) => changeStart(event.target.value)} /></label>
        <label><span className="field-label">结束日期</span><input type="date" value={range[1]} min={data.personal.dateRange[0]} max={data.personal.dateRange[1]} onInput={(event) => changeEnd(event.currentTarget.value)} onChange={(event) => changeEnd(event.target.value)} /></label>
      </div>

      <div className="segmented personal-view-tabs" role="group" aria-label="个人视图内容">
        <button aria-pressed={view === 'stats'} onClick={() => setView('stats')}>活动统计</button>
        <button aria-pressed={view === 'calendar'} onClick={() => setView('calendar')}>活动日历</button>
        <button aria-pressed={view === 'records'} onClick={() => setView('records')}>活动明细</button>
      </div>

      {view === 'stats' && <div className="personal-view personal-stats-view">
      <div className="personal-subheading">
        <h3>每周活动量</h3>
        <button className="personal-text-button" onClick={() => setRange(data.personal.dateRange)}>全部 8 周</button>
      </div>
      <div className="personal-week-legend"><span className="personal-aerobic-key">有氧</span><span className="personal-survey-key">调查口径</span><span className="personal-brush-hint">横向拖选周段</span></div>
      <WeekChart key={person.id} weeks={weeks} events={personEvents} range={range} onSelect={setRange} />

      <div className="personal-summary" aria-live="polite">
        <div className="personal-summary-caption"><span>{durationLabel}</span>{completeCount > 0 && <span>经常锻炼 {regularCount}/{completeCount} 周</span>}</div>
        <div className="personal-guide-fields">
          <div><span>有氧等效分钟{completeCount ? '/周' : ''}</span><p><strong>{number(aerobic)}</strong><span>{completeCount ? `推荐≥150 · 达标${aerobicCount}/${completeCount}周` : '累计量，暂不判断达标'}</span></p></div>
          <div><span>力量天{completeCount ? '/周' : ''}</span><p><strong>{number(strength)}</strong><span>{completeCount ? `推荐≥2 · 达标${strengthCount}/${completeCount}周` : '累计天数，暂不判断达标'}</span></p></div>
        </div>
        <div className="personal-survey-line"><span>2018调查：{number(survey)}等效分钟{completeCount ? '/周' : ''}</span><span>{completeCount ? `不足 ${insufficientCount}/${completeCount} 周` : '完整周可分类'}</span></div>
      </div>
      <DailyDistribution key={`${person.id}|${range[0]}|${range[1]}`} events={personEvents} fullWeeks={fullWeeks} range={range} coverage={coverage} />

      </div>}
      {view === 'calendar' && <div className="personal-view personal-calendar-view">
      <div className="personal-subheading personal-calendar-heading"><h3>日常节律</h3><span>2026 · {shortDate(data.personal.dateRange[0])}–{shortDate(data.personal.dateRange[1])}</span></div>
      <div className="personal-calendar-weekdays" aria-hidden="true">{['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="personal-calendar" role="group" aria-label="每日有氧活动日历，点击日期查看详情">
        {dates.map((day) => {
          const events = personEvents.filter((event) => event.date === day);
          const minutes = aerobicMinutes(events);
          const record = coverage.get(day);
          const selected = inRange(day, range);
          const description = record ? `${day}，${events.length ? `${events.length}次活动，有氧${minutes}等效分钟` : '已确认无活动'}` : `${day}，未记录`;
          return <button key={day} type="button" className={`personal-calendar-day${selected ? ' is-selected' : ''}${record ? '' : ' is-unknown'}`}
            style={{ backgroundColor: record ? heatColor(Math.min(minutes / 90, 1)) : undefined }}
            aria-label={description} aria-pressed={selected} title={description} onClick={() => { setRange([day, day]); setView('records'); }}>
            {record ? Number(day.slice(8, 10)) : '—'}
          </button>;
        })}
      </div>
      <div className="personal-calendar-legend"><span>每日有氧等效分钟</span><div><span>0</span>{[0, 0.33, 0.66, 1].map((value) => <i key={value} style={{ backgroundColor: heatColor(value) }} />)}<span>90+</span></div></div>

      </div>}
      {view === 'records' && <div className="personal-view personal-records-view">
      <div className="personal-events">
        <div className="personal-event-heading"><h3>活动记录</h3><span>{selectedEvents.length} 条</span></div>
        {selectedEvents.length ? <>
          <ul>{visibleEvents.map((event) => <li key={event.id}>
            <div><strong>{data.personal.activityTypes[event.activityId] ?? event.activityId}</strong><span>{event.durationMin} 分钟</span></div>
            <p>{shortDate(event.date)} {event.startTime} · {domainLabels[event.domain]} · {intensityLabels[event.intensity]}</p>
          </li>)}</ul>
          <div className="personal-event-pagination" aria-label="活动记录分页">
            <button onClick={() => turnEventPage(currentPage - 1)} disabled={currentPage === 0}>上一页</button>
            <span>{currentPage + 1} / {pageCount}</span>
            <button onClick={() => turnEventPage(currentPage + 1)} disabled={currentPage >= pageCount - 1}>下一页</button>
          </div>
        </> : <p className="empty-state">{allCovered ? '所选日期已确认无活动。' : '所选日期暂无完整活动记录。'}</p>}
      </div>
      </div>}
    </section>
  );
}
