from pathlib import Path
import json,csv,re,hashlib
ROOT=Path(__file__).resolve().parents[2]/'data'
OUT=ROOT.parent
DATA=OUT/'public/data'
for p in [DATA/'population',DATA/'standards']:
 p.mkdir(parents=True,exist_ok=True)
def save(path,value):
 path.parent.mkdir(parents=True,exist_ok=True)
 path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def csvsave(path,rows):
 path.parent.mkdir(parents=True,exist_ok=True)
 fields=list(dict.fromkeys(k for r in rows for k in r))
 with path.open('w',encoding='utf-8-sig',newline='') as f:
  w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
def matrix(text):return [[float(v) for v in line.split()] for line in text.strip().splitlines()]
# 按原图逐行录入，每行不含性别和年龄列。
physique2025={
 'adult_shape':matrix('''
173.7 72.2 82.9 96.5 21.4 3846 46.2
173.1 74.7 85.7 97.5 23.7 3817 44.4
172.0 75.1 87.3 97.4 24.5 3690 43.6
171.4 74.9 87.8 97.0 24.6 3591 43.2
170.4 74.3 88.5 96.9 24.7 3388 43.2
169.4 73.2 88.8 96.6 24.5 3255 42.7
168.4 72.1 88.8 96.3 24.3 3084 37.4
167.8 70.9 88.9 96.0 24.0 2932 36.9
161.9 57.2 72.9 91.6 26.7 2693 41.1
161.0 58.2 74.0 92.2 28.7 2638 39.8
160.1 59.1 75.8 92.8 29.8 2570 39.0
159.3 59.9 77.1 93.4 30.7 2508 38.2
158.9 60.6 78.5 93.8 31.4 2409 35.6
158.2 60.7 79.4 94.0 32.0 2317 35.3
157.7 60.6 80.4 93.8 32.3 2212 31.1
157.4 60.5 81.6 93.7 32.7 2125 31.0'''),
 'adult_quality':matrix('''
42.4 109.4 38.7 23 28 8.7 27.0 .54
43.1 111.4 37.0 21 26 6.8 26.0 .55
43.6 111.1 35.4 20 25 5.9 24.4 .56
43.6 111.0 34.2 19 24 5.7 23.2 .56
42.6 107.8 31.7 18 22 5.8 20.9 .58
41.8 106.1 29.8 17 21 5.6 19.0 .60
40.7 103.5 27.9 16 19 5.3 16.6 .62
39.3 100.3 26.4 15 17 5.2 14.9 .64
26.8 62.8 26.3 20 24 12.1 28.4 .57
26.3 62.0 25.1 18 22 10.8 28.6 .58
26.7 62.3 24.0 18 19 9.6 26.7 .59
26.8 62.7 23.2 18 19 9.4 25.7 .60
26.7 62.9 22.3 18 18 9.1 24.1 .61
26.3 62.5 21.4 18 17 9.0 21.5 .63
25.6 61.6 20.3 17 15 9.4 18.5 .64
25.0 59.9 19.6 16 14 9.4 15.8 .67'''),
 'child_shape':matrix('''
102.7 16.3 58.3 51.0 17.9
108.2 18.0 61.1 52.5 17.1
115.1 20.6 64.6 54.6 17.5
120.4 22.8 67.1 56.3 17.5
101.8 15.8 57.7 50.1 22.0
107.2 17.5 60.6 51.3 20.7
114.0 19.8 64.1 53.0 20.5
119.5 22.0 66.7 54.8 20.3'''),
 'child_quality':matrix('''
4.8 63 10.4 9.0 9.6 11.0
5.7 80 10.1 7.2 8.6 9.1
7.2 96 9.4 6.0 7.7 7.1
8.4 106 8.4 5.5 7.2 6.1
4.3 61 11.5 9.1 9.8 10.9
5.0 76 11.6 7.3 8.8 9.1
6.2 90 11.6 6.1 7.9 7.3
7.3 99 11.4 5.6 7.5 6.3'''),
 'elder_shape':matrix('''
166.6 69.5 88.7 95.4 24.0 2605 57
165.7 67.7 87.9 94.8 23.6 2455 56
165.3 67.1 87.9 94.8 23.6 2263 53
164.9 66.2 87.5 94.7 23.5 2116 50
156.3 60.5 83.5 93.9 33.4 1897 61
155.2 59.7 84.1 93.6 33.7 1783 59
154.6 59.1 84.9 93.8 33.7 1651 55
154.6 58.3 84.9 93.7 33.1 1618 51'''),
 'elder_quality':matrix('''
36.0 13 3.8 12.6 .71
34.0 12 3.3 11.4 .74
32.0 12 2.7 10.6 .78
30.3 11 2.0 10.0 .80
23.5 13 8.7 13.1 .74
22.7 12 7.9 11.9 .76
21.8 11 6.8 10.7 .81
21.4 11 5.3 9.9 .84''')}
# 2025 老年续表的列序为握力、坐位体前屈、30秒坐站；上方录入已按两轮统一顺序排列。
METRICS={
 'height':('身高','cm'),'weight':('体重','kg'),'waist':('腰围','cm'),'hip':('臀围','cm'),'body_fat_pct':('体脂率','%'),
 'vital_capacity':('肺活量','mL'),'cardiorespiratory_test':('心肺耐力测试值','mL/kg/min'),
 'grip_strength':('握力','kg'),'back_strength':('背力','kg'),'vertical_jump':('纵跳','cm'),'pushup_variant':('俯卧撑（男）/跪卧撑（女）','count'),
 'situps_1min':('1分钟仰卧起坐','count'),'sit_and_reach':('坐位体前屈','cm'),'single_leg_stand':('闭眼单脚站立','s'),'choice_reaction':('选择反应时','s'),
 'sitting_height':('坐高','cm'),'chest':('胸围','cm'),'standing_long_jump':('立定跳远','cm'),'obstacle_run_15m':('15米绕障碍跑','s'),
 'continuous_jump':('双脚连续跳','s'),'balance_beam':('走平衡木','s'),'step_2min':('2分钟原地高抬腿','count'),'sit_stand_30s':('30秒坐站','count')}
