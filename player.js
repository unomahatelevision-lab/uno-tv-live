// ======================================================
// UNO TV V2 — LINEAR TELEVISION PLAYBACK CONTROLLER
// ======================================================

let player = null;
let engine = null;
let config = null;
let currentProgram = null;

let playerReady = false;
let autoplayBlocked = false;
let scheduleRefreshTimer = null;
let synchronizationTimer = null;
let autoplayRetryTimer = null;
let lastTuneAt = 0;
let refreshingSchedule = false;

const failedPrograms = new Set();

const statusElement = document.getElementById("status");


// ======================================================
// STATUS DISPLAY
// ======================================================

function setStatus(message = "") {

    statusElement.textContent = message;
    statusElement.hidden = !message;

}


// ======================================================
// JSON DATA RETRIEVAL
// ======================================================

async function fetchJSON(filename) {

    const response = await fetch(
        `${filename}?t=${Date.now()}`,
        { cache: "no-store" }
    );

    if (!response.ok) {
        throw new Error(
            `Unable to load ${filename}: ${response.status}`
        );
    }

    return response.json();

}


// ======================================================
// BROADCAST INITIALIZATION
// ======================================================

async function initializeBroadcast() {

    try {

        setStatus("Connecting to UNO Television...");

        const [settings, schedule] = await Promise.all([
            fetchJSON("config.json"),
            fetchJSON("schedule.json")
        ]);

        config = settings;

        engine = new ProgrammingEngine(
            config,
            schedule
        );

        console.log("[UNO TV] Broadcast initialized.");

        console.log(
            `[UNO TV] Schedule coverage: ${
                engine.getRemainingScheduleHours().toFixed(1)
            } hours`
        );

        createPlayer();

    } catch (error) {

        console.error(
            "[UNO TV] Initialization failed.",
            error
        );

        setStatus("Connecting to broadcast...");

        setTimeout(
            initializeBroadcast,
            30000
        );

    }

}


// ======================================================
// YOUTUBE PLAYER CREATION
// ======================================================

function createPlayer() {

    player = new YT.Player("player", {

        width: "100%",
        height: "100%",

        playerVars: {

            autoplay: 1,

            controls: config.playback.controls ? 1 : 0,

            playsinline: 1,

            rel: 0,

            fs: 0,

            iv_load_policy: 3,

            origin: window.location.origin

        },

        events: {

            onReady: onPlayerReady,

            onStateChange: onPlayerStateChange,

            onError: onPlayerError,

            onAutoplayBlocked: onAutoplayBlocked

        }

    });

}


// ======================================================
// AUDIO CONFIGURATION
// ======================================================

function configureAudio() {

    if (!playerReady || !player) {
        return;
    }

    player.setVolume(
        config.playback.volume
    );

    if (config.playback.muted) {

        player.mute();

    } else {

        player.unMute();

    }

}


// ======================================================
// PLAYER READY
// ======================================================

function onPlayerReady(event) {

    playerReady = true;

    configureAudio();

    console.log(
        "[UNO TV] Television player ready."
    );

    // Tune into the currently scheduled program.

    tuneToCurrentProgram(true);

    // Maintain synchronization with the broadcast clock.

    startSynchronization();

    // Automatically retrieve updated schedules.

    startScheduleRefresh();

    // Activate automatic playback health monitoring.

    startWatchdog();

}


// ======================================================
// UNIQUE SCHEDULED PROGRAM IDENTIFIER
// ======================================================

function getProgramKey(program) {

    if (!program) {
        return null;
    }

    return `${program.videoId}:${program.startTime}`;

}


// ======================================================
// TUNE INTO CURRENTLY SCHEDULED PROGRAM
// ======================================================

