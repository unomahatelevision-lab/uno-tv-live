
/* ======================================================
   UNO TELEVISION
   VERSION 3.1.5 — AUTOMATED BROADCAST PLAYBACK

   Internal and external YouTube programming
   Broadcast clock synchronization
   Automatic playback drift correction
   Network and playback recovery
   Programming board continuity
   ====================================================== */

const BROADCAST_SETTINGS = {

    scheduleUrl: "schedule.json",

    scheduleRefreshMilliseconds: 60000,

    scheduleRequestTimeoutMilliseconds: 15000,

    clockCheckMilliseconds: 500,

    startupTimeoutMilliseconds: 20000,

    bufferingTimeoutMilliseconds: 20000,

    recoveryCooldownMilliseconds: 10000,

    maximumRecoveryAttempts: 3,

    driftToleranceSeconds: 5,

    driftCorrectionCooldownMilliseconds: 30000,

    pausedTimeoutMilliseconds: 10000,

    volume: 100

};


// ======================================================
// BROADCAST STATE
// ======================================================

let player = null;
let playerReady = false;

let broadcastSchedule = null;
let broadcastEvents = [];

let currentEvent = null;
let currentEventKey = null;

let continuity = null;

let clockTimer = null;
let refreshTimer = null;

let scheduleRefreshing = false;

let playbackRequestedAt = 0;
let bufferingStartedAt = 0;
let pausedStartedAt = 0;

let lastRecoveryAt = 0;
let recoveryAttempts = 0;

let lastDriftCorrectionAt = 0;
let driftCorrections = 0;

let playbackStarted = false;
let playbackFinished = false;
let playbackFailed = false;
let permanentPlaybackFailure = false;

let activationRequired = false;

let lastPlayerState = null;
let lastProgressTime = 0;
let lastVideoPosition = -1;

let expectedVideoId = null;

let youtubeApiInitialized = false;
let broadcastInitialized = false;

let continuityReason = null;
let lastPlaybackError = null;
let lastScheduleRefresh = null;
let lastScheduleError = null;


// ======================================================
// DOM UTILITIES
// ======================================================

function broadcastElement(id) {

    return document.getElementById(id);

}

function setStatus(message) {

    const messageElement =
        broadcastElement("status-message");

    const overlay =
        broadcastElement("status-overlay");

    if (messageElement) {

        messageElement.textContent = message;

    }

    if (overlay) {

        overlay.hidden = false;

    }

}

function hideStatus() {

    const overlay =
        broadcastElement("status-overlay");

    if (overlay) {

        overlay.hidden = true;

    }

}

function hideActivation() {

    const overlay =
        broadcastElement("activation-overlay");

    if (overlay) {

        overlay.hidden = true;

    }

}

function showActivation() {

    activationRequired = true;

    hideStatus();

    const overlay =
        broadcastElement("activation-overlay");

    if (overlay) {

        overlay.hidden = false;

    }

}


// ======================================================
// LOGGING
// ======================================================

function broadcastLog(...messages) {

    console.log(
        "[UNO TV BROADCAST]",
        new Date().toISOString(),
        ...messages
    );

}

function broadcastWarning(...messages) {

    console.warn(
        "[UNO TV BROADCAST]",
        new Date().toISOString(),
        ...messages
    );

}

function getProgramSource(event) {

    if (!event) {

        return "unknown";

    }

    if (event.videoSource === "external") {

        return "external";

    }

    return event.eventType === "filler"
        ? "continuity"
        : "UNO Television";

}


// ======================================================
// SCHEDULE VALIDATION
// ======================================================

function validVideoId(id) {

    return (

        typeof id === "string" &&

        /^[A-Za-z0-9_-]{11}$/.test(id)

    );

}

