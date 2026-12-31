
# ======================================================
# UNO TELEVISION
# VERSION 3.1.5 — EXTERNAL SCHEDULE INTEGRATION TESTS
#
# Full scheduling engine validation
# Real broadcast configuration
# Synthetic external programming
# Temporary isolated workspace
# No production modifications
# ======================================================

import copy
import hashlib
import json
import random
import shutil
import tempfile
import unittest

from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

import generate_schedule as engine
import schedule_history as history


# ======================================================
# CONFIGURATION
# ======================================================

ROOT = Path(__file__).resolve().parents[1]

UTC = timezone.utc

TIMEZONE = ZoneInfo("America/Chicago")

EXTERNAL_ID = "TESTEXT0001"

REQUIRED_FILES = [
    "config.json",
    "broadcast_clock.json",
    "series.json",
    "latest_episodes.json",
    "manual_schedule.json",
    "external_videos.json",
    "videos.json"
]

OPTIONAL_FILES = [
    "schedule.json",
    "production_dates.json",
    "excluded_videos.json"
]


# ======================================================
# GENERAL UTILITIES
# ======================================================

def load_json(path):

    return json.loads(
        path.read_text(encoding="utf-8")
    )


def save_json(path, data):

    path.write_text(
        json.dumps(
            data,
            indent=2,
            ensure_ascii=False
        ),
        encoding="utf-8"
    )


def parse_datetime(value):

    return datetime.fromisoformat(
        value.replace("Z", "+00:00")
    ).astimezone(UTC)


def file_hash(path):

    return hashlib.sha256(
        path.read_bytes()
    ).hexdigest()


def format_duration(seconds):

    hours, remainder = divmod(
        int(seconds),
        3600
    )

    minutes, seconds = divmod(
        remainder,
        60
    )

    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


# ======================================================
# SYNTHETIC EXTERNAL VIDEO
# ======================================================

def make_external_video(now):

    return {

        "id": EXTERNAL_ID,

        "title": "UNO TV External Integration Test",

        "source": "external",

        "videoSource": "external",

        "channelName": "Synthetic Test Channel",

        "channelId": "TEST_CHANNEL",

        "duration": 600,

        "views": 100,

        "publishedAt": (
            now - timedelta(days=365)
        ).isoformat(),

        "verifiedAt": now.isoformat(),

        "privacyStatus": "public",

        "embeddable": True,

        "ageRestricted": False,

        "liveBroadcastContent": "none",

        "isShort": False,

        "manualSchedulingOnly": True,

        "allowAutomaticRotation": False,

        "rightsConfirmed": True

    }


# ======================================================
# MANUAL PROGRAM ENTRY
# ======================================================

def make_manual_entry(
    timestamp,
    repeat="once",
    entry_id="manual-integration-test",
    end_date=None
):

    local = timestamp.astimezone(TIMEZONE)

    return {

        "id": entry_id,

        "enabled": True,

        "youtubeUrl": (
            "https://www.youtube.com/watch?v="
            f"{EXTERNAL_ID}"
        ),

        "videoSource": "external",

        "rightsConfirmed": True,

        "startDate": local.strftime("%Y-%m-%d"),

        "startTime": local.strftime("%H:%M"),

        "repeat": repeat,

        "endDate": end_date,

        "locked": True,

        "notes": "Synthetic integration test only"

    }


# ======================================================
# INTEGRATION TEST SUITE
# ======================================================