function tuneToCurrentProgram(force = false) {

    if (!playerReady || !engine) {
        return;
    }

    const now = Date.now();

    const scheduledProgram =
        engine.getCurrentProgram(now);

    if (!scheduledProgram) {

        setStatus(
            "Waiting for updated programming..."
        );

        refreshSchedule();

        return;

    }

    const scheduledKey =
        getProgramKey(scheduledProgram);

    if (failedPrograms.has(scheduledKey)) {

        setStatus(
            "Temporarily unavailable. Broadcast will resume."
        );

        return;

    }

    const currentKey =
        getProgramKey(currentProgram);

    if (
        !force &&
        scheduledKey === currentKey
    ) {
        return;
    }

    // Cancel any outstanding autoplay retry
    // associated with the previous program.

    if (autoplayRetryTimer) {

        clearTimeout(autoplayRetryTimer);

        autoplayRetryTimer = null;

    }

    currentProgram = scheduledProgram;

    lastTuneAt = Date.now();

    autoplayBlocked = false;

    const playbackPosition =
        config.playback.joinProgramInProgress

            ? engine.getPlaybackPosition(
                currentProgram,
                now
            )

            : 0;

    console.log(
        `[UNO TV] Tuning to: ${currentProgram.title}`
    );

    console.log(
        `[UNO TV] Playback position: ${
            Math.round(playbackPosition)
        } seconds`
    );

    setStatus("");

    configureAudio();

    player.loadVideoById({

        videoId: currentProgram.videoId,

        startSeconds: playbackPosition

    });

}


// ======================================================
// CLOCK-BASED SYNCHRONIZATION
// ======================================================

function startSynchronization() {

    if (synchronizationTimer) {

        clearInterval(
            synchronizationTimer
        );

    }

    synchronizationTimer = setInterval(
        synchronizePlayback,
        5000
    );

    console.log(
        "[UNO TV] Clock synchronization enabled."
    );

}


function synchronizePlayback() {

    if (
        !playerReady ||
        !player ||
        !engine ||
        !navigator.onLine
    ) {
        return;
    }

    const scheduledProgram =
        engine.getCurrentProgram();

    if (!scheduledProgram) {

        refreshSchedule();

        return;

    }

    // Change programs when the broadcast schedule advances.

    if (
        getProgramKey(scheduledProgram) !==
        getProgramKey(currentProgram)
    ) {

        tuneToCurrentProgram();

        return;

    }

    if (
        !config.playback.synchronizeToSchedule ||
        autoplayBlocked ||
        failedPrograms.has(
            getProgramKey(currentProgram)
        )
    ) {
        return;
    }

    try {

        const state =
            player.getPlayerState();

        if (
            state !== YT.PlayerState.PLAYING
        ) {
            return;
        }

        // Allow playback to stabilize after tuning.

        if (
            Date.now() - lastTuneAt < 15000
        ) {
            return;
        }

        const videoData = player.getVideoData();

        if (
            videoData.video_id !==
            currentProgram.videoId
        ) {
            return;
        }

        const expectedPosition =
            engine.getPlaybackPosition(
                currentProgram
            );

        const actualPosition =
            player.getCurrentTime();

        const difference = Math.abs(
            expectedPosition - actualPosition
        );

        const tolerance =
            config.playback
                .synchronizationToleranceSeconds;

        if (difference > tolerance) {

            console.log(
                `[UNO TV] Correcting playback drift: ${
                    Math.round(difference)
                } seconds`
            );

            player.seekTo(
                expectedPosition,
                true
            );

        }

    } catch (error) {

        console.warn(
            "[UNO TV] Synchronization error.",
            error
        );

    }

}


// ======================================================
// PLAYER STATE MONITORING
// ======================================================