function normalizeBroadcastEvents(schedule) {

    if (!Array.isArray(schedule?.programs)) {

        throw new Error(
            "Invalid broadcast schedule."
        );

    }

    const events = schedule.programs.map(event => {

        const startTimestamp =
            Date.parse(event.startTime);

        const endTimestamp =
            Date.parse(event.endTime);

        const duration =
            Number(event.duration);

        if (

            !Number.isFinite(startTimestamp) ||

            !Number.isFinite(endTimestamp) ||

            endTimestamp <= startTimestamp ||

            !Number.isFinite(duration) ||

            duration <= 0

        ) {

            throw new Error(
                "Invalid broadcast event timing."
            );

        }

        if (

            Math.abs(

                (endTimestamp - startTimestamp) / 1000

                - duration

            ) > 0.01

        ) {

            throw new Error(
                "Broadcast event duration mismatch."
            );

        }

        if (event.eventType === "video") {

            if (!validVideoId(event.videoId)) {

                throw new Error(
                    "Invalid scheduled YouTube video ID."
                );

            }

            if (

                event.videoSource === "external" &&

                (

                    event.source !== "manual" ||

                    event.rightsConfirmed !== true ||

                    !event.manualId

                )

            ) {

                throw new Error(
                    "Invalid external programming event."
                );

            }

        } else if (event.eventType !== "filler") {

            throw new Error(
                "Unknown broadcast event type."
            );

        }

        return {

            ...event,

            duration,

            startTimestamp,

            endTimestamp

        };

    });

    events.sort(

        (a, b) =>
            a.startTimestamp - b.startTimestamp

    );

    if (!events.length) {

        throw new Error(
            "No valid broadcast events found."
        );

    }

    for (let index = 1; index < events.length; index++) {

        if (

            events[index].startTimestamp <

            events[index - 1].endTimestamp

        ) {

            throw new Error(
                "Overlapping broadcast events detected."
            );

        }

    }

    return events;

}


// ======================================================
// SCHEDULE RETRIEVAL
// ======================================================

async function refreshBroadcastSchedule() {

    if (scheduleRefreshing) {

        return;

    }

    scheduleRefreshing = true;

    const controller = new AbortController();

    const timeout = setTimeout(

        () => controller.abort(),

        BROADCAST_SETTINGS
            .scheduleRequestTimeoutMilliseconds

    );

    try {

        const response = await fetch(

            `${BROADCAST_SETTINGS.scheduleUrl}?t=${Date.now()}`,

            {

                cache: "no-store",

                signal: controller.signal

            }

        );

        if (!response.ok) {

            throw new Error(
                `Schedule request failed: ${response.status}`
            );

        }

        const schedule = await response.json();

        const events =
            normalizeBroadcastEvents(schedule);

        lastScheduleRefresh = Date.now();

        lastScheduleError = null;

        if (

            broadcastSchedule &&

            broadcastSchedule.generatedAt ===
                schedule.generatedAt

        ) {

            return;

        }

        broadcastSchedule = schedule;

        broadcastEvents = events;

        const externalCount = events.filter(

            event =>
                event.videoSource === "external"

        ).length;

        broadcastLog(

            "Schedule loaded:",

            events.length,

            "events;",

            externalCount,

            "external broadcasts."

        );

        checkBroadcastClock();

    } catch (error) {

        lastScheduleError = error.message;

        broadcastWarning(

            "Schedule refresh failed.",

            error

        );

        // Keep the last valid schedule during
        // temporary network interruptions.

        if (!broadcastEvents.length) {

            showContinuity(
                "schedule_unavailable"
            );

        }

    } finally {

        clearTimeout(timeout);

        scheduleRefreshing = false;

    }

}


// ======================================================
// FIND CURRENT BROADCAST EVENT
// ======================================================

function findCurrentBroadcastEvent(
    now = Date.now()
) {

    return broadcastEvents.find(event =>

        event.startTimestamp <= now &&

        now < event.endTimestamp

    ) || null;

}

function getBroadcastEventKey(event) {

    if (!event) {

        return null;

    }

    return [

        event.eventType,

        event.videoId || "continuity",

        event.startTimestamp,

        event.endTimestamp

    ].join(":");

}


// ======================================================
// SAFE YOUTUBE PLAYER COMMANDS
// ======================================================

function safePlayerCommand(callback) {

    if (!playerReady || !player) {

        return;

    }

    try {

        return callback(player);

    } catch (error) {

        broadcastWarning(

            "Player command failed.",

            error

        );

    }

}

function stopCurrentVideo() {

    safePlayerCommand(

        p => p.stopVideo()

    );

}

