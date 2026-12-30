
// ======================================================
// UNO TELEVISION
// VERSION 3.0 — AUTOMATED BROADCAST PLAYBACK
// ======================================================

const BROADCAST_SETTINGS = {

    scheduleUrl: "schedule.json",

    scheduleRefreshMilliseconds: 60000,

    clockCheckMilliseconds: 500,

    startupTimeoutMilliseconds: 20000,

    bufferingTimeoutMilliseconds: 20000,

    recoveryCooldownMilliseconds: 10000,

    maximumRecoveryAttempts: 3,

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

let lastRecoveryAt = 0;

let recoveryAttempts = 0;

let playbackStarted = false;

let playbackFinished = false;

let playbackFailed = false;

let activationRequired = false;

let lastPlayerState = null;

let lastProgressTime = 0;

let lastVideoPosition = -1;

let expectedVideoId = null;

let youtubeApiInitialized = false;

let broadcastInitialized = false;


// ======================================================
// DOM UTILITIES
// ======================================================

function broadcastElement(id) {

    return document.getElementById(id);

}


function setStatus(message) {

    broadcastElement("status-message").textContent =
        message;

    broadcastElement("status-overlay").hidden =
        false;

}


function hideStatus() {

    broadcastElement("status-overlay").hidden =
        true;

}


function hideActivation() {

    broadcastElement("activation-overlay").hidden =
        true;

}


function showActivation() {

    activationRequired = true;

    hideStatus();

    broadcastElement("activation-overlay").hidden =
        false;

}


// ======================================================
// LOGGING
// ======================================================

function broadcastLog(...messages) {

    console.log("[UNO TV BROADCAST]", ...messages);

}


// ======================================================
// SCHEDULE RETRIEVAL
// ======================================================

async function refreshBroadcastSchedule() {

    if (scheduleRefreshing) {

        return;

    }

    scheduleRefreshing = true;

    try {

        const response = await fetch(

            `${BROADCAST_SETTINGS.scheduleUrl}?t=${Date.now()}`,

            {
                cache: "no-store"
            }

        );

        if (!response.ok) {

            throw new Error(
                `Schedule request failed: ${response.status}`
            );

        }

        const schedule = await response.json();

        if (!Array.isArray(schedule.programs)) {

            throw new Error(
                "Invalid broadcast schedule."
            );

        }

        if (
            broadcastSchedule &&
            broadcastSchedule.generatedAt ===
                schedule.generatedAt
        ) {

            return;

        }

        const events = schedule.programs

            .map(event => ({

                ...event,

                startTimestamp:
                    Date.parse(event.startTime),

                endTimestamp:
                    Date.parse(event.endTime)

            }))

            .filter(event =>

                Number.isFinite(event.startTimestamp) &&

                Number.isFinite(event.endTimestamp) &&

                event.endTimestamp > event.startTimestamp &&

                (
                    event.eventType === "filler" ||

                    (
                        event.eventType === "video" &&
                        event.videoId
                    )
                )

            )

            .sort((a, b) =>

                a.startTimestamp - b.startTimestamp

            );

        if (!events.length) {

            throw new Error(
                "No valid broadcast events found."
            );

        }

        broadcastSchedule = schedule;

        broadcastEvents = events;

        broadcastLog(

            "Schedule loaded:",

            events.length,

            "events"

        );

        checkBroadcastClock();

    } catch (error) {

        console.warn(

            "[UNO TV BROADCAST] Schedule refresh failed.",

            error

        );

        // Retain the last valid schedule during
        // temporary internet interruptions.

        if (!broadcastEvents.length) {

            showContinuity("schedule_unavailable");

        }

    } finally {

        scheduleRefreshing = false;

    }

}


// ======================================================
// FIND CURRENT BROADCAST EVENT
// ======================================================

function findCurrentBroadcastEvent(now = Date.now()) {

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

        event.startTime,

        event.endTime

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

        console.warn(

            "[UNO TV BROADCAST] Player command failed.",

            error

        );

    }

}


function stopCurrentVideo() {

    safePlayerCommand(p => {

        p.stopVideo();

    });

}


function pauseCurrentVideo() {

    safePlayerCommand(p => {

        p.pauseVideo();

    });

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

    continuity.show(reason);

}


function hideContinuity() {

    if (continuity) {

        continuity.hide();

    }

}


// ======================================================
// RESET EVENT PLAYBACK STATE
// ======================================================

