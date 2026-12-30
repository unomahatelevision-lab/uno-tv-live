import json
import os
import re

from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen


# ======================================================
# CONFIGURATION
# ======================================================

ROOT = Path(__file__).resolve().parents[1]

SERIES_FILE = ROOT / "series.json"
CATALOG_FILE = ROOT / "videos.json"
OUTPUT_FILE = ROOT / "latest_episodes.json"

API_BASE = "https://www.googleapis.com/youtube/v3"

API_KEY = os.environ.get("YOUTUBE_API_KEY")

CHANNEL_HANDLE = "@UNO_Television"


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
        json.dumps(
            data,
            indent=2,
            ensure_ascii=False
        ),
        encoding="utf-8"
    )

    temporary.replace(path)


# ======================================================
# YOUTUBE API
# ======================================================

def youtube_request(endpoint, **params):

    params["key"] = API_KEY

    url = (
        f"{API_BASE}/{endpoint}?"
        + urlencode(params)
    )

    try:

        with urlopen(url, timeout=30) as response:

            return json.loads(
                response.read().decode("utf-8")
            )

    except Exception as error:

        # Avoid printing URLs containing the API key.

        raise RuntimeError(
            f"YouTube API request failed: "
            f"{endpoint} ({type(error).__name__})"
        ) from None


# ======================================================
# IDENTIFY UNO TELEVISION CHANNEL
# ======================================================

def get_channel_id():

    response = youtube_request(
        "channels",
        part="id",
        forHandle=CHANNEL_HANDLE
    )

    items = response.get("items", [])

    if not items:

        raise RuntimeError(
            "UNO Television channel not found."
        )

    return items[0]["id"]


# ======================================================
# RETRIEVE ALL PLAYLIST VIDEO IDS
# ======================================================

def get_playlist_video_ids(playlist_id):

    video_ids = []

    page_token = None

    while True:

        params = {
            "part": "contentDetails",
            "playlistId": playlist_id,
            "maxResults": 50
        }

        if page_token:

            params["pageToken"] = page_token

        response = youtube_request(
            "playlistItems",
            **params
        )

        for item in response.get("items", []):

            video_id = item.get(
                "contentDetails", {}
            ).get("videoId")

            if video_id:

                video_ids.append(video_id)

        page_token = response.get(
            "nextPageToken"
        )

        if not page_token:

            break

    return list(dict.fromkeys(video_ids))


# ======================================================
# CONVERT YOUTUBE DURATION TO SECONDS
# ======================================================

def duration_to_seconds(value):

    pattern = (
        r"P(?:(\d+)D)?"
        r"(?:T(?:(\d+)H)?"
        r"(?:(\d+)M)?"
        r"(?:(\d+)S)?)?"
    )

    match = re.fullmatch(pattern, value)

    if not match:

        return 0

    days, hours, minutes, seconds = [
        int(part or 0)
        for part in match.groups()
    ]

    return (
        days * 86400 +
        hours * 3600 +
        minutes * 60 +
        seconds
    )


# ======================================================
# RETRIEVE VIDEO METADATA
# ======================================================

def get_video_details(video_ids):

    videos = []

    for start in range(0, len(video_ids), 50):

        batch = video_ids[start:start + 50]

        response = youtube_request(
            "videos",
            part=(
                "snippet,"
                "contentDetails,"
                "statistics,"
                "status"
            ),
            id=",".join(batch),
            maxResults=50
        )

        videos.extend(
            response.get("items", [])
        )

    return videos


# ======================================================
# VIDEO ELIGIBILITY
# ======================================================

def is_eligible(
    video,
    channel_id,
    eligible_catalog_ids
):

    snippet = video.get("snippet", {})
    status = video.get("status", {})

    if video["id"] not in eligible_catalog_ids:

        return False

    if snippet.get("channelId") != channel_id:

        return False

    if status.get("privacyStatus") != "public":

        return False

    if not status.get("embeddable", False):

        return False

    if snippet.get(
        "liveBroadcastContent", "none"
    ) != "none":

        return False

    duration = duration_to_seconds(
        video.get(
            "contentDetails", {}
        ).get("duration", "")
    )

    return duration > 0