cols={
'adult_shape':['height','weight','waist','hip','body_fat_pct','vital_capacity','cardiorespiratory_test'],
'adult_quality':['grip_strength','back_strength','vertical_jump','pushup_variant','situps_1min','sit_and_reach','single_leg_stand','choice_reaction'],
'child_shape':['height','weight','sitting_height','chest','body_fat_pct'],
'child_quality':['grip_strength','standing_long_jump','sit_and_reach','obstacle_run_15m','continuous_jump','balance_beam'],
'elder_shape':['height','weight','waist','hip','body_fat_pct','vital_capacity','step_2min'],
'elder_quality':['grip_strength','sit_stand_30s','sit_and_reach','single_leg_stand','choice_reaction']}
# 2025 幼儿续表的原列序是双脚连续跳、15米绕障碍跑，交换为统一顺序。
for row in physique2025['child_quality']:row[3],row[4]=row[4],row[3]
tables=json.loads((ROOT/'raw/physique_2020/tables.json').read_text())
physique2020={}
for name,index in [('child_shape',6),('child_quality',7),('adult_shape',8),('adult_quality',9),('elder_shape',10),('elder_quality',11)]:
 rows=[]
 for row in tables[index][2:]:
  row=[x for x in row if x not in ['男','女']]
  rows.append([float(x.replace('\u00ad','-')) for x in row[1:]])
 physique2020[name]=rows
