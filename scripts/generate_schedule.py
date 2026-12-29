import json
import math
import random

from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo


# ======================================================
# FILE CONFIGURATION
# ======================================================

ROOT = Path(__file__).resolve().parents[1]

CONFIG_FILE = ROOT / "config.json"
CATALOG_FILE = ROOT / "videos.json"
SCHEDULE_FILE = ROOT / "schedule.json"


# ======================================================
# JSON UTILITIES
# ======================================================

def load_json(path):
    return json.loads(
        path.read_text(encoding="utf-8")
    )


def save_json(path, data):
    temporary = path.with_suffix(".tmp")

    temporary.write_text(
        json.dumps(data, indent=2, ensure_ascii=False),
        encoding="utf-8"
    )

    temporary.replace(path)


def parse_datetime(value):
    return datetime.fromisoformat(
        value.replace("Z", "+00:00")
    ).astimezone(timezone.utc)


# ======================================================
# PROGRAMMING CATEGORIES
# ======================================================

def get_video_age(video, scheduled_time):
    published = parse_datetime(
        video["publishedAt"]
    )

    return max(
        0,
        (scheduled_time - published).days
    )


def get_age_category(video, scheduled_time, config):
    age = get_video_age(
        video,
        scheduled_time
    )

    for category in config["programming"]["ageCategories"]:
        minimum = category["minAgeDays"]
        maximum = category["maxAgeDays"]

        if age >= minimum and (
            maximum is None or age <= maximum
        ):
            return category["id"]

    return None


# ======================================================
# TIME-OF-DAY PROGRAMMING
# ======================================================

def time_to_minutes(value):
    hours, minutes = map(
        int,
        value.split(":")
    )

    return hours * 60 + minutes


def get_daypart(scheduled_time, config):
    local_timezone = ZoneInfo(
        config["timezone"]
    )

    local_time = scheduled_time.astimezone(
        local_timezone
    )

    minutes = (
        local_time.hour * 60 +
        local_time.minute
    )

    for daypart in config["programming"]["dayparts"]:
        start = time_to_minutes(
            daypart["start"]
        )

        end = time_to_minutes(
            daypart["end"]
        )

        if start <= minutes < end:
            return daypart

    raise RuntimeError(
        "No programming block found."
    )


# ======================================================
# POPULARITY AND RECENCY SCORING
# ======================================================

def calculate_video_weight(
    video,
    scheduled_time,
    config,
    maximum_views,
    daypart
):
    weights = config["programming"][
        "selectionWeights"
    ]

    popularity = (
        math.log1p(video.get("views", 0)) /
        math.log1p(max(1, maximum_views))
    )

    age = get_video_age(
        video,
        scheduled_time
    )

    recency = 1 / (1 + age / 30)

    if daypart["id"] == "daytime":
        score = (
            popularity * weights["popularity"] +
            recency * weights["recency"]
        )
    else:
        score = (
            popularity * 0.70 +
            recency * 0.30
        )

    return max(0.01, score)


# ======================================================
# PROGRAM SELECTION
# ======================================================

def select_video(
    videos,
    scheduled_time,
    history,
    config,
    maximum_views
):
    daypart = get_daypart(
        scheduled_time,
        config
    )

    repeat_days = config["schedule"][
        "repeatPreventionDays"
    ]

    cutoff = scheduled_time - timedelta(
        days=repeat_days
    )

    recent_ids = {
        video_id
        for video_id, played_at in history.items()
        if played_at > cutoff
    }

    available = [
        video for video in videos
        if video["id"] not in recent_ids
    ]

    def build_categories(pool):
        categories = {}

        for video in pool:
            category = get_age_category(
                video,
                scheduled_time,
                config
            )

            weight = daypart["weights"].get(
                category,
                0
            )

            if weight > 0:
                categories.setdefault(
                    category,
                    []
                ).append(video)

        return categories

    categories = build_categories(available)

    # Prefer repeating appropriate programming
    # before selecting content from another daypart.

    if not categories:
        last_video_id = (
            max(history, key=history.get)
            if history else None
        )

        repeat_pool = [
            video for video in videos
            if video["id"] != last_video_id
        ]

        categories = build_categories(repeat_pool)

    if categories:
        category_ids = list(categories.keys())

        category_weights = [
            daypart["weights"][category]
            for category in category_ids
        ]

        selected_category = random.choices(
            category_ids,
            weights=category_weights,
            k=1
        )[0]

        candidates = categories[
            selected_category
        ]

    elif config["schedule"]["allowFallbackProgramming"]:
        candidates = available or videos

        selected_category = None

    else:
        raise RuntimeError(
            "No eligible programming available."
        )

    video_weights = [
        calculate_video_weight(
            video,
            scheduled_time,
            config,
            maximum_views,
            daypart
        )
        for video in candidates
    ]

    selected = random.choices(
        candidates,
        weights=video_weights,
        k=1
    )[0]

    return (
        selected,
        daypart,
        selected_category or get_age_category(
            selected,
            scheduled_time,
            config
        )
    )


# ======================================================
# EXISTING SCHEDULE PRESERVATION
# ======================================================