function pauseCurrentVideo() {

    safePlayerCommand(

        p => p.pauseVideo()

    );

}


// ======================================================
// PROGRAMMING BOARD
// ======================================================

function showContinuity(reason) {

    if (!continuity) {

        return;

    }

    hideStatus();

    hideActivation();

    if (continuityReason !== reason) {

        broadcastLog(

            "Programming board:",

            reason

        );

        continuityReason = reason;

    }

    continuity.show(reason);

}

function hideContinuity() {

    if (continuity) {

        continuity.hide();

    }

    continuityReason = null;

}


// ======================================================
// RESET EVENT PLAYBACK STATE
// ======================================================

function resetPlaybackState() {

    playbackRequestedAt = 0;

    bufferingStartedAt = 0;

    pausedStartedAt = 0;

    lastRecoveryAt = 0;

    recoveryAttempts = 0;

    lastDriftCorrectionAt = 0;

    driftCorrections = 0;

    playbackStarted = false;

    playbackFinished = false;

    playbackFailed = false;

    permanentPlaybackFailure = false;

    activationRequired = false;

    lastPlayerState = null;

    lastProgressTime = Date.now();

    lastVideoPosition = -1;

    expectedVideoId = null;

    lastPlaybackError = null;

}


// ======================================================
// CALCULATE LIVE PROGRAM POSITION
// ======================================================

function calculateProgramOffset(event) {

    if (!event) {

        return 0;

    }

    const elapsedSeconds = Math.max(

        0,

        (Date.now() - event.startTimestamp) / 1000

    );

    return Math.min(

        elapsedSeconds,

        Math.max(0, event.duration - 1)

    );

}


// ======================================================
// VERIFY EXPECTED VIDEO
// ======================================================

function isExpectedVideo() {

    if (!playerReady || !expectedVideoId) {

        return false;

    }

    try {

        const data = player.getVideoData();

        return data?.video_id === expectedVideoId;

    } catch {

        return false;

    }

}

function isCurrentVideoEvent() {

    return Boolean(

        currentEvent &&

        currentEvent.eventType === "video" &&

        currentEvent.startTimestamp <= Date.now() &&

        Date.now() < currentEvent.endTimestamp &&

        expectedVideoId === currentEvent.videoId

    );

}


// ======================================================
// START SCHEDULED YOUTUBE VIDEO
// ======================================================

function startScheduledVideo(event) {

    if (!event || event.eventType !== "video") {

        return;

    }

    if (!playerReady) {

        showContinuity(
            "waiting_for_player"
        );

        return;

    }

    if (Date.now() >= event.endTimestamp) {

        checkBroadcastClock();

        return;

    }

    if (

        getBroadcastEventKey(event) !==
        currentEventKey

    ) {

        return;

    }

    expectedVideoId = event.videoId;

    playbackRequestedAt = Date.now();

    playbackStarted = false;

    playbackFinished = false;

    playbackFailed = false;

    bufferingStartedAt = 0;

    pausedStartedAt = 0;

    lastPlayerState = null;

    lastProgressTime = Date.now();

    lastVideoPosition = -1;

    const offset =
        calculateProgramOffset(event);

    lastDriftCorrectionAt = Date.now();

    showContinuity(
        "loading_next_program"
    );

    broadcastLog(

        "Starting program:",

        event.title,

        "| Source:",

        getProgramSource(event),

        "| Video ID:",

        event.videoId,

        "| Offset:",

        Math.floor(offset),

        "seconds"

    );

    safePlayerCommand(p => {

        p.unMute();

        p.setVolume(
            BROADCAST_SETTINGS.volume
        );

        p.loadVideoById({

            videoId: event.videoId,

            startSeconds: offset

        });

        p.playVideo();

    });

}


// ======================================================
// TRANSITION TO NEW BROADCAST EVENT
// ======================================================

function transitionToEvent(event) {

    currentEvent = event;

    currentEventKey =
        getBroadcastEventKey(event);

    resetPlaybackState();

    hideActivation();

    if (!event) {

        stopCurrentVideo();

        showContinuity(
            "schedule_gap"
        );

        return;

    }

    broadcastLog(

        "Broadcast event:",

        event.eventType,

        event.title,

        "| Source:",

        getProgramSource(event)

    );

    if (event.eventType === "filler") {

        stopCurrentVideo();

        showContinuity(
            "scheduled_filler"
        );

        return;

    }

    if (event.eventType === "video") {

        startScheduledVideo(event);

    }

}


