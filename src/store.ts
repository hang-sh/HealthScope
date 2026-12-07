import { limitRange } from './metrics';
import { create } from 'zustand';
import type { BodyMetric, DateRange, Person, Sex, Topic } from './types';

interface State {
  topic: Topic;
  regionMetric: string;
  regionSex: Sex | 'all';
  regionIds: string[];
  multiSelect: boolean;
  personId: string;
  range: DateRange;
  referenceAge: number;
  referenceSex: Sex;
  bodyMetric: BodyMetric;
  measurementMode: 'recent' | 'within';
  sourceIds: string[];
  setTopic: (topic: Topic) => void;
  setRegionMetric: (metric: string) => void;
  setRegionSex: (sex: Sex | 'all') => void;
  toggleRegion: (id: string, additive?: boolean) => void;
  clearRegions: () => void;
  setMultiSelect: () => void;
  selectPerson: (person: Person) => void;
  setRange: (range: DateRange) => void;
  setReference: (age: number, sex: Sex) => void;
  setBodyMetric: (metric: BodyMetric) => void;
  setMeasurementMode: (mode: 'recent' | 'within') => void;
  showSources: (ids: string[]) => void;
}

export const useAnalysis = create<State>((set) => ({
  topic: 'fitness', regionMetric: 'regular_exercise',
  regionSex: 'all', regionIds: [], multiSelect: false,
  personId: 'synthetic-a', range: ['2026-09-07', '2026-09-13'],
  referenceAge: 22, referenceSex: 'female', bodyMetric: 'vital_capacity', measurementMode: 'recent', sourceIds: [],
  setTopic: (topic) => set((state) => ({
    topic,
    regionMetric: { fitness: 'regular_exercise', activity: 'insufficient_activity', physique: 'physique_pass_rate' }[topic],
    regionSex: 'all', regionIds: state.topic !== 'physique' && topic !== 'physique' ? state.regionIds : [],
  })),
  setRegionMetric: (regionMetric) => set({ regionMetric }),
  setRegionSex: (regionSex) => set({ regionSex }),
  toggleRegion: (id, additive) => set((state) => {
    const multi = additive || state.multiSelect;
    if (!multi) return { regionIds: state.regionIds.length === 1 && state.regionIds[0] === id ? [] : [id] };
    return { regionIds: state.regionIds.includes(id) ? state.regionIds.filter((region) => region !== id) : [...state.regionIds, id] };
  }),
  clearRegions: () => set({ regionIds: [] }),
  setMultiSelect: () => set((state) => ({ multiSelect: !state.multiSelect })),
  selectPerson: (person) => set({ personId: person.id, range: limitRange(person.defaultDateRange, person.dateRange), referenceAge: person.ageYears, referenceSex: person.sex }),
  setRange: (range) => set({ range }),
  setReference: (referenceAge, referenceSex) => set({ referenceAge, referenceSex }),
  setBodyMetric: (bodyMetric) => set({ bodyMetric }),
  setMeasurementMode: (measurementMode) => set({ measurementMode }),
  showSources: (sourceIds) => set({ sourceIds }),
}));
