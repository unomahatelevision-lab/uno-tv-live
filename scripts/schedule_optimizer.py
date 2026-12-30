import math
import random

from datetime import timedelta


# ======================================================
# DURATION OPTIMIZATION
# ======================================================

def calculate_duration_fit(
    duration,
    available_seconds,
    slot_seconds,
    preferred_filler=90
):

    if duration <= 0 or duration > available_seconds:
        return 0.0

    occupied_blocks = math.ceil(
        duration / slot_seconds
    )

    reserved_seconds = min(
        occupied_blocks * slot_seconds,
        available_seconds
    )

    filler = reserved_seconds - duration

    efficiency = duration / reserved_seconds

    filler_difference = abs(
        filler - preferred_filler
    )

    filler_score = 1 / (
        1 + filler_difference / 180
    )

    return (
        efficiency * 0.65 +
        filler_score * 0.35
    )


# ======================================================
# PREFERRED PROGRAMMING POOL
# ======================================================

def build_optimized_pool(
    videos,
    available_seconds,
    slot_seconds,
    clock_config
):

    optimization = clock_config["selection"][
        "durationOptimization"
    ]

    fitting = [
        video
        for video in videos
        if 0 < int(video["duration"]) <= available_seconds
    ]

    if not fitting:
        return []

    if not optimization.get("enabled", True):
        return fitting

    maximum_filler = optimization.get(
        "maximumPreferredFillerSeconds",
        180
    )

    efficient = []

    for video in fitting:

        duration = int(video["duration"])

        reserved = min(
            math.ceil(duration / slot_seconds)
            * slot_seconds,
            available_seconds
        )

        filler = reserved - duration

        if filler <= maximum_filler:
            efficient.append(video)

    return efficient or fitting


# ======================================================
# OPTIMIZED PROGRAM WEIGHT
# ======================================================

def calculate_optimized_weight(
    video,
    age_days,
    maximum_views,
    available_seconds,
    slot_seconds,
    daypart_id,
    clock_config
):

    settings = clock_config["selection"]["weights"]

    weights = (
        settings["daytime"]
        if daypart_id == "daytime"
        else settings["historical"]
    )

    popularity = (
        math.log1p(max(0, video.get("views", 0)))
        / math.log1p(max(1, maximum_views))
    )

    recency = 1 / (
        1 + max(0, age_days) / 30
    )

    duration_fit = calculate_duration_fit(
        int(video["duration"]),
        available_seconds,
        slot_seconds,
        clock_config["continuity"].get(
            "preferredDurationSeconds",
            90
        )
    )

    score = (
        recency * weights["recency"]
        + popularity * weights["popularity"]
        + duration_fit * weights["durationFit"]
    )

    return max(0.001, score)


# ======================================================
# SUPPLEMENTAL PROGRAM SELECTION
# ======================================================

def select_supplemental_video(
    videos,
    available_seconds,
    timestamp,
    history,
    clock_config,
    eligible_ids=None
):

    optimization = clock_config["selection"][
        "durationOptimization"
    ]

    if not optimization.get(
        "allowSupplementalPrograms", True
    ):
        return None

    threshold = clock_config["continuity"].get(
        "supplementalProgrammingThresholdSeconds",
        300
    )

    if available_seconds < threshold:
        return None

    minimum_duration = optimization.get(
        "minimumSupplementalDurationSeconds",
        60
    )

    preferred_filler = clock_config[
        "continuity"
    ].get(
        "preferredDurationSeconds",
        90
    )

    repeat_days = clock_config["selection"].get(
        "repeatPreventionDays",
        7
    )

    cutoff = timestamp - timedelta(
        days=repeat_days
    )

    candidates = [
        video
        for video in videos

        if minimum_duration
        <= int(video["duration"])
        <= available_seconds

        and (
            eligible_ids is None
            or video["id"] in eligible_ids
        )

        and (
            video["id"] not in history
            or history[video["id"]] <= cutoff
        )
    ]

    if not candidates:
        return None

    def score(video):

        duration = int(video["duration"])

        remaining = available_seconds - duration

        return (
            abs(remaining - preferred_filler),
            -duration
        )

    candidates.sort(key=score)

    # Randomize among the best-fitting candidates
    # to maintain some programming variety.

    best_candidates = candidates[:3]

    return random.choice(best_candidates)
