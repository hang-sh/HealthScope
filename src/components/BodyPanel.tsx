import { useState } from 'react';
import { extent, scaleLinear } from 'd3';
import { BookOpen, Info } from 'lucide-react';
import { useAnalysis } from '../store';
import { ageBand, bodyMetrics, inRange, number, physicalSnapshot, sexLabel } from '../metrics';
import { ChartTooltip, type ChartTip } from './ChartTooltip';
import type { BodyMetric, Data, Measurement, Person } from '../types';
import PersonalComparison from './PersonalComparison';
import './BodyPanel.css';

const metricKeys: BodyMetric[] = ['vital_capacity', 'body_fat_pct', 'grip_strength'];
const adultAges = Array.from({ length: 8 }, (_, index) => 20 + index * 5);

interface ChangeCell {
  age: number;
  metric: BodyMetric;
  before: number | null;
  after: number | null;
  difference: number | null;
  relative: number | null;
}

function changeMatrix(data: Data, sex: Person['sex']): ChangeCell[] {
  return metricKeys.flatMap((metric) => adultAges.map((age) => {
    const findValue = (year: string) => data.physique.find((record) => record.metricId === metric
      && record.surveyRoundId === year && record.group.sex === sex && record.group.ageMin === age && record.group.ageMax === age + 4
      && !record.group.regionId && !record.group.residence)?.value ?? null;
    const before = findValue('2020');
    const after = findValue('2025');
    const difference = before !== null && after !== null ? after - before : null;
    return { age, metric, before, after, difference, relative: difference !== null && before !== null && before !== 0 ? difference / before * 100 : null };
  }));
}

