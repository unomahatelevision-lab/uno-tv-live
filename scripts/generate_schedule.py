
import json
import math
import random
import re

from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from zoneinfo import ZoneInfo

from production_dates import enrich_catalog

from schedule_optimizer import (
    build_optimized_pool,
    calculate_optimized_weight,
    select_supplemental_video
)

from schedule_history import (
    load_previous_schedule,
    load_playback_history,
    preserve_upcoming_events,
    serialize_history,
    add_preserved_events_to_history
)


# ======================================================
# CONFIGURATION
# ======================================================

ROOT = Path(__file__).resolve().parents[1]

VERSION = "3.1"
UTC = timezone.utc

CONFIG_FILE = ROOT / "config.json"
CLOCK_FILE = ROOT / "broadcast_clock.json"
SERIES_FILE = ROOT / "series.json"
EPISODES_FILE = ROOT / "latest_episodes.json"
MANUAL_FILE = ROOT / "manual_schedule.json"
CATALOG_FILE = ROOT / "videos.json"
SCHEDULE_FILE = ROOT / "schedule.json"


# ======================================================
# UTILITIES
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
    ).astimezone(UTC)


def align_clock(timestamp, slot_seconds):

    seconds = math.ceil(timestamp.timestamp())

    aligned = (
        (seconds + slot_seconds - 1)
        // slot_seconds
    ) * slot_seconds

    return datetime.fromtimestamp(aligned, UTC)


def format_duration(seconds):

    hours, remainder = divmod(int(seconds), 3600)
    minutes, seconds = divmod(remainder, 60)

    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


# ======================================================
# YOUTUBE VIDEO ID
# ======================================================

def extract_video_id(value):

    value = value.strip()

    if re.fullmatch(r"[A-Za-z0-9_-]{11}", value):
        return value

    parsed = urlparse(value)
    host = (parsed.hostname or "").lower()

    candidate = ""

    if host == "youtu.be":

        candidate = parsed.path.strip("/").split("/")[0]

    elif host in {
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com"
    }:

        candidate = parse_qs(
            parsed.query
        ).get("v", [""])[0]

        if not candidate:

            parts = parsed.path.strip("/").split("/")

            if (
                len(parts) >= 2
                and parts[0] in {"embed", "live"}
            ):
                candidate = parts[1]

    if re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate):
        return candidate

    return None


# ======================================================
# PRODUCTION AGE AND DAYPARTS
# ======================================================

def get_video_age(video, timestamp):

    production_date = parse_datetime(
        video.get("productionDate", video["publishedAt"])
    )

    return max(0, (timestamp - production_date).days)


def get_age_category(video, timestamp, config):

    age = get_video_age(video, timestamp)

    for category in config["programming"]["ageCategories"]:

        minimum = category["minAgeDays"]
        maximum = category["maxAgeDays"]

        if age >= minimum and (
            maximum is None or age <= maximum
        ):
            return category["id"]

    return None


def time_to_minutes(value):

    hours, minutes = map(int, value.split(":"))

    return hours * 60 + minutes


def get_daypart(timestamp, config):

    local = timestamp.astimezone(
        ZoneInfo(config["timezone"])
    )

    minutes = local.hour * 60 + local.minute

    for daypart in config["programming"]["dayparts"]:

        start = time_to_minutes(daypart["start"])
        end = time_to_minutes(daypart["end"])

        if start <= minutes < end:
            return daypart

    raise RuntimeError("No matching daypart.")


# ======================================================
# EVENT CREATION
# ======================================================