// ======================================================
// PLAYBACK FAILURE
// ======================================================

function failCurrentProgram(
    reason,
    permanent = false
) {

    playbackFailed = true;

    permanentPlaybackFailure = permanent;

    bufferingStartedAt = 0;

    pausedStartedAt = 0;

    activationRequired = false;

    stopCurrentVideo();

    showContinuity(reason);

    broadcastWarning(

        "Program unavailable:",

        currentEvent?.title,

        "| Source:",

        getProgramSource(currentEvent),

        "| Reason:",

        reason,

        "| Permanent:",

        permanent

    );

}


// ======================================================
// PLAYBACK RECOVERY
// ======================================================

function recoverCurrentProgram(reason) {

    if (

        !isCurrentVideoEvent() ||

        playbackFinished ||

        playbackFailed ||

        permanentPlaybackFailure ||

        activationRequired

    ) {

        return;

    }

    const now = Date.now();

    if (

        now - lastRecoveryAt <

        BROADCAST_SETTINGS
            .recoveryCooldownMilliseconds

    ) {

        return;

    }

    if (

        recoveryAttempts >=

        BROADCAST_SETTINGS
            .maximumRecoveryAttempts

    ) {

        failCurrentProgram(

            "recovery_attempts_exhausted"

        );

        return;

    }

    recoveryAttempts++;

    lastRecoveryAt = now;

    broadcastLog(

        "Playback recovery:",

        reason,

        "| Attempt:",

        recoveryAttempts,

        "| Program:",

        currentEvent.title

    );

    startScheduledVideo(currentEvent);

}


// ======================================================
// PLAYBACK DRIFT CORRECTION
// ======================================================

function correctPlaybackDrift(
    position,
    now = Date.now()
) {

    if (

        !isCurrentVideoEvent() ||

        !isExpectedVideo() ||

        !playbackStarted ||

        playbackFinished ||

        playbackFailed ||

        activationRequired ||

        lastPlayerState !== YT.PlayerState.PLAYING

    ) {

        return;

    }

    if (!Number.isFinite(position)) {

        return;

    }

    if (

        now - lastDriftCorrectionAt <

        BROADCAST_SETTINGS
            .driftCorrectionCooldownMilliseconds

    ) {

        return;

    }

    const expected =
        calculateProgramOffset(currentEvent);

    const drift =
        expected - position;

    if (

        Math.abs(drift) <=

        BROADCAST_SETTINGS.driftToleranceSeconds

    ) {

        return;

    }

    // Avoid unnecessary seeks immediately before
    // the scheduled program ends.

    if (

        currentEvent.endTimestamp - now < 10000

    ) {

        return;

    }

    lastDriftCorrectionAt = now;

    driftCorrections++;

    broadcastLog(

        "Correcting playback drift:",

        drift.toFixed(2),

        "seconds",

        "| Target:",

        expected.toFixed(2),

        "| Corrections:",

        driftCorrections

    );

    safePlayerCommand(p => {

        p.seekTo(expected, true);

        p.playVideo();

    });

    lastProgressTime = now;

}


// ======================================================
// PLAYBACK HEALTH MONITORING
// ======================================================