function signed(value: number, digits = 1) {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${number(Math.abs(value), digits)}`;
}

function differenceUnit(metric: BodyMetric) {
  return metric === 'body_fat_pct' ? '个百分点' : bodyMetrics[metric].unit;
}

function ComparisonAxis({ data, cell, measurement }: { data: Data; cell: ChangeCell; measurement?: Measurement }) {
  const values = data.physique.filter((record) => record.metricId === cell.metric
    && (record.surveyRoundId === '2020' || record.surveyRoundId === '2025'))
    .map((record) => record.value).filter((value): value is number => value !== null);
  if (measurement) values.push(measurement.value);
  const [minimum = 0, maximum = 100] = extent(values);
  const padding = Math.max((maximum - minimum) * 0.08, cell.metric === 'vital_capacity' ? 50 : 0.5);
  const x = scaleLinear().domain([Math.max(0, minimum - padding), maximum + padding]).range([17, 283]).nice(3);
  const expandedX = x.copy().range([48, 286]);
  return <><svg className="body-comparison-axis" viewBox="0 0 300 27" aria-hidden="true">
    <line x1={17} x2={283} y1={9} y2={9} stroke="#ded0c1" />
    {x.ticks(3).map((value) => <g key={value}>
      <line x1={x(value)} x2={x(value)} y1={8} y2={13} stroke="#bba994" />
      <text x={x(value)} y={25} textAnchor="middle">{number(value)}</text>
    </g>)}
    {cell.before !== null && <circle cx={x(cell.before)} cy={9} r={3.6} stroke="#987958" strokeWidth={1.6} fill="#fffdf9" />}
    {cell.after !== null && <circle cx={x(cell.after)} cy={9} r={3.6} fill="#ca6a39" stroke="#fffdf9" strokeWidth={0.8} />}
    {measurement && <path d={`M${x(measurement.value)},3 l5,6 -5,6 -5,-6 Z`} fill="#7d4a53" stroke="#fffdf9" strokeWidth={1} />}
  </svg>
    <svg className="body-comparison-axis-expanded" viewBox="0 0 300 82" aria-hidden="true">
      {x.ticks(3).map((value) => <g key={value}>
        <line x1={expandedX(value)} x2={expandedX(value)} y1="5" y2="64" stroke="#e6d9cc" strokeDasharray="2 3" />
        <text x={expandedX(value)} y="78" textAnchor="middle">{number(value)}</text>
      </g>)}
      {[[12, '2020'], [32, '2025'], ...(measurement ? [[52, '本人']] : [])].map(([cy, label]) => <g key={label}>
        <text x="3" y={Number(cy) + 4}>{label}</text>
        <line x1="48" x2="286" y1={Number(cy)} y2={Number(cy)} stroke="#eadfd3" strokeWidth=".7" />
      </g>)}
      {cell.before !== null && cell.after !== null && <line x1={expandedX(cell.before)} x2={expandedX(cell.after)} y1="12" y2="32" stroke="#c6a98a" strokeWidth="1.5" />}
      {cell.before !== null && <circle cx={expandedX(cell.before)} cy="12" r="3.6" stroke="#987958" strokeWidth="1.6" fill="#fffdf9" />}
      {cell.after !== null && <circle cx={expandedX(cell.after)} cy="32" r="3.6" fill="#ca6a39" stroke="#fffdf9" strokeWidth=".8" />}
      {measurement && <path d={`M${expandedX(measurement.value)},47 l5,5 -5,5 -5,-5 Z`} fill="#7d4a53" stroke="#fffdf9" strokeWidth="1" />}
      <line x1="48" x2="286" y1="64" y2="64" stroke="#cdbba7" />
    </svg>
  </>;

}

type MeasurementMode = 'recent' | 'within';
const measurementDate = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;

function MeasurementSelection({ date, recentDate, rangeEnd, outsideRange, mode, person, onChange }: {
  date?: string;
  recentDate?: string;
  rangeEnd: string;
  outsideRange: boolean;
  mode: MeasurementMode;
  person: Person;
  onChange: (mode: MeasurementMode) => void;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const dateDescription = date ? `使用${measurementDate(date)}记录，${outsideRange ? '选区外沿用' : '位于当前选区内'}` : '暂无体测记录';
  return <div className="body-measurement-selection">
    <div className="body-measurement-setting">
      <label htmlFor="body-measurement-policy">体测</label>
      <select id="body-measurement-policy" aria-label="体测取值" value={mode} onChange={(event) => onChange(event.target.value === 'within' ? 'within' : 'recent')}>
        <option value="recent">沿用最近一次</option>
        <option value="within">仅用选区内</option>
      </select>
      <div className="body-measurement-feedback" role="status" title={dateDescription}>
        {date ? <><strong>{measurementDate(date)}</strong>{outsideRange && <span className="body-measurement-outside">选区外</span>}</> : <span>无记录</span>}
      </div>
      <button type="button" className="body-measurement-info" aria-label="体测取值说明" title="取值与参照说明" aria-expanded={showDetails} aria-controls="body-measurement-details" onClick={() => setShowDetails((open) => !open)}><Info size={15} aria-hidden="true" /></button>
    </div>
    {!date && <div className="body-measurement-empty">
      <span>{mode === 'within' ? '选区内无体测' : `截至${measurementDate(rangeEnd)}无体测`}</span>
      {mode === 'within' && recentDate && <button type="button" className="body-recover" onClick={() => onChange('recent')}>沿用{measurementDate(recentDate)}体测</button>}
    </div>}
    <div className="body-measurement-details" id="body-measurement-details" hidden={!showDetails}>
      <p><strong>沿用最近一次：</strong>取截至{measurementDate(rangeEnd)}的最近体测。</p>
      <p><strong>仅用选区内：</strong>只取右栏所选日期内的体测，没有记录时显示缺失。</p>
      <p>{dateDescription}。</p>
      <p>{person.label} · {person.ageYears}岁{sexLabel(person.sex)}；群体参照为2025年全国{ageBand(person.ageYears)}–{ageBand(person.ageYears) + 4}岁{sexLabel(person.sex)}，评分依据为2023年标准单项分。</p>
    </div>
  </div>;
}

export default function BodyPanel({ data, person }: { data: Data; person: Person }) {
  const state = useAnalysis();
  const [view, setView] = useState<'population' | 'reference'>('population');
  const [tip, setTip] = useState<ChartTip | null>(null);
  const populationView = view === 'population';
  const meta = bodyMetrics[state.bodyMetric];
  const [manualReference, setManualReference] = useState<{ age: number; sex: Person['sex'] } | null>(null);
  const caseAge = ageBand(person.ageYears);
  const { age: selectedAge, sex: referenceSex } = manualReference ?? { age: caseAge, sex: person.sex };
  const otherSex = referenceSex === 'female' ? 'male' : 'female';
  const cells = changeMatrix(data, referenceSex);
  const selectedCell = cells.find((cell) => cell.age === selectedAge && cell.metric === state.bodyMetric);
  const otherCell = changeMatrix(data, otherSex).find((cell) => cell.age === selectedAge && cell.metric === state.bodyMetric);
  const latestMean = selectedCell?.after;
  const largest = cells.reduce<ChangeCell | null>((result, cell) => cell.relative !== null
    && (result?.relative === null || result === null || Math.abs(cell.relative) > Math.abs(result.relative)) ? cell : result, null);
  const maximumChange = Math.ceil(Math.max(1, ...(['female', 'male'] as const).flatMap((sex) => changeMatrix(data, sex).map((cell) => Math.abs(cell.relative ?? 0)))));
  const changeColor = scaleLinear<string>().domain([-maximumChange, 0, maximumChange]).range(['#ddb2c1', '#fbf4e9', '#eea06a']);
  const snapshot = physicalSnapshot(data, person, state.range, state.measurementMode);
  const actualCaseGroup = selectedAge === caseAge && referenceSex === person.sex;
  const selectedSample = actualCaseGroup ? snapshot.find((record) => record.metricId === state.bodyMetric) : undefined;
  const snapshotDate = snapshot[0]?.date;
  const measuredOutsideRange = Boolean(snapshotDate && !inRange(snapshotDate, state.range));
  const recentDate = physicalSnapshot(data, person, state.range, 'recent')[0]?.date;
  const bmi = snapshot.find((record) => record.metricId === 'bmi');
  const measurementSelection = person.isSynthetic ? <MeasurementSelection
    date={snapshotDate} recentDate={recentDate} rangeEnd={state.range[1]} outsideRange={measuredOutsideRange}
    mode={state.measurementMode} person={person} onChange={(mode) => { state.setMeasurementMode(mode); setTip(null); }}
  /> : null;

  function chooseCell(cell: ChangeCell) {
    state.setBodyMetric(cell.metric);
    setManualReference({ age: cell.age, sex: referenceSex });
    setTip(null);
  }

  function showCellTip(cell: ChangeCell, x: number, y: number) {
    const unit = bodyMetrics[cell.metric].unit;
    setTip({
      x, y,
      title: `${cell.age}–${cell.age + 4}岁${sexLabel(referenceSex)} · ${bodyMetrics[cell.metric].label}`,
      rows: [
        { label: '2020均值', value: cell.before !== null ? `${number(cell.before)} ${unit}` : '未发布' },
        { label: '2025均值', value: cell.after !== null ? `${number(cell.after)} ${unit}` : '未发布' },
        { label: '绝对变化', value: cell.difference !== null ? `${signed(cell.difference)} ${differenceUnit(cell.metric)}` : '无法比较' },
        { label: '相对变化', value: cell.relative !== null ? `${signed(cell.relative)}%` : '无法比较' },
      ],
      note: '两个时间截面的群体均值比较，正负表示升降。',
    });
  }

  function showComparisonTip(cell: ChangeCell, x: number, y: number) {
    const sample = actualCaseGroup ? snapshot.find((record) => record.metricId === cell.metric) : undefined;
    const unit = bodyMetrics[cell.metric].unit;
    setTip({
      x, y,
      title: `${cell.age}–${cell.age + 4}岁${sexLabel(referenceSex)} · ${bodyMetrics[cell.metric].label}`,
      rows: [
        { label: '2020群体均值', value: cell.before !== null ? `${number(cell.before)} ${unit}` : '未发布' },
        { label: '2025群体均值', value: cell.after !== null ? `${number(cell.after)} ${unit}` : '未发布' },
        { label: '群体均值差', value: cell.difference !== null ? `${signed(cell.difference)} ${differenceUnit(cell.metric)}` : '无法比较' },
        { label: '模拟本人', value: sample ? `${number(sample.value)} ${unit}` : actualCaseGroup ? '所选时段无体测' : '与当前年龄或性别不匹配' },
        { label: '2023标准单项分', value: sample?.score !== undefined ? `${sample.score} 分` : '—' },
      ],
      note: sample ? `${sample.date}检测，评分按案例实际${person.ageYears}岁${sexLabel(person.sex)}。各行使用自己的原始单位。` : !actualCaseGroup ? '各行使用自己的原始单位；选择“恢复案例匹配”可恢复本人所在群体。' : state.measurementMode === 'within' ? '所选区间内无体测；可选择“沿用最近体测”，使用截至区间结束的最近一次检测。' : `截至${state.range[1]}无个人体测记录。`,
    });
  }

  return <section className={`panel body-reference-panel body-compact-panel ${populationView ? 'body-population-view' : 'body-personal-view'}`} aria-labelledby="body-reference-heading">
    <header className="panel-heading">
      <h2 id="body-reference-heading">体质变化与对照</h2>
      <button type="button" className="source-button" onClick={() => state.showSources(['physique_2020', 'physique_2025', 'standard_2023', data.personal.source.sourceId])} aria-label="查看体质数据与标准来源"><BookOpen size={15} />来源</button>
    </header>
    <div className="segmented body-view-tabs" aria-label="体质视图">
      <button type="button" aria-pressed={populationView} onClick={() => { setView('population'); setTip(null); }}>群体变化</button>
      <button type="button" aria-pressed={!populationView} onClick={() => { setView('reference'); setTip(null); }}>个人对照</button>
    </div>
    {populationView && <>
      <div className="body-matrix-controls">
        <div className="segmented body-sex-tabs" aria-label="群体性别">
          {(['female', 'male'] as const).map((sex) => <button key={sex} type="button" aria-pressed={referenceSex === sex} onClick={() => { if (sex !== referenceSex) setManualReference({ age: selectedAge, sex }); setTip(null); }}>{sexLabel(sex)}</button>)}
        </div>
        <span className="body-matrix-period">2020 → 2025</span>
        <button className="body-largest" type="button" disabled={!largest} onClick={() => { if (largest) chooseCell(largest); }} title="定位当前性别24个单元中绝对相对变化最大的单元">最大变化</button>
      </div>
      <div className="body-change-matrix" role="group" aria-label={`全国${sexLabel(referenceSex)}2020至2025均值相对变化百分比矩阵`}>
        <span className="body-matrix-unit">相对%</span>
        {adultAges.map((age) => <span key={`age-${age}`} className="body-matrix-age" title={`${age}–${age + 4}岁`}>{age}</span>)}
        {metricKeys.map((metric) => <div className="body-matrix-row" key={metric}>
          <span className="body-matrix-label">{bodyMetrics[metric].label}</span>
          {cells.filter((cell) => cell.metric === metric).map((cell) => <button
            className="body-matrix-cell" key={`${metric}-${cell.age}`} type="button"
            aria-pressed={state.bodyMetric === metric && selectedAge === cell.age}
            aria-label={`${cell.age}至${cell.age + 4}岁${sexLabel(referenceSex)}${bodyMetrics[metric].label}，2020均值${cell.before ?? '缺失'}，2025均值${cell.after ?? '缺失'}，相对变化${cell.relative !== null ? signed(cell.relative) + '%' : '数据缺失'}，选择查看对照`}
            style={{ backgroundColor: cell.relative !== null ? changeColor(cell.relative) : '#f1ece5' }}
            disabled={cell.before === null && cell.after === null} onClick={() => chooseCell(cell)}
            onPointerEnter={(event) => showCellTip(cell, event.clientX, event.clientY)}
            onPointerMove={(event) => showCellTip(cell, event.clientX, event.clientY)}
            onPointerLeave={() => setTip(null)} onBlur={() => setTip(null)}
            onFocus={(event) => { const rect = event.currentTarget.getBoundingClientRect(); showCellTip(cell, rect.left + rect.width / 2, rect.bottom); }}>
            {cell.relative !== null ? signed(cell.relative) : '—'}
          </button>)}
        </div>)}
      </div>
      <div className="body-change-legend"><span><i className="body-change-negative" />下降</span><span><i className="body-change-positive" />上升</span><span>色阶 ±{maximumChange}%</span></div>
      <p className="body-matrix-caveat">每5岁一组 · 两轮调查群体均值</p>
    </>}
    {populationView ? <div className="body-three-comparison">
      <div className="body-comparison-heading"><h3>三项体质对照</h3><span>{adultAges.includes(selectedAge) ? `全国${selectedAge}–${selectedAge + 4}岁${sexLabel(referenceSex)}` : '全国参考仅覆盖20–59岁'}</span></div>
      {(manualReference || !person.isSynthetic) && <div className="body-comparison-context">
        <span>{manualReference ? '手动参照' : '仅含活动记录'}</span>
        {manualReference && <button type="button" className="body-follow-case" onClick={() => { setManualReference(null); setTip(null); }}>恢复案例匹配</button>}
      </div>}
      {person.isSynthetic && (actualCaseGroup ? measurementSelection : <p className="body-measurement-unmatched">参照组与案例不同，未展示本人。</p>)}
      <div className="body-matrix-finding" aria-live="polite">
        <strong>{meta.label}</strong>
        {selectedCell?.difference != null && <> · 两轮变化 {signed(selectedCell.difference)}{differenceUnit(state.bodyMetric)}{selectedCell.relative !== null && `（相对 ${signed(selectedCell.relative)}%）`}</>}
        {latestMean != null && otherCell?.after != null && <span> · 较2025同龄{sexLabel(otherSex)}均值 {signed(latestMean - otherCell.after)}{differenceUnit(state.bodyMetric)}</span>}
        {latestMean != null && selectedSample && <span> · 本人较2025同组均值 {signed(selectedSample.value - latestMean)}{differenceUnit(state.bodyMetric)}</span>}
      </div>
      <div className="body-comparison-legend" aria-label="体质对照图例"><span><i className="body-marker-before" />2020均值</span><span><i className="body-marker-after" />2025均值</span>{actualCaseGroup && snapshot.some((record) => metricKeys.some((metric) => metric === record.metricId)) && <span><i className="body-marker-case" />模拟本人</span>}</div>
      <div className="body-comparison-rows">
        {cells.filter((cell) => cell.age === selectedAge).map((cell) => {
          const { metric } = cell;
          const sample = actualCaseGroup ? snapshot.find((record) => record.metricId === metric) : undefined;
          return <button type="button" className="body-comparison-row" key={metric} aria-pressed={state.bodyMetric === metric}
            aria-label={`${bodyMetrics[metric].label}，单位${bodyMetrics[metric].unit}，2020均值${cell.before ?? '缺失'}，2025均值${cell.after ?? '缺失'}${sample ? `，模拟本人${sample.value}，2023标准单项${sample.score ?? '暂无'}分` : '，未展示本人值'}，选择此指标`}
            onClick={() => { state.setBodyMetric(metric); setTip(null); }}
            onPointerEnter={(event) => showComparisonTip(cell, event.clientX, event.clientY)}
            onPointerMove={(event) => showComparisonTip(cell, event.clientX, event.clientY)}
            onPointerLeave={() => setTip(null)} onBlur={() => setTip(null)}
            onFocus={(event) => { const rect = event.currentTarget.getBoundingClientRect(); showComparisonTip(cell, rect.left + rect.width / 2, rect.bottom); }}>
            <span className="body-comparison-values">
              <span className="body-comparison-metric">{bodyMetrics[metric].label}<small>{bodyMetrics[metric].unit}</small></span>
              <span className="body-comparison-means"><span>{cell.before !== null ? number(cell.before) : '—'}</span><span className="body-comparison-arrow">→</span><strong>{cell.after !== null ? number(cell.after) : '—'}</strong></span>
              <span className="body-comparison-person">{sample ? <>本人 {number(sample.value)}<b>{sample.score !== undefined ? `${sample.score}分` : '暂无分'}</b></> : actualCaseGroup ? '本人暂无检测' : '群体均值'}</span>
            </span>
            <ComparisonAxis data={data} cell={cell} measurement={sample} />
          </button>;
        })}
      </div>
    </div> : person.isSynthetic ? <PersonalComparison data={data} person={person} snapshot={snapshot} onTip={setTip} measurementSelection={measurementSelection} /> : <p className="chart-note">当前 CSV 仅包含活动记录，暂无个人体测数据。</p>}
    {!populationView && person.isSynthetic && <div className="body-bottom-note">
      {bmi ? <span className="physique-bmi">BMI <strong>{number(bmi.value, 2)}</strong><small>单项{bmi.score}分</small></span> : <span className="physique-bmi">BMI 暂无检测</span>}
      <span className="body-score-context">2023单项分 · {person.ageYears}岁{sexLabel(person.sex)}</span>
    </div>}
    <ChartTooltip tooltip={tip} />
  </section>;
}
