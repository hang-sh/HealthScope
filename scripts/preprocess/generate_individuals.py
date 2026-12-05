"""Build deterministic, explicitly synthetic personal cases for HealthScope."""

import argparse
import csv
import json
import random
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

START = date(2026, 9, 7)
WEEKS = 8
SEED = 20261206
SOURCE_ID = "synthetic_individuals_v1"
CORE_METRICS = ("vital_capacity", "body_fat_pct", "grip_strength")
ACTIVITY_TYPES = {
    "walking": "健步走",
    "cycling": "骑自行车",
    "strength_training": "力量练习",
    "light_walking": "轻松步行",
    "manual_handling": "搬运与整理",
}
PROFILES = [
    {
        "id": "synthetic-a", "label": "模拟案例A", "ageYears": 22, "sex": "female",
        "scenarioId": "regular_but_low_aerobic",
        "description": "初始周三次各30分钟健步走，后四周增加单次时长，最后两周增加力量练习天数。",
        "height": 162.0, "weight": 57.0, "body_fat_pct": 26.0,
        "vital_capacity": 2600, "grip_strength": 27.0,
    },
    {
        "id": "synthetic-b", "label": "模拟案例B", "ageYears": 27, "sex": "male",
        "scenarioId": "weekend_concentrated",
        "description": "主要有氧活动集中在周末，有氧量达到下限，符合30分钟条件的锻炼次数较少。",
        "height": 176.0, "weight": 75.0, "body_fat_pct": 20.5,
        "vital_capacity": 3950, "grip_strength": 42.0,
    },
    {
        "id": "synthetic-c", "label": "模拟案例C", "ageYears": 34, "sex": "female",
        "scenarioId": "short_bouts",
        "description": "工作日多次8—10分钟通勤步行，支持比较2018调查单次10分钟过滤与指南有氧累计。",
        "height": 159.0, "weight": 64.0, "body_fat_pct": 32.2,
        "vital_capacity": 2450, "grip_strength": 23.5,
    },
    {
        "id": "synthetic-d", "label": "模拟案例D", "ageYears": 42, "sex": "male",
        "scenarioId": "strength_focused",
        "description": "每周三天力量练习，初始有氧量较少，最后两周增加周末有氧活动。",
        "height": 172.0, "weight": 79.0, "body_fat_pct": 24.8,
        "vital_capacity": 3200, "grip_strength": 49.5,
    },
    {
        "id": "synthetic-e", "label": "模拟案例E", "ageYears": 51, "sex": "female",
        "scenarioId": "balanced_routine",
        "description": "健步走、骑行通勤与每周两天力量练习组合，支持推荐下限和日历节律展示。",
        "height": 158.0, "weight": 62.0, "body_fat_pct": 30.0,
        "vital_capacity": 2250, "grip_strength": 24.0,
    },
    {
        "id": "synthetic-f", "label": "模拟案例F", "ageYears": 58, "sex": "male",
        "scenarioId": "occupational_activity",
        "description": "包含职业性中等强度活动，休闲有氧较少；第七周休闲有氧为零，仍保留完整记录。",
        "height": 170.0, "weight": 76.0, "body_fat_pct": 25.0,
        "vital_capacity": 2800, "grip_strength": 37.0,
    },
]


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def in_age_group(age, group):
    maximum = group.get("ageMax")
    return group["ageMin"] <= age and (maximum is None or age <= maximum)


def matching_rule(metric, value, profile, standards):
    matches = []
    for rule in standards:
        group = rule["group"]
        if rule["metricId"] != metric or not in_age_group(profile["ageYears"], group):
            continue
        if group["sex"] not in ("all", profile["sex"]):
            continue
        lower, upper = rule["lower"], rule["upper"]
        if lower is not None:
            if value < lower or (value == lower and not rule["lowerInclusive"]):
                continue
        if upper is not None:
            if value > upper or (value == upper and not rule["upperInclusive"]):
                continue
        matches.append(rule)
    assert len(matches) == 1, (profile["id"], metric, value, len(matches))
    return matches[0]