class ExternalScheduleIntegrationTests(
    unittest.TestCase
):

    def setUp(self):

        self.original_hashes = {}

        self.workspace = tempfile.TemporaryDirectory()

        self.addCleanup(self.workspace.cleanup)

        self.root = Path(self.workspace.name)

        self.now = datetime.now(UTC).replace(
            microsecond=0
        )

        self.random_state = random.getstate()

        self.addCleanup(
            random.setstate,
            self.random_state
        )

        random.seed(315)


        # ==============================================
        # COPY REAL PROJECT CONFIGURATION
        # ==============================================

        for filename in REQUIRED_FILES:

            source = ROOT / filename

            self.assertTrue(
                source.is_file(),
                f"Missing required file: {filename}"
            )

            self.original_hashes[filename] = (
                file_hash(source)
            )

            shutil.copy2(
                source,
                self.root / filename
            )

        for filename in OPTIONAL_FILES:

            source = ROOT / filename

            if source.is_file():

                self.original_hashes[filename] = (
                    file_hash(source)
                )

                shutil.copy2(
                    source,
                    self.root / filename
                )


        # ==============================================
        # REDIRECT ENGINE FILE PATHS
        # ==============================================

        paths = {

            "ROOT": self.root,

            "CONFIG_FILE":
                self.root / "config.json",

            "CLOCK_FILE":
                self.root / "broadcast_clock.json",

            "SERIES_FILE":
                self.root / "series.json",

            "EPISODES_FILE":
                self.root / "latest_episodes.json",

            "MANUAL_FILE":
                self.root / "manual_schedule.json",

            "CATALOG_FILE":
                self.root / "videos.json",

            "EXTERNAL_FILE":
                self.root / "external_videos.json",

            "SCHEDULE_FILE":
                self.root / "schedule.json"

        }

        for attribute, value in paths.items():

            patcher = patch.object(
                engine,
                attribute,
                value
            )

            patcher.start()

            self.addCleanup(patcher.stop)

        history_patcher = patch.object(

            history,

            "SCHEDULE_FILE",

            self.root / "schedule.json"

        )

        history_patcher.start()

        self.addCleanup(
            history_patcher.stop
        )


        # ==============================================
        # LOAD TEMPORARY CONFIGURATION
        # ==============================================

        self.config = load_json(
            self.root / "config.json"
        )

        self.clock = load_json(
            self.root / "broadcast_clock.json"
        )

        self.manual = load_json(
            self.root / "manual_schedule.json"
        )

        self.external = load_json(
            self.root / "external_videos.json"
        )

        self.internal = load_json(
            self.root / "videos.json"
        )

        self.series = load_json(
            self.root / "series.json"
        )

        self.episodes = load_json(
            self.root / "latest_episodes.json"
        )["episodes"]

        self.assertNotIn(

            EXTERNAL_ID,

            {
                video["id"]
                for video in self.internal["videos"]
            }

        )


        # ==============================================
        # PREPARE SYNTHETIC EXTERNAL CATALOG
        # ==============================================

        self.external["settings"].update({

            "enabled": True,

            "manualSchedulingOnly": True,

            "allowAutomaticRotation": False

        })

        self.external["videos"] = [

            make_external_video(self.now)

        ]

        self.manual["settings"].update({

            "enabled": True,

            "allowExternalChannels": True,

            "allowFlagshipOverrides": False

        })

        self.manual["entries"] = []

        self.write_configuration()


    # ==================================================
    # VERIFY ORIGINAL FILES REMAIN UNCHANGED
    # ==================================================

    def tearDown(self):

        for filename, original_hash in (
            self.original_hashes.items()
        ):

            self.assertEqual(

                file_hash(ROOT / filename),

                original_hash,

                f"Original file was modified: {filename}"

            )


    # ==================================================
    # WRITE TEMPORARY CONFIGURATION
    # ==================================================

    def write_configuration(self):

        save_json(

            self.root / "manual_schedule.json",

            self.manual

        )

        save_json(

            self.root / "external_videos.json",

            self.external

        )


    # ==================================================
    # GENERATE COMPLETE SCHEDULE
    # ==================================================

    def generate(self):

        self.write_configuration()

        schedule = engine.generate_schedule()

        self.assertIsInstance(
            schedule,
            dict
        )

        self.assertEqual(
            schedule["version"],
            "3.1.5"
        )

        self.assertTrue(
            schedule["programs"]
        )

        return schedule


    # ==================================================
    # IDENTIFY PROTECTED FLAGSHIP PROGRAMMING
    # ==================================================

    def get_flagship_events(self):

        internal = {

            video["id"]: video

            for video in self.internal["videos"]

        }

        slot_seconds = (
            self.clock["clock"]["slotMinutes"] * 60
        )

        horizon = self.now + timedelta(

            days=self.clock["clock"]["scheduleDays"]

        )

        return engine.build_flagship_events(

            self.now,

            horizon,

            self.series,

            self.episodes,

            internal,

            self.config,

            slot_seconds

        )


    # ==================================================
    # FIND AVAILABLE BROADCAST TIME
    # ==================================================

    def find_available_time(
        self,
        duration=600,
        repeat="once"
    ):

        flagships = self.get_flagship_events()

        horizon = self.now + timedelta(

            days=self.clock["clock"]["scheduleDays"]

        )

        intervals = {

            "daily": timedelta(days=1),

            "weekly": timedelta(days=7),

            "three": timedelta(hours=3)

        }

        candidate = engine.align_clock(

            self.now + timedelta(hours=2),

            1800

        )

        search_end = min(

            horizon,

            candidate + timedelta(days=2)

        )

        while candidate < search_end:

            occurrence = candidate

            valid = True

            occurrences = 0

            while occurrence < horizon:

                occurrence_end = (

                    occurrence

                    + timedelta(seconds=duration)

                )

                if occurrence_end > horizon:

                    valid = False

                    break

                for flagship in flagships:

                    flagship_start = parse_datetime(
                        flagship["startTime"]
                    )

                    flagship_end = parse_datetime(
                        flagship["endTime"]
                    )

                    if (

                        occurrence < flagship_end

                        and flagship_start < occurrence_end

                    ):

                        valid = False

                        break

                if not valid:
                    break

                occurrences += 1

                if repeat == "once":
                    break

                local = occurrence.astimezone(
                    TIMEZONE
                )

                occurrence = (

                    local + intervals[repeat]

                ).astimezone(UTC)

            minimum = 1

            if repeat in {"daily", "three"}:

                minimum = 2

            if valid and occurrences >= minimum:

                return candidate

            candidate += timedelta(minutes=30)

        self.fail(

            f"No available airtime found for "
            f"{repeat} integration test."

        )


    # ==================================================
    # INDEPENDENT CONTINUITY VALIDATION
    # ==================================================

    def validate_continuity(self, schedule):

        events = schedule["programs"]

        previous_end = None

        total_seconds = 0

        filler_seconds = 0

        external_seconds = 0

        for event in events:

            start = parse_datetime(
                event["startTime"]
            )

            end = parse_datetime(
                event["endTime"]
            )

            duration = (
                end - start
            ).total_seconds()

            self.assertGreater(
                duration,
                0
            )

            self.assertEqual(
                duration,
                event["duration"]
            )

            if previous_end is not None:

                self.assertEqual(

                    start,

                    previous_end,

                    "Schedule gap or overlap detected."

                )

            if event["eventType"] == "filler":

                filler_seconds += duration

                self.assertIsNone(
                    event.get("videoId")
                )

            if event.get("videoId") == EXTERNAL_ID:

                external_seconds += duration

                self.assertEqual(
                    event["source"],
                    "manual"
                )

                self.assertEqual(
                    event["videoSource"],
                    "external"
                )

                self.assertTrue(
                    event["rightsConfirmed"]
                )

                self.assertTrue(
                    event.get("manualId")
                )

            total_seconds += duration

            previous_end = end

        self.assertEqual(

            parse_datetime(
                events[0]["startTime"]
            ),

            parse_datetime(
                schedule["scheduleStart"]
            )

        )

        self.assertEqual(

            parse_datetime(
                events[-1]["endTime"]
            ),

            parse_datetime(
                schedule["scheduleEnd"]
            )

        )

        self.assertEqual(

            schedule["fillerAirtimeSeconds"],

            filler_seconds

        )

        self.assertEqual(

            schedule["externalAirtimeSeconds"],

            external_seconds

        )

        print("")

        print("INTEGRATION TEST STATISTICS")

        print("===========================")

        print(
            f"Total events: {len(events)}"
        )

        print(
            f"Total airtime: "
            f"{format_duration(total_seconds)}"
        )

        print(
            f"External airtime: "
            f"{format_duration(external_seconds)}"
        )

        print(
            f"Filler airtime: "
            f"{format_duration(filler_seconds)}"
        )

        print(
            f"Filler percentage: "
            f"{filler_seconds / total_seconds * 100:.2f}%"
        )

        print("Schedule gaps: 0")

        print("Schedule overlaps: 0")


    # ==================================================
    # EXTERNAL EVENT UTILITIES
    # ==================================================

    def external_events(self, schedule):

        return [

            event

            for event in schedule["programs"]

            if event.get("videoId") == EXTERNAL_ID

        ]


    def validate_rotation(self, schedule):

        external = self.external_events(
            schedule
        )

        for event in external:

            self.assertEqual(
                event["source"],
                "manual"
            )

        prohibited = [

            event

            for event in external

            if event["source"] in {

                "automatic",

                "supplemental",

                "flagship"

            }

        ]

        self.assertEqual(
            prohibited,
            []
        )


    # ==================================================
    # TEST 1 — EXTERNAL ONE-TIME BROADCAST
    # ==================================================

    def test_one_time_external_broadcast(self):

        start = self.find_available_time()

        self.manual["entries"] = [

            make_manual_entry(start)

        ]

        schedule = self.generate()

        external = self.external_events(
            schedule
        )

        self.assertEqual(
            len(external),
            1
        )

        self.assertEqual(

            parse_datetime(
                external[0]["startTime"]
            ),

            start

        )

        self.assertEqual(
            external[0]["duration"],
            600
        )

        self.validate_continuity(schedule)

        self.validate_rotation(schedule)


    # ==================================================
    # TEST 2 — DAILY EXTERNAL BROADCAST
    # ==================================================

    def test_daily_external_broadcast(self):

        start = self.find_available_time(
            repeat="daily"
        )

        self.manual["entries"] = [

            make_manual_entry(
                start,
                repeat="daily"
            )

        ]

        schedule = self.generate()

        external = self.external_events(
            schedule
        )

        self.assertGreaterEqual(
            len(external),
            2
        )

        local_times = [

            parse_datetime(
                event["startTime"]
            ).astimezone(TIMEZONE)

            for event in external

        ]

        self.assertEqual(

            local_times[0],

            start.astimezone(TIMEZONE)

        )

        for previous, current in zip(

            local_times,

            local_times[1:]

        ):

            self.assertEqual(

                current.replace(tzinfo=None)

                - previous.replace(tzinfo=None),

                timedelta(days=1)

            )

        self.validate_continuity(schedule)

        self.validate_rotation(schedule)


    # ==================================================
    # TEST 3 — WEEKLY EXTERNAL BROADCAST
    # ==================================================

    def test_weekly_external_broadcast(self):

        start = self.find_available_time(
            repeat="weekly"
        )

        self.manual["entries"] = [

            make_manual_entry(
                start,
                repeat="weekly"
            )

        ]

        schedule = self.generate()

        external = self.external_events(
            schedule
        )

        self.assertGreaterEqual(
            len(external),
            1
        )

        self.assertEqual(

            parse_datetime(
                external[0]["startTime"]
            ),

            start

        )

        for previous, current in zip(

            external,

            external[1:]

        ):

            first = parse_datetime(

                previous["startTime"]

            ).astimezone(TIMEZONE)

            second = parse_datetime(

                current["startTime"]

            ).astimezone(TIMEZONE)

            self.assertEqual(

                second.replace(tzinfo=None)

                - first.replace(tzinfo=None),

                timedelta(days=7)

            )

        self.validate_continuity(schedule)

        self.validate_rotation(schedule)


    # ==================================================
    # TEST 4 — EXTERNAL CATALOG WITHOUT MANUAL ENTRIES
    # ==================================================

    def test_external_catalog_never_enters_rotation(self):

        self.manual["entries"] = []

        schedule = self.generate()

        external = self.external_events(
            schedule
        )

        self.assertEqual(
            external,
            []
        )

        self.assertEqual(

            schedule["externalCatalogSize"],

            1

        )

        self.assertEqual(

            schedule["totalExternalPrograms"],

            0

        )

        self.validate_continuity(schedule)

        self.validate_rotation(schedule)


    # ==================================================
    # TEST 5 — FLAGSHIP CONFLICT REJECTED
    # ==================================================

    def test_flagship_conflict_rejected(self):

        flagships = self.get_flagship_events()

        self.assertTrue(
            flagships,
            "No flagship programming available."
        )

        candidates = [

            event

            for event in flagships

            if parse_datetime(event["startTime"])

            > self.now + timedelta(hours=2)

        ]

        self.assertTrue(candidates)

        start = parse_datetime(
            candidates[0]["startTime"]
        )

        self.manual["settings"][
            "allowFlagshipOverrides"
        ] = False

        self.manual["entries"] = [

            make_manual_entry(start)

        ]

        with self.assertRaisesRegex(

            RuntimeError,

            "Protected airtime conflict"

        ):

            self.generate()


    # ==================================================
    # TEST 6 — INTENTIONAL FLAGSHIP OVERRIDE
    # ==================================================

    def test_intentional_flagship_override(self):

        candidates = [

            event

            for event in self.get_flagship_events()

            if parse_datetime(event["startTime"])

            > self.now + timedelta(hours=2)

        ]

        self.assertTrue(candidates)

        target = candidates[0]

        start = parse_datetime(
            target["startTime"]
        )

        self.manual["settings"][
            "allowFlagshipOverrides"
        ] = True

        self.manual["entries"] = [

            make_manual_entry(start)

        ]

        schedule = self.generate()

        external = self.external_events(
            schedule
        )

        self.assertEqual(
            len(external),
            1
        )

        self.assertEqual(

            parse_datetime(
                external[0]["startTime"]
            ),

            start

        )

        matching_flagships = [

            event

            for event in schedule["programs"]

            if event["source"] == "flagship"

            and parse_datetime(event["startTime"])
                == start

        ]

        self.assertEqual(
            matching_flagships,
            []
        )

        self.validate_continuity(schedule)

        self.validate_rotation(schedule)


    # ==================================================
    # TEST 7 — MISSING RIGHTS CONFIRMATION
    # ==================================================

    def test_missing_rights_rejected(self):

        start = self.find_available_time()

        entry = make_manual_entry(start)

        entry["rightsConfirmed"] = False

        self.manual["entries"] = [entry]

        with self.assertRaisesRegex(

            RuntimeError,

            "rights"

        ):

            self.generate()


    # ==================================================
    # TEST 8 — OVERLAPPING EXTERNAL PROGRAMS
    # ==================================================

    def test_overlapping_external_programs_rejected(self):

        start = self.find_available_time()

        self.manual["entries"] = [

            make_manual_entry(

                start,

                entry_id="manual-integration-001"

            ),

            make_manual_entry(

                start + timedelta(minutes=5),

                entry_id="manual-integration-002"

            )

        ]

        with self.assertRaisesRegex(

            RuntimeError,

            "Overlapping manual programming"

        ):

            self.generate()


    # ==================================================
    # TEST 9 — SCHEDULE REGENERATION
    # ==================================================

    def test_external_schedule_regeneration(self):

        start = self.find_available_time()

        self.manual["entries"] = [

            make_manual_entry(start)

        ]

        first = self.generate()

        second = self.generate()

        first_external = self.external_events(
            first
        )

        second_external = self.external_events(
            second
        )

        self.assertEqual(
            len(first_external),
            1
        )

        self.assertEqual(
            len(second_external),
            1
        )

        self.assertEqual(

            first_external[0]["startTime"],

            second_external[0]["startTime"]

        )

        self.assertEqual(

            first_external[0]["endTime"],

            second_external[0]["endTime"]

        )

        self.assertEqual(

            first_external[0]["manualId"],

            second_external[0]["manualId"]

        )

        self.validate_continuity(first)

        self.validate_continuity(second)

        self.validate_rotation(second)


    # ==================================================
    # TEST 10 — REMOVED EXTERNAL BROADCAST
    # ==================================================

    def test_removed_external_broadcast(self):

        start = self.find_available_time()

        self.manual["entries"] = [

            make_manual_entry(start)

        ]

        first = self.generate()

        self.assertEqual(

            len(self.external_events(first)),

            1

        )

        self.manual["entries"] = []

        second = self.generate()

        self.assertEqual(

            self.external_events(second),

            []

        )

        self.validate_continuity(second)

        self.validate_rotation(second)


    # ==================================================
    # TEST 11 — DISABLED EXTERNAL PROGRAMMING
    # ==================================================

    def test_disabled_external_programming(self):

        self.external["settings"][
            "enabled"
        ] = False

        self.manual["entries"] = []

        schedule = self.generate()

        self.assertEqual(

            schedule["externalCatalogSize"],

            0

        )

        self.assertEqual(

            self.external_events(schedule),

            []

        )

        self.validate_continuity(schedule)


    # ==================================================
    # TEST 12 — INTERNAL FLAGSHIPS RETAINED
    # ==================================================

    def test_internal_flagships_retained(self):

        start = self.find_available_time()

        self.manual["entries"] = [

            make_manual_entry(start)

        ]

        schedule = self.generate()

        expected = [

            event

            for event in self.get_flagship_events()

            if parse_datetime(event["startTime"])

            >= parse_datetime(schedule["generatedAt"])

            and parse_datetime(event["startTime"])

            < parse_datetime(schedule["scheduleEnd"])

        ]

        actual = {

            (

                event["videoId"],

                parse_datetime(event["startTime"])

            )

            for event in schedule["programs"]

            if event["source"] == "flagship"

        }

        for event in expected:

            key = (

                event["videoId"],

                parse_datetime(event["startTime"])

            )

            self.assertIn(

                key,

                actual,

                "Expected flagship broadcast is missing."

            )

        self.validate_continuity(schedule)

        self.validate_rotation(schedule)


# ======================================================
# RUN INTEGRATION TEST SUITE
# ======================================================

if __name__ == "__main__":

    print("")

    print("UNO TV V3.1.5")

    print("EXTERNAL SCHEDULE INTEGRATION TESTS")

    print("===================================")

    print("Real broadcast configuration.")

    print("Synthetic external video records.")

    print("Temporary scheduling workspace.")

    print("No production files will be modified.")

    print("")

    unittest.main(verbosity=2)


# ======================================================
# END OF EXTERNAL SCHEDULE INTEGRATION TESTS
# ======================================================