population=[]
for year,data in [(2020,physique2020),(2025,physique2025)]:
 for name,rows in data.items():
  block=name.split('_')[0];ages={'adult':list(range(20,60,5)),'child':list(range(3,7)),'elder':list(range(60,80,5))}[block]
  assert len(rows)==len(ages)*2
  for i,row in enumerate(rows):
   sex='male' if i<len(ages) else 'female';age=ages[i%len(ages)]
   assert len(row)==len(cols[name]),(year,name,i,row)
   for metric,value in zip(cols[name],row):
    population.append(dict(id=f'{metric}-{year}-{sex}-{age}',sourceId=f'physique_{year}',sourceLocator=f"{'表' if year==2020 else '附表'}{dict(child=1,adult=2,elder=3)[block]}"+ ('（续）' if name.endswith('quality') else '') if year==2020 else f"附表{dict(child=1,adult=2,elder=3)[block]}-{'2' if name.endswith('quality') else '1'}",surveyRoundId=str(year),observationYear=year,metricId=metric,definitionId='national_physique_'+metric+('_'+sex if metric=='pushup_variant' else ''),group=dict(ageMin=age,ageMax=age if block=='child' else age+4,sex=sex),statistic='mean',value=value,unit=METRICS[metric][1],verification='html_table_checked' if year==2020 else 'image_transcribed_and_checked'))
for record in population:
 if record['id']=='sit_and_reach-2020-male-75':
  record['rawValue']='\u00ad0.3'
  record['value']=None
  record['verification']='needs_sign_review'
  record['qualityNote']='HTML在0.3前为U+00AD软连字符，负号含义待核实，暂不提供数值。'
save(DATA/'population/physique.json',population)
csvsave(OUT/'data/physique.csv',[{**{k:v for k,v in r.items() if k!='group'},**r['group']} for r in population])
save(DATA/'metrics.json',[dict(metricId=k,label=v[0],unit=v[1]) for k,v in METRICS.items()])
# 全民健身趋势采用最新公报图中的原始轮次标签。
fitness=[]
def fit(metric,year,value,group,locator,**extra):
 fitness.append(dict(id=f'fitness-{len(fitness)+1}',sourceId='fitness_2025',sourceLocator=locator,surveyRoundId=str(year),observationYear=2014 if year==2015 else year,metricId=metric,definitionId=metric,group=group,statistic='rate',value=value,unit='%',**extra))
for year,weekly,regular in [(2015,[61.9,94.6,42.6,31.6],[33.9,38.8,14.7,14.9]),(2020,[67.5,81.1,67.8,48.0],[37.2,55.9,30.3,26.1]),(2025,[69.1,81.2,67.8,51.4],[38.52,55.3,35.9,33.9])]:
 for vals,metric,loc in [(weekly,'weekly_exercise','图1'),(regular,'regular_exercise','图2')]:
  for val,(lo,hi) in zip(vals,[(7,None),(7,18),(19,59),(60,None)]):fit(metric,year,val,dict(ageMin=lo,ageMax=hi,sex='all'),loc)
for metric,sex,res,region in [('weekly_exercise',[69.4,68.9],[72.4,61.8],[74.0,58.8,72.2,68.1,72.3,67.0,65.2]),('regular_exercise',[39.8,37.2],[42.9,31.1],[42.4,28.4,40.9,36.8,40.0,37.0,36.6])]:
 for key,values,labels in [('sex',sex,['male','female']),('residence',res,['urban','rural']),('regionId',region,['north','northeast','east','central','south','southwest','northwest'])]:
  for v,label in zip(values,labels):
   group=dict(ageMin=7,ageMax=None,sex='all');group[key]=label
   if key=='regionId':group['regionSchemeId']='geographic_seven'
   fit(metric,2025,v,group,'二（一）' if metric=='weekly_exercise' else '二（二）')
save(DATA/'population/fitness.json',fitness)
# 2018 表2所有已公布分组，按男性、女性、合计的列序逐行复核。
activity_rows=[]
def ar(dim,labels,lines):
 lines=matrix(lines);assert len(lines)==len(labels)
 for label,values in zip(labels,lines):
  assert len(values)==9
  for i,sex in enumerate(['male','female','all']):
   value,lo,hi=values[i*3:i*3+3]
   activity_rows.append(dict(id=f'activity-{len(activity_rows)+1}',sourceId='activity_2018',sourceLocator='表2',surveyRoundId='2018',observationYear=2018,metricId='insufficient_activity',definitionId='gpaq_2018_10min_total_equivalent_lt150',group=dict(ageMin=18,ageMax=None,sex=sex,**({} if dim=='total' else {dim:label})),statistic='rate',value=value,ci95=[lo,hi],unit='%'))