function resetPlaybackState() {

    playbackRequestedAt = 0;

    bufferingStartedAt = 0;

    lastRecoveryAt = 0;

    recoveryAttempts = 0;

    playbackStarted = false;

    playbackFinished = false;

    playbackFailed = false;

    activationRequired = false;

    lastPlayerState = null;

    lastProgressTime = Date.now();

    lastVideoPosition = -1;

    expectedVideoId = null;

}


// ======================================================
// CALCULATE LIVE PROGRAM POSITION
// ======================================================

function calculateProgramOffset(event) {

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
// START SCHEDULED YOUTUBE VIDEO
// ======================================================

function startScheduledVideo(event) {

    if (!event || event.eventType !== "video") {

        return;

    }

    if (!playerReady) {

        showContinuity("waiting_for_player");

        return;

    }

    if (Date.now() >= event.endTimestamp) {

        checkBroadcastClock();

        return;

    }

    expectedVideoId = event.videoId;

    playbackRequestedAt = Date.now();

    playbackStarted = false;

    playbackFinished = false;

    playbackFailed = false;

    bufferingStartedAt = 0;

    lastProgressTime = Date.now();

    lastVideoPosition = -1;

    const offset = calculateProgramOffset(event);

    showContinuity("loading_next_program");

    broadcastLog(

        "Starting program:",

        event.title,

        "Offset:",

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

    currentEventKey = getBroadcastEventKey(event);

    resetPlaybackState();

    hideActivation();

    if (!event) {

        stopCurrentVideo();

        showContinuity("schedule_gap");

        return;

    }

    broadcastLog(

        "Broadcast event:",

        event.eventType,

        event.title

    );

    if (event.eventType === "filler") {

        stopCurrentVideo();

        showContinuity("scheduled_filler");

        return;

    }

    if (event.eventType === "video") {

        startScheduledVideo(event);

    }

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

        return data.video_id === expectedVideoId;

    } catch {

        return false;

    }

}


// ======================================================
// PLAYBACK RECOVERY
// ======================================================

function recoverCurrentProgram(reason) {

    if (

        !currentEvent ||

        currentEvent.eventType !== "video" ||

        playbackFinished ||

        playbackFailed ||

        activationRequired

    ) {

        return;

    }

    const now = Date.now();

    if (now >= currentEvent.endTimestamp) {

        checkBroadcastClock();

        return;

    }

    if (

        now - lastRecoveryAt <

        BROADCAST_SETTINGS.recoveryCooldownMilliseconds

    ) {

        return;

    }

    if (

        recoveryAttempts >=

        BROADCAST_SETTINGS.maximumRecoveryAttempts

    ) {

        playbackFailed = true;

        stopCurrentVideo();

        showContinuity("recovery_attempts_exhausted");

        return;

    }

    recoveryAttempts++;

    lastRecoveryAt = now;

    broadcastLog(

        "Playback recovery:",

        reason,

        "Attempt:",

        recoveryAttempts

    );

    startScheduledVideo(currentEvent);

}


// ======================================================
// PLAYBACK HEALTH MONITORING
// ======================================================

function monitorPlaybackHealth() {

    if (

        !playerReady ||

        !currentEvent ||

        currentEvent.eventType !== "video" ||

        playbackFinished ||

        playbackFailed ||

        activationRequired

    ) {

        return;

    }

    const now = Date.now();

    if (

        !playbackStarted &&

        playbackRequestedAt > 0 &&

        now - playbackRequestedAt >

            BROADCAST_SETTINGS.startupTimeoutMilliseconds

    ) {

        recoverCurrentProgram("startup_timeout");

        return;

    }

    if (

        bufferingStartedAt > 0 &&

        now - bufferingStartedAt >

            BROADCAST_SETTINGS.bufferingTimeoutMilliseconds

    ) {

        recoverCurrentProgram("buffering_timeout");

        return;

    }

    if (

        playbackStarted &&

        lastPlayerState === YT.PlayerState.PLAYING

    ) {

        const position = safePlayerCommand(

            p => p.getCurrentTime()

        );

        if (Number.isFinite(position)) {

            if (

                Math.abs(position - lastVideoPosition) >

                0.1

            ) {

                lastVideoPosition = position;

                lastProgressTime = now;

            }

            if (

                now - lastProgressTime >

                BROADCAST_SETTINGS.bufferingTimeoutMilliseconds

            ) {

                recoverCurrentProgram("playback_stalled");

            }

        }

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

    const event = findCurrentBroadcastEvent(now);

    const key = getBroadcastEventKey(event);

    if (key !== currentEventKey) {

        transitionToEvent(event);

        return;

    }

    if (!event) {

        showContinuity("schedule_gap");

        return;

    }

    if (event.eventType === "filler") {

        showContinuity("scheduled_filler");

        return;

    }

    if (playbackFinished) {

        showContinuity("program_completed_early");

        return;

    }

    if (playbackFailed) {

        showContinuity("program_unavailable");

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

    broadcastLog("YouTube player ready.");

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

        !currentEvent ||

        currentEvent.eventType !== "video" ||

        playbackFailed ||

        playbackFinished ||

        Date.now() >= currentEvent.endTimestamp

    ) {

        return;

    }

    const state = event.data;

    if (!isExpectedVideo()) {

        return;

    }

    lastPlayerState = state;

    switch (state) {

        case YT.PlayerState.PLAYING:

            playbackStarted = true;

            activationRequired = false;

            bufferingStartedAt = 0;

            lastProgressTime = Date.now();

            hideActivation();

            hideStatus();

            hideContinuity();

            broadcastLog("Program playing.");

            break;


        case YT.PlayerState.BUFFERING:

            if (!bufferingStartedAt) {

                bufferingStartedAt = Date.now();

            }

            break;


        case YT.PlayerState.ENDED:

            playbackFinished = true;

            bufferingStartedAt = 0;

            showContinuity("program_completed_early");

            broadcastLog(

                "Program completed. Waiting for next airtime."

            );

            break;


        case YT.PlayerState.PAUSED:

            if (

                playbackStarted &&

                !playbackFinished &&

                !activationRequired

            ) {

                safePlayerCommand(

                    p => p.playVideo()

                );

            }

            break;

    }

}


// ======================================================
// YOUTUBE PLAYBACK ERRORS
// ======================================================

function onBroadcastPlayerError(event) {

    if (

        !currentEvent ||

        currentEvent.eventType !== "video" ||

        !expectedVideoId

    ) {

        return;

    }

    broadcastLog(

        "YouTube playback error:",

        event.data

    );

    const permanentErrors = [

        2,

        100,

        101,

        150,

        153

    ];

    if (permanentErrors.includes(event.data)) {

        playbackFailed = true;

        stopCurrentVideo();

        showContinuity("video_unavailable");

        return;

    }

    recoverCurrentProgram("youtube_error");

}


// ======================================================
// AUTOPLAY BLOCKED
// ======================================================

function onBroadcastAutoplayBlocked() {

    if (

        !currentEvent ||

        currentEvent.eventType !== "video"

    ) {

        return;

    }

    broadcastLog("Browser blocked automatic playback.");

    showActivation();

}


// ======================================================
// MANUAL ACTIVATION FALLBACK
// ======================================================

function activateBroadcastPlayback() {

    if (!playerReady) {

        return;

    }

    const event = findCurrentBroadcastEvent();

    if (!event || event.eventType !== "video") {

        hideActivation();

        checkBroadcastClock();

        return;

    }

    activationRequired = false;

    playbackFailed = false;

    playbackFinished = false;

    recoveryAttempts = 0;

    currentEvent = event;

    currentEventKey = getBroadcastEventKey(event);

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

window.addEventListener("online", async () => {

    broadcastLog("Internet connection restored.");

    await refreshBroadcastSchedule();

    if (

        currentEvent &&

        currentEvent.eventType === "video" &&

        playbackFailed

    ) {

        playbackFailed = false;

        recoveryAttempts = 0;

        startScheduledVideo(currentEvent);

    }

});


// ======================================================
// VISIBILITY RECOVERY
// ======================================================

document.addEventListener("visibilitychange", () => {

    if (document.visibilityState === "visible") {

        refreshBroadcastSchedule();

        checkBroadcastClock();

    }

});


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

    broadcastElement("start-playback")

        .addEventListener(

            "click",

            activateBroadcastPlayback

        );

    showContinuity("broadcast_startup");

    clockTimer = setInterval(

        checkBroadcastClock,

        BROADCAST_SETTINGS.clockCheckMilliseconds

    );

    refreshTimer = setInterval(

        refreshBroadcastSchedule,

        BROADCAST_SETTINGS.scheduleRefreshMilliseconds

    );

    await refreshBroadcastSchedule();

    checkBroadcastClock();

    broadcastLog("Broadcast system initialized.");

}


// ======================================================
// START BROADCAST SYSTEM
// ======================================================

if (document.readyState === "loading") {

    document.addEventListener(

        "DOMContentLoaded",

        initializeBroadcast

    );

} else {

    initializeBroadcast();

}