def references_for(profile, population):
    age, sex = profile["ageYears"], profile["sex"]
    physique = [
        record for record in population["physique"]
        if record["metricId"] in CORE_METRICS
        and record["surveyRoundId"] in ("2020", "2025")
        and record["group"]["sex"] == sex
        and in_age_group(age, record["group"])
    ]
    fitness = [
        record for record in population["fitness"]
        if record["metricId"] in ("weekly_exercise", "regular_exercise")
        and record["surveyRoundId"] in ("2020", "2025")
        and record["group"] == {"ageMin": 19, "ageMax": 59, "sex": "all"}
    ]
    activity = [
        record for record in population["activity"]
        if record["metricId"] == "insufficient_activity"
        and set(record["group"]) == {"ageMin", "ageMax", "sex"}
        and record["group"]["sex"] == sex
        and in_age_group(age, record["group"])
    ]
    activity.sort(key=lambda record: record["group"]["ageMax"] or 999)
    assert len(physique) == 6 and len(fitness) == 4 and activity
    assert all(record["value"] is not None for record in physique)
    return {
        "physiqueRecordIds": [record["id"] for record in physique],
        "fitnessRecordIds": [record["id"] for record in fitness],
        "activityRecordId": activity[0]["id"],
        "scope": "national",
    }


def add_activity(events, profile, day, start, activity_id, duration, *,
                 domain="leisure", intensity="moderate", exercise=True,
                 aerobic=True, strength=False):
    events.append({
        "id": f"{profile['id']}-activity-{len(events) + 1:04d}",
        "individualId": profile["id"],
        "date": day.isoformat(),
        "startTime": start,
        "activityId": activity_id,
        "domain": domain,
        "intensity": intensity,
        "durationMin": duration,
        "isExercise": exercise,
        "isAerobic": aerobic,
        "isStrengthTraining": strength,
        "sourceId": SOURCE_ID,
        "isSynthetic": True,
    })


def generate_activities(profile):
    events = []
    for offset in range(WEEKS * 7):
        day = START + timedelta(days=offset)
        week, weekday = divmod(offset, 7)
        add = lambda start, activity_id, duration, **kwargs: add_activity(
            events, profile, day, start, activity_id, duration, **kwargs
        )
        scenario = profile["scenarioId"]
        if scenario == "regular_but_low_aerobic":
            if weekday in (0, 2, 4):
                add("18:30", "walking", 30 if week < 4 else 50)
            if weekday == 1 or (week >= 6 and weekday == 3):
                add("19:15", "strength_training", 20, aerobic=False, strength=True)
        elif scenario == "weekend_concentrated":
            if weekday < 5:
                add("12:30", "light_walking", 12, intensity="light", exercise=False)
            if weekday == 1:
                add("19:00", "strength_training", 20, aerobic=False, strength=True)
            if weekday == 5:
                add("09:00", "cycling", 60 if week in (3, 7) else 90, intensity="vigorous")
            if weekday == 6:
                add("09:00", "walking", 30 if week in (3, 7) else 60)
        elif scenario == "short_bouts":
            short_minutes = 8 if week < 4 else 9
            if week >= 6:
                short_minutes = 10
            if weekday < 5:
                for start in ("08:10", "12:10", "18:10"):
                    add(start, "walking", short_minutes, domain="transport", exercise=False)
            if weekday in (1, 3):
                add("19:00", "cycling", 20)
            if weekday == 5:
                add("10:00", "strength_training", 20, aerobic=False, strength=True)
        elif scenario == "strength_focused":
            if weekday in (0, 2, 4):
                add("19:00", "strength_training", 35, aerobic=False, strength=True)
            if weekday == 5:
                add("09:00", "walking", 75 if week >= 6 else 40)
            if week >= 6 and weekday == 6:
                add("09:00", "walking", 75)
        elif scenario == "balanced_routine":
            if weekday in (0, 2, 4):
                add("18:00", "walking", 40 if week % 2 == 0 else 45)
            if weekday in (1, 3):
                add("08:00", "cycling", 15, domain="transport", exercise=False)
                add("19:00", "strength_training", 20, aerobic=False, strength=True)
        elif scenario == "occupational_activity":
            if weekday < 5:
                add("08:15", "light_walking", 15, domain="transport", intensity="light", exercise=False)
                add("14:00", "manual_handling", 25 if week % 3 == 2 else 30,
                    domain="work", exercise=False, aerobic=False)
            if week != 6 and weekday in (1, 5):
                add("18:30", "walking", 20)
    return events


