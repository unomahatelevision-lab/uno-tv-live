
# ======================================================
# UNO TELEVISION
# VERSION 3.1.5 — OPTIMIZED BROADCAST SCHEDULING ENGINE
#
# Internal programming
# External manual programming
# Flagship rotation
# Persistent scheduling history
# Continuous broadcast timeline
# ======================================================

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
    add_preserved_events_to_history,
    external_video_eligible
)


# ======================================================
# CONFIGURATION
# ======================================================

ROOT = Path(__file__).resolve().parents[1]

VERSION = "3.1.5"

UTC = timezone.utc

CONFIG_FILE = ROOT / "config.json"
CLOCK_FILE = ROOT / "broadcast_clock.json"
SERIES_FILE = ROOT / "series.json"
EPISODES_FILE = ROOT / "latest_episodes.json"
MANUAL_FILE = ROOT / "manual_schedule.json"
CATALOG_FILE = ROOT / "videos.json"
EXTERNAL_FILE = ROOT / "external_videos.json"
SCHEDULE_FILE = ROOT / "schedule.json"


# ======================================================
# GENERAL UTILITIES
# ======================================================

def load_json(path):

    return json.loads(
        path.read_text(encoding="utf-8")
    )


def save_json(path, data):

    temporary = path.with_suffix(".tmp")

    temporary.write_text(
        json.dumps(
            data,
            indent=2,
            ensure_ascii=False
        ),
        encoding="utf-8"
    )

    temporary.replace(path)


def parse_datetime(value):

    timestamp = datetime.fromisoformat(
        value.replace("Z", "+00:00")
    )

    if timestamp.tzinfo is None:

        raise RuntimeError(
            f"Timestamp has no timezone: {value}"
        )

    return timestamp.astimezone(UTC)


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
# YOUTUBE VIDEO ID EXTRACTION
# ======================================================

def extract_video_id(value):

    value = str(value or "").strip()

    if re.fullmatch(r"[A-Za-z0-9_-]{11}", value):
        return value

    parsed = urlparse(value)

    if parsed.scheme not in {"http", "https"}:
        return None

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
                and parts[0] in {
                    "embed",
                    "live",
                    "shorts"
                }
            ):

                candidate = parts[1]

    if re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate):
        return candidate

    return None


# ======================================================
# EXTERNAL PROGRAMMING CONFIGURATION
# ======================================================

def validate_external_configuration(catalog):

    if not isinstance(catalog, dict):

        raise RuntimeError(
            "Invalid external catalog structure."
        )

    settings = catalog.get("settings")

    if not isinstance(settings, dict):

        raise RuntimeError(
            "External catalog settings are missing."
        )

    if not isinstance(catalog.get("videos"), list):

        raise RuntimeError(
            "External video list is invalid."
        )

    if settings.get("manualSchedulingOnly") is not True:

        raise RuntimeError(
            "External programming must remain manual-only."
        )

    if settings.get("allowAutomaticRotation") is not False:

        raise RuntimeError(
            "External automatic rotation is prohibited."
        )

    required_settings = {

        "requireEmbeddable": True,

        "requireKnownDuration": True,

        "allowLiveStreams": False,

        "allowUpcomingPremieres": False,

        "allowAgeRestrictedVideos": False,

        "allowPrivateVideos": False,

        "requireRightsConfirmation": True

    }

    for key, expected in required_settings.items():

        if settings.get(key) is not expected:

            raise RuntimeError(
                f"Unsafe external catalog setting: {key}"
            )

    return settings


# ======================================================
# EXTERNAL VIDEO VALIDATION
# ======================================================

