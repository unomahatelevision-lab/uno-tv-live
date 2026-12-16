import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

API_KEY = os.environ["YOUTUBE_API_KEY"]
CHANNEL_HANDLE = "@UNO_Television"

BASE_URL = "https://www.googleapis.com/youtube/v3"
ROOT = Path(__file__).resolve().parents[1]

OUTPUT_FILE = ROOT / "videos.json"
EXCLUSION_FILE = ROOT / "excluded_videos.json"


def api_request(endpoint, **params):
    params["key"] = API_KEY
    url = f"{BASE_URL}/{endpoint}?{urlencode(params)}"

    with urlopen(url, timeout=30) as response:
        return json.load(response)


def load_exclusions():
    if not EXCLUSION_FILE.exists():
        raise RuntimeError("Video exclusion file is missing.")

    config = json.loads(
        EXCLUSION_FILE.read_text(encoding="utf-8")
    )

    shorts = set(config.get("shorts", []))
    manual = set(config.get("manual_exclusions", []))

    print(f"Known YouTube Shorts: {len(shorts)}")
    print(f"Manual exclusions: {len(manual)}")

    return shorts | manual


def duration_seconds(duration):
    match = re.fullmatch(
        r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?",
        duration
    )

    if not match:
        return 0

    days, hours, minutes, seconds = [
        int(value or 0) for value in match.groups()
    ]

    return (
        days * 86400
        + hours * 3600
        + minutes * 60
        + seconds
    )


def get_channel():
    data = api_request(
        "channels",
        part="snippet,contentDetails",
        forHandle=CHANNEL_HANDLE
    )

    if not data.get("items"):
        raise RuntimeError("YouTube channel not found.")

    return data["items"][0]


def get_upload_ids(playlist_id):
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

        data = api_request("playlistItems", **params)

        for item in data.get("items", []):
            video_ids.append(
                item["contentDetails"]["videoId"]
            )

        page_token = data.get("nextPageToken")

        if not page_token:
            break

    return list(dict.fromkeys(video_ids))


def get_video_details(video_ids, exclusions):
    videos = []

    for start in range(0, len(video_ids), 50):
        batch = video_ids[start:start + 50]

        data = api_request(
            "videos",
            part="snippet,statistics,contentDetails,status",
            id=",".join(batch)
        )

        for item in data.get("items", []):
            if item["id"] in exclusions:
                continue

            snippet = item["snippet"]
            status = item["status"]
            stats = item.get("statistics", {})
            details = item["contentDetails"]

            if status.get("privacyStatus") != "public":
                continue

            if not status.get("embeddable", False):
                continue

            if snippet.get("liveBroadcastContent") in (
                "live", "upcoming"
            ):
                continue

            duration = duration_seconds(
                details["duration"]
            )

            if duration <= 0:
                continue

            videos.append({
                "id": item["id"],
                "title": snippet["title"],
                "publishedAt": snippet["publishedAt"],
                "duration": duration,
                "views": int(stats.get("viewCount", 0)),
                "likes": int(stats.get("likeCount", 0))
            })

    return videos


def main():
    print("Retrieving UNO Television channel...")

    exclusions = load_exclusions()

    channel = get_channel()

    playlist_id = channel["contentDetails"][
        "relatedPlaylists"
    ]["uploads"]

    print("Retrieving uploaded videos...")

    video_ids = get_upload_ids(playlist_id)

    print(f"Found {len(video_ids)} uploaded videos.")

    excluded_uploads = set(video_ids) & exclusions

    print(
        f"Uploads matched to exclusion list: "
        f"{len(excluded_uploads)}"
    )

    videos = get_video_details(
        video_ids,
        exclusions
    )

    videos.sort(
        key=lambda video: video["views"],
        reverse=True
    )

    if not videos:
        raise RuntimeError(
            "No eligible videos found. Catalog not replaced."
        )

    catalog = {
        "channel": channel["snippet"]["title"],
        "channelId": channel["id"],
        "lastUpdated": datetime.now(
            timezone.utc
        ).isoformat(),
        "totalVideos": len(videos),
        "videos": videos
    }

    temporary_file = OUTPUT_FILE.with_suffix(".tmp")

    temporary_file.write_text(
        json.dumps(catalog, indent=2, ensure_ascii=False),
        encoding="utf-8"
    )

    temporary_file.replace(OUTPUT_FILE)

    print(f"Catalog created with {len(videos)} videos.")


if __name__ == "__main__":
    main()