def create_video_event(
    video,
    start,
    source,
    config,
    series_name=None,
    manual_id=None
):

    duration = int(video["duration"])
    end = start + timedelta(seconds=duration)

    local_timezone = ZoneInfo(config["timezone"])
    daypart = get_daypart(start, config)

    return {
        "eventType": "video",
        "source": source,

        "videoId": video["id"],
        "title": video["title"],

        "seriesName": series_name,
        "manualId": manual_id,

        "publishedAt": video["publishedAt"],

        "productionDate": video.get(
            "productionDate",
            video["publishedAt"]
        ),

        "productionDateSource": video.get(
            "productionDateSource",
            "youtube_publication"
        ),

        "productionDatePrecision": video.get(
            "productionDatePrecision",
            "day"
        ),

        "duration": duration,
        "views": video.get("views", 0),

        "category": get_age_category(
            video, start, config
        ),

        "daypart": daypart["id"],
        "daypartName": daypart["name"],

        "startTime": start.isoformat(),
        "endTime": end.isoformat(),

        "localStartTime": start.astimezone(
            local_timezone
        ).isoformat(),

        "localEndTime": end.astimezone(
            local_timezone
        ).isoformat(),

        "thumbnail": (
            "https://i.ytimg.com/vi/"
            f"{video['id']}/hqdefault.jpg"
        )
    }


def create_filler_event(start, end, config):

    local_timezone = ZoneInfo(config["timezone"])

    return {
        "eventType": "filler",
        "source": "continuity",
        "videoId": None,
        "title": "Programming Schedule",

        "duration": int(
            (end - start).total_seconds()
        ),

        "startTime": start.isoformat(),
        "endTime": end.isoformat(),

        "localStartTime": start.astimezone(
            local_timezone
        ).isoformat(),

        "localEndTime": end.astimezone(
            local_timezone
        ).isoformat()
    }


# ======================================================
# FLAGSHIP PROGRAMMING
# ======================================================

def build_flagship_events(
    start,
    end,
    series_config,
    episodes,
    catalog_by_id,
    config,
    slot_seconds
):

    local_timezone = ZoneInfo(config["timezone"])

    events = []

    cursor = align_clock(start, slot_seconds)

    while cursor < end:

        local = cursor.astimezone(local_timezone)

        airtime = local.strftime("%H:%M")
        weekday = local.strftime("%A")

        for series in series_config["series"]:

            if not series.get("enabled", True):
                continue

            if weekday not in series["days"]:
                continue

            if airtime not in series["airtimes"]:
                continue

            episode = episodes.get(series["id"])

            if not episode:

                raise RuntimeError(
                    f"Missing episode: {series['name']}"
                )

            video = catalog_by_id.get(episode["id"])

            if not video:

                raise RuntimeError(
                    f"Unavailable flagship: {series['name']}"
                )

            events.append(
                create_video_event(
                    video,
                    cursor,
                    "flagship",
                    config,
                    series_name=series["name"]
                )
            )

        cursor += timedelta(seconds=slot_seconds)

    return events


# ======================================================
# MANUAL PROGRAMMING
# ======================================================

def build_manual_events(
    start,
    end,
    manual_config,
    catalog_by_id,
    config
):

    if not manual_config["settings"].get("enabled", True):
        return []

    local_timezone = ZoneInfo(config["timezone"])

    events = []

    for entry in manual_config.get("entries", []):

        if not entry.get("enabled", True):
            continue

        video_id = extract_video_id(
            entry.get("youtubeUrl", "")
        )

        if not video_id or video_id not in catalog_by_id:

            raise RuntimeError(
                f"Invalid or unavailable manual video: "
                f"{entry['id']}"
            )

        video = catalog_by_id[video_id]

        first = datetime.fromisoformat(
            f"{entry['startDate']}T{entry['startTime']}"
        ).replace(tzinfo=local_timezone)

        repeat = entry.get("repeat", "once")

        intervals = {
            "daily": timedelta(days=1),
            "weekly": timedelta(days=7),
            "three": timedelta(hours=3)
        }

        if repeat not in {"once", *intervals}:

            raise RuntimeError(
                f"Unsupported recurrence: {repeat}"
            )

        occurrence = first
        final_date = entry.get("endDate")

        while occurrence.astimezone(UTC) < end:

            if (
                final_date
                and occurrence.date().isoformat() > final_date
            ):
                break

            timestamp = occurrence.astimezone(UTC)

            roundtrip = timestamp.astimezone(local_timezone)

            valid_local_time = (
                roundtrip.replace(tzinfo=None)
                == occurrence.replace(tzinfo=None)
            )

            if timestamp >= start and valid_local_time:

                events.append(
                    create_video_event(
                        video,
                        timestamp,
                        "manual",
                        config,
                        manual_id=entry["id"]
                    )
                )

            if repeat == "once":
                break

            occurrence += intervals[repeat]

    return events


