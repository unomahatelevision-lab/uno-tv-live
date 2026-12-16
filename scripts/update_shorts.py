import json
from pathlib import Path
from yt_dlp import YoutubeDL

ROOT = Path(__file__).resolve().parents[1]
OUTPUT_FILE = ROOT / "excluded_videos.json"

SHORTS_URL = "https://www.youtube.com/@UNO_Television/shorts"


def main():
    if OUTPUT_FILE.exists():
        config = json.loads(
            OUTPUT_FILE.read_text(encoding="utf-8")
        )
    else:
        config = {
            "shorts": [],
            "manual_exclusions": []
        }

    options = {
        "extract_flat": True,
        "skip_download": True,
        "ignoreerrors": False,
        "quiet": True
    }

    print("Identifying UNO Television Shorts...")

    with YoutubeDL(options) as ydl:
        result = ydl.extract_info(
            SHORTS_URL,
            download=False
        )

    if not result or "entries" not in result:
        raise RuntimeError("Unable to retrieve Shorts list.")

    shorts = sorted({
        entry["id"]
        for entry in result["entries"]
        if entry and entry.get("id")
    })

    if not shorts and config.get("shorts"):
        raise RuntimeError(
            "Empty Shorts result. Previous list preserved."
        )

    config["shorts"] = shorts
    config.setdefault("manual_exclusions", [])

    temporary_file = OUTPUT_FILE.with_suffix(".tmp")

    temporary_file.write_text(
        json.dumps(config, indent=2),
        encoding="utf-8"
    )

    temporary_file.replace(OUTPUT_FILE)

    print(f"Identified {len(shorts)} YouTube Shorts.")


if __name__ == "__main__":
    main()