function onPlayerStateChange(event) {

    switch (event.data) {

        case YT.PlayerState.PLAYING:

            autoplayBlocked = false;

            setStatus("");

            configureAudio();

            if (autoplayRetryTimer) {

                clearTimeout(
                    autoplayRetryTimer
                );

                autoplayRetryTimer = null;

            }

            console.log(
                "[UNO TV] Broadcast playing."
            );

            break;


        case YT.PlayerState.ENDED:

            console.log(
                "[UNO TV] Program completed."
            );

            // Tune into the next program when its
            // scheduled start time arrives.

            synchronizePlayback();

            break;


        case YT.PlayerState.BUFFERING:

            console.log(
                "[UNO TV] Buffering..."
            );

            break;


        case YT.PlayerState.PAUSED:

            console.log(
                "[UNO TV] Playback paused."
            );

            break;

    }

}


// ======================================================
// PLAYBACK ERROR HANDLING
// ======================================================

function onPlayerError(event) {

    console.error(
        "[UNO TV] YouTube playback error:",
        event.data
    );

    if (currentProgram) {

        failedPrograms.add(
            getProgramKey(currentProgram)
        );

    }

    setStatus(
        "Program temporarily unavailable."
    );

    // Preserve the shared television schedule.
    // The next scheduled program will load
    // automatically at its start time.

}


// ======================================================
// AUTOPLAY RESTRICTION HANDLING
// ======================================================

function onAutoplayBlocked() {

    autoplayBlocked = true;

    console.warn(
        "[UNO TV] Automatic playback blocked."
    );

    setStatus(
        "Connecting to live broadcast..."
    );

    scheduleAutoplayRetry();

}


function scheduleAutoplayRetry() {

    if (autoplayRetryTimer) {
        return;
    }

    autoplayRetryTimer = setTimeout(() => {

        autoplayRetryTimer = null;

        if (
            !playerReady ||
            !autoplayBlocked
        ) {
            return;
        }

        if (!navigator.onLine) {

            scheduleAutoplayRetry();

            return;

        }

        console.log(
            "[UNO TV] Retrying automatic playback."
        );

        configureAudio();

        player.playVideo();

        if (autoplayBlocked) {

            scheduleAutoplayRetry();

        }

    }, 15000);

}


// ======================================================
// AUTOMATIC SCHEDULE REFRESH
// ======================================================

function startScheduleRefresh() {

    if (scheduleRefreshTimer) {

        clearInterval(
            scheduleRefreshTimer
        );

    }

    scheduleRefreshTimer = setInterval(

        refreshSchedule,

        config.playback.scheduleRefreshMinutes *
            60000

    );

    console.log(
        "[UNO TV] Automatic schedule refresh enabled."
    );

}


async function refreshSchedule() {

    if (
        refreshingSchedule ||
        !engine
    ) {
        return;
    }

    refreshingSchedule = true;

    try {

        const schedule = await fetchJSON(
            "schedule.json"
        );

        engine.updateSchedule(schedule);

        // Remove failed program records that are
        // no longer present in the active schedule.

        const validProgramKeys = new Set(
            engine.programs.map(
                program => getProgramKey(program)
            )
        );

        for (const key of failedPrograms) {

            if (!validProgramKeys.has(key)) {

                failedPrograms.delete(key);

            }

        }

        console.log(
            "[UNO TV] Programming schedule refreshed."
        );

        if (playerReady) {

            tuneToCurrentProgram();

        }

    } catch (error) {

        console.warn(
            "[UNO TV] Schedule refresh failed.",
            error
        );

    } finally {

        refreshingSchedule = false;

    }

}


// ======================================================
// INTERNET CONNECTION RECOVERY
// ======================================================

window.addEventListener("offline", () => {

    console.warn(
        "[UNO TV] Internet connection lost."
    );

    setStatus(
        "Waiting for internet connection..."
    );

});


window.addEventListener("online", async () => {

    console.log(
        "[UNO TV] Internet connection restored."
    );

    await refreshSchedule();

    if (playerReady) {

        tuneToCurrentProgram(true);

    } else {

        window.location.reload();

    }

});


// ======================================================
// YOUTUBE API INITIALIZATION CALLBACK
// ======================================================

window.onYouTubeIframeAPIReady = function () {

    initializeBroadcast();

};