ar('residence',['urban','rural'],'''24.3 22.7 25.9 19.8 17.8 21.8 22.0 20.4 22.7
24.6 22.6 26.6 20.7 18.6 22.7 22.6 20.7 24.5''')
ar('ageBand',['18-29','30-39','40-49','50-59','60-69','70+'],'''27.5 24.9 30.1 25.3 22.8 27.7 26.4 24.4 28.3
26.6 24.2 29.0 20.1 18.1 22.2 23.4 21.5 25.3
22.0 20.4 23.6 15.6 13.7 17.5 18.8 17.3 20.4
20.8 19.3 22.3 15.4 13.9 17.0 18.1 16.7 19.6
20.8 19.5 22.0 17.2 15.8 18.6 19.0 17.8 20.3
27.2 25.3 28.8 29.5 27.5 31.4 28.4 26.9 29.9''')
ar('education',['primary_or_less','junior','senior','college_plus'],'''23.0 21.4 24.6 18.8 17.4 20.1 20.5 19.2 21.8
24.2 22.5 25.8 18.7 16.5 21.0 21.8 20.0 23.5
25.1 22.6 27.7 21.0 17.8 24.1 23.3 20.9 25.8
26.3 23.1 29.2 24.9 22.3 27.5 25.5 23.3 27.8''')
ar('incomeCny',['<6000','6000-11999','12000-23999','24000+','unknown'],'''24.4 22.0 26.8 21.7 19.7 23.8 23.1 21.3 25.0
25.1 21.7 28.6 18.9 16.8 20.9 22.1 19.5 24.6
22.4 20.8 24.0 17.1 15.4 18.8 19.8 18.4 21.1
24.9 22.9 26.9 20.3 18.3 22.2 22.6 20.9 24.3
25.2 22.6 27.9 22.7 19.1 26.3 23.9 21.0 26.9''')
ar('occupation',['agriculture','production_transport','commerce_service','office_technical','other_worker','retired','housework','student_unemployed'],'''20.0 18.4 21.5 18.4 16.3 20.5 19.2 17.5 20.9
25.6 22.7 28.4 19.5 15.4 23.6 24.0 21.5 26.6
26.6 23.0 30.2 20.1 17.5 22.6 23.6 21.1 26.2
29.0 25.8 32.1 26.4 23.3 29.5 27.8 25.2 30.4
25.5 23.0 28.0 21.3 17.5 25.2 23.9 21.2 26.7
19.8 17.7 21.8 13.0 11.5 14.5 16.0 14.6 17.5
26.7 24.2 29.3 18.9 17.2 20.7 20.3 18.7 21.9
30.0 25.6 34.5 23.3 20.0 26.5 26.7 23.6 29.7''')
ar('regionId',['north','northeast','east','central','south','southwest','northwest'],'''29.6 25.1 34.1 27.1 20.3 33.8 28.4 22.9 33.8
21.8 16.9 26.7 19.0 12.8 25.3 20.4 15.1 25.8
26.2 23.6 28.7 20.3 17.8 22.9 23.2 20.9 25.5
25.7 21.3 30.1 21.0 16.6 25.3 23.3 19.1 27.5
22.8 20.0 25.5 18.1 14.8 21.4 20.5 18.0 23.0
18.5 15.4 21.6 15.4 12.1 18.6 17.0 14.0 19.9
22.6 19.3 26.0 19.9 17.2 22.7 21.3 18.5 24.1''')
ar('shortSleep',['yes','no'],'''23.0 21.0 25.0 20.9 18.5 23.4 22.0 19.9 24.0
24.8 23.4 26.3 20.0 18.5 21.5 22.4 21.1 23.8''')
ar('sedentaryHours',['<4','4-5.9','6-7.9','8+'],'''20.3 18.8 21.7 17.2 15.2 19.2 18.7 17.1 20.3
22.2 20.2 24.1 18.1 16.2 20.0 20.2 18.5 21.8
28.2 15.0 31.4 22.5 20.3 24.7 25.5 23.1 27.8
34.6 32.1 37.2 28.5 26.1 30.8 31.5 29.4 33.6''')
ar('total',['all'],'''24.4 23.0 25.8 20.2 18.6 21.8 22.3 20.9 23.7''')
# 表2有两处原图显示的置信区间与其他数字不一致，保留并标记，待查原刊勘误。
for r in activity_rows:
 g=r['group']
 if g.get('residence')=='urban' and g['sex']=='all':r['qualityNote']='原表合计城市 CI 为20.4–22.7，保留原值，未自行修正。'
 if g.get('sedentaryHours')=='6-7.9' and g['sex']=='male':r['qualityNote']='原表男性6.0～组CI下界印为15.0，保留原值，未自行修正。'
 if 'ageBand' in g:
  band=g.pop('ageBand');lo=band[:2];g['ageMin']=int(lo);g['ageMax']=None if band.endswith('+') else int(band[-2:])
 if 'regionId' in g:g['regionSchemeId']='geographic_seven'
