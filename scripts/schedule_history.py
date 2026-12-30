import json

from datetime import datetime, timedelta, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]

SCHEDULE_FILE = ROOT / "schedule.json"

UTC = timezone.utc


# ======================================================
# DATE UTILITIES
# ======================================================

def parse_datetime(value):

    return datetime.fromisoformat(
        value.replace("Z", "+00:00")
    ).astimezone(UTC)


# ======================================================
# LOAD PREVIOUS SCHEDULE
# ======================================================

def load_previous_schedule():

    if not SCHEDULE_FILE.exists():
        return None

    try:

        return json.loads(
            SCHEDULE_FILE.read_text(
                encoding="utf-8"
            )
        )

    except (OSError, ValueError) as error:

        print(
            f"Unable to read previous schedule: {error}"
        )

        return None


# ======================================================
# LOAD PERSISTENT PROGRAMMING HISTORY
# ======================================================

def load_playback_history(
    previous_schedule,
    now,
    retention_days=7
):

    if not previous_schedule:
        return {}

    cutoff = now - timedelta(
        days=retention_days
    )

    history = {}

    def record(video_id, timestamp):

        if not video_id:
            return

        if not cutoff <= timestamp <= now:
            return

        if (
            video_id not in history
            or timestamp > history[video_id]
        ):

            history[video_id] = timestamp

    # Restore history from previous refreshes.

    for video_id, value in previous_schedule.get(
        "playbackHistory", {}
    ).items():

        try:

            record(
                video_id,
                parse_datetime(value)
            )

        except (ValueError, TypeError):
            continue

    # Record programs whose scheduled airtime
    # has already begun.

    for event in previous_schedule.get(
        "programs", []
    ):

        if event.get("eventType") != "video":
            continue

        if event.get("source") == "flagship":
            continue

        try:

            record(
                event.get("videoId"),
                parse_datetime(event["startTime"])
            )

        except (KeyError, ValueError, TypeError):
            continue

    return history


# ======================================================
# PRESERVE UPCOMING PROGRAMMING
# ======================================================

def preserve_upcoming_events(
    previous_schedule,
    now,
    valid_video_ids,
    preserve_hours=6,
    fixed_events=None,
    catalog_by_id=None
):

    if not previous_schedule:
        return []

    if previous_schedule.get("version") not in {
        "3.0",
        "3.1"
    }:
        return []

    preserve_until = now + timedelta(
        hours=preserve_hours
    )

    fixed_events = fixed_events or []

    candidates = sorted(

        previous_schedule.get("programs", []),

        key=lambda event: parse_datetime(
            event["startTime"]
        )

    )

    preserved = []

    expected_start = None

    for event in candidates:

        start = parse_datetime(
            event["startTime"]
        )

        end = parse_datetime(
            event["endTime"]
        )

        if end <= now:
            continue

        if start >= preserve_until:
            break

        if end <= start:
            break

        if event.get("eventType") not in {
            "video",
            "filler"
        }:
            break

        if event.get("eventType") == "video":

            video_id = event.get("videoId")

            if video_id not in valid_video_ids:
                break

            # Do not preserve stale video durations.

            if catalog_by_id is not None:

                current_video = catalog_by_id.get(
                    video_id
                )

                if not current_video:
                    break

                if int(current_video["duration"]) != (
                    event["duration"]
                ):
                    break

        # Check for new or changed protected programming.

        conflict = False

        for fixed in fixed_events:

            fixed_start = parse_datetime(
                fixed["startTime"]
            )

            fixed_end = parse_datetime(
                fixed["endTime"]
            )

            overlapping = (
                start < fixed_end
                and fixed_start < end
            )

            if not overlapping:
                continue

            same_event = (
                event.get("videoId")
                == fixed.get("videoId")

                and event.get("source")
                == fixed.get("source")

                and start == fixed_start

                and end == fixed_end
            )

            if not same_event:

                conflict = True

                break

        if conflict:
            break

        # Only preserve a continuous sequence.

        if expected_start is None:

            if start > now:
                break

        elif start != expected_start:

            break

        preserved.append(event)

        expected_start = end

    return preserved


# ======================================================
# SERIALIZE PROGRAMMING HISTORY
# ======================================================

def serialize_history(
    history,
    now,
    retention_days=7
):

    cutoff = now - timedelta(
        days=retention_days
    )

    return {

        video_id: timestamp.isoformat()

        for video_id, timestamp in history.items()

        if cutoff <= timestamp <= now

    }


# ======================================================
# RECORD PRESERVED PROGRAMMING
# ======================================================

def add_preserved_events_to_history(
    history,
    events
):

    for event in events:

        if event.get("eventType") != "video":
            continue

        if event.get("source") == "flagship":
            continue

        video_id = event.get("videoId")

        if not video_id:
            continue

        timestamp = parse_datetime(
            event["startTime"]
        )

        if (
            video_id not in history
            or timestamp > history[video_id]
        ):

            history[video_id] = timestamp

    return history
