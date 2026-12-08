import { useEffect, useRef, useState, type ReactNode } from 'react';
import { extent, scaleLinear } from 'd3';
import { useAnalysis } from '../store';
import { addDays, ageBand, bodyMetrics, monday, number, personalRules, sexLabel, shortDate, limitRange } from '../metrics';
import type { BodyMetric, Data, Measurement, Person, PopulationRecord, StandardRule } from '../types';
import type { ChartTip } from './ChartTooltip';
import './PersonalComparison.css';

const metrics: BodyMetric[] = ['vital_capacity', 'body_fat_pct', 'grip_strength'];
const signed = (value: number) => `${value < 0 ? '−' : value > 0 ? '+' : ''}${number(Math.abs(value))}`;
const deltaUnit = (metric: BodyMetric) => metric === 'body_fat_pct' ? '个百分点' : bodyMetrics[metric].unit;
const condition = (rule: StandardRule) => rule.rawCondition?.replace(/(\d)-(\d)/g, '$1–$2') ?? '规则待核对';

function ScoringAxis({ rules, measurement, mean, metric, onTip }: {
  rules: StandardRule[]; measurement?: Measurement; mean?: PopulationRecord; metric: BodyMetric; onTip: (tip: ChartTip | null) => void;
}) {
  const meta = bodyMetrics[metric];
  const values = rules.flatMap((rule) => [rule.lower, rule.upper]).filter((value): value is number => value !== null);
  if (measurement) values.push(measurement.value);
  if (mean?.value != null) values.push(mean.value);
  const [lo = 0, hi = 100] = extent(values);
  const pad = Math.max((hi - lo) * .08, metric === 'vital_capacity' ? 100 : 1);
  const x = scaleLinear().domain([Math.max(0, lo - pad), hi + pad]).range([24, 316]).nice(4);
  const [start, end] = x.domain();
  const color = scaleLinear<string>().domain([10, 60, 100]).range(['#f4e9dc', '#f3ce91', '#e8ad48']);
  const showRule = (rule: StandardRule, clientX: number, clientY: number) => onTip({ x: clientX, y: clientY, title: `${meta.label} · 2023单项标准`, rows: [
    { label: '测值区间', value: `${condition(rule)} ${meta.unit}` }, { label: '单项分值', value: `${rule.score} 分` },
  ], note: '规则按模拟案例的实际年龄和性别匹配。' });
  return <svg className="personal-body-score-axis" viewBox="0 0 340 76" role="group" aria-label={`${meta.label}评分区间，悬浮查看每档测值和单项分`} onPointerLeave={() => onTip(null)}>
    {rules.map((rule) => <rect key={rule.ruleId} x={x(rule.lower ?? start)} y="20" width={Math.max(1, x(rule.upper ?? end) - x(rule.lower ?? start))} height="21" rx="1" fill={color(rule.score)} stroke={rule.ruleId === measurement?.standardRuleId ? '#85452a' : '#fffaf1'} strokeWidth={rule.ruleId === measurement?.standardRuleId ? 2 : .6}
      tabIndex={0} role="img" aria-label={`${condition(rule)}${meta.unit}，${rule.score}分`}
      onPointerMove={(event) => showRule(rule, event.clientX, event.clientY)} onBlur={() => onTip(null)}
      onFocus={(event) => { const box = event.currentTarget.getBoundingClientRect(); showRule(rule, box.left, box.bottom); }} />)}
    {mean?.value != null && <g><line x1={x(mean.value)} x2={x(mean.value)} y1="20" y2="48" stroke="#77644e" strokeWidth="1.5" /><rect x={x(mean.value)-3} y="43" width="6" height="6" fill="#77644e" /></g>}
    {measurement && <g><line x1={x(measurement.value)} x2={x(measurement.value)} y1="10" y2="43" stroke="#c05a36" strokeWidth="1.7" /><circle cx={x(measurement.value)} cy="10" r="4.5" fill="#d66a40" stroke="#fffdf9" strokeWidth="1.5" /></g>}
    <line x1="24" x2="316" y1="53" y2="53" stroke="#d7c8b6" />
    {x.ticks(4).map((tick) => <g key={tick}><line x1={x(tick)} x2={x(tick)} y1="53" y2="57" stroke="#b7a38b" /><text x={x(tick)} y="71" textAnchor="middle">{number(tick)}</text></g>)}
  </svg>;
}