def validate_external_video(
    video,
    external_settings,
    manual_settings
):

    if not isinstance(video, dict):

        raise RuntimeError(
            "Invalid external video record."
        )

    video_id = video.get("id", "")

    title = video.get("title", video_id)

    if not re.fullmatch(
        r"[A-Za-z0-9_-]{11}",
        str(video_id)
    ):

        raise RuntimeError(
            f"Invalid external video ID: {video_id}"
        )

    if video.get("source") != "external":

        raise RuntimeError(
            f"Invalid external source: {title}"
        )

    if not external_video_eligible(video):

        raise RuntimeError(
            f"External video failed eligibility checks: {title}"
        )

    duration = video.get("duration")

    if (
        isinstance(duration, bool)
        or not isinstance(duration, int)
        or duration <= 0
    ):

        raise RuntimeError(
            f"Invalid external runtime: {title}"
        )

    if not video.get("title"):

        raise RuntimeError(
            f"External video has no title: {video_id}"
        )

    privacy = video.get("privacyStatus")

    if manual_settings.get("requirePublicVideo", True):

        if privacy != "public":

            raise RuntimeError(
                f"External video must be public: {title}"
            )

    elif privacy == "unlisted":

        if not external_settings.get(
            "allowUnlistedVideos", False
        ):

            raise RuntimeError(
                f"Unlisted external video prohibited: {title}"
            )

    elif privacy != "public":

        raise RuntimeError(
            f"External video is unavailable: {title}"
        )

    if video.get("embeddable") is not True:

        raise RuntimeError(
            f"External embedding is prohibited: {title}"
        )

    if video.get("rightsConfirmed") is not True:

        raise RuntimeError(
            f"External exhibition rights not confirmed: {title}"
        )

    if video.get("liveBroadcastContent") != "none":

        raise RuntimeError(
            f"Live or upcoming video prohibited: {title}"
        )

    if video.get("ageRestricted") is True:

        raise RuntimeError(
            f"Age-restricted video prohibited: {title}"
        )

    if (
        video.get("isShort") is True
        or video.get("isShorts") is True
    ) and not manual_settings.get("allowShorts", False):

        raise RuntimeError(
            f"YouTube Shorts prohibited: {title}"
        )

    published = video.get("publishedAt")

    if not published:

        raise RuntimeError(
            f"External publication date missing: {title}"
        )

    parse_datetime(published)

    verified = video.get("verifiedAt")

    if not verified:

        raise RuntimeError(
            f"External verification date missing: {title}"
        )

    parse_datetime(verified)

    normalized = dict(video)

    normalized["duration"] = duration

    normalized["source"] = "external"

    normalized["videoSource"] = "external"

    normalized["manualSchedulingOnly"] = True

    normalized["allowAutomaticRotation"] = False

    normalized["rightsConfirmed"] = True

    normalized["productionDate"] = published

    normalized["productionDateSource"] = (
        "youtube_publication"
    )

    normalized["productionDatePrecision"] = "day"

    normalized["youtubeUrl"] = (
        f"https://www.youtube.com/watch?v={video_id}"
    )

    return normalized


# ======================================================
# LOAD EXTERNAL VIDEO CATALOG
# ======================================================

def load_external_catalog(
    manual_config,
    internal_catalog_by_id
):

    if not EXTERNAL_FILE.exists():

        raise RuntimeError(
            "external_videos.json is missing."
        )

    catalog = load_json(EXTERNAL_FILE)

    external_settings = validate_external_configuration(
        catalog
    )

    manual_settings = manual_config["settings"]

    external_by_id = {}

    if external_settings.get("enabled") is not True:

        print("External programming is disabled.")

        return external_by_id, external_settings

    if manual_settings.get("allowExternalChannels") is not True:

        print("External manual programming is disabled.")

        return external_by_id, external_settings

    for video in catalog["videos"]:

        if not isinstance(video, dict):

            raise RuntimeError(
                "Invalid external video record."
            )

        video_id = video.get("id")

        if video_id in internal_catalog_by_id:

            print(
                f"External duplicate ignored: {video_id}"
            )

            continue

        if video_id in external_by_id:

            raise RuntimeError(
                f"Duplicate external video ID: {video_id}"
            )

        normalized = validate_external_video(
            video,
            external_settings,
            manual_settings
        )

        external_by_id[video_id] = normalized

    print(
        f"Eligible stored external videos: "
        f"{len(external_by_id)}"
    )

    if external_settings.get("revalidateBeforePublishing"):

        print(
            "NOTICE: Live YouTube revalidation must "
            "be performed by the publishing backend."
        )

    return external_by_id, external_settings


# ======================================================
# PRODUCTION AGE AND DAYPARTS
# ======================================================

