
# ======================================================
# UNO TELEVISION
# VERSION 3.1.5 — EXTERNAL PROGRAMMING TEST SUITE
#
# Isolated scheduling and eligibility tests.
# No production files are modified.
# No external API requests are performed.
# ======================================================

import copy
import unittest

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from generate_schedule import (
    validate_external_configuration,
    validate_external_video,
    build_manual_events,
    build_flagship_events,
    create_video_event,
    create_filler_event,
    resolve_fixed_events,
    select_automatic_video,
    fill_gap,
    validate_schedule
)

from schedule_history import (
    external_video_eligible,
    preserve_upcoming_events,
    load_playback_history
)


UTC = timezone.utc

EXTERNAL_ID = "TESTEXT0001"
INTERNAL_ID = "TESTUNO0001"

START = datetime(2030, 1, 7, 18, 0, tzinfo=UTC)

END = START + timedelta(days=8)


# ======================================================
# SYNTHETIC CONFIGURATION
# ======================================================

def make_config():

    return {
        "channelName": "UNO Television Test",
        "timezone": "America/Chicago",
        "programming": {
            "ageCategories": [
                {
                    "id": "archive",
                    "minAgeDays": 0,
                    "maxAgeDays": None
                }
            ],
            "dayparts": [
                {
                    "id": "all-day",
                    "name": "All Day",
                    "start": "00:00",
                    "end": "24:00",
                    "weights": {
                        "archive": 100
                    }
                }
            ]
        }
    }


def make_clock():

    return {
        "selection": {
            "repeatPreventionDays": 7,
            "allowFallbackProgramming": True,
            "durationOptimization": {
                "maximumSupplementalProgramsPerGap": 4
            }
        }
    }


def make_external_settings():

    return {
        "enabled": True,
        "manualSchedulingOnly": True,
        "allowAutomaticRotation": False,
        "requireEmbeddable": True,
        "requireKnownDuration": True,
        "allowLiveStreams": False,
        "allowUpcomingPremieres": False,
        "allowAgeRestrictedVideos": False,
        "allowUnlistedVideos": True,
        "allowPrivateVideos": False,
        "requireRightsConfirmation": True,
        "revalidateBeforePublishing": True
    }


def make_manual_settings():

    return {
        "enabled": True,
        "allowFlagshipOverrides": False,
        "allowExternalChannels": True,
        "requirePublicVideo": True,
        "requireEmbeddableVideo": True,
        "allowShorts": False,
        "allowOverlappingPrograms": False,
        "allowProgramTruncation": False
    }


# ======================================================
# SYNTHETIC VIDEO RECORDS
# ======================================================

def make_external_video():

    return {
        "id": EXTERNAL_ID,
        "title": "External Programming Test",
        "source": "external",
        "videoSource": "external",
        "channelName": "Synthetic External Channel",
        "channelId": "TEST_CHANNEL",
        "duration": 600,
        "views": 100,
        "publishedAt": "2029-01-01T12:00:00Z",
        "verifiedAt": "2030-01-01T12:00:00Z",
        "privacyStatus": "public",
        "embeddable": True,
        "ageRestricted": False,
        "liveBroadcastContent": "none",
        "isShort": False,
        "manualSchedulingOnly": True,
        "allowAutomaticRotation": False,
        "rightsConfirmed": True
    }


def make_internal_video():

    return {
        "id": INTERNAL_ID,
        "title": "UNO Television Test Program",
        "duration": 1200,
        "views": 500,
        "publishedAt": "2029-01-01T12:00:00Z",
        "productionDate": "2029-01-01T12:00:00Z"
    }


def make_manual_entry(
    repeat="once",
    entry_id="manual-test-001"
):

    return {
        "id": entry_id,
        "enabled": True,
        "youtubeUrl": (
            f"https://www.youtube.com/watch?v={EXTERNAL_ID}"
        ),
        "videoSource": "external",
        "rightsConfirmed": True,
        "startDate": "2030-01-07",
        "startTime": "12:00",
        "repeat": repeat,
        "endDate": None,
        "locked": True,
        "notes": "Synthetic test entry"
    }


def make_manual_config(entries=None):

    return {
        "version": "3.1.5",
        "timezone": "America/Chicago",
        "settings": make_manual_settings(),
        "entries": entries or []
    }


# ======================================================
# EXTERNAL CATALOG CONFIGURATION TESTS
# ======================================================