def summarize_week(profile, week_index, events):
    start = START + timedelta(weeks=week_index)
    end = start + timedelta(days=6)
    selected = [event for event in events if start.isoformat() <= event["date"] <= end.isoformat()]
    moderate_or_vigorous = [event for event in selected if event["intensity"] in ("moderate", "vigorous")]
    exercise = [event for event in moderate_or_vigorous if event["isExercise"]]
    qualified = [event for event in exercise if event["durationMin"] >= 30]
    equivalent = lambda event: event["durationMin"] * (2 if event["intensity"] == "vigorous" else 1)
    aerobic_minutes = sum(equivalent(event) for event in moderate_or_vigorous if event["isAerobic"])
    survey_minutes = sum(equivalent(event) for event in moderate_or_vigorous if event["durationMin"] >= 10)
    strength_days = len({event["date"] for event in selected if event["isStrengthTraining"]})
    return {
        "individualId": profile["id"], "weekStart": start.isoformat(), "weekEnd": end.isoformat(),
        "coverageStatus": "complete", "totalRecordedMinutes": sum(event["durationMin"] for event in selected),
        "aerobicEquivalentMinutes": aerobic_minutes, "surveyEquivalentMinutes": survey_minutes,
        "exerciseSessionCount": len(exercise), "qualifiedExerciseSessionCount": len(qualified),
        "weeklyExerciseAtLeastOnce": bool(exercise), "regularExercise": len(qualified) >= 3,
        "strengthDays": strength_days, "meetsAerobicMinimum": aerobic_minutes >= 150,
        "meetsStrengthMinimum": strength_days >= 2,
        "meetsBothGuidelineMinimums": aerobic_minutes >= 150 and strength_days >= 2,
        "surveyDefinitionInsufficient": survey_minutes < 150,
        "sourceId": SOURCE_ID, "isSynthetic": True,
    }


