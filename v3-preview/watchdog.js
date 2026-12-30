
// ======================================================
// UNO TELEVISION
// VERSION 3.0 — BROADCAST WATCHDOG
// ======================================================

(() => {

    "use strict";

    const SETTINGS = {

        checkIntervalMilliseconds: 5000,

        scheduleRetryMilliseconds: 60000,

        apiStartupTimeoutMilliseconds: 45000,

        reloadCooldownMilliseconds: 300000,

        maximumReloadsPerHour: 3,

        reloadHistoryKey: "uno_tv_watchdog_reloads"

    };


    let lastScheduleRetry = 0;

    let lastReportedStatus = "";

    let watchdogTimer = null;

    let initializedAt = Date.now();

    let lastReloadAttempt = 0;


    // ==================================================
    // LOGGING
    // ==================================================

    function log(...messages) {

        console.log(

            "[UNO TV WATCHDOG]",

            ...messages

        );

    }


    function reportStatus(status) {

        if (status === lastReportedStatus) {

            return;

        }

        lastReportedStatus = status;

        log(status);

    }


    // ==================================================
    // RELOAD HISTORY
    // ==================================================

    function getReloadHistory() {

        try {

            const stored = JSON.parse(

                sessionStorage.getItem(
                    SETTINGS.reloadHistoryKey
                ) || "[]"

            );

            const cutoff = Date.now() - 3600000;

            return Array.isArray(stored)

                ? stored.filter(timestamp =>

                    Number.isFinite(timestamp) &&

                    timestamp > cutoff

                )

                : [];

        } catch {

            return null;

        }

    }


    function requestReload(reason) {

        const now = Date.now();

        const history = getReloadHistory();

        if (history === null) {

            log(
                "Reload skipped: session storage unavailable."
            );

            return;

        }

        const lastReload = Math.max(

            lastReloadAttempt,

            ...history,

            0

        );

        if (

            now - lastReload <

            SETTINGS.reloadCooldownMilliseconds

        ) {

            return;

        }

        if (

            history.length >=

            SETTINGS.maximumReloadsPerHour

        ) {

            reportStatus(
                "Automatic reload limit reached."
            );

            return;

        }

        history.push(now);

        try {

            sessionStorage.setItem(

                SETTINGS.reloadHistoryKey,

                JSON.stringify(history)

            );

        } catch {

            return;

        }

        lastReloadAttempt = now;

        log("Reloading broadcast:", reason);

        window.location.reload();

    }


    // ==================================================
    // SCHEDULE AVAILABILITY
    // ==================================================

    function retrySchedule() {

        const now = Date.now();

        if (

            now - lastScheduleRetry <

            SETTINGS.scheduleRetryMilliseconds

        ) {

            return;

        }

        lastScheduleRetry = now;

        if (

            typeof refreshBroadcastSchedule === "function"

        ) {

            log("Requesting schedule refresh.");

            refreshBroadcastSchedule();

        }

    }


    // ==================================================
    // BROADCAST HEALTH CHECK
    // ==================================================

    function checkBroadcastHealth() {

        if (!navigator.onLine) {

            reportStatus("Internet connection unavailable.");

            return;

        }


        // ----------------------------------------------
        // WAIT FOR BROADCAST INITIALIZATION
        // ----------------------------------------------

        if (

            typeof broadcastInitialized === "undefined" ||

            !broadcastInitialized

        ) {

            reportStatus(
                "Waiting for broadcast initialization."
            );

            if (

                Date.now() - initializedAt >

                SETTINGS.apiStartupTimeoutMilliseconds

            ) {

                requestReload(
                    "broadcast_initialization_timeout"
                );

            }

            return;

        }


        // ----------------------------------------------
        // VERIFY SCHEDULE
        // ----------------------------------------------

        if (

            typeof broadcastEvents === "undefined" ||

            !broadcastEvents.length

        ) {

            reportStatus("Broadcast schedule unavailable.");

            retrySchedule();

            return;

        }


        // ----------------------------------------------
        // IDENTIFY CURRENT EVENT
        // ----------------------------------------------

        const event =

            typeof findCurrentBroadcastEvent === "function"

                ? findCurrentBroadcastEvent()

                : null;

        if (!event) {

            reportStatus("No active scheduled event.");

            retrySchedule();

            return;

        }


        // ----------------------------------------------
        // INTENTIONAL PROGRAMMING BOARD
        // ----------------------------------------------

        if (event.eventType === "filler") {

            reportStatus(
                "Healthy — scheduled programming board."
            );

            return;

        }


        // ----------------------------------------------
        // AUTOPLAY RESTRICTIONS
        // ----------------------------------------------

        if (

            typeof activationRequired !== "undefined" &&

            activationRequired

        ) {

            reportStatus(
                "Browser requires playback activation."
            );

            return;

        }


        // ----------------------------------------------
        // VERIFY YOUTUBE API
        // ----------------------------------------------

        if (

            typeof playerReady === "undefined" ||

            !playerReady

        ) {

            reportStatus("Waiting for YouTube player.");

            if (

                Date.now() - initializedAt >

                SETTINGS.apiStartupTimeoutMilliseconds

            ) {

                requestReload(
                    "youtube_api_startup_timeout"
                );

            }

            return;

        }


        // ----------------------------------------------
        // EARLY PROGRAM COMPLETION
        // ----------------------------------------------

        if (

            typeof playbackFinished !== "undefined" &&

            playbackFinished

        ) {

            reportStatus(
                "Healthy — program completed early."
            );

            return;

        }


        // ----------------------------------------------
        // UNAVAILABLE PROGRAM
        // ----------------------------------------------

        if (

            typeof playbackFailed !== "undefined" &&

            playbackFailed

        ) {

            reportStatus(
                "Program unavailable — continuity board active."
            );

            return;

        }


        // ----------------------------------------------
        // BUFFERING
        // ----------------------------------------------

        if (

            typeof bufferingStartedAt !== "undefined" &&

            bufferingStartedAt > 0

        ) {

            reportStatus(
                "Video buffering — player managing recovery."
            );

            return;

        }


        // ----------------------------------------------
        // NORMAL PLAYBACK
        // ----------------------------------------------

        if (

            typeof playbackStarted !== "undefined" &&

            playbackStarted

        ) {

            reportStatus("Healthy — program airing.");

            return;

        }


        // ----------------------------------------------
        // PROGRAM STARTUP
        // ----------------------------------------------

        reportStatus(
            "Waiting for scheduled video playback."
        );

    }


    // ==================================================
    // INTERNET RECOVERY
    // ==================================================

    window.addEventListener("online", () => {

        log("Internet connection restored.");

        checkBroadcastHealth();

    });


    window.addEventListener("offline", () => {

        reportStatus("Internet connection interrupted.");

    });


    // ==================================================
    // VISIBILITY RECOVERY
    // ==================================================

    document.addEventListener("visibilitychange", () => {

        if (document.visibilityState === "visible") {

            checkBroadcastHealth();

        }

    });


    // ==================================================
    // INITIALIZE WATCHDOG
    // ==================================================

    function initializeWatchdog() {

        if (watchdogTimer !== null) {

            return;

        }

        initializedAt = Date.now();

        watchdogTimer = setInterval(

            checkBroadcastHealth,

            SETTINGS.checkIntervalMilliseconds

        );

        log("V3 broadcast watchdog initialized.");

    }


    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            initializeWatchdog

        );

    } else {

        initializeWatchdog();

    }

})();