for domain,value,ci in [('work',958.6,[911.4,1005.8]),('transport',234.5,[224.7,244.2]),('leisure',88.6,[83.5,93.7])]:
 activity_rows.append(dict(id=f'activity-{len(activity_rows)+1}',sourceId='activity_2018',sourceLocator='结果3；图1',surveyRoundId='2018',observationYear=2018,metricId='domain_activity_equivalent',definitionId='gpaq_2018_10min_domain_equivalent',group=dict(ageMin=18,ageMax=None,sex='all',domain=domain),statistic='mean',value=value,ci95=ci,unit='equivalent_min/week'))
save(DATA/'population/activity.json',activity_rows)
# 运动项目为非互斥的主要项目参与比例。
for lo,hi,names,values in [
(3,6,['running_jumping','cycling','rope_skipping','running','sports_games','basketball'],[18.1,9.7,9.1,9.1,8.3,8.0]),
(7,18,['running','badminton','basketball','rope_skipping','long_high_jump','cycling'],[20.3,9.8,8.8,7.2,5.6,5.5]),
(19,59,['walking','running','badminton','cycling','hiking_climbing','basketball'],[31.5,14.9,10.0,6.8,4.9,4.4]),
(60,None,['walking','running','cycling','dance','badminton','table_tennis'],[48.7,8.3,6.9,6.8,4.2,4.1])]:
 for name,value in zip(names,values):fit('sport_participation',2025,value,dict(ageMin=lo,ageMax=hi,sex='all'),'图4',category=name)
save(DATA/'population/fitness.json',fitness)
# 2020公报一（一）直接发布的城乡比例，补齐两轮城乡对照。
for metric, values, locator in [
    ("weekly_exercise", [70.4, 63.1], "一（一）1"),
    ("regular_exercise", [40.1, 32.7], "一（一）2"),
]:
    for residence, value in zip(["urban", "rural"], values):
        fitness.append({
            "id": f"fitness-2020-{metric}-{residence}",
            "sourceId": "fitness_2020",
            "sourceLocator": locator,
            "surveyRoundId": "2020",
            "observationYear": 2020,
            "metricId": metric,
            "definitionId": metric,
            "group": {"ageMin": 7, "ageMax": None, "sex": "all", "residence": residence},
            "statistic": "rate",
            "value": value,
            "unit": "%",
            "timeBasis": "survey_year",
            "timeNote": "2020年9—11月调查，来源正文未另行指定时期资料年。",
        })

# 公报轮次与时期资料年分别保存，2025公报首页明确时期资料为2024年度。
for record in fitness:
    if record["surveyRoundId"] == "2025":
        record["observationYear"] = 2024
        record["referenceDate"] = "2025-01-01"
        record["timeBasis"] = "report_period"
        record["timeNote"] = "2025调查轮次；时期资料为2024年度，标准时点为2025-01-01。"
    elif record["surveyRoundId"] == "2015":
        record["timeBasis"] = "retrospective_period"
        record["qualityNote"] = "保留2025公报回顾图标签；2015原始公报人群为6岁及以上，历史口径对照需另行处理。"
        record["timeNote"] = "2025公报回顾图标作2015轮次，对应2014活动年度；原始旧公报年龄口径有差别。"
