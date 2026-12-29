import json
import re

from datetime import datetime, timezone
from pathlib import Path


# ======================================================
# CONFIGURATION
# ======================================================

ROOT = Path(__file__).resolve().parents[1]

OVERRIDE_FILE = ROOT / "production_dates.json"

MINIMUM_YEAR = 1900

MONTHS = (
    r"January|February|March|April|May|June|"
    r"July|August|September|October|November|December|"
    r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec"
)


# ======================================================
# MANUAL DATE OVERRIDES
# ======================================================

def load_overrides():
    if not OVERRIDE_FILE.exists():
        return {}

    data = json.loads(
        OVERRIDE_FILE.read_text(encoding="utf-8")
    )

    return data.get("overrides", {})


OVERRIDES = load_overrides()


# ======================================================
# DATE UTILITIES
# ======================================================

def parse_date(value):
    result = datetime.fromisoformat(
        value.replace("Z", "+00:00")
    )

    if result.tzinfo is None:
        result = result.replace(tzinfo=timezone.utc)

    return result.astimezone(timezone.utc)


def valid_date(candidate, published):
    return (
        MINIMUM_YEAR <= candidate.year
        and candidate.date() <= published.date()
    )


def clean_date_text(value):
    value = re.sub(
        r"(\d+)(st|nd|rd|th)\b",
        r"\1",
        value,
        flags=re.IGNORECASE
    )

    value = re.sub(
        r"\bSept\b",
        "Sep",
        value,
        flags=re.IGNORECASE
    )

    value = re.sub(
        r"\s+",
        " ",
        value
    )

    return value.strip()


# ======================================================
# FULL DATE RECOGNITION
# ======================================================

def extract_full_date(title, published):

    pattern = (
        rf"\b(?:{MONTHS})\.?\s+"
        r"\d{1,2}(?:st|nd|rd|th)?"
        r",?\s+\d{4}\b"
    )

    matches = re.findall(
        pattern,
        title,
        flags=re.IGNORECASE
    )

    formats = [
        "%B %d, %Y",
        "%B %d %Y",
        "%b %d, %Y",
        "%b %d %Y"
    ]

    for match in reversed(matches):

        cleaned = clean_date_text(match)
        cleaned = cleaned.replace(".", "")

        for date_format in formats:
            try:
                candidate = datetime.strptime(
                    cleaned,
                    date_format
                ).replace(tzinfo=timezone.utc)

                if valid_date(candidate, published):
                    return candidate

            except ValueError:
                continue

    return None


# ======================================================
# YEAR RECOGNITION
# ======================================================

def extract_year(title, published):

    patterns = [
        r"\[\s*((?:19|20)\d{2})\s*\]",
        r"\(\s*((?:19|20)\d{2})\s*\)",
        r"[-–—]\s*((?:19|20)\d{2})\s*$"
    ]

    for pattern in patterns:

        matches = re.findall(
            pattern,
            title
        )

        for match in reversed(matches):

            year = int(match)

            if year == published.year:
                candidate = published
            else:
                candidate = datetime(
                    year,
                    7,
                    1,
                    tzinfo=timezone.utc
                )

            if valid_date(candidate, published):
                return candidate

    return None


# ======================================================
# EFFECTIVE PRODUCTION DATE
# ======================================================

def get_production_date(video):

    published = parse_date(
        video["publishedAt"]
    )

    video_id = video["id"]
    title = video.get("title", "")

    # Priority 1: Manual override

    if video_id in OVERRIDES:

        candidate = parse_date(
            OVERRIDES[video_id]
        )

        if not valid_date(candidate, published):
            raise ValueError(
                f"Invalid production date override: {video_id}"
            )

        return candidate, "manual_override"

    # Priority 2: Full date in title

    candidate = extract_full_date(
        title,
        published
    )

    if candidate:
        return candidate, "title_full_date"

    # Priority 3: Production year in title

    candidate = extract_year(
        title,
        published
    )

    if candidate:
        return candidate, "title_year"

    # Priority 4: YouTube publication date

    return published, "youtube_publication"


# ======================================================
# CATALOG ENRICHMENT
# ======================================================

def enrich_video(video):

    production_date, source = get_production_date(
        video
    )

    return {
        **video,
        "productionDate": production_date.isoformat(),
        "productionDateSource": source,
        "productionDatePrecision": (
            "year" if source == "title_year"
            else "day"
        )
    }


def enrich_catalog(videos):

    return [
        enrich_video(video)
        for video in videos
    ]


# ======================================================
# STANDALONE TEST
# ======================================================

if __name__ == "__main__":

    from collections import Counter

    catalog_file = ROOT / "videos.json"

    catalog = json.loads(
        catalog_file.read_text(encoding="utf-8")
    )

    videos = enrich_catalog(
        catalog["videos"]
    )

    sources = Counter(
        video["productionDateSource"]
        for video in videos
    )

    print("UNO TV PRODUCTION DATE ANALYSIS")
    print("===============================")

    print(f"Total videos: {len(videos)}")

    print("\nDATE SOURCES")

    for source, count in sources.items():
        print(f"{source}: {count}")

    print("\nOLDEST 20 PRODUCTIONS")

    oldest = sorted(
        videos,
        key=lambda video: video["productionDate"]
    )[:20]

    for video in oldest:

        date = video["productionDate"][:10]

        if video["productionDatePrecision"] == "year":
            date = date[:4]

        print(
            f'{date} | '
            f'{video["title"]} | '
            f'{video["productionDateSource"]}'
        )
