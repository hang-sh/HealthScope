import type { Activity, Data, DateRange, Measurement, Person, StandardRule, WeeklyMetrics } from './types';

export const bodyMetrics = {
  vital_capacity: { label: '肺活量', unit: 'mL' },
  body_fat_pct: { label: '体脂率', unit: '%' },
  grip_strength: { label: '握力', unit: 'kg' },
};
export const sexLabel = (sex: string) => ({ female: '女性', male: '男性', all: '全部性别' }[sex] ?? sex);
export const number = (value: number, digits = 1) => new Intl.NumberFormat('zh-CN', { maximumFractionDigits: digits }).format(value);
export const shortDate = (value: string) => `${Number(value.slice(5, 7))}.${Number(value.slice(8, 10))}`;
export const inRange = (value: string, range: DateRange) => value >= range[0] && value <= range[1];
export const ageBand = (age: number) => Math.floor(age / 5) * 5;
export function addDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function monday(value: string) {
  const weekday = new Date(`${value}T00:00:00Z`).getUTCDay();
  return addDays(value, -(weekday === 0 ? 6 : weekday - 1));
}
export function aerobicMinutes(events: Activity[]) {
  return events.reduce((sum, event) => sum + (event.isAerobic && event.intensity !== 'light' ? event.durationMin * (event.intensity === 'vigorous' ? 2 : 1) : 0), 0);
}
export function limitRange(range: DateRange, bounds: DateRange): DateRange {
  const clamp = (day: string) => day < bounds[0] ? bounds[0] : day > bounds[1] ? bounds[1] : day;
  return [clamp(range[0]), clamp(range[1])];
}
export function weeklyMetrics(data: Data, person: Person, range: DateRange): WeeklyMetrics[] {
  const result: WeeklyMetrics[] = [];
  const events = data.personal.activities.filter((event) => event.individualId === person.id);
  const coverage = new Map(data.personal.dailyCoverage.filter((record) => record.individualId === person.id).map((record) => [record.date, record]));
  for (let start = monday(range[0]); start <= range[1]; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const selected = events.filter((event) => event.date >= start && event.date <= end && inRange(event.date, range));
    const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
    const full = days.every((date) => inRange(date, range) && coverage.get(date)?.domainsCovered.length === 3);
    const exercise = selected.filter((event) => event.isExercise && event.intensity !== 'light');
    result.push({
      start, end, full, aerobic: aerobicMinutes(selected),
      survey: selected.reduce((sum, event) => sum + (event.intensity !== 'light' && event.durationMin >= 10 ? event.durationMin * (event.intensity === 'vigorous' ? 2 : 1) : 0), 0),
      strengthDays: new Set(selected.filter((event) => event.isStrengthTraining).map((event) => event.date)).size,
      regular: exercise.filter((event) => event.durationMin >= 30).length >= 3,
    });
  }
  return result;
}
export function physicalSnapshot(data: Data, person: Person, range: DateRange, mode: 'recent' | 'within'): Measurement[] {
  const eligible = data.personal.physiqueRecords.filter((record) => record.individualId === person.id && record.date <= range[1] && (mode !== 'within' || record.date >= range[0]));
  const latest = eligible.map((record) => record.date).sort().at(-1);
  return eligible.filter((record) => record.date === latest);
}
export function personalRules(data: Data, person: Person, metric: string): StandardRule[] {
  return data.standards.filter((rule) => rule.metricId === metric && rule.group.sex === person.sex && (rule.group.ageMin ?? 0) <= person.ageYears && (rule.group.ageMax ?? 200) >= person.ageYears);
}
