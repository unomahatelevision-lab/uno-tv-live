// ======================================================
// UNO TV V2 — LINEAR TELEVISION PLAYBACK WATCHDOG
// ======================================================

let watchdogTimer = null;
let monitoredProgramKey = null;

let lastPlaybackTime = null;
let lastProgressAt = Date.now();

let recoveryAttempts = 0;
let recoveryInProgress = false;
let healthySince = null;


// ======================================================
// RESET PLAYBACK MONITORING
// ======================================================

function resetWatchdog(resetAttempts = true) {

    lastPlaybackTime = null;
    lastProgressAt = Date.now();
    healthySince = null;

    if (resetAttempts) {
        recoveryAttempts = 0;
    }

}


// ======================================================
// START PLAYBACK WATCHDOG
// ======================================================

function startWatchdog() {

    if (watchdogTimer) {
        clearInterval(watchdogTimer);
    }

    const interval =
        config.playback.watchdogIntervalSeconds || 5;

    watchdogTimer = setInterval(
        checkPlaybackHealth,
        interval * 1000
    );

    console.log(
        "[UNO TV] Playback watchdog activated."
    );

}


// ======================================================
// MONITOR PLAYBACK HEALTH
// ======================================================

function checkPlaybackHealth() {

    if (
        !playerReady ||
        !player ||
        !engine ||
        !navigator.onLine ||
        recoveryInProgress
    ) {
        return;
    }

    try {

        const scheduledProgram =
            engine.getCurrentProgram();

        if (!scheduledProgram) {

            refreshSchedule();

            return;

        }

        const scheduledKey =
            getProgramKey(scheduledProgram);

        // Detect scheduled program transitions.

        if (
            scheduledKey !==
            getProgramKey(currentProgram)
        ) {

            resetWatchdog();

            tuneToCurrentProgram();

            return;

        }

        // Reset monitoring for each new program.

        if (
            monitoredProgramKey !== scheduledKey
        ) {

            monitoredProgramKey = scheduledKey;

            resetWatchdog();

        }

        // Autoplay retries are handled by player.js.

        if (autoplayBlocked) {

            scheduleAutoplayRetry();

            resetWatchdog(false);

            return;

        }

        // Do not repeatedly attempt unavailable videos.

        if (failedPrograms.has(scheduledKey)) {
            return;
        }

        const state =
            player.getPlayerState();

        const currentTime =
            player.getCurrentTime();

        const now = Date.now();

        // A completed program may finish slightly
        // before its scheduled end.

        if (state === YT.PlayerState.ENDED) {

            synchronizePlayback();

            return;

        }

        // Determine whether video playback is advancing.

        if (
            Number.isFinite(currentTime) &&
            (
                lastPlaybackTime === null ||
                currentTime > lastPlaybackTime + 0.25
            )
        ) {

            lastPlaybackTime = currentTime;

            lastProgressAt = now;

            if (state === YT.PlayerState.PLAYING) {

                if (healthySince === null) {
                    healthySince = now;
                }

                // Reset recovery attempts after
                // sustained healthy playback.

                if (now - healthySince >= 60000) {
                    recoveryAttempts = 0;
                }

            } else {

                healthySince = null;

            }

            return;

        }

        healthySince = null;

        const stalledSeconds =
            (now - lastProgressAt) / 1000;

        const timeout =
            state === YT.PlayerState.BUFFERING ||
            state === YT.PlayerState.PLAYING

                ? config.playback.bufferTimeoutSeconds

                : config.playback.startupTimeoutSeconds;

        if (stalledSeconds >= timeout) {

            recoverPlayback(
                `Playback stalled for ${
                    Math.round(stalledSeconds)
                } seconds`
            );

        }

    } catch (error) {

        console.warn(
            "[UNO TV] Watchdog monitoring error.",
            error
        );

    }

}


// ======================================================
// RECOVER SCHEDULED PLAYBACK
// ======================================================

function recoverPlayback(reason) {

    if (
        recoveryInProgress ||
        !navigator.onLine ||
        !playerReady ||
        !currentProgram
    ) {
        return;
    }

    recoveryInProgress = true;

    console.warn(
        `[UNO TV] Recovery initiated: ${reason}`
    );

    try {

        const scheduledProgram =
            engine.getCurrentProgram();

        if (!scheduledProgram) {

            refreshSchedule();

            return;

        }

        // If the schedule has advanced,
        // tune into the new program.

        if (
            getProgramKey(scheduledProgram) !==
            getProgramKey(currentProgram)
        ) {

            resetWatchdog();

            tuneToCurrentProgram(true);

            return;

        }

        const maximumRetries =
            config.playback.maximumRetries || 2;

        if (recoveryAttempts < maximumRetries) {

            recoveryAttempts++;

            console.log(
                `[UNO TV] Recovery attempt ${
                    recoveryAttempts
                } of ${maximumRetries}`
            );

            // Reload the currently scheduled program
            // at its correct broadcast position.

            tuneToCurrentProgram(true);

            resetWatchdog(false);

        } else {

            console.warn(
                "[UNO TV] Maximum recovery attempts reached."
            );

            // Preserve the broadcast schedule.
            // Temporarily stop attempting this program.

            failedPrograms.add(
                getProgramKey(currentProgram)
            );

            player.stopVideo();

            setStatus(
                "Programming will resume shortly."
            );

            resetWatchdog();

        }

    } catch (error) {

        console.error(
            "[UNO TV] Playback recovery failed.",
            error
        );

        resetWatchdog(false);

    } finally {

        recoveryInProgress = false;

    }

}


// ======================================================
// PLAYER INITIALIZATION WATCHDOG
// ======================================================

setTimeout(() => {

    if (
        !playerReady &&
        config?.playback?.reloadOnInitializationFailure !== false
    ) {

        console.warn(
            "[UNO TV] Player initialization timed out."
        );

        window.location.reload();

    }

}, 120000);


// ======================================================
// PAGE VISIBILITY RECOVERY
// ======================================================

document.addEventListener("visibilitychange", () => {

    if (
        document.visibilityState === "visible" &&
        playerReady &&
        engine
    ) {

        console.log(
            "[UNO TV] Display visibility restored."
        );

        synchronizePlayback();

    }

});