# ======================================================
# FIXED PROGRAM CONFLICTS
# ======================================================

def overlaps(first, second):

    return (
        parse_datetime(first["startTime"])
        < parse_datetime(second["endTime"])

        and

        parse_datetime(second["startTime"])
        < parse_datetime(first["endTime"])
    )


def resolve_fixed_events(
    flagship_events,
    manual_events,
    manual_config
):

    accepted = []

    for event in sorted(
        manual_events,
        key=lambda item: item["startTime"]
    ):

        if any(
            overlaps(event, existing)
            for existing in accepted
        ):

            raise RuntimeError(
                f"Overlapping manual programming: "
                f"{event['title']}"
            )

        accepted.append(event)

    for event in sorted(
        flagship_events,
        key=lambda item: item["startTime"]
    ):

        conflicts = [
            existing
            for existing in accepted
            if overlaps(event, existing)
        ]

        if conflicts:

            if (
                manual_config["settings"].get(
                    "allowFlagshipOverrides", False
                )

                and all(
                    item["source"] == "manual"
                    for item in conflicts
                )
            ):

                print(
                    f"Flagship overridden: "
                    f"{event['seriesName']} "
                    f"at {event['localStartTime']}"
                )

                continue

            raise RuntimeError(
                f"Protected airtime conflict: "
                f"{event['title']}"
            )

        accepted.append(event)

    return sorted(
        accepted,
        key=lambda item: item["startTime"]
    )


# ======================================================
# OPTIMIZED AUTOMATIC SELECTION
# ======================================================

def select_automatic_video(
    videos,
    timestamp,
    available_seconds,
    history,
    config,
    clock_config,
    maximum_views,
    slot_seconds
):

    daypart = get_daypart(timestamp, config)

    cutoff = timestamp - timedelta(
        days=clock_config["selection"][
            "repeatPreventionDays"
        ]
    )

    fitting = [
        video for video in videos
        if 0 < int(video["duration"]) <= available_seconds
    ]

    if not fitting:
        return None

    preferred = [
        video for video in fitting
        if daypart["weights"].get(
            get_age_category(video, timestamp, config),
            0
        ) > 0
    ]

    if not preferred:

        if not clock_config["selection"].get(
            "allowFallbackProgramming", True
        ):
            return None

        preferred = fitting

    fresh = [
        video for video in preferred
        if (
            video["id"] not in history
            or history[video["id"]] <= cutoff
        )
    ]

    candidates = fresh or preferred

    candidates = build_optimized_pool(
        candidates,
        available_seconds,
        slot_seconds,
        clock_config
    )

    if not candidates:
        return None

    categories = {}

    for video in candidates:

        category = get_age_category(
            video, timestamp, config
        )

        categories.setdefault(category, []).append(video)

    category_ids = list(categories)

    category_weights = [
        max(1, daypart["weights"].get(category, 0))
        for category in category_ids
    ]

    chosen_category = random.choices(
        category_ids,
        weights=category_weights,
        k=1
    )[0]

    candidates = categories[chosen_category]

    weights = []

    for video in candidates:

        weight = calculate_optimized_weight(
            video,
            get_video_age(video, timestamp),
            maximum_views,
            available_seconds,
            slot_seconds,
            daypart["id"],
            clock_config
        )

        if not fresh and video["id"] in history:

            elapsed_days = (
                timestamp - history[video["id"]]
            ).total_seconds() / 86400

            weight *= max(0.01, elapsed_days)

        weights.append(weight)

    return random.choices(
        candidates,
        weights=weights,
        k=1
    )[0]


