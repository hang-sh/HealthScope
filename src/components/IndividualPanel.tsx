import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { interpolateRgb, max, scaleBand, scaleLinear } from 'd3';
import { BookOpen } from 'lucide-react';
import { limitRange, monday, addDays, aerobicMinutes, inRange, number, sexLabel, shortDate, weeklyMetrics } from '../metrics';
import { useAnalysis } from '../store';
import type { Activity, Coverage, Data, DateRange, Person, WeeklyMetrics } from '../types';
import { ChartTooltip, svgCoordinates } from './ChartTooltip';
import type { ChartTip } from './ChartTooltip';
import ActivityImport from './ActivityImport';
import type { ImportedActivities } from '../importActivities';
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

function activityTimeRange(event: Activity) {
  const [hour, minute] = event.startTime.split(':').map(Number);
  const end = hour * 60 + minute + event.durationMin;
  const days = Math.floor(end / 1440);
  const clock = [Math.floor(end / 60) % 24, end % 60].map((part) => String(part).padStart(2, '0')).join(':');
  return `${event.startTime}–${days === 1 ? '次日 ' : days ? `${days} 天后 ` : ''}${clock}`;
}

function ActivityRow({ event, name, showDate = false }: { event: Activity; name: string; showDate?: boolean }) {
  return <li>
    <div className="personal-record-time"><strong>{showDate && `${shortDate(event.date)} · `}{activityTimeRange(event)}</strong><span>{event.durationMin} 分钟</span></div>
    <p><b>{name}</b> · {domainLabels[event.domain]} · {intensityLabels[event.intensity]}</p>
  </li>;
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
  const chartWidth = Math.max(340, 45 + weeks.length * 37);
  const x = scaleBand().domain(weeks.map((week) => week.start)).range([25, chartWidth - 20]).padding(0.28);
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
    const shortMinutes = aerobicMinutes(selected.filter((event) => event.durationMin < 10));
    const surveyOnly = selected.filter((event) => !event.isAerobic && event.intensity !== 'light' && event.durationMin >= 10);
    const surveyOnlyMinutes = week.survey - (week.aerobic - shortMinutes);
    const reasons: string[] = [];
    if (surveyOnly.length) {
      const activity = surveyOnly.every((event) => event.isStrengthTraining) ? '力量训练' : '非有氧活动';
      reasons.push(`调查算法还计入了${activity}的 ${number(surveyOnlyMinutes)} 等效分钟。`);
    }
    if (shortMinutes > 0) reasons.push(`单次不足 10 分钟的有氧活动共 ${number(shortMinutes)} 等效分钟，只计入有氧活动量。`);
    setTooltip({
      x: clientX, y: clientY,
      title: `${shortDate(week.start)}–${shortDate(week.end)} · 等效分钟`,
      rows: [
        { label: '有氧活动量', value: number(week.aerobic) },
        { label: '按调查口径折算', value: number(week.survey) },
      ],
      note: reasons.join(' ') || undefined,
    });
  }

  function beginBrush(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || dragRef.current || !event.isPrimary) return;
    const [positionX, positionY] = svgCoordinates(event.currentTarget, event.clientX, event.clientY);
    if (positionX < 18 || positionX > chartWidth - 13 || positionY < 3 || positionY > 105) return;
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
    if (positionX >= 18 && positionX <= chartWidth - 13 && positionY >= 3 && positionY <= 105) {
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
    <div className="personal-week-scroll">
    <svg ref={svgRef} className={`personal-week-chart${preview ? ' is-brushing' : ''}`} viewBox={`0 0 ${chartWidth} 105`} style={weeks.length > 8 ? { minWidth: chartWidth, height: 105 } : undefined} role="group" aria-label="每周有氧与调查活动量，横向拖动刷选完整周，Shift点击或方向键可扩展选择"
      onPointerDown={beginBrush} onPointerMove={movePointer} onPointerUp={finishBrush}
      onPointerCancel={cancelBrush} onLostPointerCapture={() => { if (dragRef.current) cancelBrush(); }}
      onPointerLeave={() => { if (!dragRef.current) setTooltip(null); }}>
      {selectedBounds && <rect className="personal-week-selection" pointerEvents="none" x={(x(weeks[selectedBounds[0]].start) ?? 25) - 5} y="8" width={(x(weeks[selectedBounds[1]].start) ?? 25) - (x(weeks[selectedBounds[0]].start) ?? 25) + x.bandwidth() + 10} height="75" rx="5" />}
      <line x1="25" x2={chartWidth - 20} y1={y(150)} y2={y(150)} className="personal-goal-line" />
      <text x="21" y={y(150)} textAnchor="end" dominantBaseline="middle" className="personal-chart-caption">150</text>
      <line x1="25" x2={chartWidth - 20} y1="78" y2="78" className="personal-chart-axis" />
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
    </div>
    <ChartTooltip tooltip={tooltip} />
  </>;
}

const activityDomains = ['work', 'transport', 'leisure'] as const;
const domainColors = { work: '#c19a52', transport: '#f0b46e', leisure: '#e87950' };
const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日'];