class ExternalConfigurationTests(unittest.TestCase):

    def test_valid_configuration(self):

        catalog = {
            "settings": make_external_settings(),
            "videos": []
        }

        settings = validate_external_configuration(
            catalog
        )

        self.assertTrue(
            settings["manualSchedulingOnly"]
        )

        self.assertFalse(
            settings["allowAutomaticRotation"]
        )


    def test_automatic_rotation_prohibited(self):

        catalog = {
            "settings": make_external_settings(),
            "videos": []
        }

        catalog["settings"][
            "allowAutomaticRotation"
        ] = True

        with self.assertRaises(RuntimeError):

            validate_external_configuration(catalog)


    def test_manual_only_requirement(self):

        catalog = {
            "settings": make_external_settings(),
            "videos": []
        }

        catalog["settings"][
            "manualSchedulingOnly"
        ] = False

        with self.assertRaises(RuntimeError):

            validate_external_configuration(catalog)


# ======================================================
# EXTERNAL VIDEO ELIGIBILITY TESTS
# ======================================================

class ExternalEligibilityTests(unittest.TestCase):

    def validate(self, video):

        return validate_external_video(
            video,
            make_external_settings(),
            make_manual_settings()
        )


    def test_eligible_external_video(self):

        video = self.validate(
            make_external_video()
        )

        self.assertTrue(
            external_video_eligible(video)
        )

        self.assertEqual(
            video["source"],
            "external"
        )


    def test_missing_rights_confirmation(self):

        video = make_external_video()

        video["rightsConfirmed"] = False

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_embedding_disabled(self):

        video = make_external_video()

        video["embeddable"] = False

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_private_video(self):

        video = make_external_video()

        video["privacyStatus"] = "private"

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_unlisted_video_under_public_only_policy(self):

        video = make_external_video()

        video["privacyStatus"] = "unlisted"

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_zero_duration(self):

        video = make_external_video()

        video["duration"] = 0

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_negative_duration(self):

        video = make_external_video()

        video["duration"] = -100

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_live_stream(self):

        video = make_external_video()

        video["liveBroadcastContent"] = "live"

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_upcoming_premiere(self):

        video = make_external_video()

        video["liveBroadcastContent"] = "upcoming"

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_age_restricted_video(self):

        video = make_external_video()

        video["ageRestricted"] = True

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_shorts_prohibited(self):

        video = make_external_video()

        video["isShort"] = True

        with self.assertRaises(RuntimeError):

            self.validate(video)


    def test_missing_verification_date(self):

        video = make_external_video()

        del video["verifiedAt"]

        with self.assertRaises(RuntimeError):

            self.validate(video)


# ======================================================
# MANUAL SCHEDULING TESTS
# ======================================================

class ManualSchedulingTests(unittest.TestCase):

    def setUp(self):

        self.config = make_config()

        self.internal = {
            INTERNAL_ID: make_internal_video()
        }

        self.external = {
            EXTERNAL_ID: make_external_video()
        }


    def build(self, entries, start=START, end=END):

        return build_manual_events(
            start,
            end,
            make_manual_config(entries),
            self.internal,
            self.external,
            self.config
        )


    def test_one_time_broadcast(self):

        events = self.build([
            make_manual_entry()
        ])

        self.assertEqual(len(events), 1)

        event = events[0]

        self.assertEqual(
            event["videoId"],
            EXTERNAL_ID
        )

        self.assertEqual(
            event["source"],
            "manual"
        )

        self.assertEqual(
            event["videoSource"],
            "external"
        )

        self.assertEqual(
            event["duration"],
            600
        )

        self.assertTrue(
            event["rightsConfirmed"]
        )


    def test_daily_recurrence(self):

        events = self.build([
            make_manual_entry("daily")
        ])

        self.assertEqual(len(events), 8)


    def test_weekly_recurrence(self):

        events = self.build([
            make_manual_entry("weekly")
        ])

        self.assertEqual(len(events), 2)


    def test_three_hour_recurrence(self):

        events = self.build([
            make_manual_entry("three")
        ])

        self.assertEqual(len(events), 64)


    def test_recurrence_end_date(self):

        entry = make_manual_entry("daily")

        entry["endDate"] = "2030-01-09"

        events = self.build([entry])

        self.assertEqual(len(events), 3)


    def test_disabled_manual_entry(self):

        entry = make_manual_entry()

        entry["enabled"] = False

        events = self.build([entry])

        self.assertEqual(events, [])


    def test_unlocked_manual_entry(self):

        entry = make_manual_entry()

        entry["locked"] = False

        with self.assertRaises(RuntimeError):

            self.build([entry])


    def test_missing_entry_rights_confirmation(self):

        entry = make_manual_entry()

        entry["rightsConfirmed"] = False

        with self.assertRaises(RuntimeError):

            self.build([entry])


    def test_missing_external_source_declaration(self):

        entry = make_manual_entry()

        del entry["videoSource"]

        with self.assertRaises(RuntimeError):

            self.build([entry])


    def test_external_channels_disabled(self):

        manual = make_manual_config([
            make_manual_entry()
        ])

        manual["settings"][
            "allowExternalChannels"
        ] = False

        with self.assertRaises(RuntimeError):

            build_manual_events(
                START,
                END,
                manual,
                self.internal,
                self.external,
                self.config
            )


    def test_duplicate_manual_ids(self):

        entries = [
            make_manual_entry(),
            make_manual_entry()
        ]

        with self.assertRaises(RuntimeError):

            self.build(entries)