save(DATA / "population/fitness.json", fitness)

# 体质达标系列及同一监测的群体关联。
physique_rates=[]
for year,p,q in [(2000,80.3,27.9),(2005,80.8,29.1),(2010,82.3,28.8),(2014,83.1,29.0),(2020,84.1,29.4),(2025,84.9,30.9)]:
 for metric,value in [('physique_pass_rate',p),('physique_good_rate',q)]:
  physique_rates.append(dict(id=f'{metric}-{year}',sourceId='physique_2025',sourceLocator='注释[5]',surveyRoundId=str(year),observationYear=year,metricId=metric,definitionId='standard_2023_retrospective',standardVersion='2023',group={'population':'monitored_population','sex':'all'},statistic='rate',value=value,unit='%',weighting='published_retrospective_series'))
for dim,labels,pass_values,good_values in [
('population',['child','adult','elder'],[86.7,84.5,86.1],[33.8,30.2,33.3]),
('sex',['male','female'],[84.7,85.2],[31.3,30.6]),
('residence',['urban','rural'],[86.2,83.3],[32.9,28.6]),
('regionId',['east','central','west'],[89.9,84.5,81.3],[37.0,29.9,27.4])]:
 for label,p,q in zip(labels,pass_values,good_values):
  for metric,value in [('physique_pass_rate',p),('physique_good_rate',q)]:
   group={dim:label}
   if dim=='regionId':group['regionSchemeId']='east_central_west'
   physique_rates.append(dict(id=f'{metric}-2025-{dim}-{label}',sourceId='physique_2025',sourceLocator='二（一）' if dim!='regionId' else '四（八）',surveyRoundId='2025',observationYear=2025,metricId=metric,definitionId='standard_2023',standardVersion='2023',group=group,statistic='rate',value=value,unit='%',weighting='unweighted_group_rate'))
save(DATA/'population/physique_rates.json',physique_rates)
associations=[]
for behavior,loc,adult,elder in [('exercise','四（三）',[4.0,5.7],[5.8,8.3]),('strength_training','四（三）',[1.1,5.4],[1.5,5.9]),('activity_150','四（四）',[3.4,5.8],[2.5,3.4])]:
 for pop,vals in [('adult',adult),('elder',elder)]:
  for metric,val in zip(['physique_pass_rate','physique_good_rate'],vals):
   associations.append(dict(id=f'association-{len(associations)+1}',sourceId='physique_2025',sourceLocator=loc,observationYear=2025,group={'ageMin':20 if pop=='adult' else 60,'ageMax':59 if pop=='adult' else 79,'sex':'all'},behaviorId=behavior,outcomeMetricId=metric,exposedLabel={'exercise':'参加体育锻炼','strength_training':'进行力量练习','activity_150':'达到公报活动推荐量','regular_exercise':'经常参加体育锻炼'}[behavior],comparisonLabel={'exercise':'不锻炼','strength_training':'不进行力量练习','activity_150':'未达发布的活动推荐量'}[behavior],estimate=val,unit='pp',interpretation='published_group_association'))
for behavior,pop,outcome,val in [('regular_exercise','adult','overweight_obesity_rate',-1.7),('regular_exercise','adult','body_fat_pct',-1.0),('strength_training','adult','body_fat_pct',-1.4),('strength_training','elder','body_fat_pct',-.5)]:
 associations.append(dict(id=f'association-{len(associations)+1}',sourceId='physique_2025',sourceLocator='四（七）',observationYear=2025,group={'ageMin':20 if pop=='adult' else 60,'ageMax':59 if pop=='adult' else 79,'sex':'all'},behaviorId=behavior,outcomeMetricId=outcome,exposedLabel={'exercise':'参加体育锻炼','strength_training':'进行力量练习','activity_150':'达到公报活动推荐量','regular_exercise':'经常参加体育锻炼'}[behavior],comparisonLabel='不锻炼' if behavior=='regular_exercise' else '无力量练习',estimate=val,unit='pp',interpretation='published_group_association'))