function monitorPlaybackHealth() {

    if (

        !playerReady ||

        !isCurrentVideoEvent() ||

        playbackFinished ||

        playbackFailed ||

        activationRequired

    ) {

        return;

    }

    const now = Date.now();

    // ----------------------------------------------
    // STARTUP TIMEOUT
    // ----------------------------------------------

    if (

        !playbackStarted &&

        playbackRequestedAt > 0 &&

        now - playbackRequestedAt >

            BROADCAST_SETTINGS
                .startupTimeoutMilliseconds

    ) {

        recoverCurrentProgram(
            "startup_timeout"
        );

        return;

    }


    // ----------------------------------------------
    // BUFFERING TIMEOUT
    // ----------------------------------------------

    if (

        bufferingStartedAt > 0 &&

        now - bufferingStartedAt >

            BROADCAST_SETTINGS
                .bufferingTimeoutMilliseconds

    ) {

        recoverCurrentProgram(
            "buffering_timeout"
        );

        return;

    }


    // ----------------------------------------------
    // PAUSED PLAYBACK TIMEOUT
    // ----------------------------------------------

    if (

        pausedStartedAt > 0 &&

        now - pausedStartedAt >

            BROADCAST_SETTINGS
                .pausedTimeoutMilliseconds

    ) {

        recoverCurrentProgram(
            "paused_timeout"
        );

        return;

    }


    // ----------------------------------------------
    // VERIFY PLAYBACK PROGRESS
    // ----------------------------------------------

    if (

        playbackStarted &&

        lastPlayerState === YT.PlayerState.PLAYING

    ) {

        if (!isExpectedVideo()) {

            if (

                now - lastProgressTime >

                BROADCAST_SETTINGS
                    .startupTimeoutMilliseconds

            ) {

                recoverCurrentProgram(
                    "unexpected_video"
                );

            }

            return;

        }

        const position = safePlayerCommand(

            p => p.getCurrentTime()

        );

        if (!Number.isFinite(position)) {

            return;

        }

        if (

            Math.abs(

                position - lastVideoPosition

            ) > 0.1

        ) {

            lastVideoPosition = position;

            lastProgressTime = now;

        }

        if (

            now - lastProgressTime >

            BROADCAST_SETTINGS
                .bufferingTimeoutMilliseconds

        ) {

            recoverCurrentProgram(
                "playback_stalled"
            );

            return;

        }

        correctPlaybackDrift(
            position,
            now
        );

    }

}


// ======================================================
// MASTER BROADCAST CLOCK
// ======================================================

function checkBroadcastClock() {

    if (!broadcastInitialized) {

        return;

    }

    const now = Date.now();

    const event =
        findCurrentBroadcastEvent(now);

    const key =
        getBroadcastEventKey(event);

    if (key !== currentEventKey) {

        transitionToEvent(event);

        return;

    }

    if (!event) {

        showContinuity(
            "schedule_gap"
        );

        return;

    }

    if (event.eventType === "filler") {

        showContinuity(
            "scheduled_filler"
        );

        return;

    }

    if (playbackFinished) {

        showContinuity(
            "program_completed_early"
        );

        return;

    }

    if (playbackFailed) {

        showContinuity(

            permanentPlaybackFailure

                ? "video_unavailable"

                : "program_unavailable"

        );

        return;

    }

    if (activationRequired) {

        return;

    }

    if (

        playerReady &&

        !playbackStarted &&

        playbackRequestedAt === 0

    ) {

        startScheduledVideo(event);

        return;

    }

    monitorPlaybackHealth();

}


// ======================================================
// YOUTUBE PLAYER READY
// ======================================================

function onBroadcastPlayerReady() {

    playerReady = true;

    broadcastLog(
        "YouTube player ready."
    );

    safePlayerCommand(p => {

        p.unMute();

        p.setVolume(
            BROADCAST_SETTINGS.volume
        );

    });

    checkBroadcastClock();

}


// ======================================================
// YOUTUBE PLAYER STATE CHANGES
// ======================================================

function onBroadcastPlayerStateChange(event) {

    if (

        !isCurrentVideoEvent() ||

        playbackFailed ||

        playbackFinished ||

        !isExpectedVideo()

    ) {

        return;

    }

    const state = event.data;

    lastPlayerState = state;

    switch (state) {

        // ------------------------------------------
        // PLAYING
        // ------------------------------------------

        case YT.PlayerState.PLAYING:

            playbackStarted = true;

            activationRequired = false;

            bufferingStartedAt = 0;

            pausedStartedAt = 0;

            lastProgressTime = Date.now();

            hideActivation();

            hideStatus();

            hideContinuity();

            broadcastLog(

                "Program playing:",

                currentEvent.title,

                "| Source:",

                getProgramSource(currentEvent)

            );

            break;


        // ------------------------------------------
        // BUFFERING
        // ------------------------------------------

        case YT.PlayerState.BUFFERING:

            pausedStartedAt = 0;

            if (!bufferingStartedAt) {

                bufferingStartedAt = Date.now();

            }

            break;


        // ------------------------------------------
        // ENDED
        // ------------------------------------------

        case YT.PlayerState.ENDED:

            playbackFinished = true;

            bufferingStartedAt = 0;

            pausedStartedAt = 0;

            showContinuity(
                "program_completed_early"
            );

            broadcastLog(

                "Program completed.",

                "Waiting for next scheduled airtime."

            );

            break;


        // ------------------------------------------
        // PAUSED
        // ------------------------------------------

        case YT.PlayerState.PAUSED:

            bufferingStartedAt = 0;

            if (

                playbackStarted &&

                !playbackFinished &&

                !activationRequired

            ) {

                if (!pausedStartedAt) {

                    pausedStartedAt = Date.now();

                    safePlayerCommand(

                        p => p.playVideo()

                    );

                }

            }

            break;

    }

}