function MeasurementHistory({ data, person, metric, mean, selectedDate, onTip }: {
  data: Data; person: Person; metric: BodyMetric; mean?: PopulationRecord; selectedDate?: string; onTip: (tip: ChartTip | null) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(118);
  const setRange = useAnalysis((state) => state.setRange);
  const records = data.personal.physiqueRecords.filter((record) => record.individualId === person.id && record.metricId === metric).sort((a,b) => a.date.localeCompare(b.date));
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width > 0) setHeight(Math.max(96, entry.contentRect.height * 340 / entry.contentRect.width)); });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);
  const meta = bodyMetrics[metric];
  const values = records.map((record) => record.value);
  if (mean?.value != null) values.push(mean.value);
  const [lo = 0, hi = 100] = extent(values);
  const pad = Math.max((hi - lo) * .3, metric === 'vital_capacity' ? 20 : .3);
  const y = scaleLinear().domain([Math.max(0, lo - pad), hi + pad]).nice(3).range([height - 27, 17]);
  const first = records[0]?.date;
  const last = records.at(-1)?.date;
  const x = scaleLinear().domain(first && last && first !== last ? [Date.parse(first), Date.parse(last)] : [0, 1]).range([66, 303]);
  const position = (record: Measurement) => first === last ? 185 : x(Date.parse(record.date));
  const select = (record: Measurement) => {
    const start = monday(record.date);
    setRange(limitRange([start, addDays(start, 6)], person.dateRange));
  };
  function show(record: Measurement, clientX: number, clientY: number) {
    onTip({ x: clientX, y: clientY, title: `${record.date} · ${meta.label}模拟体测`, rows: [
      { label: '个人测值', value: `${number(record.value)} ${meta.unit}` },
      { label: '2023单项分', value: record.score == null ? '—' : `${record.score} 分` },
      ...(mean?.value != null ? [{ label: '较2025同组均值', value: `${signed(record.value - mean.value)} ${deltaUnit(metric)}` }] : []),
    ], note: '点选后查看该次体测所在活动周。点表示实际模拟记录，日期之间不插值。' });
  }
  return <section className="personal-body-history" aria-label="体测记录对照">
    <div className="personal-body-section-heading"><h3>体测记录对照</h3><span>{records[0]?.date.slice(0,4)} · {records.length}次 · {meta.unit}</span></div>
    <div className="personal-body-history-plot" ref={wrapRef}>
      {records.length ? <svg viewBox={`0 0 340 ${height}`} className="personal-body-history-svg" role="group" aria-label={`${meta.label}的${records.length}次模拟体测，点选日期查看对应活动周`} onPointerLeave={() => onTip(null)}>
        {y.ticks(3).map((tick) => <g key={tick} aria-hidden="true"><line x1="47" x2="325" y1={y(tick)} y2={y(tick)} stroke="#eadfd3" strokeDasharray="2 3" /><text x="39" y={y(tick)+4} textAnchor="end">{number(tick)}</text></g>)}
        {mean?.value != null && <g aria-hidden="true"><line x1="47" x2="325" y1={y(mean.value)} y2={y(mean.value)} stroke="#ac926e" strokeDasharray="5 3" /><text x="327" y={y(mean.value)-6} textAnchor="end" className="personal-body-mean-label">2025均值 {number(mean.value)}</text></g>}
        {records.map((record) => <g key={record.id} role="button" tabIndex={0} className="personal-body-history-point" aria-pressed={record.date === selectedDate} aria-label={`${record.date}，${meta.label}${number(record.value)}${meta.unit}，单项${record.score ?? '暂无'}分，查看对应活动周`}
          onClick={() => select(record)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(record); } }}
          onPointerMove={(event) => show(record, event.clientX, event.clientY)} onBlur={() => onTip(null)}
          onFocus={(event) => { const box = event.currentTarget.getBoundingClientRect(); show(record, box.left, box.top); }}>
          <rect x={position(record)-24} y="8" width="48" height={height-13} fill="transparent" />
          <line x1={position(record)} x2={position(record)} y1={y(record.value)} y2={height-27} stroke="#edd8c2" />
          <circle cx={position(record)} cy={y(record.value)} r={record.date === selectedDate ? 6 : 4.5} fill={record.date === selectedDate ? '#c45a35' : '#e8b17e'} stroke="#fffdf9" strokeWidth="1.5" />
          <text x={position(record)} y={y(record.value)+17} textAnchor="middle" className="personal-body-record-value">{number(record.value)}</text>
          <text x={position(record)} y={height-7} textAnchor="middle">{shortDate(record.date)}</text>
        </g>)}
      </svg> : <p className="personal-body-no-record">暂无该指标体测记录</p>}
    </div>
    <p className="personal-body-history-hint">点选记录，联动对应活动周 · 模拟数据</p>
  </section>;
}