save(DATA/'associations.json',associations)
# 从PDF文本层读取数字，并已对照渲染原页检查表2-5至2-9、2-12至2-13。
standard_text='\n'.join((ROOT/f'raw/standard_2023/page-{i:02}.txt').read_text() for i in range(40,44))
rules=[]
def rule(metric,sex,age,condition,score,table,page,resolution):
 lower=upper=None;li=ui=False
 if condition.startswith('<'):upper=float(condition[1:])
 elif condition.startswith('>'):lower=float(condition[1:])
 elif condition.startswith('≥'):lower=float(condition[1:]);li=True
 else:lower,upper=map(float,condition.split('-'));li=ui=True
 rules.append(dict(ruleId=f'{metric}-{sex}-{age}-{len(rules)+1}',sourceId='standard_2023',sourceLocator=f'表{table}；PDF第{page}页（印刷页{page-1}）',version='2023',metricId=metric,definitionId='national_physique_'+metric,group={'ageMin':age,'ageMax':age+4,'sex':sex},unit=METRICS.get(metric,('', 'kg/m2'))[1],rawCondition=condition,lower=lower,upper=upper,lowerInclusive=li,upperInclusive=ui,score=score,reportedResolution=resolution))
for table,metric,sex,page,resolution in [('2-8','vital_capacity','male',41,1),('2-9','vital_capacity','female',41,1),('2-12','grip_strength','male',42,.1),('2-13','grip_strength','female',43,.1)]:
 block=standard_text.split('! '+table+' ')[1].split('\n! ')[0].splitlines()
 rows=[line.split() for line in block if re.fullmatch(r'[<≥\d.\- ]+',line) and len(line.split())==8]
 assert len(rows)==13,(table,len(rows))
 for score,row in zip([10,30,50,55,60,65,70,75,80,85,90,95,100],rows):
  for age,condition in zip(range(20,60,5),row):rule(metric,sex,age,condition,score,table,page,resolution)
for table,sex in [('2-6','male'),('2-7','female')]:
 block=standard_text.split('! '+table+' ')[1].split('\n! ')[0]
 lines=[line for line in block.splitlines() if re.match(r'\d{2}-\d{2} 岁 [<\d]',line)]
 assert len(lines)==8,(table,lines)
 for age,line in zip(range(20,60,5),lines):
  for condition,score in zip(line.split()[2:],[60,100,60,20]):rule('body_fat_pct',sex,age,condition,score,table,40,.1)
for lo,hi,li,ui,score in [(None,18.5,False,False,60),(18.5,24,True,False,100),(24,28,True,False,60),(28,None,True,False,20)]:
 rules.append(dict(ruleId=f'bmi-{len(rules)+1}',sourceId='standard_2023',sourceLocator='表2-5；PDF第40页（印刷页39）',version='2023',metricId='bmi',definitionId='bmi_weight_kg_height_m_squared',group={'ageMin':20,'ageMax':59,'sex':'all'},unit='kg/m2',lower=lo,upper=hi,lowerInclusive=li,upperInclusive=ui,score=score))
save(DATA/'standards/physique.json',rules)
save(DATA/'standards/activity.json',[
 dict(ruleId='adult-aerobic-2021',sourceId='guideline_2021',sourceLocator='（五）18～64岁成年人身体活动指南',version='2021',metricId='aerobic_equivalent_minutes',definitionId='moderate_aerobic_plus_2_vigorous_aerobic',group={'ageMin':18,'ageMax':64,'sex':'all'},lower=150,upper=300,unit='equivalent_min/week',interpretation='recommended_range_not_harm_upper_limit'),
 dict(ruleId='adult-strength-2021',sourceId='guideline_2021',sourceLocator='（五）第2条',version='2021',metricId='strength_days',definitionId='distinct_strength_training_dates_per_week',group={'ageMin':18,'ageMax':64,'sex':'all'},lower=2,upper=None,unit='days/week')])