# ======================================================
# SUPPLEMENTAL PROGRAMMING AND FILLER
# ======================================================

def fill_gap(
    events,
    cursor,
    boundary,
    rotation,
    history,
    config,
    clock_config,
    reserved_ids
):

    maximum_programs = clock_config["selection"][
        "durationOptimization"
    ].get(
        "maximumSupplementalProgramsPerGap", 4
    )

    count = 0

    while cursor < boundary and count < maximum_programs:

        available = int(
            (boundary - cursor).total_seconds()
        )

        daypart = get_daypart(cursor, config)

        eligible_ids = {
            video["id"]
            for video in rotation

            if video["id"] not in reserved_ids

            and daypart["weights"].get(
                get_age_category(video, cursor, config),
                0
            ) > 0
        }

        video = select_supplemental_video(
            rotation,
            available,
            cursor,
            history,
            clock_config,
            eligible_ids
        )

        if not video:
            break

        event = create_video_event(
            video,
            cursor,
            "supplemental",
            config
        )

        events.append(event)

        history[video["id"]] = cursor

        cursor = parse_datetime(event["endTime"])

        count += 1

    if cursor < boundary:

        events.append(
            create_filler_event(
                cursor,
                boundary,
                config
            )
        )

    return boundary


# ======================================================
# VALIDATION
# ======================================================

def validate_schedule(events, catalog_by_id):

    if not events:
        raise RuntimeError("Schedule is empty.")

    previous_end = None

    for event in events:

        start = parse_datetime(event["startTime"])
        end = parse_datetime(event["endTime"])

        if end <= start:
            raise RuntimeError("Invalid event duration.")

        if int((end - start).total_seconds()) != event["duration"]:
            raise RuntimeError("Duration mismatch.")

        if previous_end is not None and start != previous_end:

            raise RuntimeError(
                "Schedule gap or overlap detected."
            )

        if event["eventType"] == "video":

            video = catalog_by_id.get(event["videoId"])

            if not video:
                raise RuntimeError("Unknown video ID.")

            if int(video["duration"]) != event["duration"]:
                raise RuntimeError("Video runtime mismatch.")

        elif event["eventType"] == "filler":

            if event.get("videoId") is not None:
                raise RuntimeError("Invalid filler video ID.")

        else:
            raise RuntimeError("Unknown event type.")

        previous_end = end


# ======================================================
# MAIN SCHEDULE GENERATION
# ======================================================

