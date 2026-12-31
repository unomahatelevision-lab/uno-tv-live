
/* ======================================================
   UNO TELEVISION
   VERSION 3.1.5 — BROADCAST PLAYBACK TEST CONTROLLER

   Isolated browser-based programming schedules
   Internal and external YouTube playback
   Broadcast diagnostics
   Playback recovery testing
   No production schedule modifications
   ====================================================== */

(() => {

    "use strict";

    const VERSION = "3.1.5";

    const $ = id => document.getElementById(id);

    const nativeFetch = window.fetch.bind(window);

    const TEST_NAMES = {

        internal: "Internal Video Playback",

        external: "External Video Playback",

        "mid-program": "Mid-Program Synchronization",

        continuity: "Programming Board",

        unavailable: "Unavailable Video Handling",

        transition: "Automatic Program Transitions",

        drift: "Playback Drift Correction",

        recovery: "Playback Recovery"

    };

    const state = {

        initialized: false,

        initializing: false,

        catalog: [],

        schedule: null,

        activeTest: null,

        testStartedAt: null,

        testDeadline: null,

        results: {},

        logs: [],

        diagnosticsTimer: null,

        observedEvents: new Set(),

        observedContinuity: false,

        observedExternal: false,

        observedInternal: false,

        disturbanceApplied: false,

        disturbanceAt: null,

        healthySince: null,

        previousDiagnostic: null,

        previousLogSignature: null,

        generation: 0

    };


    // ==================================================
    // GENERAL UTILITIES
    // ==================================================

    function clone(value) {

        return JSON.parse(
            JSON.stringify(value)
        );

    }

    function iso(timestamp = Date.now()) {

        return new Date(timestamp).toISOString();

    }

    function formatTime(timestamp) {

        return new Intl.DateTimeFormat(

            "en-US",

            {

                timeZone: "America/Chicago",

                hour: "numeric",

                minute: "2-digit",

                second: "2-digit",

                hour12: true

            }

        ).format(new Date(timestamp)) + " CT";

    }

    function formatDuration(value) {

        const seconds = Math.max(

            0,

            Math.floor(Number(value) || 0)

        );

        const hours = Math.floor(seconds / 3600);

        const minutes = Math.floor(
            (seconds % 3600) / 60
        );

        const remainder = seconds % 60;

        const pad = number =>
            String(number).padStart(2, "0");

        return hours

            ? `${hours}:${pad(minutes)}:${pad(remainder)}`

            : `${minutes}:${pad(remainder)}`;

    }

    function setText(id, value, status = null) {

        const node = $(id);

        if (!node) {

            return;

        }

        node.textContent =

            value === null || value === undefined

                ? "—"

                : String(value);

        if (status) {

            node.classList.remove(

                "status-success",

                "status-warning",

                "status-error",

                "status-muted"

            );

            node.classList.add(`status-${status}`);

        }

    }

    function booleanText(value) {

        if (value === null || value === undefined) {

            return "—";

        }

        return value ? "Yes" : "No";

    }

    function numberText(value) {

        return Number.isFinite(value)

            ? `${value.toFixed(2)} sec`

            : "—";

    }


    // ==================================================
    // EVENT LOGGING
    // ==================================================

    function log(message, level = "information") {

        const entry = {

            timestamp: iso(),

            level,

            message: String(message)

        };

        state.logs.push(entry);

        if (state.logs.length > 1000) {

            state.logs.shift();

        }

        const container = $("test-event-log");

        if (container) {

            container.textContent = state.logs

                .slice(-250)

                .map(item =>

                    `[${formatTime(item.timestamp)}] ` +

                    `[${item.level.toUpperCase()}] ` +

                    item.message

                )

                .join("\n");

            container.scrollTop =
                container.scrollHeight;

        }

        console.log(

            "[UNO TV PLAYBACK TEST]",

            entry.message

        );

    }

    function setConfigurationStatus(
        message,
        type = "muted"
    ) {

        setText(

            "test-configuration-status",

            message,

            type

        );

    }


    // ==================================================
    // YOUTUBE VIDEO ID EXTRACTION
    // ==================================================

    function getVideoId(value) {

        const input = String(value || "").trim();

        if (/^[A-Za-z0-9_-]{11}$/.test(input)) {

            return input;

        }

        try {

            const url = new URL(input);

            if (!["https:", "http:"].includes(url.protocol)) {

                return null;

            }

            let id = "";

            if (url.hostname === "youtu.be") {

                id = url.pathname

                    .split("/")

                    .filter(Boolean)[0];

            } else if (

                [

                    "youtube.com",

                    "www.youtube.com",

                    "m.youtube.com"

                ].includes(url.hostname)

            ) {

                id = url.searchParams.get("v") || "";

                if (!id) {

                    const parts = url.pathname

                        .split("/")

                        .filter(Boolean);

                    if (

                        ["embed", "shorts", "live"]

                            .includes(parts[0])

                    ) {

                        id = parts[1];

                    }

                }

            }

            return /^[A-Za-z0-9_-]{11}$/.test(id || "")

                ? id

                : null;

        } catch {

            return null;

        }

    }


    // ==================================================
    // ISOLATED SCHEDULE CONSTRUCTION
    // ==================================================

    function createSchedule(events) {

        const ordered = [...events].sort(

            (a, b) =>

                Date.parse(a.startTime) -

                Date.parse(b.startTime)

        );

        if (!ordered.length) {

            throw new Error(
                "The test schedule cannot be empty."
            );

        }

        for (let index = 1; index < ordered.length; index++) {

            if (

                Date.parse(ordered[index].startTime) !==

                Date.parse(ordered[index - 1].endTime)

            ) {

                throw new Error(
                    "The test schedule contains a gap or overlap."
                );

            }

        }

        const videoEvents = ordered.filter(

            event => event.eventType === "video"

        );

        const fillerEvents = ordered.filter(

            event => event.eventType === "filler"

        );

        const externalEvents = videoEvents.filter(

            event => event.videoSource === "external"

        );

        return {

            version: VERSION,

            channelName: "UNO Television Playback Test",

            timezone: "America/Chicago",

            generatedAt: iso(),

            testEnvironment: true,

            testGeneration: ++state.generation,

            scheduleStart: ordered[0].startTime,

            scheduleEnd: ordered[ordered.length - 1].endTime,

            totalEvents: ordered.length,

            totalPrograms: videoEvents.length,

            totalFillerEvents: fillerEvents.length,

            totalExternalPrograms: externalEvents.length,

            externalAutomaticRotation: false,

            programs: ordered

        };

    }

    function createVideoEvent(

        video,

        start,

        duration,

        external = false

    ) {

        duration = Math.floor(Number(duration));

        if (

            !getVideoId(video.id) ||

            !Number.isFinite(duration) ||

            duration <= 0

        ) {

            throw new Error(
                "Invalid test video or runtime."
            );

        }

        const end = start + duration * 1000;

        const event = {

            eventType: "video",

            source: "manual",

            videoSource: external

                ? "external"

                : "uno",

            videoId: video.id,

            title: video.title || "Playback Test Video",

            duration,

            manualId: `playback-test-${state.generation + 1}`,

            startTime: iso(start),

            endTime: iso(end),

            thumbnail:

                `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,

            youtubeUrl:

                `https://www.youtube.com/watch?v=${video.id}`

        };

        if (external) {

            event.rightsConfirmed = true;

            event.manualSchedulingOnly = true;

            event.allowAutomaticRotation = false;

        }

        return event;

    }

    function createFillerEvent(start, duration) {

        duration = Math.floor(Number(duration));

        if (

            !Number.isFinite(duration) ||

            duration <= 0

        ) {

            throw new Error(
                "Invalid programming board duration."
            );

        }

        return {

            eventType: "filler",

            source: "continuity",

            videoId: null,

            title: "Programming Board",

            duration,

            startTime: iso(start),

            endTime: iso(start + duration * 1000)

        };

    }

    function createIdleSchedule() {

        return createSchedule([

            createFillerEvent(

                Date.now() - 1000,

                86400

            )

        ]);

    }


    // ==================================================
    // ISOLATED SCHEDULE PROVIDER
    //
    // Intercepts only schedule.json requests made by
    // this testing page. Other requests remain unchanged.
    // ==================================================

    function installScheduleProvider() {

        state.schedule = createIdleSchedule();

        window.fetch = function(input, options) {

            let requestUrl;

            try {

                requestUrl = new URL(

                    typeof input === "string" ||

                    input instanceof URL

                        ? input

                        : input.url,

                    window.location.href

                );

            } catch {

                return nativeFetch(input, options);

            }

            const scheduleUrl = new URL(

                "schedule.json",

                window.location.href

            );

            if (

                requestUrl.origin === scheduleUrl.origin &&

                requestUrl.pathname === scheduleUrl.pathname

            ) {

                return Promise.resolve(

                    new Response(

                        JSON.stringify(state.schedule),

                        {

                            status: 200,

                            headers: {

                                "Content-Type": "application/json",

                                "Cache-Control": "no-store"

                            }

                        }

                    )

                );

            }

            return nativeFetch(input, options);

        };

        log(
            "Isolated browser schedule provider installed."
        );

    }


    // ==================================================
    // LOAD BROADCAST MODULES
    // ==================================================

    function loadScript(source) {

        return new Promise((resolve, reject) => {

            const script =
                document.createElement("script");

            script.src = source;

            script.async = false;

            script.onload = resolve;

            script.onerror = () => reject(

                new Error(`Unable to load ${source}`)

            );

            document.head.appendChild(script);

        });

    }

    async function loadBroadcastEngine() {

        await loadScript(

            `programming.js?v=${VERSION}`

        );

        await loadScript(

            `continuity.js?v=${VERSION}`

        );

        // The production watchdog is intentionally
        // omitted from this testing environment.
        // Tests must not trigger an automatic page reload.

        await loadScript(

            `player.js?v=${VERSION}`

        );

        await loadScript(

            "https://www.youtube.com/iframe_api"

        );

        if (!window.UNOTVBroadcast?.getStatus) {

            throw new Error(

                "Broadcast diagnostics are unavailable. " +

                "Verify that player.js is Version 3.1.5."

            );

        }

        log(
            "V3.1.5 broadcast playback engine loaded."
        );

    }


    // ==================================================
    // LOAD INTERNAL UNO TELEVISION CATALOG
    // ==================================================

    async function loadInternalCatalog() {

        const controller = new AbortController();

        const timeout = setTimeout(

            () => controller.abort(),

            15000

        );

        try {

            const response = await nativeFetch(

                `videos.json?t=${Date.now()}`,

                {

                    cache: "no-store",

                    signal: controller.signal

                }

            );

            if (!response.ok) {

                throw new Error(

                    `Catalog request failed: ${response.status}`

                );

            }

            const catalog = await response.json();

            if (!Array.isArray(catalog.videos)) {

                throw new Error(
                    "Invalid UNO Television catalog."
                );

            }

            state.catalog = catalog.videos.filter(

                video =>

                    getVideoId(video.id) &&

                    Number(video.duration) > 0 &&

                    video.source !== "external" &&

                    video.videoSource !== "external"

            );

            state.catalog.sort(

                (a, b) =>

                    String(a.title || "").localeCompare(

                        String(b.title || "")

                    )

            );

            const select = $("test-internal-video");

            select.replaceChildren();

            for (const video of state.catalog) {

                const option =
                    document.createElement("option");

                option.value = video.id;

                option.textContent =

                    `${video.title} — ` +

                    formatDuration(video.duration);

                select.appendChild(option);

            }

            select.disabled = !state.catalog.length;

            log(

                `Loaded ${state.catalog.length} internal videos.`

            );

        } finally {

            clearTimeout(timeout);

        }

    }


    // ==================================================
    // READ TEST CONFIGURATION
    // ==================================================

    function getInternalVideo() {

        const id = $("test-internal-video").value;

        const video = state.catalog.find(

            item => item.id === id

        );

        if (!video) {

            throw new Error(
                "Select a UNO Television video."
            );

        }

        return {

            ...video,

            duration: Math.floor(Number(video.duration))

        };

    }

    function getExternalVideo() {

        const id = getVideoId(

            $("test-external-url").value

        );

        if (!id) {

            throw new Error(
                "Enter a valid external YouTube video URL."
            );

        }

        if (state.catalog.some(video => video.id === id)) {

            throw new Error(

                "This video is already in the UNO TV catalog. " +

                "Choose a different video for external testing."

            );

        }

        const duration = Number(

            $("test-external-duration").value

        );

        if (

            !Number.isInteger(duration) ||

            duration <= 0 ||

            duration > 86400

        ) {

            throw new Error(

                "Enter the actual external video runtime " +

                "in seconds."

            );

        }

        if (!$("test-rights-confirmed").checked) {

            throw new Error(

                "Confirm permission to exhibit the external video."

            );

        }

        return {

            id,

            title: "External YouTube Playback Test",

            duration

        };

    }

    function getOffset() {

        const offset = Number(

            $("test-start-offset").value

        );

        if (

            !Number.isFinite(offset) ||

            offset < 0

        ) {

            throw new Error(
                "Enter a valid playback offset."
            );

        }

        return Math.floor(offset);

    }

    function getFillerDuration() {

        const duration = Number(

            $("test-filler-duration").value

        );

        if (

            !Number.isInteger(duration) ||

            duration < 5 ||

            duration > 300

        ) {

            throw new Error(

                "Programming board duration must be " +

                "between 5 and 300 seconds."

            );

        }

        return duration;

    }


    // ==================================================
    // TEST RESULT MANAGEMENT
    // ==================================================

    function setResult(

        name,

        status,

        message = ""

    ) {

        state.results[name] = {

            name: TEST_NAMES[name],

            status,

            message,

            timestamp: iso()

        };

        const style = {

            Pending: "muted",

            Running: "warning",

            Passed: "success",

            Failed: "error",

            Stopped: "muted"

        }[status] || "muted";

        setText(

            `result-${name}`,

            status,

            style

        );

        const node = $(`result-${name}`);

        if (node) {

            node.title = message;

        }

    }

    function finishTest(passed, message) {

        if (!state.activeTest) {

            return;

        }

        const name = state.activeTest;

        if (state.results[name]?.status !== "Running") {

            return;

        }

        setResult(

            name,

            passed ? "Passed" : "Failed",

            message

        );

        log(

            `${TEST_NAMES[name]}: ${message}`,

            passed ? "success" : "error"

        );

        setConfigurationStatus(

            message,

            passed ? "success" : "error"

        );

    }

    function resetTestResults() {

        for (const name of Object.keys(TEST_NAMES)) {

            setResult(name, "Pending");

        }

        log("Test results reset.");

    }


    // ==================================================
    // ACTIVATE TEMPORARY TEST SCHEDULE
    // ==================================================

    async function activateSchedule(

        name,

        events,

        timeoutSeconds = 90

    ) {

        if (!state.initialized) {

            throw new Error(
                "The broadcast player is not initialized."
            );

        }

        if (

            state.activeTest &&

            state.results[state.activeTest]?.status === "Running"

        ) {

            setResult(

                state.activeTest,

                "Stopped",

                "Replaced by another playback test."

            );

        }

        state.activeTest = name;

        state.testStartedAt = Date.now();

        state.testDeadline =

            Date.now() + timeoutSeconds * 1000;

        state.observedEvents = new Set();

        state.observedContinuity = false;

        state.observedExternal = false;

        state.observedInternal = false;

        state.disturbanceApplied = false;

        state.disturbanceAt = null;

        state.healthySince = null;

        state.previousDiagnostic = null;

        state.previousLogSignature = null;

        state.schedule = createSchedule(events);

        setResult(name, "Running");

        setConfigurationStatus(

            `${TEST_NAMES[name]} is running.`,

            "warning"

        );

        log(

            `Starting test: ${TEST_NAMES[name]}`

        );

        renderSchedule();

        await window.UNOTVBroadcast.refreshSchedule();

        updateDiagnostics();

    }


    // ==================================================
    // TEST 1 — INTERNAL VIDEO
    // ==================================================

    async function testInternal() {

        const video = getInternalVideo();

        const start = Date.now();

        await activateSchedule(

            "internal",

            [

                createVideoEvent(

                    video,

                    start,

                    video.duration

                )

            ],

            120

        );

    }


    // ==================================================
    // TEST 2 — EXTERNAL VIDEO
    // ==================================================

    async function testExternal() {

        const video = getExternalVideo();

        const start = Date.now();

        await activateSchedule(

            "external",

            [

                createVideoEvent(

                    video,

                    start,

                    video.duration,

                    true

                )

            ],

            120

        );

    }


    // ==================================================
    // TEST 3 — MID-PROGRAM SYNCHRONIZATION
    // ==================================================

    async function testMidProgram() {

        const video = getExternalVideo();

        const offset = getOffset();

        if (offset >= video.duration - 10) {

            throw new Error(

                "Choose an offset that leaves at least " +

                "10 seconds of video remaining."

            );

        }

        const start = Date.now() - offset * 1000;

        await activateSchedule(

            "mid-program",

            [

                createVideoEvent(

                    video,

                    start,

                    video.duration,

                    true

                )

            ],

            120

        );

    }


    // ==================================================
    // TEST 4 — PROGRAMMING BOARD
    // ==================================================

    async function testContinuity() {

        const start = Date.now();

        const duration = getFillerDuration();

        await activateSchedule(

            "continuity",

            [

                createFillerEvent(

                    start,

                    duration

                )

            ],

            duration + 15

        );

    }


    // ==================================================
    // TEST 5 — UNAVAILABLE VIDEO
    // ==================================================

    async function testUnavailable() {

        const start = Date.now();

        // A synthetic, correctly formatted video ID.
        // This test expects YouTube to reject it.
        // It does not claim rights to a real video.

        const unavailableVideo = {

            id: "TESTEXT0001",

            title: "Unavailable Video Recovery Test",

            duration: 90

        };

        const event = createVideoEvent(

            unavailableVideo,

            start,

            unavailableVideo.duration,

            false

        );

        await activateSchedule(

            "unavailable",

            [

                event,

                createFillerEvent(

                    Date.parse(event.endTime),

                    30

                )

            ],

            110

        );

    }


    // ==================================================
    // TEST 6 — AUTOMATIC PROGRAM TRANSITIONS
    // ==================================================

    async function testTransition() {

        const internal = getInternalVideo();

        const external = getExternalVideo();

        const fillerDuration = getFillerDuration();

        if (

            internal.duration < 20 ||

            external.duration < 20

        ) {

            throw new Error(

                "Select videos with runtimes of at least " +

                "20 seconds for transition testing."

            );

        }

        const now = Date.now();

        // Begin near the end of the internal video
        // so the transition can be tested quickly.

        const internalRemaining = 20;

        const internalStart =

            now -

            (internal.duration - internalRemaining) * 1000;

        const first = createVideoEvent(

            internal,

            internalStart,

            internal.duration

        );

        const filler = createFillerEvent(

            Date.parse(first.endTime),

            fillerDuration

        );

        const second = createVideoEvent(

            external,

            Date.parse(filler.endTime),

            external.duration,

            true

        );

        await activateSchedule(

            "transition",

            [first, filler, second],

            internalRemaining + fillerDuration + 120

        );

    }


    // ==================================================
    // TEST 7 — PLAYBACK DRIFT CORRECTION
    // ==================================================

    async function testDrift() {

        const video = getExternalVideo();

        if (video.duration < 100) {

            throw new Error(

                "Use an external video at least " +

                "100 seconds long for drift testing."

            );

        }

        const offset = 30;

        await activateSchedule(

            "drift",

            [

                createVideoEvent(

                    video,

                    Date.now() - offset * 1000,

                    video.duration,

                    true

                )

            ],

            120

        );

    }


    // ==================================================
    // TEST 8 — PLAYBACK RECOVERY
    // ==================================================

    async function testRecovery() {

        const video = getExternalVideo();

        if (video.duration < 90) {

            throw new Error(

                "Use an external video at least " +

                "90 seconds long for recovery testing."

            );

        }

        await activateSchedule(

            "recovery",

            [

                createVideoEvent(

                    video,

                    Date.now(),

                    video.duration,

                    true

                )

            ],

            120

        );

    }


    // ==================================================
    // ACCESS THE TEST PLAYER
    //
    // The production player declares its player object
    // in the global JavaScript lexical environment.
    // ==================================================

    function getPlayer() {

        try {

            if (typeof player !== "undefined" && player) {

                return player;

            }

        } catch {

            return null;

        }

        return null;

    }


    // ==================================================
    // TEST DISTURBANCES
    // ==================================================

    function applyDriftDisturbance(diagnostic) {

        const testPlayer = getPlayer();

        if (!testPlayer) {

            finishTest(

                false,

                "Unable to access the test player."

            );

            return;

        }

        const target = Math.max(

            0,

            diagnostic.actualPosition - 15

        );

        testPlayer.seekTo(target, true);

        state.disturbanceApplied = true;

        state.disturbanceAt = Date.now();

        log(

            "Introduced approximately 15 seconds " +

            "of playback drift.",

            "warning"

        );

    }

    function applyRecoveryDisturbance() {

        const testPlayer = getPlayer();

        if (!testPlayer) {

            finishTest(

                false,

                "Unable to access the test player."

            );

            return;

        }

        // Stop the current playback session.
        // Explicitly invoke the existing recovery
        // mechanism to test restart synchronization.

        testPlayer.stopVideo();

        state.disturbanceApplied = true;

        state.disturbanceAt = Date.now();

        log(

            "Stopped playback to exercise the recovery path.",

            "warning"

        );

        if (typeof recoverCurrentProgram === "function") {

            recoverCurrentProgram(

                "isolated_playback_test"

            );

        } else {

            finishTest(

                false,

                "Broadcast recovery function is unavailable."

            );

        }

    }


    // ==================================================
    // EVALUATE ACTIVE TEST
    // ==================================================

    function evaluateTest(diagnostic) {

        const name = state.activeTest;

        if (

            !name ||

            state.results[name]?.status !== "Running"

        ) {

            return;

        }

        const now = Date.now();

        if (diagnostic.activationRequired) {

            state.healthySince = null;

            setConfigurationStatus(

                "Click Start Playback inside the preview " +

                "to satisfy browser autoplay restrictions.",

                "warning"

            );

        }

        const testPlayer = getPlayer();

        let actuallyPlaying = false;

        try {

            actuallyPlaying = Boolean(

                testPlayer &&

                window.YT &&

                testPlayer.getPlayerState() ===

                    YT.PlayerState.PLAYING &&

                testPlayer.getVideoData()?.video_id ===

                    diagnostic.currentVideoId

            );

        } catch {

            actuallyPlaying = false;

        }

        const healthy = Boolean(

            diagnostic.playbackStarted &&

            actuallyPlaying &&

            !diagnostic.playbackFailed &&

            !diagnostic.playbackFinished &&

            !diagnostic.activationRequired &&

            Number.isFinite(diagnostic.driftSeconds) &&

            Math.abs(diagnostic.driftSeconds) <= 5

        );

        if (healthy) {

            if (!state.healthySince) {

                state.healthySince = now;

            }

        } else {

            state.healthySince = null;

        }

        const sustainedPlayback = Boolean(

            state.healthySince &&

            now - state.healthySince >= 3000

        );

        if (diagnostic.currentVideoId && healthy) {

            state.observedEvents.add(

                diagnostic.currentVideoId

            );

        }

        if (

            healthy &&

            diagnostic.currentSource === "external"

        ) {

            state.observedExternal = true;

        }

        if (

            healthy &&

            diagnostic.currentSource === "UNO Television"

        ) {

            state.observedInternal = true;

        }

        if (

            diagnostic.continuityReason === "scheduled_filler"

        ) {

            state.observedContinuity = true;

        }


        // ----------------------------------------------
        // INTERNAL VIDEO
        // ----------------------------------------------

        if (

            name === "internal" &&

            sustainedPlayback &&

            diagnostic.currentSource === "UNO Television"

        ) {

            finishTest(

                true,

                "Internal video playback verified."

            );

        }


        // ----------------------------------------------
        // EXTERNAL VIDEO
        // ----------------------------------------------

        if (

            name === "external" &&

            sustainedPlayback &&

            diagnostic.currentSource === "external"

        ) {

            finishTest(

                true,

                "External video playback verified."

            );

        }


        // ----------------------------------------------
        // MID-PROGRAM SYNCHRONIZATION
        // ----------------------------------------------

        if (

            name === "mid-program" &&

            sustainedPlayback &&

            diagnostic.currentSource === "external"

        ) {

            finishTest(

                true,

                "Mid-program playback synchronized " +

                "within five seconds of the broadcast clock."

            );

        }


        // ----------------------------------------------
        // PROGRAMMING BOARD
        // ----------------------------------------------

        if (

            name === "continuity" &&

            state.observedContinuity &&

            now - state.testStartedAt >= 3000

        ) {

            finishTest(

                true,

                "Scheduled programming board state verified. " +

                "Confirm the board is visually displayed."

            );

        }


        // ----------------------------------------------
        // UNAVAILABLE VIDEO
        // ----------------------------------------------

        if (

            name === "unavailable" &&

            diagnostic.playbackFailed &&

            diagnostic.continuityReason

        ) {

            finishTest(

                true,

                "Unavailable video triggered continuity fallback."

            );

        }


        // ----------------------------------------------
        // AUTOMATIC TRANSITIONS
        // ----------------------------------------------

        if (

            name === "transition" &&

            state.observedInternal &&

            state.observedContinuity &&

            state.observedExternal &&

            sustainedPlayback

        ) {

            finishTest(

                true,

                "Internal video, programming board and " +

                "external video transitions verified."

            );

        }


        // ----------------------------------------------
        // DRIFT CORRECTION
        // ----------------------------------------------

        if (name === "drift") {

            if (

                sustainedPlayback &&

                !state.disturbanceApplied

            ) {

                applyDriftDisturbance(diagnostic);

                return;

            }

            if (

                state.disturbanceApplied &&

                diagnostic.driftCorrections > 0 &&

                sustainedPlayback

            ) {

                finishTest(

                    true,

                    "Automatic drift correction restored " +

                    "broadcast synchronization."

                );

            }

        }


        // ----------------------------------------------
        // RECOVERY
        // ----------------------------------------------

        if (name === "recovery") {

            if (

                sustainedPlayback &&

                !state.disturbanceApplied

            ) {

                applyRecoveryDisturbance();

                return;

            }

            if (

                state.disturbanceApplied &&

                diagnostic.recoveryAttempts > 0 &&

                sustainedPlayback &&

                now - state.disturbanceAt >= 3000

            ) {

                finishTest(

                    true,

                    "Playback recovery restored the video " +

                    "at the scheduled broadcast position."

                );

            }

        }


        // ----------------------------------------------
        // UNEXPECTED PLAYBACK FAILURE
        // ----------------------------------------------

        if (

            name !== "unavailable" &&

            diagnostic.playbackFailed

        ) {

            finishTest(

                false,

                `Playback failed. YouTube error: ` +

                `${diagnostic.lastPlaybackError ?? "unknown"}.`

            );

        }


        // ----------------------------------------------
        // TEST TIMEOUT
        // ----------------------------------------------

        if (

            state.results[name]?.status === "Running" &&

            now >= state.testDeadline

        ) {

            finishTest(

                false,

                "Test timed out before all acceptance " +

                "conditions were satisfied."

            );

        }

    }


    // ==================================================
    // RENDER TEMPORARY TEST SCHEDULE
    // ==================================================

    function renderSchedule() {

        const container = $("test-schedule-body");

        container.replaceChildren();

        const now = Date.now();

        for (const event of state.schedule?.programs || []) {

            const start = Date.parse(event.startTime);

            const end = Date.parse(event.endTime);

            const current = start <= now && now < end;

            const row = document.createElement("tr");

            if (current) {

                row.classList.add("current-event");

            }

            const source =

                event.eventType === "filler"

                    ? "Continuity"

                    : event.videoSource === "external"

                        ? "External"

                        : "UNO Television";

            const status = current

                ? "On Air"

                : now >= end

                    ? "Completed"

                    : "Upcoming";

            const values = [

                formatTime(start),

                event.title,

                source,

                formatDuration(event.duration),

                status

            ];

            for (const value of values) {

                const cell = document.createElement("td");

                cell.textContent = value;

                row.appendChild(cell);

            }

            container.appendChild(row);

        }

    }


    // ==================================================
    // LIVE PLAYBACK DIAGNOSTICS
    // ==================================================

    function updateDiagnostics() {

        if (!window.UNOTVBroadcast?.getStatus) {

            return;

        }

        try {

            const diagnostic =

                window.UNOTVBroadcast.getStatus();

            state.previousDiagnostic = diagnostic;

            setText(

                "diag-version",

                diagnostic.version

            );

            setText(

                "diag-test",

                TEST_NAMES[state.activeTest] || "Idle"

            );

            setText(

                "diag-player-ready",

                booleanText(diagnostic.playerReady),

                diagnostic.playerReady

                    ? "success"

                    : "warning"

            );

            setText(

                "test-player-status",

                diagnostic.playerReady

                    ? "Player ready"

                    : "Initializing player",

                diagnostic.playerReady

                    ? "success"

                    : "warning"

            );

            setText(

                "diag-network",

                diagnostic.online ? "Online" : "Offline",

                diagnostic.online ? "success" : "error"

            );

            setText(

                "diag-program",

                diagnostic.currentProgram

            );

            setText(

                "diag-source",

                diagnostic.currentSource

            );

            setText(

                "diag-video-id",

                diagnostic.currentVideoId

            );

            setText(

                "diag-expected-position",

                numberText(diagnostic.expectedPosition)

            );

            setText(

                "diag-actual-position",

                numberText(diagnostic.actualPosition)

            );

            setText(

                "diag-drift",

                numberText(diagnostic.driftSeconds),

                Number.isFinite(diagnostic.driftSeconds)

                    ? Math.abs(diagnostic.driftSeconds) <= 5

                        ? "success"

                        : "warning"

                    : "muted"

            );

            setText(

                "diag-drift-corrections",

                diagnostic.driftCorrections

            );

            setText(

                "diag-recovery-attempts",

                diagnostic.recoveryAttempts

            );

            setText(

                "diag-playback-started",

                booleanText(diagnostic.playbackStarted),

                diagnostic.playbackStarted

                    ? "success"

                    : "muted"

            );

            setText(

                "diag-playback-failed",

                booleanText(diagnostic.playbackFailed),

                diagnostic.playbackFailed

                    ? "error"

                    : "success"

            );

            setText(

                "diag-permanent-failure",

                booleanText(

                    diagnostic.permanentPlaybackFailure

                ),

                diagnostic.permanentPlaybackFailure

                    ? "error"

                    : "success"

            );

            setText(

                "diag-activation",

                booleanText(diagnostic.activationRequired),

                diagnostic.activationRequired

                    ? "warning"

                    : "success"

            );

            setText(

                "diag-continuity",

                diagnostic.continuityReason || "Inactive"

            );

            setText(

                "diag-error",

                diagnostic.lastPlaybackError ?? "None",

                diagnostic.lastPlaybackError

                    ? "error"

                    : "success"

            );

            setText(

                "diag-updated",

                formatTime(Date.now())

            );

            const signature = JSON.stringify({

                program: diagnostic.currentProgram,

                source: diagnostic.currentSource,

                started: diagnostic.playbackStarted,

                failed: diagnostic.playbackFailed,

                continuity: diagnostic.continuityReason,

                recovery: diagnostic.recoveryAttempts,

                corrections: diagnostic.driftCorrections,

                error: diagnostic.lastPlaybackError

            });

            if (signature !== state.previousLogSignature) {

                state.previousLogSignature = signature;

                log(

                    `Program: ${diagnostic.currentProgram || "None"} | ` +

                    `Source: ${diagnostic.currentSource} | ` +

                    `Playing: ${booleanText(diagnostic.playbackStarted)} | ` +

                    `Continuity: ${diagnostic.continuityReason || "None"} | ` +

                    `Recovery: ${diagnostic.recoveryAttempts} | ` +

                    `Error: ${diagnostic.lastPlaybackError ?? "None"}`

                );

            }

            renderSchedule();

            evaluateTest(diagnostic);

        } catch (error) {

            console.warn(

                "[UNO TV PLAYBACK TEST]",

                error

            );

        }

    }


    // ==================================================
    // STOP ACTIVE TEST
    // ==================================================

    async function stopTest() {

        if (

            state.activeTest &&

            state.results[state.activeTest]?.status === "Running"

        ) {

            setResult(

                state.activeTest,

                "Stopped",

                "Test stopped by administrator."

            );

        }

        state.activeTest = null;

        state.testDeadline = null;

        state.schedule = createIdleSchedule();

        await window.UNOTVBroadcast.refreshSchedule();

        setConfigurationStatus(

            "Test stopped. Isolated programming board active.",

            "muted"

        );

        log("Playback test stopped.");

        updateDiagnostics();

    }


    // ==================================================
    // EXPORT DIAGNOSTICS
    // ==================================================

    function downloadFile(filename, content, type) {

        const blob = new Blob(

            [content],

            { type }

        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;

        link.download = filename;

        document.body.appendChild(link);

        link.click();

        link.remove();

        setTimeout(

            () => URL.revokeObjectURL(url),

            1000

        );

    }

    function exportLog() {

        const content = state.logs.map(

            item =>

                `[${item.timestamp}] ` +

                `[${item.level}] ` +

                item.message

        ).join("\n");

        downloadFile(

            "uno-tv-playback-diagnostics.txt",

            content,

            "text/plain"

        );

    }

    function exportResults() {

        const report = {

            version: VERSION,

            exportedAt: iso(),

            testEnvironment: true,

            results: clone(state.results),

            diagnostics: state.previousDiagnostic,

            testSchedule: clone(state.schedule),

            logs: clone(state.logs)

        };

        downloadFile(

            "uno-tv-playback-test-results.json",

            JSON.stringify(report, null, 2),

            "application/json"

        );

    }


    // ==================================================
    // FULLSCREEN PREVIEW
    // ==================================================

    async function fullscreenPreview() {

        const container = $("broadcast-container");

        if (document.fullscreenElement) {

            await document.exitFullscreen();

            return;

        }

        if (container.requestFullscreen) {

            await container.requestFullscreen();

        } else {

            throw new Error(

                "Fullscreen is unavailable in this browser."

            );

        }

    }


    // ==================================================
    // BUTTON EVENT MANAGEMENT
    // ==================================================

    function bindButton(id, callback) {

        const button = $(id);

        if (!button) {

            return;

        }

        button.addEventListener(

            "click",

            async () => {

                button.disabled = true;

                try {

                    await callback();

                } catch (error) {

                    setConfigurationStatus(

                        error.message,

                        "error"

                    );

                    log(error.message, "error");

                } finally {

                    button.disabled = false;

                }

            }

        );

        button.disabled = false;

    }

    function bindControls() {

        bindButton("test-internal", testInternal);

        bindButton("test-external", testExternal);

        bindButton("test-mid-program", testMidProgram);

        bindButton("test-continuity", testContinuity);

        bindButton("test-unavailable", testUnavailable);

        bindButton("test-transition", testTransition);

        bindButton("test-drift", testDrift);

        bindButton("test-recovery", testRecovery);

        bindButton("test-stop", stopTest);

        bindButton("test-fullscreen", fullscreenPreview);

        bindButton(

            "test-refresh-diagnostics",

            updateDiagnostics

        );

        bindButton(

            "test-clear-log",

            () => {

                state.logs = [];

                $("test-event-log").textContent = "";

            }

        );

        bindButton(

            "test-export-log",

            exportLog

        );

        bindButton(

            "test-reset-results",

            async () => {

                await stopTest();

                resetTestResults();

            }

        );

        bindButton(

            "test-export-results",

            exportResults

        );

    }


    // ==================================================
    // INITIALIZE PLAYBACK TESTING SYSTEM
    // ==================================================

    async function initialize() {

        if (

            state.initialized ||

            state.initializing

        ) {

            return;

        }

        state.initializing = true;

        $("test-event-log").textContent = "";

        log(

            "Initializing UNO Television " +

            "V3.1.5 playback testing system."

        );

        try {

            installScheduleProvider();

            resetTestResults();

            await loadBroadcastEngine();

            await loadInternalCatalog();

            state.initialized = true;

            bindControls();

            state.diagnosticsTimer = setInterval(

                updateDiagnostics,

                1000

            );

            setConfigurationStatus(

                "Playback testing system ready. " +

                "Select a test to begin.",

                "success"

            );

            log(

                "Playback testing system initialized.",

                "success"

            );

            log(

                "All test schedules remain in browser memory."

            );

            log(

                "Production programming is unchanged."

            );

            updateDiagnostics();

        } catch (error) {

            setConfigurationStatus(

                `Initialization failed: ${error.message}`,

                "error"

            );

            log(error.message, "error");

        } finally {

            state.initializing = false;

        }

    }


    // ==================================================
    // PUBLIC TEST DIAGNOSTICS
    // ==================================================

    window.UNOTVPlaybackTest = {

        version: VERSION,

        getStatus() {

            return {

                initialized: state.initialized,

                activeTest: state.activeTest,

                results: clone(state.results),

                diagnostics: state.previousDiagnostic,

                schedule: clone(state.schedule)

            };

        },

        stop: stopTest,

        refreshDiagnostics: updateDiagnostics

    };


    // ==================================================
    // START TESTING SYSTEM
    // ==================================================

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            initialize,

            { once: true }

        );

    } else {

        initialize();

    }

})();

/* ======================================================
   END OF UNO TELEVISION PLAYBACK TEST CONTROLLER
   VERSION 3.1.5
   ====================================================== */
