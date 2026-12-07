import type { FeatureCollection, Geometry } from 'geojson';

export type Sex = 'female' | 'male';
export type Topic = 'fitness' | 'activity' | 'physique';
export type BodyMetric = 'vital_capacity' | 'body_fat_pct' | 'grip_strength';
export type DateRange = [string, string];

export interface Group {
  ageMin?: number;
  ageMax?: number | null;
  sex?: Sex | 'all';
  regionId?: string;
  regionSchemeId?: string;
  residence?: 'urban' | 'rural';
  [key: string]: string | number | null | undefined;
}
export interface PopulationRecord {
  id: string;
  sourceId: string;
  sourceLocator: string;
  surveyRoundId: string;
  observationYear: number;
  metricId: string;
  definitionId: string;
  group: Group;
  value: number | null;
  unit: string;
  ci95?: [number, number];
  weighting?: string;
  qualityNote?: string;
}
export interface StandardRule {
  ruleId: string;
  metricId: string;
  group: Group;
  lower: number | null;
  upper: number | null;
  lowerInclusive: boolean;
  upperInclusive: boolean;
  score: number;
  rawCondition?: string;
}
export interface Person {
  id: string;
  label: string;
  ageYears: number;
  sex: Sex;
  description: string;
  dateRange: DateRange;
  defaultDateRange: DateRange;
  isSynthetic: boolean;
}
export interface Activity {
  id: string;
  individualId: string;
  date: string;
  startTime: string;
  activityId: string;
  domain: 'work' | 'transport' | 'leisure';
  intensity: 'light' | 'moderate' | 'vigorous';
  durationMin: number;
  isExercise: boolean;
  isAerobic: boolean;
  isStrengthTraining: boolean;
}
export interface Measurement {
  id: string;
  individualId: string;
  sessionId: string;
  date: string;
  ageYears: number;
  metricId: string;
  value: number;
  unit: string;
  score?: number;
  standardRuleId?: string;
}
export interface Coverage {
  individualId: string;
  date: string;
  status: 'complete' | 'confirmed_no_activity';
  domainsCovered: string[];
}
export interface Source {
  sourceId: string;
  title: string;
  url?: string;
  extractionScope?: string;
  description?: string;
}
export interface PersonalData {
  schemaVersion: number;
  source: Source;
  dateRange: DateRange;
  activityTypes: Record<string, string>;
  individuals: Person[];
  activities: Activity[];
  dailyCoverage: Coverage[];
  physiqueRecords: Measurement[];
}
export interface Data {
  fitness: PopulationRecord[];
  activity: PopulationRecord[];
  physique: PopulationRecord[];
  physiqueRates: PopulationRecord[];
  standards: StandardRule[];
  personal: PersonalData;
  sources: Source[];
  geography: FeatureCollection<Geometry, { adcode: string | number; name: string }>;
}
export interface WeeklyMetrics {
  start: string;
  end: string;
  full: boolean;
  aerobic: number;
  survey: number;
  strengthDays: number;
  regular: boolean;
}