def generate_schedule():

    config = load_json(CONFIG_FILE)
    clock_config = load_json(CLOCK_FILE)
    series_config = load_json(SERIES_FILE)
    manual_config = load_json(MANUAL_FILE)

    episodes = load_json(EPISODES_FILE)["episodes"]
    catalog = load_json(CATALOG_FILE)

    videos = enrich_catalog([
        video
        for video in catalog["videos"]
        if int(video.get("duration", 0)) > 0
    ])

    if not videos:
        raise RuntimeError("Video catalog is empty.")

    catalog_by_id = {
        video["id"]: video
        for video in videos
    }

    maximum_views = max(
        video.get("views", 0)
        for video in videos
    )

    now = datetime.now(UTC).replace(microsecond=0)

    slot_seconds = clock_config["clock"]["slotMinutes"] * 60

    aligned_start = align_clock(now, slot_seconds)

    horizon = align_clock(
        now + timedelta(
            days=clock_config["clock"]["scheduleDays"]
        ),
        slot_seconds
    )

    previous_schedule = load_previous_schedule()

    retention_days = clock_config["history"]["retentionDays"]

    history = load_playback_history(
        previous_schedule,
        now,
        retention_days
    )

    past_history = dict(history)

    flagship_events = build_flagship_events(
        now,
        horizon,
        series_config,
        episodes,
        catalog_by_id,
        config,
        slot_seconds
    )

    manual_events = build_manual_events(
        now,
        horizon,
        manual_config,
        catalog_by_id,
        config
    )

    fixed_events = resolve_fixed_events(
        flagship_events,
        manual_events,
        manual_config
    )

    # Prevent stale manual or flagship events from being
    # preserved after their programming rules are changed.

    fixed_keys = {
        (
            event["source"],
            event["videoId"],
            event["startTime"],
            event["endTime"]
        )
        for event in fixed_events
    }

    preserved = preserve_upcoming_events(
        previous_schedule,
        now,
        set(catalog_by_id),
        clock_config["clock"]["preserveHours"],
        fixed_events,
        catalog_by_id
    )

    checked_preserved = []

    for event in preserved:

        start = parse_datetime(event["startTime"])

        if (
            start >= now
            and event["source"] in {"manual", "flagship"}
        ):

            key = (
                event["source"],
                event["videoId"],
                event["startTime"],
                event["endTime"]
            )

            if key not in fixed_keys:
                break

        checked_preserved.append(event)

    preserved = checked_preserved

    events = list(preserved)

    add_preserved_events_to_history(
        history,
        preserved
    )

    if preserved:

        cursor = parse_datetime(
            preserved[-1]["endTime"]
        )

    else:

        cursor = now

    # Remove fixed events already included in the
    # preserved portion of the schedule.

    preserved_keys = {
        (
            event["videoId"],
            event["startTime"],
            event["endTime"]
        )
        for event in preserved
    }

    remaining_fixed = []

    for event in fixed_events:

        key = (
            event["videoId"],
            event["startTime"],
            event["endTime"]
        )

        if key in preserved_keys:
            continue

        if parse_datetime(event["startTime"]) < cursor:

            raise RuntimeError(
                "Preserved schedule conflicts with "
                "new fixed programming."
            )

        remaining_fixed.append(event)

    fixed_events = remaining_fixed

    flagship_ids = {
        episode["id"]
        for episode in episodes.values()
    }

    reserved_ids = {
        event["videoId"]
        for event in manual_events
    }

    rotation = [
        video
        for video in videos

        if video["id"] not in reserved_ids

        and (
            not clock_config["selection"].get(
                "excludeFlagshipEpisodesFromRotation", True
            )
            or video["id"] not in flagship_ids
        )
    ]

    fixed_index = 0

    # ==================================================
    # BUILD THE BROADCAST TIMELINE
    # ==================================================

    while cursor < horizon:

        next_fixed = (
            fixed_events[fixed_index]
            if fixed_index < len(fixed_events)
            else None
        )

        fixed_start = (
            parse_datetime(next_fixed["startTime"])
            if next_fixed else horizon
        )

        if next_fixed and cursor == fixed_start:

            events.append(next_fixed)

            if next_fixed["source"] != "flagship":

                history[next_fixed["videoId"]] = cursor

            cursor = parse_datetime(next_fixed["endTime"])

            fixed_index += 1

            continue

        if next_fixed and cursor > fixed_start:

            raise RuntimeError(
                "Fixed programming conflict detected."
            )

        aligned = align_clock(cursor, slot_seconds)

        if cursor != aligned:

            boundary = min(
                aligned,
                fixed_start,
                horizon
            )

            if not events:

                events.append(
                    create_filler_event(
                        cursor,
                        boundary,
                        config
                    )
                )

                cursor = boundary

            else:

                cursor = fill_gap(
                    events,
                    cursor,
                    boundary,
                    rotation,
                    history,
                    config,
                    clock_config,
                    reserved_ids
                )

            continue

        available = int(
            (min(fixed_start, horizon) - cursor)
            .total_seconds()
        )

        if not clock_config["clock"].get(
            "allowExtendedPrograms", True
        ):

            available = min(
                available,
                slot_seconds
            )

        video = select_automatic_video(
            rotation,
            cursor,
            available,
            history,
            config,
            clock_config,
            maximum_views,
            slot_seconds
        )

        if video:

            event = create_video_event(
                video,
                cursor,
                "automatic",
                config
            )

            events.append(event)

            history[video["id"]] = cursor

            cursor = parse_datetime(event["endTime"])

        else:

            boundary = min(
                cursor + timedelta(seconds=slot_seconds),
                fixed_start,
                horizon
            )

            events.append(
                create_filler_event(
                    cursor,
                    boundary,
                    config
                )
            )

            cursor = boundary

    validate_schedule(events, catalog_by_id)

    # ==================================================
    # SAVE RESULTS
    # ==================================================

    video_events = [
        event for event in events
        if event["eventType"] == "video"
    ]

    filler_events = [
        event for event in events
        if event["eventType"] == "filler"
    ]

    total_seconds = sum(
        event["duration"]
        for event in events
    )

    filler_seconds = sum(
        event["duration"]
        for event in filler_events
    )

    schedule = {
        "version": VERSION,

        "channelName": config["channelName"],
        "timezone": config["timezone"],

        "generatedAt": now.isoformat(),

        "scheduleStart": events[0]["startTime"],
        "scheduleEnd": events[-1]["endTime"],

        "catalogSize": len(videos),

        "preservedEvents": len(preserved),

        "totalEvents": len(events),
        "totalPrograms": len(video_events),
        "totalFillerEvents": len(filler_events),

        "playbackHistory": serialize_history(
            past_history,
            now,
            retention_days
        ),

        "programs": events
    }

    save_json(SCHEDULE_FILE, schedule)

    # ==================================================
    # REPORT
    # ==================================================

    print("")
    print("UNO TV V3.1 OPTIMIZED BROADCAST")
    print("==============================")

    print(f"Catalog size: {len(videos)}")
    print(f"Preserved events: {len(preserved)}")
    print(f"Historical records: {len(past_history)}")
    print(f"Total events: {len(events)}")
    print(f"Video events: {len(video_events)}")
    print(f"Filler events: {len(filler_events)}")

    print(
        f"Total airtime: "
        f"{format_duration(total_seconds)}"
    )

    print(
        f"Filler airtime: "
        f"{format_duration(filler_seconds)}"
    )

    print(
        f"Filler percentage: "
        f"{filler_seconds / total_seconds * 100:.2f}%"
    )

    print("")
    print("PROGRAMMING SOURCES")

    for source, count in Counter(
        event["source"] for event in events
    ).items():

        print(f"{source}: {count}")

    print("")
    print("FLAGSHIP AIRINGS")

    for name, count in Counter(
        event["seriesName"]
        for event in video_events
        if event["source"] == "flagship"
    ).items():

        print(f"{name}: {count}")

    print("")
    print("FILLER STATISTICS")

    if filler_events:

        durations = [
            event["duration"]
            for event in filler_events
        ]

        print(
            f"Shortest: {format_duration(min(durations))}"
        )

        print(
            f"Longest: {format_duration(max(durations))}"
        )

        print(
            f"Average: "
            f"{format_duration(sum(durations) / len(durations))}"
        )

    print("")
    print("FIRST 30 SCHEDULED EVENTS")

    for event in events[:30]:

        print(
            f"{event['localStartTime']} | "
            f"{event['source']} | "
            f"{format_duration(event['duration'])} | "
            f"{event['title']}"
        )

    print("")
    print("Schedule gaps: 0")
    print("Schedule overlaps: 0")
    print("Schedule validation successful.")


if __name__ == "__main__":

    generate_schedule()