def generate_measurements(profile, standards, random_source):
    records = []
    units = {"height": "cm", "weight": "kg", "body_fat_pct": "%",
             "vital_capacity": "mL", "grip_strength": "kg", "bmi": "kg/m2"}
    for session_index, offset in enumerate((0, 28, 55)):
        measured_on = (START + timedelta(days=offset)).isoformat()
        session_id = f"{profile['id']}-session-{session_index + 1}"
        values = {metric: profile[metric] for metric in units if metric != "bmi"}
        if session_index:
            values["weight"] = round(values["weight"] + random_source.choice((-.2, .1, .3)), 1)
            values["body_fat_pct"] = round(values["body_fat_pct"] + random_source.choice((-.3, .1, .2)), 1)
            values["vital_capacity"] += random_source.choice((-40, 20, 30))
            values["grip_strength"] = round(values["grip_strength"] + random_source.choice((-.4, -.1, .2)), 1)
        height_m = Decimal(str(values["height"])) / 100
        exact_bmi = Decimal(str(values["weight"])) / (height_m * height_m)
        values["bmi"] = float(exact_bmi.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
        for metric, value in values.items():
            definition = "bmi_weight_kg_height_m_squared" if metric == "bmi" else f"national_physique_{metric}"
            record = {
                "id": f"{session_id}-{metric}", "individualId": profile["id"],
                "date": measured_on, "ageYears": profile["ageYears"], "sessionId": session_id,
                "metricId": metric, "definitionId": definition, "value": value, "unit": units[metric],
                "sourceId": SOURCE_ID, "isSynthetic": True, "isDerived": metric == "bmi",
            }
            if metric == "bmi":
                record["inputRecordIds"] = [f"{session_id}-height", f"{session_id}-weight"]
            if metric in (*CORE_METRICS, "bmi"):
                rule = matching_rule(metric, float(exact_bmi) if metric == "bmi" else value, profile, standards)
                record.update(score=rule["score"], standardRuleId=rule["ruleId"], standardVersion="2023")
            records.append(record)
    return records


def validate(bundle, population, standards):
    people = {person["id"]: person for person in bundle["individuals"]}
    assert len(people) == 6
    for collection in ("activities", "dailyCoverage", "physiqueRecords"):
        records = bundle[collection]
        assert len({record["id"] for record in records}) == len(records)
        assert all(record["individualId"] in people and record["isSynthetic"] for record in records)
    events_by_person = defaultdict(list)
    for event in bundle["activities"]:
        assert event["durationMin"] > 0
        events_by_person[event["individualId"]].append(event)
    for person in people.values():
        events = events_by_person[person["id"]]
        coverage = [record for record in bundle["dailyCoverage"] if record["individualId"] == person["id"]]
        assert len(coverage) == WEEKS * 7
        sessions = defaultdict(list)
        for record in bundle["physiqueRecords"]:
            if record["individualId"] == person["id"]:
                sessions[record["sessionId"]].append(record)
        assert len(sessions) == 3 and all(len(records) == 6 for records in sessions.values())
        for summary in [record for record in bundle["weeklySummaries"] if record["individualId"] == person["id"]]:
            week_index = (date.fromisoformat(summary["weekStart"]) - START).days // 7
            assert summary == summarize_week(person, week_index, events)
            end = summary["weekEnd"]
            for metric in CORE_METRICS:
                assert any(record["metricId"] == metric and record["date"] <= end
                           for records in sessions.values() for record in records)
        for day in coverage:
            day_events = sorted((event for event in events if event["date"] == day["date"]), key=lambda event: event["startTime"])
            previous_end = None
            for event in day_events:
                event_start = datetime.combine(date.fromisoformat(day["date"]), time.fromisoformat(event["startTime"]))
                assert previous_end is None or event_start >= previous_end
                previous_end = event_start + timedelta(minutes=event["durationMin"])
            assert day["status"] == ("complete" if day_events else "confirmed_no_activity")
        assert references_for(person, population) == person["references"]
    first = {record["individualId"]: record for record in bundle["weeklySummaries"] if record["weekStart"] == START.isoformat()}
    assert first["synthetic-a"]["regularExercise"] and first["synthetic-a"]["aerobicEquivalentMinutes"] == 90
    assert first["synthetic-b"]["meetsAerobicMinimum"] and not first["synthetic-b"]["regularExercise"]
    assert first["synthetic-c"]["meetsAerobicMinimum"] and first["synthetic-c"]["surveyDefinitionInsufficient"]
    assert first["synthetic-d"]["strengthDays"] == 3 and not first["synthetic-d"]["meetsAerobicMinimum"]
    assert first["synthetic-e"]["meetsBothGuidelineMinimums"]
    assert not first["synthetic-f"]["surveyDefinitionInsufficient"] and not first["synthetic-f"]["meetsAerobicMinimum"]
    zero_week = next(record for record in bundle["weeklySummaries"] if record["individualId"] == "synthetic-f" and record["weekStart"] == (START + timedelta(weeks=6)).isoformat())
    assert zero_week["aerobicEquivalentMinutes"] == 0 and zero_week["coverageStatus"] == "complete"
    a_lung = [record for record in bundle["physiqueRecords"] if record["individualId"] == "synthetic-a" and record["metricId"] == "vital_capacity"]
    assert not any(record["date"] > "2026-09-20" and record["date"] <= "2026-09-27" for record in a_lung)
    assert any(record["date"] < "2026-09-21" for record in a_lung)
    return {"status": "passed", "caseCount": 6, "weekCountPerCase": WEEKS,
            "activityRecordCount": len(bundle["activities"]), "dailyCoverageRecordCount": len(bundle["dailyCoverage"]),
            "measurementSessionCount": 18, "physiqueRecordCount": len(bundle["physiqueRecords"]),
            "derivedBmiCount": 18, "weeklySummaryCount": len(bundle["weeklySummaries"]),
            "referenceMatchCountPerCase": {"physique": 6, "fitness": 4, "activity": 1},
            "scenarioAssertionsPassed": 8}


def build(project_root, output_root):
    data_root = project_root / "public/data"
    population = {name: read_json(data_root / f"population/{name}.json") for name in ("physique", "fitness", "activity")}
    standards = read_json(data_root / "standards/physique.json")
    activity_standards = {rule["ruleId"]: rule for rule in read_json(data_root / "standards/activity.json")}
    assert activity_standards["adult-aerobic-2021"]["lower"] == 150
    assert activity_standards["adult-strength-2021"]["lower"] == 2
    end = START + timedelta(days=WEEKS * 7 - 1)
    bundle = {
        "schemaVersion": 1, "isSynthetic": True,
        "activityStandardRuleIds": ["adult-aerobic-2021", "adult-strength-2021"],
        "source": {"sourceId": SOURCE_ID, "title": "HealthScope模拟个人案例", "kind": "synthetic",
                   "isSynthetic": True, "generatedOn": "2026-12-06", "seed": SEED,
                   "generator": "scripts/preprocess/generate_individuals.py",
                   "description": "基于交互情境的固定活动安排与独立体测扰动。"},
        "timeZone": "Asia/Shanghai", "dateRange": [START.isoformat(), end.isoformat()],
        "activityTypes": ACTIVITY_TYPES,
        "metricDefinitions": [
            {"metricId": "height", "label": "身高", "unit": "cm"},
            {"metricId": "weight", "label": "体重", "unit": "kg"},
            {"metricId": "body_fat_pct", "label": "体脂率", "unit": "%"},
            {"metricId": "vital_capacity", "label": "肺活量", "unit": "mL"},
            {"metricId": "grip_strength", "label": "握力", "unit": "kg"},
            {"metricId": "bmi", "label": "BMI", "unit": "kg/m2"},
        ],
        "individuals": [], "activities": [],
        "dailyCoverage": [], "physiqueRecords": [], "weeklySummaries": [],
    }
    for index, profile in enumerate(PROFILES):
        person = {key: profile[key] for key in ("id", "label", "ageYears", "sex", "scenarioId", "description")}
        person.update(isSynthetic=True, sourceId=SOURCE_ID, ageReferenceDate=START.isoformat(),
                      dateRange=bundle["dateRange"], defaultDateRange=[START.isoformat(), (START + timedelta(days=6)).isoformat()],
                      references=references_for(profile, population))
        bundle["individuals"].append(person)
        events = generate_activities(profile)
        bundle["activities"].extend(events)
        event_dates = {event["date"] for event in events}
        for offset in range(WEEKS * 7):
            day = (START + timedelta(days=offset)).isoformat()
            bundle["dailyCoverage"].append({"id": f"{person['id']}-coverage-{day}", "individualId": person["id"], "date": day,
                                           "status": "complete" if day in event_dates else "confirmed_no_activity",
                                           "domainsCovered": ["work", "transport", "leisure"],
                                           "sourceId": SOURCE_ID, "isSynthetic": True})
        bundle["physiqueRecords"].extend(generate_measurements(profile, standards, random.Random(SEED + index)))
        bundle["weeklySummaries"].extend(summarize_week(profile, week, events) for week in range(WEEKS))
    validation = validate(bundle, population, standards)
    write_json(output_root / "public/data/individuals.json", bundle)
    write_json(output_root / "data/individual_validation.json", validation)
    csv_path = output_root / "data/individual_weekly_summary.csv"
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(bundle["weeklySummaries"][0]))
        writer.writeheader()
        writer.writerows(bundle["weeklySummaries"])
    print(json.dumps(validation, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--project-root", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--output-root", type=Path)
    args = parser.parse_args()
    build(args.project_root, args.output_root or args.project_root)
