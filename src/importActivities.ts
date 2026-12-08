import { csvParseRows } from 'd3';
import { addDays } from './metrics';
import type { Activity, Coverage, Person, Sex } from './types';

const fields = ['日期', '开始时间', '活动名称', '时长（分钟）', '领域', '强度', '锻炼', '有氧', '力量'];
const domains = new Map<string, Activity['domain']>([['职业', 'work'], ['交通', 'transport'], ['休闲', 'leisure']]);
const intensities = new Map<string, Activity['intensity']>([['低', 'light'], ['中', 'moderate'], ['高', 'vigorous']]);
export const csvExample = '\uFEFF' + [
  fields.join(','),
  '2026-10-05,18:30,健步走,30,休闲,中,是,是,否',
  '2026-10-05,19:30,力量训练,20,休闲,中,是,否,是',
  '2026-10-06,,无活动,0,,,,,',
  '2026-10-07,08:00,骑行,25,交通,高,否,是,否',
].join('\r\n');

export interface ImportedActivities {
  person: Person;
  activities: Activity[];
  dailyCoverage: Coverage[];
  activityTypes: Record<string, string>;
}

export function parseActivityFile(text: string, label: string, ageYears: number, sex: Sex): ImportedActivities {
  const [header, ...rows] = csvParseRows(text.replace(/^\uFEFF/, '')).map(row => row.map(cell => cell.trim()));
  if (!header || header.length !== fields.length || !fields.every(key => header.includes(key))) {
    throw new Error('表头与模板不同，请保留模板的九个列名。');
  }
  const columns = fields.map(key => header.indexOf(key));
  const id = crypto.randomUUID();
  const activities: Activity[] = [];
  const coverage = new Map<string, Coverage>();
  const activityTypes: Record<string, string> = {};
  const typeIds = new Map<string, string>();
  for (const [index, row] of rows.entries()) {
    if (row.every(cell => !cell)) continue;
    const fail = (message: string): never => { throw new Error(`第 ${index + 2} 行：${message}`); };
    if (row.length !== fields.length) fail('列数错误，请检查逗号。');
    const [date, startTime, name, duration, domainText, intensityText, exercise, aerobic, strength] = columns.map(i => row[i]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) fail('日期请填写为 YYYY-MM-DD。');
    const zero = duration === '0' && name === '无活动';
    const existing = coverage.get(date);
    if (existing && (zero || existing.status === 'confirmed_no_activity')) fail('同一天不能重复填无活动，也不能同时填活动和无活动。');
    if (zero) {
      if ([startTime, domainText, intensityText, exercise, aerobic, strength].some(Boolean)) fail('无活动行只填写日期、无活动和 0。');
    } else {
      if (!name || name === '无活动' || !/^\d+$/.test(duration) || +duration <= 0 || +duration > 1440) fail('请填写活动名称和 1–1440 的整数分钟数。');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) fail('开始时间请填写为 HH:mm。');
      const domain = domains.get(domainText);
      const intensity = intensities.get(intensityText);
      if (!domain || !intensity) throw new Error(`第 ${index + 2} 行：领域填职业、交通或休闲；强度填低、中或高。`);
      if (![exercise, aerobic, strength].every(v => v === '是' || v === '否')) fail('锻炼、有氧、力量三列分别填是或否。');
      const activityId = typeIds.get(name) ?? `${id}-type-${typeIds.size}`;
      typeIds.set(name, activityId);
      activityTypes[activityId] = name;
      activities.push({ id: `${id}-${index}`, individualId: id, date, startTime, activityId, domain, intensity, durationMin: +duration, isExercise: exercise === '是', isAerobic: aerobic === '是', isStrengthTraining: strength === '是' });
    }
    coverage.set(date, { individualId: id, date, status: zero ? 'confirmed_no_activity' : 'complete', domainsCovered: ['work', 'transport', 'leisure'] });
  }
  const dates = [...coverage.keys()].sort();
  if (!dates.length) throw new Error('文件里没有活动记录。');
  for (let i = 1; i < dates.length; i++) {
    const expected = addDays(dates[i - 1], 1);
    if (dates[i] !== expected) throw new Error(`缺少 ${expected} 的记录。请补录当天活动；确认无活动可按模板填 0。`);
  }
  const start = dates[0], end = dates[dates.length - 1];
  return {
    person: { id, label, ageYears, sex, description: '本地 CSV 活动记录', dateRange: [start, end], defaultDateRange: [start, addDays(start, 6) < end ? addDays(start, 6) : end], isSynthetic: false },
    activities, dailyCoverage: [...coverage.values()], activityTypes,
  };
}