def load_existing_schedule(now, config, valid_ids):
    if not SCHEDULE_FILE.exists():
        return [], {}

    try:
        existing = load_json(SCHEDULE_FILE)

        preserved = []
        history = {}

        repeat_cutoff = now - timedelta(
            days=config["schedule"][
                "repeatPreventionDays"
            ]
        )

        for video_id, timestamp in existing.get(
            "playbackHistory", {}
        ).items():
            played_at = parse_datetime(timestamp)

            if repeat_cutoff <= played_at <= now:
                history[video_id] = played_at

        for program in existing.get("programs", []):
            start = parse_datetime(
                program["startTime"]
            )

            end = parse_datetime(
                program["endTime"]
            )

            video_id = program["videoId"]

            if start <= now and start >= repeat_cutoff:
                history[video_id] = start

            if (
                config["schedule"][
                    "preservePublishedSchedule"
                ]
                and end > now
                and video_id in valid_ids
            ):
                preserved.append(program)

        preserved.sort(
            key=lambda program: program["startTime"]
        )

        # Preserve only a continuous schedule.
        # Regenerate from the first missing program.

        continuous = []
        expected = now

        for program in preserved:
            start = parse_datetime(
                program["startTime"]
            )

            end = parse_datetime(
                program["endTime"]
            )

            if not continuous:
                if start > now:
                    break
            elif start != expected:
                break

            continuous.append(program)
            expected = end

        return continuous, history

    except Exception as error:
        print(
            f"Unable to preserve existing schedule: {error}"
        )

        return [], {}


# ======================================================
# GENERATE TELEVISION SCHEDULE
# ======================================================

def generate_schedule():
    config = load_json(CONFIG_FILE)
    catalog = load_json(CATALOG_FILE)

    videos = [
        video
        for video in catalog["videos"]
        if video.get("duration", 0) > 0
    ]

    if not videos:
        raise RuntimeError(
            "No eligible videos in catalog."
        )

    now = datetime.now(
        timezone.utc
    ).replace(microsecond=0)

    timezone_local = ZoneInfo(
        config["timezone"]
    )

    horizon = now + timedelta(
        days=config["schedule"]["daysAhead"]
    )

    maximum_views = max(
        video.get("views", 0)
        for video in videos
    )

    valid_ids = {
        video["id"] for video in videos
    }

    programs, history = load_existing_schedule(
        now,
        config,
        valid_ids
    )

    # Retain past programming history separately.

    past_history = dict(history)

    if programs:
        cursor = parse_datetime(
            programs[-1]["endTime"]
        )

        for program in programs:
            history[program["videoId"]] = (
                parse_datetime(program["startTime"])
            )

    else:
        cursor = now

    preserved_count = len(programs)

    print(
        f"Preserved {preserved_count} scheduled programs."
    )

    while cursor < horizon:
        video, daypart, category = select_video(
            videos,
            cursor,
            history,
            config,
            maximum_views
        )

        duration = int(
            video["duration"]
        )

        end = cursor + timedelta(
            seconds=duration
        )

        program = {
            "videoId": video["id"],
            "title": video["title"],
            "publishedAt": video["publishedAt"],
            "duration": duration,
            "views": video.get("views", 0),
            "category": category,
            "daypart": daypart["id"],
            "daypartName": daypart["name"],
            "startTime": cursor.isoformat(),
            "endTime": end.isoformat(),
            "localStartTime": cursor.astimezone(
                timezone_local
            ).isoformat(),
            "localEndTime": end.astimezone(
                timezone_local
            ).isoformat(),
            "thumbnail": (
                "https://i.ytimg.com/vi/"
                f"{video['id']}/hqdefault.jpg"
            )
        }

        programs.append(program)

        history[video["id"]] = cursor

        cursor = end

    schedule = {
        "version": "2.0",
        "channelName": config["channelName"],
        "timezone": config["timezone"],
        "generatedAt": now.isoformat(),
        "scheduleStart": programs[0]["startTime"],
        "scheduleEnd": programs[-1]["endTime"],
        "totalPrograms": len(programs),
        "catalogSize": len(videos),
        "playbackHistory": {
            video_id: timestamp.isoformat()
            for video_id, timestamp in past_history.items()
        },
        "programs": programs
    }

    save_json(
        SCHEDULE_FILE,
        schedule
    )

    print("")
    print("UNO TV PROGRAMMING SCHEDULE")
    print("===========================")

    print(
        f"Available videos: {len(videos)}"
    )

    print(
        f"Preserved programs: {preserved_count}"
    )

    print(
        f"Newly scheduled programs: "
        f"{len(programs) - preserved_count}"
    )

    print(
        f"Total scheduled programs: {len(programs)}"
    )

    print(
        f"Schedule ends: "
        f"{cursor.astimezone(timezone_local)}"
    )

    print("")
    print("PROGRAMMING DISTRIBUTION")

    counts = Counter(
        program["daypartName"]
        for program in programs
    )

    for name, count in counts.items():
        print(f"{name}: {count}")

    print("")
    print("Schedule successfully generated.")


if __name__ == "__main__":
    generate_schedule()
