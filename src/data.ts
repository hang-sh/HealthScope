import type { Data } from './types';

async function getJson<T>(file: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/data/${file}`, { signal });
  if (!response.ok) throw new Error(`无法读取 ${file}（${response.status}）`);
  return response.json() as Promise<T>;
}

export async function loadData(signal: AbortSignal): Promise<Data> {
  const [fitness, activity, physique, physiqueRates, standards, personal, sources, geography] = await Promise.all([
    getJson<Data['fitness']>('population/fitness.json', signal),
    getJson<Data['activity']>('population/activity.json', signal),
    getJson<Data['physique']>('population/physique.json', signal),
    getJson<Data['physiqueRates']>('population/physique_rates.json', signal),
    getJson<Data['standards']>('standards/physique.json', signal),
    getJson<Data['personal']>('individuals.json', signal),
    getJson<Data['sources']>('sources.json', signal),
    getJson<Data['geography']>('geography/china-provinces.geojson', signal),
  ]);
  if (!personal.individuals.length || geography.type !== 'FeatureCollection') {
    throw new Error('个人案例或地图数据格式不完整');
  }
  return { fitness, activity, physique, physiqueRates, standards, personal, sources: [...sources, personal.source], geography };
}
