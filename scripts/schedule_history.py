
# ======================================================
# UNO TELEVISION
# VERSION 3.1.5 — PROGRAMMING HISTORY MANAGEMENT
#
# Persistent playback history
# Continuous schedule preservation
# External programming protection
# ======================================================

import json

from datetime import datetime, timedelta, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]

SCHEDULE_FILE = ROOT / "schedule.json"

UTC = timezone.utc

SUPPORTED_VERSIONS = {
    "3.0",
    "3.1",
    "3.1.5"
}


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

        schedule = json.loads(
            SCHEDULE_FILE.read_text(
                encoding="utf-8"
            )
        )

        if not isinstance(schedule, dict):

            print(
                "Previous schedule has an invalid structure."
            )

            return None

        if not isinstance(
            schedule.get("programs"),
            list
        ):

            print(
                "Previous schedule has no valid programming list."
            )

            return None

        return schedule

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

    previous_history = previous_schedule.get(
        "playbackHistory", {}
    )

    if isinstance(previous_history, dict):

        for video_id, value in previous_history.items():

            try:

                record(
                    video_id,
                    parse_datetime(value)
                )

            except (
                ValueError,
                TypeError,
                AttributeError
            ):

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

        except (
            KeyError,
            ValueError,
            TypeError,
            AttributeError
        ):

            continue

    return history


# ======================================================
# EXTERNAL VIDEO IDENTIFICATION
# ======================================================

def is_external_video(video):

    if not video:
        return False

    return (
        video.get("source") == "external"
        or video.get("videoSource") == "external"
        or video.get("manualSchedulingOnly") is True
    )


# ======================================================
# EXTERNAL VIDEO ELIGIBILITY
# ======================================================

def external_video_eligible(video):

    if not video:
        return False

    try:

        duration = int(
            video.get("duration", 0)
        )

    except (ValueError, TypeError):

        return False

    return (

        duration > 0

        and video.get("rightsConfirmed") is True

        and video.get("embeddable") is True

        and video.get("manualSchedulingOnly") is True

        and video.get("allowAutomaticRotation") is False

        and video.get("privacyStatus") in {
            "public",
            "unlisted"
        }

        and video.get("liveBroadcastContent", "none")
            == "none"

    )


# ======================================================
# EVENT COMPARISON
# ======================================================

def same_scheduled_event(first, second):

    try:

        return (

            first.get("videoId")
            == second.get("videoId")

            and first.get("source")
            == second.get("source")

            and first.get("manualId")
            == second.get("manualId")

            and parse_datetime(first["startTime"])
            == parse_datetime(second["startTime"])

            and parse_datetime(first["endTime"])
            == parse_datetime(second["endTime"])

        )

    except (
        KeyError,
        ValueError,
        TypeError,
        AttributeError
    ):

        return False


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

    if previous_schedule.get("version") not in (
        SUPPORTED_VERSIONS
    ):

        print(
            "Previous schedule version is not supported."
        )

        return []

    preserve_until = now + timedelta(
        hours=preserve_hours
    )

    fixed_events = fixed_events or []

    try:

        candidates = sorted(

            previous_schedule.get("programs", []),

            key=lambda event: parse_datetime(
                event["startTime"]
            )

        )

    except (
        KeyError,
        ValueError,
        TypeError,
        AttributeError
    ):

        print(
            "Previous schedule contains invalid timestamps."
        )

        return []

    preserved = []

    expected_start = None

    for event in candidates:

        try:

            start = parse_datetime(
                event["startTime"]
            )

            end = parse_datetime(
                event["endTime"]
            )

        except (
            KeyError,
            ValueError,
            TypeError,
            AttributeError
        ):

            break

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

        actual_duration = (
            end - start
        ).total_seconds()

        if actual_duration != event.get("duration"):

            print(
                "Preservation stopped: event duration mismatch."
            )

            break

        currently_airing = (
            start <= now < end
        )


        # ==============================================
        # VIDEO EVENT VALIDATION
        # ==============================================

        if event.get("eventType") == "video":

            video_id = event.get("videoId")

            if video_id not in valid_video_ids:

                print(
                    f"Preservation stopped: unavailable video "
                    f"{video_id}"
                )

                break

            current_video = None

            if catalog_by_id is not None:

                current_video = catalog_by_id.get(
                    video_id
                )

                if not current_video:
                    break

                try:

                    current_duration = int(
                        current_video["duration"]
                    )

                except (
                    KeyError,
                    ValueError,
                    TypeError
                ):

                    break

                # Do not preserve stale video durations.

                if current_duration != event["duration"]:

                    print(
                        f"Preservation stopped: changed runtime "
                        f"for {video_id}"
                    )

                    break


            # ==========================================
            # EXTERNAL PROGRAMMING PROTECTION
            # ==========================================

            external = (

                event.get("videoSource") == "external"

                or event.get("source") == "external"

                or is_external_video(current_video)

            )

            if external:

                # External videos must never be preserved
                # as automatic, supplemental or flagship
                # programming.

                if event.get("source") != "manual":

                    print(
                        "Preservation stopped: external video "
                        "was not scheduled manually."
                    )

                    break

                if not event.get("manualId"):

                    print(
                        "Preservation stopped: external video "
                        "has no manual programming ID."
                    )

                    break

                if not external_video_eligible(
                    current_video
                ):

                    print(
                        "Preservation stopped: external video "
                        "no longer satisfies eligibility rules."
                    )

                    break

                # Future external broadcasts must still
                # exist in the current fixed schedule.
                #
                # A currently airing eligible manual video
                # may finish unless another fixed event
                # conflicts with it.

                if not currently_airing:

                    matching_fixed_event = any(

                        same_scheduled_event(
                            event,
                            fixed
                        )

                        for fixed in fixed_events

                    )

                    if not matching_fixed_event:

                        print(
                            "Preservation stopped: external "
                            "manual programming has changed."
                        )

                        break


        # ==============================================
        # FILLER EVENT VALIDATION
        # ==============================================

        elif event.get("eventType") == "filler":

            if event.get("videoId") is not None:

                print(
                    "Preservation stopped: invalid filler event."
                )

                break


        # ==============================================
        # CHECK NEW OR CHANGED FIXED PROGRAMMING
        # ==============================================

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

            if not same_scheduled_event(
                event,
                fixed
            ):

                conflict = True

                break

        if conflict:

            print(
                "Preservation stopped: changed fixed programming."
            )

            break


        # ==============================================
        # PRESERVE CONTINUOUS PROGRAMMING ONLY
        # ==============================================

        if expected_start is None:

            if start > now:

                print(
                    "Preservation stopped: no current event."
                )

                break

        elif start != expected_start:

            print(
                "Preservation stopped: timeline discontinuity."
            )

            break

        preserved.append(event)

        expected_start = end

    print(
        f"Preserved continuous events: {len(preserved)}"
    )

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


# ======================================================
# END OF UNO TELEVISION PROGRAMMING HISTORY
# VERSION 3.1.5
# ======================================================