# ======================================================
# PROGRAMMING CONFLICT TESTS
# ======================================================

class ProgrammingConflictTests(unittest.TestCase):

    def setUp(self):

        self.config = make_config()

        self.manual = create_video_event(
            make_external_video(),
            START,
            "manual",
            self.config,
            manual_id="manual-test-001"
        )

        self.flagship = create_video_event(
            make_internal_video(),
            START,
            "flagship",
            self.config,
            series_name="The Omaha News"
        )


    def test_overlapping_manual_programs(self):

        second = create_video_event(
            make_external_video(),
            START + timedelta(minutes=5),
            "manual",
            self.config,
            manual_id="manual-test-002"
        )

        with self.assertRaises(RuntimeError):

            resolve_fixed_events(
                [],
                [self.manual, second],
                make_manual_config()
            )


    def test_flagship_override_disabled(self):

        with self.assertRaises(RuntimeError):

            resolve_fixed_events(
                [self.flagship],
                [self.manual],
                make_manual_config()
            )


    def test_flagship_override_enabled(self):

        manual_config = make_manual_config()

        manual_config["settings"][
            "allowFlagshipOverrides"
        ] = True

        events = resolve_fixed_events(
            [self.flagship],
            [self.manual],
            manual_config
        )

        self.assertEqual(len(events), 1)

        self.assertEqual(
            events[0]["source"],
            "manual"
        )


    def test_non_overlapping_programs(self):

        flagship = create_video_event(
            make_internal_video(),
            START + timedelta(minutes=30),
            "flagship",
            self.config,
            series_name="Consider This"
        )

        events = resolve_fixed_events(
            [flagship],
            [self.manual],
            make_manual_config()
        )

        self.assertEqual(len(events), 2)


# ======================================================
# AUTOMATIC ROTATION PROTECTION TESTS
# ======================================================

class RotationProtectionTests(unittest.TestCase):

    def test_external_automatic_event_rejected(self):

        with self.assertRaises(RuntimeError):

            create_video_event(
                make_external_video(),
                START,
                "automatic",
                make_config()
            )


    def test_external_supplemental_event_rejected(self):

        with self.assertRaises(RuntimeError):

            create_video_event(
                make_external_video(),
                START,
                "supplemental",
                make_config()
            )


    def test_external_flagship_event_rejected(self):

        with self.assertRaises(RuntimeError):

            create_video_event(
                make_external_video(),
                START,
                "flagship",
                make_config()
            )


    def test_automatic_selector_excludes_external(self):

        video = select_automatic_video(
            [make_external_video()],
            START,
            1800,
            {},
            make_config(),
            make_clock(),
            100,
            1800
        )

        self.assertIsNone(video)


    def test_supplemental_selector_excludes_external(self):

        events = []

        boundary = START + timedelta(minutes=15)

        with patch(
            "generate_schedule.select_supplemental_video",
            return_value=None
        ) as selector:

            fill_gap(
                events,
                START,
                boundary,
                [make_external_video()],
                {},
                make_config(),
                make_clock(),
                set()
            )

            eligible_ids = selector.call_args.args[5]

            self.assertNotIn(
                EXTERNAL_ID,
                eligible_ids
            )

        self.assertEqual(len(events), 1)

        self.assertEqual(
            events[0]["eventType"],
            "filler"
        )


    def test_invalid_supplemental_selection_rejected(self):

        with patch(
            "generate_schedule.select_supplemental_video",
            return_value=make_external_video()
        ):

            with self.assertRaises(RuntimeError):

                fill_gap(
                    [],
                    START,
                    START + timedelta(minutes=15),
                    [make_external_video()],
                    {},
                    make_config(),
                    make_clock(),
                    set()
                )


# ======================================================
# SCHEDULE PRESERVATION TESTS
# ======================================================