def get_video_age(video, timestamp):

    production_date = parse_datetime(
        video.get(
            "productionDate",
            video["publishedAt"]
        )
    )

    return max(
        0,
        (timestamp - production_date).days
    )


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

    hours, minutes = map(
        int,
        value.split(":")
    )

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

    raise RuntimeError(
        "No matching daypart."
    )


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

    if duration <= 0:

        raise RuntimeError(
            "Cannot create a zero-length video event."
        )

    end = start + timedelta(seconds=duration)

    local_timezone = ZoneInfo(config["timezone"])

    daypart = get_daypart(start, config)

    external = video.get("source") == "external"

    if external and source != "manual":

        raise RuntimeError(
            "External videos must be scheduled manually."
        )

    if external and not manual_id:

        raise RuntimeError(
            "External programming requires a manual ID."
        )

    event = {

        "eventType": "video",

        "source": source,

        "videoSource": (
            "external" if external else "uno"
        ),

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
            video,
            start,
            config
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
        ),

        "youtubeUrl": (
            "https://www.youtube.com/watch?v="
            f"{video['id']}"
        )

    }

    if external:

        event.update({

            "channelName": video.get("channelName"),

            "channelId": video.get("channelId"),

            "manualSchedulingOnly": True,

            "allowAutomaticRotation": False,

            "rightsConfirmed": True,

            "verifiedAt": video.get("verifiedAt")

        })

    return event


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

            if video.get("source") == "external":

                raise RuntimeError(
                    "External flagship programming prohibited."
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
    internal_catalog_by_id,
    external_catalog_by_id,
    config
):

    settings = manual_config["settings"]

    if not settings.get("enabled", True):

        return []

    local_timezone = ZoneInfo(config["timezone"])

    if manual_config.get(
        "timezone",
        config["timezone"]
    ) != config["timezone"]:

        raise RuntimeError(
            "Manual programming timezone mismatch."
        )

    events = []

    seen_ids = set()

    for entry in manual_config.get("entries", []):

        if not entry.get("enabled", True):
            continue

        entry_id = entry.get("id")

        if not entry_id:

            raise RuntimeError(
                "Manual programming ID is missing."
            )

        if entry_id in seen_ids:

            raise RuntimeError(
                f"Duplicate manual ID: {entry_id}"
            )

        seen_ids.add(entry_id)

        video_id = extract_video_id(
            entry.get("youtubeUrl", "")
        )

        if not video_id:

            raise RuntimeError(
                f"Invalid manual video URL: {entry_id}"
            )

        external = False

        if video_id in internal_catalog_by_id:

            video = internal_catalog_by_id[video_id]

            if entry.get("videoSource") == "external":

                raise RuntimeError(
                    f"Manual video source mismatch: {entry_id}"
                )

        elif video_id in external_catalog_by_id:

            external = True

            video = external_catalog_by_id[video_id]

        else:

            raise RuntimeError(
                f"Invalid or unavailable manual video: "
                f"{entry_id}"
            )

        if external:

            if settings.get(
                "allowExternalChannels"
            ) is not True:

                raise RuntimeError(
                    "External manual programming prohibited."
                )

            if entry.get("videoSource") != "external":

                raise RuntimeError(
                    f"External source declaration missing: "
                    f"{entry_id}"
                )

            if entry.get("rightsConfirmed") is not True:

                raise RuntimeError(
                    f"External programming rights missing: "
                    f"{entry_id}"
                )

            if not external_video_eligible(video):

                raise RuntimeError(
                    f"External video is not eligible: "
                    f"{video['title']}"
                )

        if entry.get("locked") is not True:

            raise RuntimeError(
                f"Manual programming must be locked: "
                f"{entry_id}"
            )

        first = datetime.fromisoformat(
            f"{entry['startDate']}T{entry['startTime']}"
        )

        if first.tzinfo is not None:

            raise RuntimeError(
                f"Manual start must use local time: {entry_id}"
            )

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

        final_date = entry.get("endDate")

        if final_date:

            final_date = datetime.strptime(
                final_date,
                "%Y-%m-%d"
            ).date()

            if final_date < first.date():

                raise RuntimeError(
                    f"Invalid recurrence end date: {entry_id}"
                )

        occurrence = first

        # Skip historical recurring occurrences
        # while retaining a safety margin around DST.

        if repeat != "once":

            interval = intervals[repeat]

            local_start = start.astimezone(
                local_timezone
            ).replace(tzinfo=None)

            skipped = max(

                0,

                int(
                    (
                        local_start
                        - first
                        - timedelta(days=2)
                    ) / interval
                )

            )

            occurrence += skipped * interval

        while True:

            if (
                final_date
                and occurrence.date() > final_date
            ):

                break

            local_occurrence = occurrence.replace(
                tzinfo=local_timezone
            )

            timestamp = local_occurrence.astimezone(UTC)

            if timestamp >= end:

                break

            # Validate local time through a UTC round trip.

            roundtrip = timestamp.astimezone(
                local_timezone
            )

            valid_local_time = (

                roundtrip.replace(tzinfo=None)

                == occurrence

            )

            # Detect repeated local times during the
            # autumn daylight-saving transition.

            alternate = occurrence.replace(
                tzinfo=local_timezone,
                fold=1
            )

            alternate_timestamp = alternate.astimezone(UTC)

            alternate_roundtrip = (
                alternate_timestamp.astimezone(
                    local_timezone
                ).replace(tzinfo=None)
            )

            ambiguous = (

                alternate_timestamp != timestamp

                and alternate_roundtrip == occurrence

                and valid_local_time

            )

            if timestamp >= start:

                if not valid_local_time or ambiguous:

                    raise RuntimeError(
                        f"Invalid or ambiguous local airtime: "
                        f"{entry_id} at {occurrence}"
                    )

                events.append(

                    create_video_event(
                        video,
                        timestamp,
                        "manual",
                        config,
                        manual_id=entry_id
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

        and video.get("source") != "external"

        and video.get("manualSchedulingOnly") is not True

        and video.get("allowAutomaticRotation") is not False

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
            video,
            timestamp,
            config
        )

        categories.setdefault(
            category,
            []
        ).append(video)

    category_ids = list(categories)

    category_weights = [

        max(
            1,
            daypart["weights"].get(category, 0)
        )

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

            weight *= max(
                0.01,
                elapsed_days
            )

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
        "maximumSupplementalProgramsPerGap",
        4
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

            and video.get("source") != "external"

            and video.get("manualSchedulingOnly") is not True

            and video.get("allowAutomaticRotation") is not False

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

        if video["id"] not in eligible_ids:

            raise RuntimeError(
                "Supplemental optimizer returned "
                "an ineligible video."
            )

        if int(video["duration"]) > available:

            raise RuntimeError(
                "Supplemental video exceeds available airtime."
            )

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
# FINAL SCHEDULE VALIDATION
# ======================================================

def validate_schedule(
    events,
    internal_catalog_by_id,
    external_catalog_by_id,
    fixed_events
):

    if not events:

        raise RuntimeError(
            "Schedule is empty."
        )

    previous_end = None

    fixed_keys = {

        (
            event["source"],
            event["videoId"],
            event.get("manualId"),
            parse_datetime(event["startTime"]),
            parse_datetime(event["endTime"])
        )

        for event in fixed_events

    }

    actual_keys = set()

    now = datetime.now(UTC)

    for event in events:

        start = parse_datetime(event["startTime"])

        end = parse_datetime(event["endTime"])

        if end <= start:

            raise RuntimeError(
                "Invalid event duration."
            )

        if (
            (end - start).total_seconds()
            != event["duration"]
        ):

            raise RuntimeError(
                "Duration mismatch."
            )

        if (
            previous_end is not None
            and start != previous_end
        ):

            raise RuntimeError(
                "Schedule gap or overlap detected."
            )

        if event["eventType"] == "video":

            video_id = event["videoId"]

            external = video_id in external_catalog_by_id

            if external:

                video = external_catalog_by_id[video_id]

                if event["source"] != "manual":

                    raise RuntimeError(
                        "External video entered automatic rotation."
                    )

                if not event.get("manualId"):

                    raise RuntimeError(
                        "External event has no manual ID."
                    )

                if event.get("videoSource") != "external":

                    raise RuntimeError(
                        "External event source mismatch."
                    )

                if event.get("rightsConfirmed") is not True:

                    raise RuntimeError(
                        "External event rights not confirmed."
                    )

                if not external_video_eligible(video):

                    raise RuntimeError(
                        "External event failed eligibility."
                    )

            else:

                video = internal_catalog_by_id.get(
                    video_id
                )

                if event.get("videoSource") == "external":

                    raise RuntimeError(
                        "Unknown external event."
                    )

            if not video:

                raise RuntimeError(
                    f"Unknown video ID: {video_id}"
                )

            if int(video["duration"]) != event["duration"]:

                raise RuntimeError(
                    "Video runtime mismatch."
                )

            if event["source"] not in {

                "manual",
                "flagship",
                "automatic",
                "supplemental"

            }:

                raise RuntimeError(
                    "Invalid video programming source."
                )

            key = (

                event["source"],

                video_id,

                event.get("manualId"),

                start,

                end

            )

            actual_keys.add(key)

            if (
                external
                and start >= now
                and key not in fixed_keys
            ):

                raise RuntimeError(
                    "External event has no matching "
                    "manual scheduling occurrence."
                )

        elif event["eventType"] == "filler":

            if event.get("videoId") is not None:

                raise RuntimeError(
                    "Invalid filler video ID."
                )

        else:

            raise RuntimeError(
                "Unknown event type."
            )

        previous_end = end

    missing_fixed = fixed_keys - actual_keys

    if missing_fixed:

        raise RuntimeError(
            f"Missing fixed programming events: "
            f"{len(missing_fixed)}"
        )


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

    if not isinstance(
        manual_config.get("entries"),
        list
    ):

        raise RuntimeError(
            "Invalid manual programming entries."
        )

    if not isinstance(
        manual_config.get("settings"),
        dict
    ):

        raise RuntimeError(
            "Manual programming settings are missing."
        )


    # ==================================================
    # LOAD INTERNAL UNO TELEVISION CATALOG
    # ==================================================

    videos = enrich_catalog([

        video

        for video in catalog["videos"]

        if int(video.get("duration", 0)) > 0

        and video.get("source") != "external"

        and video.get("videoSource") != "external"

    ])

    if not videos:

        raise RuntimeError(
            "Internal video catalog is empty."
        )

    internal_catalog_by_id = {

        video["id"]: video

        for video in videos

    }


    # ==================================================
    # LOAD EXTERNAL MANUAL-ONLY CATALOG
    # ==================================================

    external_catalog_by_id, external_settings = (
        load_external_catalog(
            manual_config,
            internal_catalog_by_id
        )
    )


    # Combined catalog is used only for manual
    # programming, preservation and final validation.

    combined_catalog_by_id = {

        **internal_catalog_by_id,

        **external_catalog_by_id

    }

    maximum_views = max(

        1,

        max(
            video.get("views", 0)
            for video in videos
        )

    )


    # ==================================================
    # INITIALIZE SCHEDULING WINDOW
    # ==================================================

    now = datetime.now(UTC).replace(microsecond=0)

    slot_seconds = clock_config["clock"][
        "slotMinutes"
    ] * 60

    if slot_seconds <= 0:

        raise RuntimeError(
            "Invalid broadcast clock slot duration."
        )

    horizon = align_clock(

        now + timedelta(
            days=clock_config["clock"]["scheduleDays"]
        ),

        slot_seconds

    )

    previous_schedule = load_previous_schedule()

    retention_days = clock_config["history"][
        "retentionDays"
    ]

    history = load_playback_history(
        previous_schedule,
        now,
        retention_days
    )

    past_history = dict(history)


    # ==================================================
    # BUILD FLAGSHIP PROGRAMMING
    # ==================================================

    flagship_events = build_flagship_events(
        now,
        horizon,
        series_config,
        episodes,
        internal_catalog_by_id,
        config,
        slot_seconds
    )


    # ==================================================
    # BUILD MANUAL PROGRAMMING
    # ==================================================

    manual_events = build_manual_events(
        now,
        horizon,
        manual_config,
        internal_catalog_by_id,
        external_catalog_by_id,
        config
    )

    fixed_events = resolve_fixed_events(
        flagship_events,
        manual_events,
        manual_config
    )

    all_fixed_events = list(fixed_events)


    # ==================================================
    # PRESERVE UPCOMING PROGRAMMING
    # ==================================================

    fixed_keys = {

        (

            event["source"],

            event["videoId"],

            event.get("manualId"),

            event["startTime"],

            event["endTime"]

        )

        for event in fixed_events

    }

    preserved = preserve_upcoming_events(

        previous_schedule,

        now,

        set(combined_catalog_by_id),

        clock_config["clock"]["preserveHours"],

        fixed_events,

        combined_catalog_by_id

    )

    checked_preserved = []

    for event in preserved:

        start = parse_datetime(event["startTime"])

        video_id = event.get("videoId")

        if video_id in external_catalog_by_id:

            if event.get("source") != "manual":

                break

            if event.get("rightsConfirmed") is not True:

                break

            if event.get("videoSource") != "external":

                break

        if (

            start >= now

            and event["source"] in {
                "manual",
                "flagship"
            }

        ):

            key = (

                event["source"],

                event["videoId"],

                event.get("manualId"),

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


    # ==================================================
    # REMOVE ALREADY PRESERVED FIXED EVENTS
    # ==================================================

    preserved_keys = {

        (

            event["source"],

            event["videoId"],

            event.get("manualId"),

            event["startTime"],

            event["endTime"]

        )

        for event in preserved

    }

    remaining_fixed = []

    for event in fixed_events:

        key = (

            event["source"],

            event["videoId"],

            event.get("manualId"),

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


    # ==================================================
    # BUILD INTERNAL AUTOMATIC ROTATION
    # ==================================================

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

        and video["id"] not in external_catalog_by_id

        and video.get("source") != "external"

        and video.get("manualSchedulingOnly") is not True

        and video.get("allowAutomaticRotation") is not False

        and (

            not clock_config["selection"].get(
                "excludeFlagshipEpisodesFromRotation",
                True
            )

            or video["id"] not in flagship_ids

        )

    ]

    fixed_index = 0


    # ==================================================
    # BUILD CONTINUOUS BROADCAST TIMELINE
    # ==================================================

    while cursor < horizon:

        next_fixed = (

            fixed_events[fixed_index]

            if fixed_index < len(fixed_events)

            else None

        )

        fixed_start = (

            parse_datetime(next_fixed["startTime"])

            if next_fixed

            else horizon

        )


        # ----------------------------------------------
        # FIXED PROGRAMMING
        # ----------------------------------------------

        if next_fixed and cursor == fixed_start:

            events.append(next_fixed)

            if next_fixed["source"] != "flagship":

                history[next_fixed["videoId"]] = cursor

            cursor = parse_datetime(
                next_fixed["endTime"]
            )

            fixed_index += 1

            continue

        if next_fixed and cursor > fixed_start:

            raise RuntimeError(
                "Fixed programming conflict detected."
            )


        # ----------------------------------------------
        # FILL TIME BEFORE NEXT CLOCK BOUNDARY
        # ----------------------------------------------

        aligned = align_clock(
            cursor,
            slot_seconds
        )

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


        # ----------------------------------------------
        # AUTOMATIC INTERNAL PROGRAMMING
        # ----------------------------------------------

        available = int(

            (

                min(fixed_start, horizon)

                - cursor

            ).total_seconds()

        )

        if not clock_config["clock"].get(
            "allowExtendedPrograms",
            True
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

            cursor = parse_datetime(
                event["endTime"]
            )

        else:

            boundary = min(

                cursor + timedelta(
                    seconds=slot_seconds
                ),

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


    # ==================================================
    # FINAL SCHEDULE VALIDATION
    # ==================================================

    validate_schedule(
        events,
        internal_catalog_by_id,
        external_catalog_by_id,
        all_fixed_events
    )


    # ==================================================
    # CALCULATE SCHEDULE STATISTICS
    # ==================================================

    video_events = [

        event for event in events

        if event["eventType"] == "video"

    ]

    filler_events = [

        event for event in events

        if event["eventType"] == "filler"

    ]

    external_events = [

        event for event in video_events

        if event.get("videoSource") == "external"

    ]

    total_seconds = sum(

        event["duration"]

        for event in events

    )

    filler_seconds = sum(

        event["duration"]

        for event in filler_events

    )

    external_seconds = sum(

        event["duration"]

        for event in external_events

    )


    # ==================================================
    # SAVE RESULTS
    # ==================================================

    schedule = {

        "version": VERSION,

        "channelName": config["channelName"],

        "timezone": config["timezone"],

        "generatedAt": now.isoformat(),

        "scheduleStart": events[0]["startTime"],

        "scheduleEnd": events[-1]["endTime"],

        "catalogSize": len(videos),

        "internalCatalogSize": len(
            internal_catalog_by_id
        ),

        "externalCatalogSize": len(
            external_catalog_by_id
        ),

        "combinedCatalogSize": len(
            combined_catalog_by_id
        ),

        "preservedEvents": len(preserved),

        "totalEvents": len(events),

        "totalPrograms": len(video_events),

        "totalFillerEvents": len(filler_events),

        "totalExternalPrograms": len(external_events),

        "externalAirtimeSeconds": external_seconds,

        "fillerAirtimeSeconds": filler_seconds,

        "externalAutomaticRotation": False,

        "externalLiveRevalidationPerformed": False,

        "playbackHistory": serialize_history(
            past_history,
            now,
            retention_days
        ),

        "programs": events

    }

    save_json(SCHEDULE_FILE, schedule)


    # ==================================================
    # GENERATION REPORT
    # ==================================================

    print("")

    print("UNO TV V3.1.5 OPTIMIZED BROADCAST")

    print("================================")

    print(
        f"Internal catalog: "
        f"{len(internal_catalog_by_id)}"
    )

    print(
        f"External catalog: "
        f"{len(external_catalog_by_id)}"
    )

    print(
        f"Combined catalog: "
        f"{len(combined_catalog_by_id)}"
    )

    print(
        f"Automatic rotation pool: "
        f"{len(rotation)}"
    )

    print(
        f"Preserved events: "
        f"{len(preserved)}"
    )

    print(
        f"Historical records: "
        f"{len(past_history)}"
    )

    print(
        f"Total events: "
        f"{len(events)}"
    )

    print(
        f"Video events: "
        f"{len(video_events)}"
    )

    print(
        f"Filler events: "
        f"{len(filler_events)}"
    )

    print(
        f"External video events: "
        f"{len(external_events)}"
    )

    print(
        f"Total airtime: "
        f"{format_duration(total_seconds)}"
    )

    print(
        f"Filler airtime: "
        f"{format_duration(filler_seconds)}"
    )

    print(
        f"External airtime: "
        f"{format_duration(external_seconds)}"
    )

    print(
        f"Filler percentage: "
        f"{filler_seconds / total_seconds * 100:.2f}%"
    )


    # ==================================================
    # PROGRAMMING SOURCES
    # ==================================================

    print("")

    print("PROGRAMMING SOURCES")

    for source, count in Counter(

        event["source"]

        for event in events

    ).items():

        print(f"{source}: {count}")


    # ==================================================
    # FLAGSHIP AIRINGS
    # ==================================================

    print("")

    print("FLAGSHIP AIRINGS")

    for name, count in Counter(

        event["seriesName"]

        for event in video_events

        if event["source"] == "flagship"

    ).items():

        print(f"{name}: {count}")


    # ==================================================
    # EXTERNAL PROGRAMMING REPORT
    # ==================================================

    print("")

    print("EXTERNAL PROGRAMMING")

    print("====================")

    if external_events:

        for title, count in Counter(

            event["title"]

            for event in external_events

        ).items():

            print(f"{title}: {count} airing(s)")

    else:

        print("No external programming scheduled.")

    print("External automatic rotation: DISABLED")

    print("External supplemental rotation: DISABLED")

    print("External flagship rotation: DISABLED")

    print("External manual scheduling: ONLY")

    print(
        "Live YouTube revalidation: "
        "NOT PERFORMED BY THIS ENGINE"
    )


    # ==================================================
    # FILLER STATISTICS
    # ==================================================

    print("")

    print("FILLER STATISTICS")

    if filler_events:

        durations = [

            event["duration"]

            for event in filler_events

        ]

        print(
            f"Shortest: "
            f"{format_duration(min(durations))}"
        )

        print(
            f"Longest: "
            f"{format_duration(max(durations))}"
        )

        print(
            f"Average: "
            f"{format_duration(sum(durations) / len(durations))}"
        )


    # ==================================================
    # FIRST 30 SCHEDULED EVENTS
    # ==================================================

    print("")

    print("FIRST 30 SCHEDULED EVENTS")

    for event in events[:30]:

        source = event["source"]

        if event.get("videoSource") == "external":

            source = "manual/external"

        print(

            f"{event['localStartTime']} | "

            f"{source} | "

            f"{format_duration(event['duration'])} | "

            f"{event['title']}"

        )


    # ==================================================
    # FINAL VALIDATION REPORT
    # ==================================================

    print("")

    print("FINAL SCHEDULE VALIDATION")

    print("=========================")

    print("Schedule gaps: 0")

    print("Schedule overlaps: 0")

    print("External automatic events: 0")

    print("External supplemental events: 0")

    print("External flagship events: 0")

    print("Stored external eligibility checks passed.")

    print("Schedule validation successful.")

    return schedule


# ======================================================
# START SCHEDULING ENGINE
# ======================================================

if __name__ == "__main__":

    generate_schedule()


# ======================================================
# END OF UNO TELEVISION SCHEDULING ENGINE
# VERSION 3.1.5
# ======================================================
