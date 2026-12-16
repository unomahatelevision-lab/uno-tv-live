let watchdogTimer = null;
let monitoredVideoId = null;
let lastPlaybackTime = null;
let lastProgressAt = Date.now();
let retryCount = 0;
let recovering = false;
let offline = !navigator.onLine;


function resetWatchdog(resetRetries = true) {
    lastPlaybackTime = null;
    lastProgressAt = Date.now();

    if (resetRetries) {
        retryCount = 0;
    }
}


function startWatchdog() {
    if (watchdogTimer) {
        clearInterval(watchdogTimer);
    }

    watchdogTimer = setInterval(
        checkPlaybackHealth,
        5000
    );

    console.log("[UNO TV] Playback watchdog started.");
}


function checkPlaybackHealth() {
    if (
        !playerReady ||
        !player ||
        !currentVideo ||
        recovering ||
        offline ||
        !startButton.hidden
    ) {
        return;
    }

    try {
        const state = player.getPlayerState();
        const currentTime = player.getCurrentTime();
        const now = Date.now();

        if (monitoredVideoId !== currentVideo.id) {
            monitoredVideoId = currentVideo.id;
            resetWatchdog();
        }

        if (state === YT.PlayerState.ENDED) {
            return;
        }

        if (
            lastPlaybackTime === null ||
            currentTime > lastPlaybackTime + 0.25
        ) {
            lastPlaybackTime = currentTime;
            lastProgressAt = now;

            if (state === YT.PlayerState.PLAYING) {
                retryCount = 0;
            }

            return;
        }

        const stalledSeconds =
            (now - lastProgressAt) / 1000;

        const timeout =
            state === YT.PlayerState.BUFFERING ||
            state === YT.PlayerState.PLAYING
                ? config.playback.bufferTimeoutSeconds
                : config.playback.startupTimeoutSeconds;

        if (stalledSeconds >= timeout) {
            recoverPlayback(
                `No playback progress for ${Math.round(
                    stalledSeconds
                )} seconds`
            );
        }

    } catch (error) {
        console.warn(
            "[UNO TV] Watchdog check failed.",
            error
        );
    }
}


function recoverPlayback(reason) {
    if (recovering || !currentVideo || offline) {
        return;
    }

    recovering = true;

    const videoId = currentVideo.id;

    console.warn(
        `[UNO TV] Playback recovery: ${reason}`
    );

    try {
        if (
            retryCount <
            config.playback.maximumRetries
        ) {
            retryCount++;

            const position =
                player.getCurrentTime() || 0;

            console.log(
                `[UNO TV] Recovery attempt ${retryCount}`
            );

            player.loadVideoById({
                videoId: videoId,
                startSeconds: Math.max(0, position - 2)
            });

            player.setVolume(config.playback.volume);

            if (!config.playback.muted) {
                player.unMute();
            }

            player.playVideo();

            resetWatchdog(false);

        } else {
            console.warn(
                "[UNO TV] Skipping problematic video."
            );

            failedVideos.add(videoId);

            resetWatchdog();

            playNextVideo();
        }

    } catch (error) {
        console.error(
            "[UNO TV] Recovery failed.",
            error
        );

        failedVideos.add(videoId);

        resetWatchdog();

        playNextVideo();

    } finally {
        recovering = false;
    }
}


window.addEventListener("offline", () => {
    offline = true;

    console.warn("[UNO TV] Internet connection lost.");

    setStatus("Waiting for internet connection...");
});


window.addEventListener("online", () => {
    offline = false;

    console.log("[UNO TV] Internet connection restored.");

    setStatus("");

    resetWatchdog();

    if (playerReady && currentVideo) {
        recoverPlayback("Internet connection restored");
    } else {
        window.location.reload();
    }
});


setTimeout(() => {
    if (!playerReady) {
        console.warn(
            "[UNO TV] Player initialization timed out."
        );

        window.location.reload();
    }
}, 120000);