# 逐指标覆盖矩阵，分母固定为原表应有的年龄×性别组合。
coverage=[]
for pop,ages in [('adult',list(range(20,60,5))),('child',list(range(3,7))),('elder',list(range(60,80,5)))]:
 for metric in dict.fromkeys(cols[pop+'_shape']+cols[pop+'_quality']):
  sets=[]
  for year in [2020,2025]:
   records=[r for r in population if r['observationYear']==year and r['metricId']==metric and r['group']['ageMin'] in ages]
   seen={(r['group']['ageMin'],r['group']['sex']) for r in records if r['value'] is not None};sets.append(seen)
   coverage.append(dict(dataset='physique',population=pop,year=year,metricId=metric,expected=len(ages)*2,available=len(seen),missing=len(ages)*2-len(seen)))
  assert len(sets[0]&sets[1])==len(ages)*2-(1 if pop=='elder' and metric=='sit_and_reach' else 0)
save(DATA/'coverage.json',coverage)
csvsave(OUT/'data/coverage.csv',coverage)
for name,rs in [('fitness',fitness),('activity',activity_rows),('physique_rates',physique_rates),('associations',associations),('standards',rules)]:
 csvsave(OUT/f'data/{name}.csv',[{k:json.dumps(v,ensure_ascii=False) if isinstance(v,(dict,list)) else v for k,v in r.items()} for r in rs])
# 原始附件保留来源链接与校验摘要。文本识别为辅助，不直接发布为数据。
manifest=json.loads((ROOT/'source_manifest.json').read_text())
sources=[]
for m in manifest:
 sid=m['id'];dest=ROOT/'raw'/sid
 sources.append(dict(sourceId=sid,url=m['url'],localPath=f'data/raw/{sid}',retrievedOn='2026-12-05',images=m.get('images',[]),sha256={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(dest.iterdir())}))
metadata=json.loads((ROOT/'source_metadata.json').read_text())
for source in sources:source.update(metadata[source['sourceId']])
save(DATA/'sources.json',sources)
# 验证每条原始表格的单元数、唯一键、置信区间和评分的离散边界。
assert len(population)==848
assert len({r['id'] for r in population})==848
assert len(rules)==484
assert all(r['ci95'][0]<=r['value']<=r['ci95'][1] for r in activity_rows)
assert sum(r['missing'] for r in coverage)==1
assert len([r for r in population if r['group']['ageMin'] in range(20,60,5)])==480
for metric in ['vital_capacity','grip_strength','body_fat_pct']:
 for sex in ['male','female']:
  for age in range(20,60,5):
   rs=[r for r in rules if r['metricId']==metric and r['group']['sex']==sex and r['group']['ageMin']==age]
   assert len(rs)==(4 if metric=='body_fat_pct' else 13)
   for a,b in zip(rs,rs[1:]):
    step=1 if metric=='vital_capacity' else .1
    # 低体脂区间与正常区间相接，最后一个区间为严格大于。
    if a['upperInclusive'] and b['lowerInclusive']: assert abs(b['lower']-a['upper']-step)<1e-6
    else: assert a['upper']==b['lower']
residence_records = [record for record in fitness if "residence" in record["group"]]
assert len(residence_records) == 8
assert len(fitness) == 74
assert all(record["observationYear"] == 2024 for record in fitness if record["surveyRoundId"] == "2025")
report={'physiqueRecords' :len(population),'adultRecords':480,'coverageRows':len(coverage),'fitnessRecords':len(fitness),'activityRecords':len(activity_rows),'physiqueRateRecords':len(physique_rates),'associationRecords':len(associations),'physiqueStandardRules':len(rules),'rawImageFiles':sum(len(s['images']) for s in sources),'checks':'passed_with_documented_source_issues','numericPhysiqueRecords':sum(r['value'] is not None for r in population)}
save(OUT/'data/validation.json',report)
print(json.dumps(report,ensure_ascii=False,indent=2))