export default function PersonalComparison({ data, person, snapshot, onTip, measurementSelection }: { data: Data; person: Person; snapshot: Measurement[]; onTip: (tip: ChartTip | null) => void; measurementSelection: ReactNode }) {
  const metric = useAnalysis((state) => state.bodyMetric);
  const setMetric = useAnalysis((state) => state.setBodyMetric);
  const meta = bodyMetrics[metric];
  const age = ageBand(person.ageYears);
  const rows = metrics.map((key) => ({ metric: key, measurement: snapshot.find((record) => record.metricId === key), mean: data.physique.find((record) => record.metricId === key && record.surveyRoundId === '2025' && record.group.sex === person.sex && record.group.ageMin === age) }));
  const selected = rows.find((row) => row.metric === metric)!;
  const rules = personalRules(data, person, metric);
  const matchedRule = rules.find((rule) => rule.ruleId === selected.measurement?.standardRuleId);
  return <div className="personal-body-content">
    <p className="personal-body-context">{person.label} · {person.ageYears}岁{sexLabel(person.sex)}<span title={`2025年全国${age}–${age + 4}岁${sexLabel(person.sex)}均值`}>全国同组参照</span></p>
    {measurementSelection}
    <section className="personal-body-overview" aria-label="三项个人测值概览">
      <div className="personal-body-table-head"><span>指标 / 单位</span><span>本人</span><span>2025均值</span><span>差值</span><span>分</span></div>
      {rows.map((row) => {
        const diff = row.measurement && row.mean?.value != null ? row.measurement.value - row.mean.value : null;
        return <button key={row.metric} className="personal-body-row" aria-pressed={metric === row.metric} onClick={() => { setMetric(row.metric); onTip(null); }} aria-label={`${bodyMetrics[row.metric].label}，个人${row.measurement?.value ?? '无记录'}，群体均值${row.mean?.value ?? '无数据'}，单项${row.measurement?.score ?? '暂无'}分，查看评分与体测记录`}>
          <span className="personal-body-row-label">{bodyMetrics[row.metric].label}<small>{bodyMetrics[row.metric].unit}</small></span>
          <strong>{row.measurement ? number(row.measurement.value) : '—'}</strong><span>{row.mean?.value != null ? number(row.mean.value) : '—'}</span><span className="personal-body-delta">{diff == null ? '—' : `${signed(diff)}${deltaUnit(row.metric)}`}</span><span>{row.measurement?.score ?? '—'}</span>
        </button>;
      })}
    </section>
    <section className="personal-body-scoring" aria-label="单项评分依据">
      <div className="personal-body-section-heading"><h3>{meta.label} · 评分区间</h3><strong>{selected.measurement?.score == null ? '暂无测值' : `${selected.measurement.score} 分`}</strong></div>
      <ScoringAxis rules={rules} measurement={selected.measurement} mean={selected.mean} metric={metric} onTip={onTip} />
      <div className="personal-body-score-legend"><span><i className="ref-dot" />本人</span><span><i className="ref-square" />2025均值</span><span>色带为2023单项分</span></div>
      <p className="personal-body-rule">{matchedRule ? <><strong>{condition(matchedRule)} {meta.unit}</strong><span>对应 {matchedRule.score} 分 · 标准按{person.ageYears}岁{sexLabel(person.sex)}</span></> : '当前时段无体测，可点选下方记录查看。'}</p>
    </section>
    <MeasurementHistory data={data} person={person} metric={metric} mean={selected.mean} selectedDate={selected.measurement?.date} onTip={onTip} />
  </div>;
}