type CalendarSelection = { label: string; dates: string[]; context?: string[]; kind?: string; weekdayLabel?: string };
const activityKinds = { isAerobic: '有氧', isStrengthTraining: '力量' } as const;
type ActivityKind = keyof typeof activityKinds;
const kindKeys = Object.keys(activityKinds) as ActivityKind[];
const signedMinutes = (minutes: number) => (minutes > 0 ? '+' : '') + number(minutes);
const weekday = (date: string) => (new Date(date).getUTCDay() + 6) % 7;

function longestRuns(dates: string[], includes: (date: string) => boolean) {
  const runs: string[][] = [];
  let current: string[] = [];
  for (const date of dates) {
    if (includes(date)) {
      if (!current.length) runs.push(current);
      current.push(date);
    } else current = [];
  }
  const length = runs.reduce((max, run) => Math.max(max, run.length), 0);
  return runs.filter((run) => run.length === length);
}

function activityMinutes(events: Activity[], equivalent: boolean) {
  return equivalent ? aerobicMinutes(events) : events.reduce((sum, event) => sum + event.durationMin, 0);
}

function DailyDistribution({ events, equivalent, detailOpen, lastDay, onDay, onLocate, kinds, range, coverage }: {
  events: Activity[];
  equivalent: boolean;
  detailOpen: boolean;
  lastDay?: string;
  onDay: (date: string, trigger: SVGElement | HTMLElement) => void;
  onLocate: (selection: CalendarSelection) => void;
  kinds: ActivityKind[];
  range: DateRange;
  coverage: Map<string, Coverage>;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [tooltip, setTooltip] = useState<ChartTip | null>(null);
  const selectedDates: string[] = [];
  for (let day = range[0]; day <= range[1]; day = addDays(day, 1)) selectedDates.push(day);
  const averaged = selectedDates.length > 7;
  const validDays = selectedDates.filter((day) => coverage.get(day)?.domainsCovered.length === 3);
  const dateGroups = averaged
    ? weekdayLabels.map((_, i) => validDays.filter((day) => weekday(day) === i))
    : selectedDates.map((day) => [day]);
  const unit = equivalent ? '等效分钟' : '分钟';
  const bins = dateGroups.map((dates, index) => {
    const selected = events.filter((event) => dates.includes(event.date));
    const divisor = Math.max(1, dates.length);
    const domains = activityDomains.map((domain) => ({
      domain,
      known: dates.every((date) => coverage.get(date)?.domainsCovered.includes(domain)),
      minutes: activityMinutes(selected.filter((event) => event.domain === domain), equivalent) / divisor,
    }));
    const complete = dates.length > 0 && dates.every((date) => coverage.get(date)?.domainsCovered.length === 3);
    const noActivity = dates.length > 0 && dates.every((date) => coverage.get(date)?.status === 'confirmed_no_activity');
    return { dates, label: averaged ? weekdayLabels[index] : shortDate(dates[0]), domains, total: domains.reduce((sum, domain) => sum + domain.minutes, 0), count: selected.length, complete, noActivity };
  });
  const x = scaleBand().domain(bins.map((_, index) => String(index))).range([26, 330]).padding(0.52);
  const y = scaleLinear().domain([0, Math.max(30, max(bins, (bin) => bin.total) ?? 0)]).nice(3).range([100, 18]);

  function activate(index: number, trigger: SVGGElement) {
    setTooltip(null);
    if (averaged) onLocate({ label: `星期${weekdayLabels[index]}`, dates: dateGroups[index] });
    else onDay(bins[index].dates[0], trigger);
  }

  function showTip(index: number, clientX: number, clientY: number) {
    const bin = bins[index];
    if (!averaged) {
      if (detailOpen) return;
      const rows = bin.domains.filter(({ minutes }) => minutes > 0).map(({ domain, minutes }) => ({
        label: domainLabels[domain], value: `${number(minutes)} ${unit}`,
      }));
      setTooltip({
        x: clientX, y: clientY, title: bin.dates[0], rows,
        note: !bin.complete ? '当天记录不完整' : rows.length ? undefined : bin.count ? '本日有活动，当前指标为 0' : bin.noActivity ? '当天无活动' : '当前筛选下没有活动',
      });
      return;
    }
    if (!bin.dates.length) {
      setTooltip({ x: clientX, y: clientY, title: `星期${bin.label}`, rows: [{ label: '日均值', value: '没有记录完整的日期' }] });
      return;
    }
    setTooltip({
      x: clientX, y: clientY,
      title: averaged ? `星期${bin.label} · 按 ${bin.dates.length} 天计算` : `${bin.dates[0]} · 当日活动`,
      rows: [
        ...bin.domains.map(({ domain, minutes, known }) => ({ label: `${domainLabels[domain]}活动`, value: `${number(minutes)} ${known ? '分钟' : '分钟（记录不全）'}${averaged ? '/日' : ''}` })),
        { label: '活动总时长', value: `${number(bin.total)} ${bin.complete ? '分钟' : '分钟（记录不全）'}${averaged ? '/日' : ''}` },
        { label: '活动记录', value: averaged ? `${bin.count} 条合计 · 日均 ${bin.dates.length ? number(bin.count / bin.dates.length) : '—'} 条` : `${bin.count} 条` },
        { label: '记录情况', value: !bin.complete ? '部分领域或日期未记录' : bin.noActivity ? '已确认无活动' : '三个活动领域均有记录' },
      ],
      note: averaged ? `在日历中查看星期${bin.label}的 ${bin.dates.length} 天记录` : `查看 ${shortDate(bin.dates[0])} 的活动记录`,
    });
  }

  return <div className="personal-distribution">
    {averaged && <div className="personal-pattern-pair">{['工作日', '周末'].map((label, i) => {
      const days = new Set(validDays.filter((day) => (weekday(day) >= 5) === (i === 1)));
      const activities = events.filter((event) => days.has(event.date));
      const active = new Set(activities.map((event) => event.date)).size;
      const minutes = activities.reduce((sum, event) => sum + event.durationMin, 0);
      return <div key={label}><strong>{label} <small>{i ? '周六至日' : '周一至五'}</small></strong>
        <span>日均 {days.size ? number(minutes / days.size) : '—'} 分钟</span>
        <small>{days.size ? `${days.size} 天中有 ${active} 天活动` : '没有完整记录'}</small></div>;
    })}</div>}
    <div className="personal-subheading"><h3>{averaged ? '按星期看日均时长' : '每日活动'}</h3><span>{range.map(shortDate).join('–')}</span></div>
    <div className="personal-domain-legend">{activityDomains.map((domain) => <span key={domain}><i style={{ backgroundColor: domainColors[domain] }} />{domainLabels[domain]}</span>)}<span className="personal-distribution-basis">{averaged ? `按 ${validDays.length} 天计算 · 分钟/日` : equivalent ? '有氧等效分钟' : '活动时长（分钟）'}</span></div>
    <div className="personal-distribution-chart-wrap">
      <svg ref={svgRef} className="personal-distribution-chart" viewBox={averaged ? "0 0 340 125" : "0 0 340 134"} role="group" aria-label={averaged ? '各星期的日均活动时长。左右键选择星期，回车在日历中查看' : `每日活动（${unit}）。左右键选择日期，回车查看当天记录`} onPointerLeave={() => setTooltip(null)}>
        {y.ticks(3).map((tick) => <g key={tick} aria-hidden="true"><line x1="26" x2="330" y1={y(tick)} y2={y(tick)} className="personal-distribution-grid" /><text x="21" y={y(tick) + 3} textAnchor="end" className="personal-distribution-tick">{number(tick, 0)}</text></g>)}
        {bins.map((bin, index) => {
          let accumulated = 0;
          const position = x(String(index)) ?? 26;
          return <g key={bin.label} data-day-index={index} data-location={`星期${weekdayLabels[index]}`} className="personal-distribution-day" aria-pressed={!averaged && lastDay === bin.dates[0]} tabIndex={0} role="button" onClick={(event) => activate(index, event.currentTarget)} aria-label={`${averaged ? `星期${bin.label}日均` : bin.dates[0]}活动量 ${number(bin.total)} ${unit}，${!bin.complete ? '记录不完整' : bin.noActivity ? '已确认无活动' : '记录完整'}`}
            onPointerEnter={(event) => showTip(index, event.clientX, event.clientY)} onPointerMove={(event) => showTip(index, event.clientX, event.clientY)}
            onFocus={(event) => { const box = event.currentTarget.getBoundingClientRect(); showTip(index, box.left + box.width / 2, box.top); }} onBlur={() => setTooltip(null)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(index, event.currentTarget); }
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
              return minutes > 0 ? <rect key={domain} x={position} y={y(accumulated)} width={x.bandwidth()} height={y(lower) - y(accumulated)} rx="2" fill={domainColors[domain]} /> : null;
            })}
            {bin.total === 0 && (bin.complete ? <line x1={position + 1} x2={position + x.bandwidth() - 1} y1={y(0) - 1} y2={y(0) - 1} className="personal-distribution-zero" /> : <text x={position + x.bandwidth() / 2} y={y(0) - 5} textAnchor="middle" className="personal-distribution-unknown">—</text>)}
            {bin.complete && <text x={position + x.bandwidth() / 2} y={y(bin.total) - 5} textAnchor="middle" className="personal-bar-value">{number(bin.total)}</text>}
            {!bin.complete && bin.total > 0 && <text x={position + x.bandwidth() / 2} y={y(bin.total) - 4} textAnchor="middle" className="personal-distribution-unknown">?</text>}
            <text x={position + x.bandwidth() / 2} y="120" textAnchor="middle" className="personal-distribution-label">{averaged ? `周${bin.label}` : bin.dates[0].slice(5).split('-').map(Number).join('/')}</text>
            {!averaged && <text x={position + x.bandwidth() / 2} y="132" textAnchor="middle" className="personal-distribution-tick">周{weekdayLabels[weekday(bin.dates[0])]}</text>}
          </g>;
        })}
      </svg>
    </div>
    {averaged && <table className="personal-frequency"><caption>活动天数 / 所选天数</caption>
      <thead><tr><th>类型</th>{weekdayLabels.map((label) => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{kindKeys.filter((kind) => !kinds.length || kinds.includes(kind)).map((kind) => {
        const active = new Set(events.filter((event) => event[kind]).map((event) => event.date));
        return <tr key={kind}><th>{activityKinds[kind]}</th>{dateGroups.map((group, i) => {
          const days = group.filter((date) => active.has(date));
          const label = `周${weekdayLabels[i]} · ${activityKinds[kind]}`;
          return <td key={label}><button disabled={!group.length} aria-label={`${label}，${days.length}/${group.length} 天`}
            data-location={label} onClick={() => onLocate({ label, dates: days, context: group, kind: activityKinds[kind], weekdayLabel: `周${weekdayLabels[i]}` })}>{group.length ? `${days.length}/${group.length}` : '—'}</button></td>;
        })}</tr>;
      })}</tbody></table>}
    <ChartTooltip tooltip={detailOpen ? null : tooltip} />
  </div>;
}

export default function IndividualPanel({ data, person, onImport }: { data: Data; person: Person; onImport: (incoming: ImportedActivities) => void }) {
  const [view, setView] = useState<'stats' | 'calendar' | 'records'>('stats');
  const [eventPage, setEventPage] = useState({ scope: '', index: 0 });
  const range = useAnalysis((state) => state.range);
  const setRange = useAnalysis((state) => state.setRange);
  const adultGuideline = person.ageYears >= 18 && person.ageYears <= 64;
  const selectPerson = useAnalysis((state) => state.selectPerson);
  const showSources = useAnalysis((state) => state.showSources);
  const personEvents = useMemo(() => data.personal.activities.filter((event) => event.individualId === person.id), [data, person.id]);
  const [kinds, setKinds] = useState<ActivityKind[]>([]);
  const [intensity, setIntensity] = useState('');
  const filtered = kinds.length > 0 || !!intensity;
  const matchingEvents = personEvents.filter((event) =>
    (!kinds.length || kinds.some((kind) => event[kind])) && (!intensity || event.intensity === intensity));
  const weeks = useMemo(() => weeklyMetrics(data, person, person.dateRange), [data, person]);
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
  const singleWeek = completeCount === 1 && partialCount === 0;
  function attainment(count: number, minimum: string) {
    if (singleWeek) return count ? '本周达标' : `本周未达标（推荐至少 ${minimum}）`;
    return `${completeCount} 周中有 ${count} 周达标`;
  }
  const insufficientCount = fullWeeks.filter((week) => week.survey < 150).length;
  const selectedEvents = personEvents.filter((event) => inRange(event.date, range)).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  const coverage = useMemo(() => new Map(data.personal.dailyCoverage.filter((record) => record.individualId === person.id).map((record) => [record.date, record])), [data, person.id]);
  const dates = useMemo(() => {
    const result: string[] = [];
    for (let day = person.dateRange[0]; day <= person.dateRange[1]; day = addDays(day, 1)) result.push(day);
    return result;
  }, [person.dateRange]);
  const shortRecord = dates.length < 7;
  const validDates = dates.filter((day) => inRange(day, range) && coverage.get(day)?.domainsCovered.length === 3);
  const validSet = new Set(validDates);
  const dailyMean = validDates.length ? number(selectedEvents.reduce((sum, event) => sum + (validSet.has(event.date) ? event.durationMin : 0), 0) / validDates.length) : '—';
  const allCovered = range[0] >= person.dateRange[0] && range[1] <= person.dateRange[1]
    && dates.filter((day) => inRange(day, range)).every((day) => coverage.get(day)?.domainsCovered.length === 3);
  const eventScope = `${person.id}|${range[0]}|${range[1]}`;
  const [inspection, setInspection] = useState<{ scope: string; week?: string; day?: string; lastDay?: string; compareKey?: string; allDates?: boolean; origin?: string; selection?: CalendarSelection }>({ scope: '' });
  const current = inspection.scope === eventScope ? inspection : { scope: eventScope };
  if (inspection.scope !== eventScope) setInspection(current);
  const detailRange = current.week ? limitRange([current.week, addDays(current.week, 6)], range) : range;
  const naturalWeek = detailRange[0] === monday(detailRange[0]) && addDays(detailRange[0], 6) === detailRange[1];
  const thisWeek = weeks.find((week) => week.start === detailRange[0]);
  const previousWeek = weeks.find((week) => week.start === addDays(detailRange[0], -7));
  const canCompare = naturalWeek && thisWeek?.full && previousWeek?.full;
  const compareKey = `${eventScope}|${detailRange[0]}`;
  const comparing = canCompare && current.compareKey === compareKey;
  const [comparisonMetric, setComparisonMetric] = useState<'duration' | 'aerobic'>('duration');
  const strengthOnly = kinds.length === 1 && kinds[0] === 'isStrengthTraining';
  const emptyActivityLabel = "无" + (intensity ? intensityLabels[intensity as Activity["intensity"]] : "") + (kinds.map((kind) => activityKinds[kind]).join("或") || "活动");
  const equivalent = comparisonMetric === 'aerobic' && !strengthOnly;
  const activityScope = kinds.map((kind) => activityKinds[kind]).join('或') || '全部活动';
  const comparisonTitle = [activityScope, intensity && intensityLabels[intensity as Activity['intensity']], equivalent ? '有氧等效量' : '活动总时长'].filter(Boolean).join(' · ');
  const unit = equivalent ? '等效分钟' : '分钟';
  const comparisonDays = comparing ? weekdayLabels.map((_, index) => {
    const date = addDays(detailRange[0], index);
    const previous = addDays(date, -7);
    const minutesOn = (day: string) => {
      const activities = matchingEvents.filter((event) => event.date === day);
      return activityMinutes(activities, equivalent);
    };
    const minutes = minutesOn(date);
    const prior = minutesOn(previous);
    return { date, previous, minutes, prior, difference: minutes - prior };
  }) : [];
  const maxChange = comparisonDays.reduce((max, day) => Math.max(max, Math.abs(day.difference)), 0);
  const currentTotal = comparisonDays.reduce((sum, day) => sum + day.minutes, 0);
  const previousTotal = comparisonDays.reduce((sum, day) => sum + day.prior, 0);

  const scrollBody = useRef<HTMLDivElement>(null);
  const savedPosition = useRef(0);
  const restoreTarget = useRef('');
  useEffect(() => {
    const body = scrollBody.current;
    if (!body || view !== 'stats' || !restoreTarget.current) return;
    body.scrollTop = savedPosition.current;
    const target = body.querySelector<HTMLElement | SVGElement>(`[data-location="${CSS.escape(restoreTarget.current)}"]`);
    target?.focus({ preventScroll: true });
    restoreTarget.current = '';
  }, [view]);
  function switchTab(next: typeof view) {
    if (next === view) return;
    setInspection({ ...current, day: undefined, selection: undefined, allDates: false, origin: undefined });
    setView(next);
  }
  function locate(selection: CalendarSelection) {
    if (view === 'stats') {
      savedPosition.current = scrollBody.current?.scrollTop ?? 0;
      setInspection({ ...current, day: undefined, selection, allDates: false, origin: selection.label });
    } else {
      setInspection({ ...current, day: undefined, selection });
    }
    setView('calendar');
  }
  function clearLocation() {
    setInspection({ ...current, selection: undefined, day: undefined });
    setEventPage({ scope: eventScope, index: 0 });
  }
  const dayTrigger = useRef<HTMLElement | SVGElement | null>(null);
  function openDay(day: string, trigger: HTMLElement | SVGElement) {
    dayTrigger.current = trigger;
    setInspection({ ...current, day, lastDay: day });
  }
  function closeDay() {
    setInspection({ ...current, day: undefined });
    const trigger = dayTrigger.current;
    requestAnimationFrame(() => {
      if (!trigger?.isConnected) return;
      trigger.focus({ preventScroll: true });
      trigger.scrollIntoView({ block: 'nearest' });
    });
  }
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (current.day && detailRef.current) {
      detailRef.current.querySelector('button')?.focus({ preventScroll: true });
      detailRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [current.day, view]);
  const detailDays = current.day ? [current.day] : [];
  if (current.day && view === 'stats' && comparing && inRange(current.day, detailRange)) detailDays.push(addDays(current.day, -7));
  const matchedRange = matchingEvents.filter((event) => inRange(event.date, range)).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  const calendarRange = current.allDates ? person.dateRange : range;
  const calendarDates = dates.filter((day) => inRange(day, calendarRange));
  const calendarMonths = new Map<string, string[]>();
  for (const day of calendarDates) {
    const month = day.slice(0, 7);
    if (!calendarMonths.has(month)) calendarMonths.set(month, []);
    calendarMonths.get(month)!.push(day);
  }
  const calendarValid = new Set(calendarDates.filter((day) => coverage.get(day)?.domainsCovered.length === 3));
  const matchedMinutes = new Map<string, number>();
  for (const event of matchingEvents) matchedMinutes.set(event.date, (matchedMinutes.get(event.date) ?? 0) + event.durationMin);
  const recorded = new Set(personEvents.map((event) => event.date));
  const peak = [...calendarValid].reduce((highest, date) => Math.max(highest, matchedMinutes.get(date) ?? 0), 0);
  const noActivity = longestRuns(calendarDates, (day) => calendarValid.has(day) && !matchedMinutes.has(day));
  const restDays = new Set(noActivity.flat());
  const restLabel = filtered ? emptyActivityLabel : '无活动';
  const missing = longestRuns(calendarDates, (day) => !calendarValid.has(day));
  const pageSize = 4;
  const pageCount = Math.max(1, Math.ceil(matchedRange.length / pageSize));
  const currentPage = eventPage.scope === eventScope ? Math.min(eventPage.index, pageCount - 1) : 0;
  const visibleEvents = matchedRange.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  function turnEventPage(index: number) {
    setEventPage({ scope: eventScope, index });
  }

  function clampDate(value: string) {
    if (value < person.dateRange[0]) return person.dateRange[0];
    if (value > person.dateRange[1]) return person.dateRange[1];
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

  const filters = (
    <div className="personal-filter"><span>筛选活动</span>{kindKeys.map((kind) => <button key={kind} aria-pressed={kinds.includes(kind)}
        onClick={() => { clearLocation(); setKinds(kinds.includes(kind) ? kinds.filter((item) => item !== kind) : [...kinds, kind]); }}>{activityKinds[kind]}</button>)}
        <select aria-label="活动强度" value={intensity} onChange={(event) => { clearLocation(); setIntensity(event.target.value); }}>
          <option value="">全部强度</option>{Object.entries(intensityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>{filtered && <button onClick={() => { clearLocation(); setKinds([]); setIntensity(''); }}>清除</button>}
      </div>
  );

  return (
    <section className="panel individual-panel" id="individuals" aria-labelledby="individual-heading">
      <header className="panel-heading">
        <h2 id="individual-heading">个人活动</h2>
        <div className="personal-heading-actions"><ActivityImport onImport={onImport} /><button className="source-button" aria-label="查看个人活动数据与标准来源" onClick={() => showSources([person.isSynthetic ? data.personal.source.sourceId : person.id, 'guideline_2021', 'activity_2018'])}><BookOpen size={14} aria-hidden="true" /><span>来源</span></button></div>
      </header>
      <div className="personal-profile">
        <label className="personal-case-label" htmlFor="personal-case-select">分析对象</label>
        <select id="personal-case-select" title={person.description} value={person.id} onChange={(event) => {
          const selected = data.personal.individuals.find((candidate) => candidate.id === event.target.value);
          if (selected) selectPerson(selected);
        }}>
          {data.personal.individuals.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.isSynthetic ? candidate.label : `本地 · ${candidate.label}`} · {candidate.ageYears}岁 · {sexLabel(candidate.sex)}</option>)}
        </select>
        <p className="personal-scenario" title={person.description}>{scenarioLabels[person.id] ?? person.description}</p>
      </div>

      <div className="personal-date-fields">
        <label><span className="field-label">开始日期</span><input type="date" value={range[0]} min={person.dateRange[0]} max={person.dateRange[1]} onInput={(event) => changeStart(event.currentTarget.value)} onChange={(event) => changeStart(event.target.value)} /></label>
        <label><span className="field-label">结束日期</span><input type="date" value={range[1]} min={person.dateRange[0]} max={person.dateRange[1]} onInput={(event) => changeEnd(event.currentTarget.value)} onChange={(event) => changeEnd(event.target.value)} /></label>
      </div>

      <div className="segmented personal-view-tabs" role="group" aria-label="个人视图内容">
        <button aria-pressed={view === 'stats'} onClick={() => switchTab('stats')}>活动统计</button>
        <button aria-pressed={view === 'calendar'} onClick={() => switchTab('calendar')}>活动日历</button>
        <button aria-pressed={view === 'records'} onClick={() => switchTab('records')}>活动明细</button>
      </div>

      <div className="personal-view-body" ref={scrollBody}>
      {view !== 'stats' && filters}
      {view === 'stats' && <div className="personal-view personal-stats-view">
      {!shortRecord && <><div className="personal-subheading">
        <h3>每周活动量{filtered && ' · 全部活动'}</h3>
        <button className="personal-text-button" onClick={() => setRange(person.dateRange)}>全部时间</button>
      </div>
      <div className="personal-week-legend"><span className="personal-aerobic-key">有氧活动量</span><span className="personal-survey-key">按调查口径折算</span><span className="personal-brush-hint">拖动选周</span></div>
      <WeekChart key={person.id} weeks={weeks} events={personEvents} range={range} onSelect={(next) => setRange(limitRange(next, person.dateRange))} /></>}

      <div className="personal-summary" aria-live="polite">
        <div className="personal-summary-caption">
          <span>{singleWeek ? '本周活动' : completeCount ? '选区周均' : '所选日期合计'} · {range.map(shortDate).join('–')}</span>
          {completeCount > 0 && <span>{singleWeek
            ? `本周${regularCount ? '符合' : '未达到'}“经常锻炼”标准`
            : `${completeCount} 个完整周中有 ${regularCount} 周符合“经常锻炼”标准`}</span>}
        </div>
        {shortRecord && <p>累计活动 {number(activityMinutes(selectedEvents, false))} 分钟 · 日均 {dailyMean} 分钟</p>}
        {partialCount > 0 && completeCount > 0 && <small>周均值和达标情况按 {completeCount} 个完整周计算。</small>}
        <div className="personal-guide-fields">
          <div><span>有氧活动量</span><p><strong>{number(aerobic)}</strong><span>等效分钟{completeCount && !singleWeek ? '/周' : ''}</span></p>{adultGuideline && completeCount > 0 && <small>{attainment(aerobicCount, '150 等效分钟/周')}</small>}</div>
          <div><span>力量训练</span><p><strong>{number(strength)}</strong><span>天{completeCount && !singleWeek ? '/周' : ''}</span></p>{adultGuideline && completeCount > 0 && <small>{attainment(strengthCount, '2 天/周')}</small>}</div>
        </div>
        <details className="personal-summary-details"><summary>查看统计详情</summary>
          <dl className="personal-stat-list">
            <dt>活动记录</dt><dd>{selectedEvents.length} 次 · {number(selectedEvents.reduce((sum, event) => sum + event.durationMin, 0))} 分钟</dd>
            <dt>日均时长</dt><dd>{validDates.length ? `${dailyMean} 分钟${allCovered ? '' : `（按 ${validDates.length} 天计算）`}` : '暂无完整记录'}</dd>
            <dt>按调查口径折算</dt><dd>{number(survey)} 等效分钟{completeCount ? '/周' : ''}</dd>
          </dl>
          <details><summary>计算方法与来源</summary>
            {adultGuideline && <p>每周推荐：有氧 ≥150 等效分钟，力量 ≥2 天。</p>}
            <p>等效分钟 = 中等强度分钟 + 2 × 高强度分钟。</p>
            <p>按 2018 年调查规则，中等或高强度活动一次持续至少 10 分钟，才计入活动量。<button className="personal-text-button" onClick={() => showSources(['activity_2018'])}>调查来源</button></p>
            <p>“经常锻炼”标准：每周至少 3 次中高强度锻炼，每次至少 30 分钟。</p>
            {completeCount > 0 && !singleWeek && <p>{completeCount} 个完整周中，{insufficientCount ? `有 ${insufficientCount} 周不足 150 等效分钟` : '每周都达到 150 等效分钟'}。</p>}
            {!completeCount && <p>没有完整周，仅显示累计量。</p>}
            {partialCount > 0 && completeCount > 0 && <p>完整周：{fullWeeks.map((week) => `${shortDate(week.start)}–${shortDate(week.end)}`).join('、')}。</p>}
          </details>
        </details>
      </div>
      {addDays(range[0], 6) < range[1] && <label className="personal-week-picker"><span>查看周</span><select value={current.week ?? ''} onChange={(event) => setInspection({ scope: eventScope, week: event.target.value })}>
        <option value="">整个选区</option>
        {selectedWeeks.map((week) => <option key={week.start} value={week.start}>{limitRange([week.start, week.end], range).map(shortDate).join(' – ')}</option>)}
      </select></label>}
      {filters}
      {detailRange[1] <= addDays(detailRange[0], 6) && !strengthOnly && <div className="personal-subheading personal-metric-switch"><button className="personal-text-button" onClick={() => setComparisonMetric(equivalent ? 'duration' : 'aerobic')}>{equivalent ? '切换为实际时长' : '切换为有氧等效量'}</button></div>}
      <DailyDistribution key={`${person.id}|${detailRange.join("|")}`} events={matchingEvents} equivalent={equivalent && detailRange[1] <= addDays(detailRange[0], 6)} lastDay={current.lastDay} detailOpen={!!current.day} onLocate={locate} kinds={kinds} onDay={openDay} range={detailRange} coverage={coverage} />
      {naturalWeek && <div className="personal-compare">
        <button className="personal-text-button" disabled={!canCompare} aria-pressed={!!comparing}
            onClick={() => setInspection({ ...current, compareKey: comparing ? undefined : compareKey })}>{comparing ? '收起比较' : '与上周比较'}</button>

        {!canCompare && <small>{!naturalWeek ? '请选择完整的一周（周一至周日）。' : !thisWeek?.full ? '本周记录不完整。' : !previousWeek ? '没有上周记录。' : '上周记录不全。'}</small>}
        {comparing && <><div className="personal-compare-metric"><strong>{comparisonTitle}</strong>
</div>
          {maxChange === 0 ? <p>本周 {number(currentTotal)} {unit}，每天都与上周同一天相同。</p> : <>
          <div className="personal-compare-total"><span>本周 <b>{number(currentTotal)}</b> {unit}</span>
            <span>上周 <b>{number(previousTotal)}</b> {unit}</span>
            <strong>{currentTotal === previousTotal ? '两周总量相同' : `比上周${currentTotal > previousTotal ? '多' : '少'} ${number(Math.abs(currentTotal - previousTotal))} ${unit}`}</strong></div>
          {strengthOnly && <p>力量训练天数 · 本周 {comparisonDays.filter((day) => day.minutes > 0).length} 天 / 上周 {comparisonDays.filter((day) => day.prior > 0).length} 天</p>}
          <p>与上周同一天相比（{unit}）</p>
          <div className="personal-compare-days">{comparisonDays.map((day, index) => <button key={day.date} className={Math.abs(day.difference) === maxChange ? 'largest-change' : undefined} aria-pressed={current.lastDay === day.date}
            aria-label={`${day.date} 对比 ${day.previous}，${day.minutes} 对 ${day.prior}，差值 ${signedMinutes(day.difference)} ${unit}，查看记录`}
            onClick={(event) => openDay(day.date, event.currentTarget)}>周{weekdayLabels[index]}<strong>{signedMinutes(day.difference)}</strong></button>)}</div></>}
        </>}
      </div>}

      </div>}
      {view === 'calendar' && <div className="personal-view personal-calendar-view">
      <div className="personal-subheading personal-calendar-heading"><h3>活动日历</h3><span>{calendarRange.join(' 至 ')}</span>
        {(range[0] !== person.dateRange[0] || range[1] !== person.dateRange[1]) && <button className="personal-text-button" onClick={() => setInspection({ ...current, day: undefined, selection: undefined, allDates: !current.allDates })}>{current.allDates ? '所选日期' : '全部日期'}</button>}</div>
      <div className="personal-calendar-links">
        {peak > 0 && <button onClick={() => locate({ label: '最高活动日', dates: [...calendarValid].filter((day) => matchedMinutes.get(day) === peak) })}>最高 {peak} 分钟</button>}
        {noActivity.length > 0 && <button onClick={() => locate({ label: `最长${restLabel}段`, dates: [...restDays] })}>连续{restLabel}最长 {noActivity[0].length} 天，共 {noActivity.length} 段</button>}
        {missing.length > 0 && <button onClick={() => locate({ label: '最长记录不完整段', dates: missing.flat() })}>连续缺记录最长 {missing[0].length} 天，共 {missing.length} 段</button>}
      </div>
      {(current.origin || current.selection) && <div className="personal-subheading"><span>{current.selection && (current.selection.context ? `${current.selection.context.length} 个${current.selection.weekdayLabel}中有 ${current.selection.dates.length} 天${current.selection.kind === '力量' ? '练了力量' : '做了有氧活动'}` : `${current.selection.label} · ${current.selection.dates.length} 天`)}</span>
        <button className="personal-text-button" onClick={() => {
          if (current.origin) {
            restoreTarget.current = current.origin;
            switchTab('stats');
          } else clearLocation();
        }}>{current.origin ? '返回分布' : '清除高亮'}</button></div>}
      {[...calendarMonths].map(([month, monthDates]) => <section className="personal-month" key={month} aria-label={month}>
        <div className="personal-month-heading"><h4>{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</h4><span>活动时长（分钟）</span></div>
      <div className="personal-calendar-weekdays" aria-hidden="true">{weekdayLabels.map((day) => <span key={day}>{day}</span>)}</div>
      <div className="personal-calendar" role="group" aria-label="每日活动时长日历，点击日期查看详情">
        {monthDates.map((day) => {
          const minutes = matchedMinutes.get(day) ?? 0;
          const record = coverage.get(day);
          const selected = inRange(day, range);
          const covered = record?.domainsCovered.length === 3;
          const contextKind = current.selection?.context?.includes(day) ? current.selection.kind : undefined;
          const kindLabel = contextKind && (current.selection?.dates.includes(day) ? contextKind : `无${contextKind}`);
          const activityLabel = matchedMinutes.has(day) ? `${minutes} 分钟` : recorded.has(day) ? emptyActivityLabel : '无活动';
          const description = `${day} · ${covered ? activityLabel : matchedMinutes.has(day) ? `${minutes} 分钟（记录不全）` : '记录不全'}`;
          const isPeak = calendarValid.has(day) && peak > 0 && minutes === peak;
          const rest = restDays.has(day);
          const highlighted = current.selection?.dates.includes(day);
          return <button key={day} type="button" className={`personal-calendar-day${current.lastDay === day ? ' is-inspected' : ''}${rest ? ' is-rest' : ''}${isPeak ? ' is-peak' : ''}${highlighted ? ' is-highlighted' : ''}${selected ? ' is-selected' : ''}${covered ? '' : ' is-unknown'}`}
            style={{ gridColumnStart: day === monthDates[0] ? weekday(day) + 1 : undefined, backgroundColor: covered ? heatColor(Math.min(minutes / 90, 1)) : undefined }}
            aria-label={description} aria-pressed={selected} title={description} onClick={(event) => openDay(day, event.currentTarget)}>
            <span className="personal-calendar-date">{Number(day.slice(8))}</span>
            <small>{!covered ? '记录不全' : kindLabel || (matchedMinutes.has(day) ? number(minutes) : recorded.has(day) ? emptyActivityLabel : '无活动')}</small>
          </button>;
        })}
      </div>
      </section>)}
      <div className="personal-calendar-legend"><span>活动时长（分钟）{filtered && ' · 已筛选'}</span><div><span>0</span>{[0, 0.33, 0.66, 1].map((value) => <i key={value} style={{ backgroundColor: heatColor(value) }} />)}<span>90+</span></div></div>

      </div>}
      {view !== 'records' && current.day && <div className="personal-events" ref={detailRef} aria-live="polite">
        <div className="personal-event-heading"><h3>{current.day} 活动明细</h3><button className="personal-text-button" onClick={closeDay}>收起</button></div>
        <div className="personal-detail-days">{detailDays.map((date, index) => {
          const events = matchingEvents.filter((event) => event.date === date).sort((a, b) => a.startTime.localeCompare(b.startTime));
          return <div key={date}>{detailDays.length > 1 && <strong>{index ? '上周' : '本周'} · {shortDate(date)}</strong>}
            {events.length > 0 && <ul>{events.map((event) => <ActivityRow key={event.id} event={event} name={data.personal.activityTypes[event.activityId] ?? event.activityId} />)}</ul>}
            {coverage.get(date)?.domainsCovered.length !== 3 ? <p>当天记录不完整。</p> : !events.length && <p>{recorded.has(date) ? strengthOnly && !intensity ? '当天没有力量训练。' : '当天没有符合筛选条件的活动。' : '已确认无活动。'}</p>}
          </div>;
        })}</div>
      </div>}
      {view === 'records' && <div className="personal-view personal-records-view">
      <div className="personal-events">
        <div className="personal-event-heading"><h3>活动记录</h3><span>{matchedRange.length} 条</span></div>
        {matchedRange.length ? <>
          <ul>{visibleEvents.map((event) => <ActivityRow key={event.id} event={event} name={data.personal.activityTypes[event.activityId] ?? event.activityId} showDate />)}</ul>
          <div className="personal-event-pagination" aria-label="活动记录分页">
            <button onClick={() => turnEventPage(currentPage - 1)} disabled={currentPage === 0}>上一页</button>
            <span>{currentPage + 1} / {pageCount}</span>
            <button onClick={() => turnEventPage(currentPage + 1)} disabled={currentPage >= pageCount - 1}>下一页</button>
          </div>
        </> : <p className="empty-state">{filtered && selectedEvents.length ? '这段时间没有符合筛选条件的活动。' : allCovered ? '所选日期已确认无活动。' : '这段时间的记录不完整。'}</p>}
      </div>
      </div>}
      </div>
    </section>
  );
}