# ======================================================
# NORMALIZE EPISODE METADATA
# ======================================================

def normalize_episode(video, series):

    snippet = video["snippet"]

    statistics = video.get(
        "statistics", {}
    )

    duration = duration_to_seconds(
        video["contentDetails"]["duration"]
    )

    return {
        "seriesId": series["id"],
        "seriesName": series["name"],
        "playlistId": series["playlistId"],

        "id": video["id"],
        "title": snippet["title"],

        "description": snippet.get(
            "description", ""
        ),

        "publishedAt": snippet["publishedAt"],

        "duration": duration,

        "views": int(
            statistics.get("viewCount", 0)
        ),

        "thumbnail": (
            "https://i.ytimg.com/vi/"
            f"{video['id']}/hqdefault.jpg"
        ),

        "youtubeUrl": (
            "https://www.youtube.com/watch?v="
            f"{video['id']}"
        )
    }


# ======================================================
# SELECT MOST RECENT PUBLISHED EPISODE
# ======================================================

def find_latest_episode(
    series,
    channel_id,
    eligible_catalog_ids
):

    print("")
    print(f"Checking {series['name']}...")

    video_ids = get_playlist_video_ids(
        series["playlistId"]
    )

    print(
        f"Playlist videos: {len(video_ids)}"
    )

    # Restrict discovery to videos already approved
    # by the existing UNO TV catalog.

    approved_ids = [
        video_id
        for video_id in video_ids
        if video_id in eligible_catalog_ids
    ]

    videos = get_video_details(approved_ids)

    eligible = [
        video
        for video in videos
        if is_eligible(
            video,
            channel_id,
            eligible_catalog_ids
        )
    ]

    print(
        f"Eligible episodes: {len(eligible)}"
    )

    if not eligible:

        return None

    latest = max(
        eligible,
        key=lambda video: datetime.fromisoformat(
            video["snippet"]["publishedAt"]
            .replace("Z", "+00:00")
        )
    )

    return normalize_episode(
        latest,
        series
    )


# ======================================================
# MAIN SERIES UPDATE
# ======================================================

def update_series():

    if not API_KEY:

        raise RuntimeError(
            "YOUTUBE_API_KEY is not configured."
        )

    series_config = load_json(SERIES_FILE)

    catalog = load_json(CATALOG_FILE)

    eligible_catalog_ids = {
        video["id"]
        for video in catalog["videos"]
    }

    channel_id = get_channel_id()

    print("UNO TV FLAGSHIP EPISODE DISCOVERY")
    print("================================")

    print(
        f"Eligible catalog: "
        f"{len(eligible_catalog_ids)} videos"
    )

    episodes = {}

    missing_series = []

    for series in series_config["series"]:

        if not series.get("enabled", True):

            continue

        episode = find_latest_episode(
            series,
            channel_id,
            eligible_catalog_ids
        )

        if episode is None:

            missing_series.append(
                series["name"]
            )

            print(
                "WARNING: No eligible episode found."
            )

            continue

        episodes[series["id"]] = episode

        minutes, seconds = divmod(
            episode["duration"],
            60
        )

        print(f"Selected: {episode['title']}")

        print(
            f"Published: {episode['publishedAt']}"
        )

        print(
            f"Runtime: {minutes}:{seconds:02d}"
        )

        print(f"Video ID: {episode['id']}")

    if missing_series:

        raise RuntimeError(
            "No eligible episodes found for: "
            + ", ".join(missing_series)
            + ". Existing episode file left unchanged."
        )

    output = {
        "version": "3.0",

        "updatedAt": datetime.now(
            timezone.utc
        ).isoformat(),

        "channelId": channel_id,

        "episodes": episodes
    }

    save_json(
        OUTPUT_FILE,
        output
    )

    print("")
    print("================================")

    print(
        f"Flagship episodes identified: "
        f"{len(episodes)}"
    )

    print("latest_episodes.json created successfully.")


if __name__ == "__main__":

    update_series()