class SchedulePreservationTests(unittest.TestCase):

    def setUp(self):

        self.video = make_external_video()

        self.catalog = {
            EXTERNAL_ID: self.video
        }

        self.event = create_video_event(
            self.video,
            START,
            "manual",
            make_config(),
            manual_id="manual-test-001"
        )

        self.previous = {
            "version": "3.1.5",
            "programs": [self.event],
            "playbackHistory": {}
        }


    def preserve(self, now, fixed_events=None):

        return preserve_upcoming_events(
            self.previous,
            now,
            set(self.catalog),
            6,
            fixed_events or [],
            self.catalog
        )


    def test_current_external_program_preserved(self):

        now = START + timedelta(minutes=2)

        events = self.preserve(now)

        self.assertEqual(len(events), 1)


    def test_changed_runtime_not_preserved(self):

        self.catalog[EXTERNAL_ID]["duration"] = 900

        events = self.preserve(
            START + timedelta(minutes=2)
        )

        self.assertEqual(events, [])


    def test_revoked_rights_not_preserved(self):

        self.catalog[EXTERNAL_ID][
            "rightsConfirmed"
        ] = False

        events = self.preserve(
            START + timedelta(minutes=2)
        )

        self.assertEqual(events, [])


    def test_external_automatic_event_not_preserved(self):

        self.event["source"] = "automatic"

        events = self.preserve(
            START + timedelta(minutes=2)
        )

        self.assertEqual(events, [])


    def test_future_external_program_preserved(self):

        now = START - timedelta(minutes=5)

        filler = create_filler_event(
            now,
            START,
            make_config()
        )

        self.previous["programs"] = [
            filler,
            self.event
        ]

        events = self.preserve(
            now,
            [copy.deepcopy(self.event)]
        )

        self.assertEqual(len(events), 2)


    def test_removed_future_program_not_preserved(self):

        now = START - timedelta(minutes=5)

        filler = create_filler_event(
            now,
            START,
            make_config()
        )

        self.previous["programs"] = [
            filler,
            self.event
        ]

        events = self.preserve(now)

        self.assertEqual(len(events), 1)

        self.assertEqual(
            events[0]["eventType"],
            "filler"
        )


    def test_playback_history_retained(self):

        history = load_playback_history(
            self.previous,
            START + timedelta(minutes=5),
            7
        )

        self.assertIn(
            EXTERNAL_ID,
            history
        )

        self.assertEqual(
            history[EXTERNAL_ID],
            START
        )


# ======================================================
# SCHEDULE CONTINUITY TESTS
# ======================================================

class ScheduleContinuityTests(unittest.TestCase):

    def setUp(self):

        self.config = make_config()

        self.internal = {
            INTERNAL_ID: make_internal_video()
        }

        self.external = {
            EXTERNAL_ID: make_external_video()
        }

        self.manual = create_video_event(
            self.external[EXTERNAL_ID],
            START,
            "manual",
            self.config,
            manual_id="manual-test-001"
        )

        self.filler = create_filler_event(
            START + timedelta(minutes=10),
            START + timedelta(minutes=30),
            self.config
        )


    def validate(self, events, fixed=None):

        validate_schedule(
            events,
            self.internal,
            self.external,
            fixed if fixed is not None else [self.manual]
        )


    def test_continuous_external_schedule(self):

        self.validate([
            self.manual,
            self.filler
        ])


    def test_schedule_gap_rejected(self):

        filler = create_filler_event(
            START + timedelta(minutes=11),
            START + timedelta(minutes=30),
            self.config
        )

        with self.assertRaises(RuntimeError):

            self.validate([
                self.manual,
                filler
            ])


    def test_schedule_overlap_rejected(self):

        filler = create_filler_event(
            START + timedelta(minutes=9),
            START + timedelta(minutes=30),
            self.config
        )

        with self.assertRaises(RuntimeError):

            self.validate([
                self.manual,
                filler
            ])


    def test_runtime_mismatch_rejected(self):

        event = copy.deepcopy(self.manual)

        event["duration"] = 999

        with self.assertRaises(RuntimeError):

            self.validate([event])


    def test_missing_fixed_event_rejected(self):

        with self.assertRaises(RuntimeError):

            self.validate([
                self.filler
            ])


    def test_external_rotation_rejected(self):

        event = copy.deepcopy(self.manual)

        event["source"] = "automatic"

        with self.assertRaises(RuntimeError):

            self.validate([event], [])


    def test_external_rights_missing_rejected(self):

        event = copy.deepcopy(self.manual)

        event["rightsConfirmed"] = False

        with self.assertRaises(RuntimeError):

            self.validate([event])


    def test_missing_manual_id_rejected(self):

        event = copy.deepcopy(self.manual)

        event["manualId"] = None

        with self.assertRaises(RuntimeError):

            self.validate([event])


# ======================================================
# RUN TEST SUITE
# ======================================================

if __name__ == "__main__":

    print("")
    print("UNO TV V3.1.5 EXTERNAL PROGRAMMING TESTS")
    print("======================================")
    print("Synthetic video records only.")
    print("No production files will be modified.")
    print("")

    unittest.main(verbosity=2)