// ======================================================
// YOUTUBE PLAYBACK ERRORS
// ======================================================

function onBroadcastPlayerError(event) {

    if (!isCurrentVideoEvent()) {

        return;

    }

    const reportedVideoId =
        safePlayerCommand(

            p => p.getVideoData()?.video_id

        );

    // Ignore identifiable callbacks belonging
    // to a different video.

    if (

        reportedVideoId &&

        reportedVideoId !== expectedVideoId

    ) {

        broadcastWarning(

            "Ignored mismatched video error.",

            reportedVideoId

        );

        return;

    }

    const code = Number(event.data);

    lastPlaybackError = code;

    broadcastWarning(

        "YouTube playback error:",

        code,

        "| Video:",

        expectedVideoId,

        "| Source:",

        getProgramSource(currentEvent)

    );

    const permanentErrors = [

        2,

        100,

        101,

        150,

        153

    ];

    if (permanentErrors.includes(code)) {

        failCurrentProgram(

            "video_unavailable",

            true

        );

        return;

    }

    recoverCurrentProgram(
        "youtube_error"
    );

}


// ======================================================
// AUTOPLAY BLOCKED
// ======================================================

function onBroadcastAutoplayBlocked() {

    if (

        !isCurrentVideoEvent() ||

        playbackFailed ||

        playbackFinished

    ) {

        return;

    }

    broadcastWarning(
        "Browser blocked automatic playback."
    );

    showActivation();

}


// ======================================================
// MANUAL ACTIVATION FALLBACK
// ======================================================

function activateBroadcastPlayback() {

    if (!playerReady) {

        return;

    }

    const event =
        findCurrentBroadcastEvent();

    if (!event || event.eventType !== "video") {

        hideActivation();

        checkBroadcastClock();

        return;

    }

    if (permanentPlaybackFailure) {

        hideActivation();

        showContinuity(
            "video_unavailable"
        );

        return;

    }

    const key =
        getBroadcastEventKey(event);

    if (key !== currentEventKey) {

        transitionToEvent(event);

        return;

    }

    activationRequired = false;

    playbackFailed = false;

    playbackFinished = false;

    recoveryAttempts = 0;

    lastRecoveryAt = 0;

    currentEvent = event;

    currentEventKey = key;

    hideActivation();

    startScheduledVideo(event);

}


// ======================================================
// YOUTUBE IFRAME API INITIALIZATION
// ======================================================

function onYouTubeIframeAPIReady() {

    if (youtubeApiInitialized) {

        return;

    }

    youtubeApiInitialized = true;

    player = new YT.Player("player", {

        width: "100%",

        height: "100%",

        playerVars: {

            autoplay: 1,

            controls: 0,

            playsinline: 1,

            rel: 0,

            fs: 0,

            enablejsapi: 1,

            origin: window.location.origin

        },

        events: {

            onReady:
                onBroadcastPlayerReady,

            onStateChange:
                onBroadcastPlayerStateChange,

            onError:
                onBroadcastPlayerError,

            onAutoplayBlocked:
                onBroadcastAutoplayBlocked

        }

    });

}


// ======================================================
// INTERNET RECOVERY
// ======================================================

window.addEventListener(

    "online",

    async () => {

        broadcastLog(
            "Internet connection restored."
        );

        await refreshBroadcastSchedule();

        checkBroadcastClock();

        if (

            isCurrentVideoEvent() &&

            playbackFailed &&

            !permanentPlaybackFailure

        ) {

            playbackFailed = false;

            recoveryAttempts = 0;

            lastRecoveryAt = 0;

            startScheduledVideo(currentEvent);

        }

    }

);

window.addEventListener(

    "offline",

    () => {

        broadcastWarning(

            "Internet connection lost.",

            "Retaining the last valid schedule."

        );

    }

);


// ======================================================
// VISIBILITY RECOVERY
// ======================================================

document.addEventListener(

    "visibilitychange",

    () => {

        if (

            document.visibilityState === "visible"

        ) {

            refreshBroadcastSchedule();

            checkBroadcastClock();

        }

    }

);


// ======================================================
// BROADCAST DIAGNOSTICS
// ======================================================

window.UNOTVBroadcast = {

    version: "3.1.5",

    getStatus() {

        const position = safePlayerCommand(

            p => p.getCurrentTime()

        );

        const expectedPosition =

            currentEvent?.eventType === "video"

                ? calculateProgramOffset(currentEvent)

                : null;

        return {

            version: "3.1.5",

            initialized: broadcastInitialized,

            playerReady,

            online: navigator.onLine,

            scheduleVersion:
                broadcastSchedule?.version || null,

            scheduleGeneratedAt:
                broadcastSchedule?.generatedAt || null,

            scheduledEvents:
                broadcastEvents.length,

            lastScheduleRefresh:
                lastScheduleRefresh

                    ? new Date(
                        lastScheduleRefresh
                    ).toISOString()

                    : null,

            lastScheduleError,

            currentProgram:
                currentEvent?.title || null,

            currentSource:
                getProgramSource(currentEvent),

            currentVideoId:
                currentEvent?.videoId || null,

            currentStartTime:
                currentEvent?.startTime || null,

            currentEndTime:
                currentEvent?.endTime || null,

            playbackStarted,

            playbackFinished,

            playbackFailed,

            permanentPlaybackFailure,

            activationRequired,

            recoveryAttempts,

            driftCorrections,

            expectedPosition,

            actualPosition:

                Number.isFinite(position)

                    ? position

                    : null,

            driftSeconds:

                Number.isFinite(position) &&

                expectedPosition !== null

                    ? Number(

                        (
                            expectedPosition - position
                        ).toFixed(2)

                    )

                    : null,

            continuityReason,

            lastPlaybackError

        };

    },

    refreshSchedule() {

        return refreshBroadcastSchedule();

    }

};


// ======================================================
// INITIALIZE BROADCAST
// ======================================================

async function initializeBroadcast() {

    if (broadcastInitialized) {

        return;

    }

    broadcastInitialized = true;

    continuity = new ContinuityController({

        boardUrl: "showcase.html",

        playerContainerId: "player-container"

    });

    continuity.initialize();

    const activationButton =
        broadcastElement("start-playback");

    if (activationButton) {

        activationButton.addEventListener(

            "click",

            activateBroadcastPlayback

        );

    }

    showContinuity(
        "broadcast_startup"
    );

    clockTimer = setInterval(

        checkBroadcastClock,

        BROADCAST_SETTINGS
            .clockCheckMilliseconds

    );

    refreshTimer = setInterval(

        refreshBroadcastSchedule,

        BROADCAST_SETTINGS
            .scheduleRefreshMilliseconds

    );

    await refreshBroadcastSchedule();

    checkBroadcastClock();

    broadcastLog(

        "UNO Television V3.1.5 initialized."

    );

    broadcastLog(

        "Internal and external programming supported."

    );

    broadcastLog(

        "Playback drift correction enabled."

    );

    broadcastLog(

        "Broadcast diagnostics available through",

        "UNOTVBroadcast.getStatus()"

    );

}


// ======================================================
// START BROADCAST SYSTEM
// ======================================================

if (document.readyState === "loading") {

    document.addEventListener(

        "DOMContentLoaded",

        initializeBroadcast,

        { once: true }

    );

} else {

    initializeBroadcast();

}

/* ======================================================
   END OF UNO TELEVISION BROADCAST PLAYBACK ENGINE
   VERSION 3.1.5
   ====================================================== */
