
/* =====================================================
   UNO TELEVISION
   VERSION 3.1.5 — MANUAL PROGRAMMING MANAGEMENT

   External YouTube programming support
   External video library synchronization
   Manual programming draft management
   ===================================================== */

(() => {

    "use strict";

    const $ = id => document.getElementById(id);

    const TIMEZONE = "America/Chicago";

    const state = {
        original: null,
        draft: null,
        externalOriginal: null,
        externalDraft: null,
        schedule: null,
        catalog: new Map(),
        series: [],
        episodes: {},
        selectedVideo: null,
        selectedValidation: null,
        initialized: false,
        dirty: false,
        validatedSignature: null,
        lookupGeneration: 0,
        refreshing: false,
        dataAvailable: false
    };


    // ==================================================
    // GENERAL UTILITIES
    // ==================================================

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function element(tag, className, text) {

        const node = document.createElement(tag);

        if (className) {
            node.className = className;
        }

        if (text !== undefined) {
            node.textContent = text;
        }

        return node;

    }

    function notify(message, type = "information") {

        const container = $("admin-notifications");

        if (!container) {
            return;
        }

        const notice = element(
            "div",
            `notification ${type}`,
            message
        );

        container.appendChild(notice);

        setTimeout(() => notice.remove(), 5000);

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

    function formatDateTime(timestamp) {

        return new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: TIMEZONE,
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit",
                hour12: true
            }
        ).format(new Date(timestamp)) + " CT";

    }

    function localDate(timestamp = Date.now()) {

        const date = new Date(timestamp);

        if (!Number.isFinite(date.getTime())) {
            return "";
        }

        const parts = new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: TIMEZONE,
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }
        ).formatToParts(date);

        const get = type =>
            parts.find(part => part.type === type)?.value;

        return `${get("year")}-${get("month")}-${get("day")}`;

    }

    function createId() {

        return "manual-" + crypto.randomUUID();

    }

    function validDuration(video) {

        return Boolean(
            video &&
            Number.isFinite(Number(video.duration)) &&
            Number(video.duration) > 0
        );

    }


    // ==================================================
    // CENTRAL TIME CONVERSION
    // ==================================================

    const centralFormatter = new Intl.DateTimeFormat(
        "en-GB",
        {
            timeZone: TIMEZONE,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23"
        }
    );

    function centralTimeToTimestamp(date, time) {

        if (
            !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !/^\d{2}:\d{2}$/.test(time)
        ) {

            throw new Error(
                "Invalid broadcast date or time."
            );

        }

        const target = `${date}T${time}`;

        const naive = Date.parse(`${target}:00Z`);

        if (!Number.isFinite(naive)) {

            throw new Error(
                "Invalid broadcast date or time."
            );

        }

        const matches = [];

        for (const offset of [5, 6]) {

            const candidate =
                naive + offset * 3600000;

            const parts = centralFormatter.formatToParts(
                new Date(candidate)
            );

            const get = type =>
                parts.find(p => p.type === type)?.value;

            const formatted =
                `${get("year")}-${get("month")}-${get("day")}` +
                `T${get("hour")}:${get("minute")}`;

            if (formatted === target) {
                matches.push(candidate);
            }

        }

        if (matches.length === 0) {

            throw new Error(
                "This local time does not exist because of " +
                "a daylight saving time transition."
            );

        }

        if (matches.length > 1) {

            throw new Error(
                "This local time occurs twice because of " +
                "a daylight saving time transition. " +
                "Please select a different time."
            );

        }

        return matches[0];

    }


    // ==================================================
    // YOUTUBE UTILITIES
    // ==================================================

    function getVideoId(value) {

        if (window.UNOTVApi?.getVideoId) {
            return window.UNOTVApi.getVideoId(value);
        }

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

                id = url.pathname.split("/")[1];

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
                        ["embed", "live", "shorts"]
                            .includes(parts[0])
                    ) {

                        id = parts[1] || "";

                    }

                }

            }

            return /^[A-Za-z0-9_-]{11}$/.test(id)
                ? id
                : null;

        } catch {

            return null;

        }

    }

    function videoUrl(id) {

        return `https://www.youtube.com/watch?v=${id}`;

    }

    function thumbnailUrl(id) {

        return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

    }


    // ==================================================
    // VIDEO CATALOG UTILITIES
    // ==================================================

    function findExternalVideo(id) {

        return state.externalDraft?.videos?.find(
            video => video.id === id
        ) || null;

    }

    function findVideo(id) {

        return state.catalog.get(id) ||

            (
                state.selectedVideo?.id === id
                    ? state.selectedVideo
                    : null
            ) ||

            findExternalVideo(id);

    }

    function isExternalVideo(id) {

        return !state.catalog.has(id);

    }

    function externalProgrammingEnabled() {

        const settings =
            state.externalDraft?.settings;

        return Boolean(
            settings &&
            settings.enabled !== false &&
            settings.manualSchedulingOnly === true &&
            settings.allowAutomaticRotation === false
        );

    }


    // ==================================================
    // EXTERNAL CATALOG SYNCHRONIZATION
    // NEW IN VERSION 3.1.5
    // ==================================================

    function emitExternalCatalogUpdate() {

        if (!state.externalDraft) {
            return;
        }

        window.dispatchEvent(

            new CustomEvent(

                "uno-tv-external-catalog-updated",

                {
                    detail: {
                        catalog: clone(state.externalDraft)
                    }
                }

            )

        );

        console.log(
            "[UNO TV MANUAL]",
            "External catalog synchronized with video library."
        );

    }


    // ==================================================
    // SAVE EXTERNAL VIDEO METADATA
    // ==================================================

    function saveExternalVideo(video) {

        const record = {

            ...clone(video),

            source: "external",

            manualSchedulingOnly: true,

            allowAutomaticRotation: false,

            rightsConfirmed: true

        };

        const index = state.externalDraft.videos.findIndex(
            item => item.id === record.id
        );

        if (index >= 0) {

            state.externalDraft.videos[index] = record;

        } else {

            state.externalDraft.videos.push(record);

        }

        state.externalDraft.updatedAt =
            new Date().toISOString();

        // Notify the Video Library immediately.

        emitExternalCatalogUpdate();

    }


    // ==================================================
    // DATA RETRIEVAL
    // ==================================================

    async function fetchJSON(filename) {

        const controller = new AbortController();

        const timeout = setTimeout(
            () => controller.abort(),
            15000
        );

        try {

            const response = await fetch(
                `${filename}?t=${Date.now()}`,
                {
                    cache: "no-store",
                    signal: controller.signal
                }
            );

            if (!response.ok) {

                throw new Error(
                    `${filename}: HTTP ${response.status}`
                );

            }

            return await response.json();

        } finally {

            clearTimeout(timeout);

        }

    }

    async function loadProgrammingData() {

        const [
            manual,
            schedule,
            catalog,
            series,
            episodes,
            external
        ] = await Promise.all([

            fetchJSON("manual_schedule.json"),

            fetchJSON("schedule.json"),

            fetchJSON("videos.json"),

            fetchJSON("series.json"),

            fetchJSON("latest_episodes.json"),

            fetchJSON("external_videos.json")

        ]);

        if (
            !Array.isArray(manual.entries) ||
            !manual.settings ||
            !Array.isArray(schedule.programs) ||
            !Array.isArray(catalog.videos) ||
            !Array.isArray(series.series) ||
            !episodes.episodes ||
            !Array.isArray(external.videos) ||
            !external.settings
        ) {

            throw new Error(
                "Invalid programming configuration."
            );

        }

        if (
            external.settings.manualSchedulingOnly !== true ||
            external.settings.allowAutomaticRotation !== false
        ) {

            throw new Error(
                "External video catalog safety settings are invalid."
            );

        }

        state.original = clone(manual);

        state.draft = clone(manual);

        state.externalOriginal = clone(external);

        state.externalDraft = clone(external);

        state.schedule = schedule;

        state.series = series.series;

        state.episodes = episodes.episodes;

        state.catalog = new Map(
            catalog.videos.map(video => [
                video.id,
                video
            ])
        );

        state.dataAvailable = true;

    }


    // ==================================================
    // VALIDATION STATE
    // ==================================================

    function invalidateValidation() {

        state.validatedSignature = null;

        $("save-manual-program").disabled = true;

    }

    function setNotice(message, type = "information") {

        const notice = $("manual-conflicts");

        notice.hidden = false;

        notice.className = `notice ${type}`;

        notice.textContent = message;

    }

    function clearNotice() {

        $("manual-conflicts").hidden = true;

    }

    function clearExternalPreview() {

        $("manual-video-channel").hidden = true;

        $("manual-video-source").hidden = true;

        $("external-video-validation").hidden = true;

        $("external-rights-panel").hidden = true;

        $("external-rights-confirmed").checked = false;

        $("external-rights-confirmed").disabled = true;

    }

    function clearVideoSelection() {

        state.lookupGeneration++;

        state.selectedVideo = null;

        state.selectedValidation = null;

        $("manual-video-preview").hidden = true;

        $("lookup-video").disabled = false;

        $("lookup-video").textContent = "Find Video";

        clearExternalPreview();

        invalidateValidation();

    }


    // ==================================================
    // EXTERNAL PROGRAMMING NOTICE
    // ==================================================

    function updateExternalNotice() {

        const notice = $("external-programming-notice");

        if (!notice) {
            return;
        }

        notice.replaceChildren();

        notice.appendChild(
            element(
                "strong",
                "",
                "External YouTube Programming"
            )
        );

        let text;

        if (!externalProgrammingEnabled()) {

            text =
                "External programming is disabled in " +
                "the current catalog configuration.";

        } else if (window.UNOTVApi?.isConnected()) {

            text =
                "API connected. Paste a YouTube link from " +
                "any eligible channel and click Find Video. " +
                "External programming is manual-only and " +
                "requires exhibition rights confirmation. " +
                "Saved external videos will automatically " +
                "appear in the Video Library.";

        } else {

            text =
                "Connect API in the dashboard header to " +
                "retrieve videos from outside UNO Television. " +
                "Existing UNO TV catalog videos remain available.";

        }

        const paragraph = element("p", "", text);

        paragraph.style.marginTop = "8px";

        notice.appendChild(paragraph);

    }


    // ==================================================
    // DISPLAY VIDEO METADATA
    // ==================================================

    function displayVideo(video, external = false) {

        state.selectedVideo = video;

        $("manual-youtube-url").value =
            videoUrl(video.id);

        $("manual-video-thumbnail").src =
            thumbnailUrl(video.id);

        $("manual-video-title").textContent =
            video.title || "Untitled Video";

        $("manual-video-duration").textContent =
            `Runtime: ${formatDuration(video.duration)}`;

        $("manual-video-published").textContent =
            video.publishedAt
                ? `Published: ${localDate(video.publishedAt)}`
                : "Publication date unavailable";

        $("manual-video-channel").textContent =
            video.channelName ||
            video.channelTitle ||
            (
                external
                    ? "External YouTube Channel"
                    : "UNO Television"
            );

        $("manual-video-channel").hidden = false;

        $("manual-video-source").textContent =
            external
                ? "External YouTube Video — Manual Only"
                : "UNO Television Catalog";

        $("manual-video-source").hidden = false;

        $("manual-video-preview").hidden = false;

    }


    // ==================================================
    // EXTERNAL VIDEO VALIDATION DISPLAY
    // ==================================================

    function renderExternalValidation(validation) {

        const container =
            $("external-video-validation");

        container.hidden = false;

        container.className = validation.eligible
            ? "notice success"
            : "notice error";

        container.replaceChildren();

        container.appendChild(

            element(
                "strong",
                "",
                validation.eligible
                    ? "External video eligible for draft scheduling"
                    : "External video is not eligible"
            )

        );

        if (validation.eligible) {

            const checks = [

                "Video metadata retrieved",

                "Embedding permitted by YouTube metadata",

                "Runtime verified",

                "Manual scheduling only"

            ];

            for (const check of checks) {

                container.appendChild(
                    element(
                        "p",
                        "status-success",
                        "✓ " + check
                    )
                );

            }

        }

        for (const error of validation.errors || []) {

            container.appendChild(
                element(
                    "p",
                    "status-error",
                    error
                )
            );

        }

        for (const warning of validation.warnings || []) {

            container.appendChild(
                element(
                    "p",
                    "status-warning",
                    warning
                )
            );

        }

        $("external-rights-panel").hidden =
            !validation.eligible;

        $("external-rights-confirmed").disabled =
            !validation.eligible;

    }


    // ==================================================
    // ASYNCHRONOUS VIDEO LOOKUP
    // ==================================================

    async function lookupVideo(showNotification = true) {

        clearVideoSelection();

        clearNotice();

        const generation = state.lookupGeneration;

        const id = getVideoId(
            $("manual-youtube-url").value
        );

        if (!id) {

            setNotice(
                "Enter a valid YouTube video URL or ID.",
                "warning"
            );

            return null;

        }


        // ----------------------------------------------
        // CHECK UNO TELEVISION CATALOG
        // ----------------------------------------------

        const internalVideo = state.catalog.get(id);

        if (internalVideo) {

            if (!validDuration(internalVideo)) {

                setNotice(
                    "The selected UNO TV video has an invalid runtime.",
                    "error"
                );

                return null;

            }

            displayVideo(internalVideo, false);

            if (showNotification) {

                notify(
                    "UNO Television video found.",
                    "success"
                );

            }

            return internalVideo;

        }


        // ----------------------------------------------
        // CHECK EXTERNAL PROGRAMMING
        // ----------------------------------------------

        if (!externalProgrammingEnabled()) {

            setNotice(
                "External programming is currently disabled.",
                "warning"
            );

            return null;

        }

        if (!window.UNOTVApi?.isConnected()) {

            setNotice(
                "Connect API in the dashboard header " +
                "before retrieving external YouTube videos.",
                "warning"
            );

            return null;

        }

        const button = $("lookup-video");

        button.disabled = true;

        button.textContent = "Retrieving Video...";

        setNotice(
            "Retrieving external YouTube video metadata..."
        );

        try {

            const result =
                await window.UNOTVApi.lookupVideo(id);

            if (
                generation !== state.lookupGeneration ||
                getVideoId(
                    $("manual-youtube-url").value
                ) !== id
            ) {

                return null;

            }

            const video = {

                ...result.video,

                source: "external",

                manualSchedulingOnly: true,

                allowAutomaticRotation: false,

                rightsConfirmed: false

            };

            const validation = result.validation;

            if (!validDuration(video)) {

                validation.eligible = false;

                validation.errors = [
                    ...(validation.errors || []),
                    "Invalid video runtime."
                ];

            }

            state.selectedValidation = validation;

            displayVideo(video, true);

            renderExternalValidation(validation);

            clearNotice();

            if (!validation.eligible) {

                setNotice(
                    "This video cannot be scheduled. " +
                    "Review the eligibility information above.",
                    "error"
                );

                return null;

            }

            if (showNotification) {

                notify(
                    "External YouTube video retrieved.",
                    "success"
                );

            }

            return video;

        } catch (error) {

            if (generation === state.lookupGeneration) {

                setNotice(
                    error.message ||
                    "Unable to retrieve external video.",
                    "error"
                );

            }

            return null;

        } finally {

            if (generation === state.lookupGeneration) {

                button.disabled = false;

                button.textContent = "Find Video";

            }

        }

    }


    // ==================================================
    // READ MANUAL PROGRAM FORM
    // ==================================================

    function readForm() {

        if (!state.dataAvailable) {

            throw new Error(
                "Current programming data is unavailable. " +
                "Wait for a successful refresh."
            );

        }

        const id = getVideoId(
            $("manual-youtube-url").value
        );

        const video = state.selectedVideo;

        if (
            !id ||
            video?.id !== id ||
            !validDuration(video)
        ) {

            throw new Error(
                "Click Find Video before previewing this program."
            );

        }

        const external = isExternalVideo(id);

        if (external) {

            if (!externalProgrammingEnabled()) {

                throw new Error(
                    "External programming is disabled."
                );

            }

            if (!window.UNOTVApi?.isConnected()) {

                throw new Error(
                    "Reconnect to the administrator API."
                );

            }

            if (
                state.selectedValidation?.eligible !== true ||
                video.embeddable !== true
            ) {

                throw new Error(
                    "The external video has not passed eligibility validation."
                );

            }

            if (!$("external-rights-confirmed").checked) {

                throw new Error(
                    "Confirm exhibition rights before scheduling " +
                    "external programming."
                );

            }

        }

        const startDate =
            $("manual-start-date").value;

        const startTime =
            $("manual-start-time").value;

        const repeat =
            $("manual-repeat").value;

        const endDate =
            $("manual-end-date").value;

        if (
            !["once", "daily", "weekly", "three"]
                .includes(repeat)
        ) {

            throw new Error(
                "Invalid repeat frequency."
            );

        }

        const timestamp = centralTimeToTimestamp(
            startDate,
            startTime
        );

        if (timestamp <= Date.now()) {

            throw new Error(
                "The broadcast must begin in the future."
            );

        }

        if (
            repeat !== "once" &&
            endDate &&
            endDate < startDate
        ) {

            throw new Error(
                "The recurrence end date cannot precede " +
                "the first broadcast."
            );

        }

        if (!$("manual-locked").checked) {

            throw new Error(
                "Manual programming must remain protected " +
                "from automatic scheduling."
            );

        }

        const existingId =
            $("manual-entry-id").value;

        const existing = state.draft.entries.find(
            entry => entry.id === existingId
        );

        const entry = {

            ...existing,

            id: existingId || createId(),

            enabled: true,

            youtubeUrl: videoUrl(id),

            startDate,

            startTime,

            repeat,

            endDate: repeat === "once"
                ? null
                : endDate || null,

            locked: true,

            notes: $("manual-notes").value.trim()

        };

        if (external) {

            entry.videoSource = "external";

            entry.rightsConfirmed = true;

        } else {

            delete entry.videoSource;

            delete entry.rightsConfirmed;

        }

        return entry;

    }

    function formSignature(entry) {

        const copy = clone(entry);

        if (!$("manual-entry-id").value) {
            delete copy.id;
        }

        const video = state.selectedVideo;

        return JSON.stringify({

            entry: copy,

            duration: Number(video?.duration),

            verifiedAt: video?.verifiedAt || null

        });

    }


    // ==================================================
    // RECURRENCE EXPANSION
    // ==================================================

    function expandOccurrences(
        entry,
        horizonStart,
        horizonEnd
    ) {

        const id = getVideoId(entry.youtubeUrl);

        const video = findVideo(id);

        if (!validDuration(video)) {

            throw new Error(
                `Unavailable video in manual entry ${entry.id}.`
            );

        }

        const duration = Number(video.duration);

        const intervals = {

            daily: 86400000,

            weekly: 7 * 86400000,

            three: 3 * 3600000

        };

        const repeat = entry.repeat || "once";

        if (
            !["once", ...Object.keys(intervals)]
                .includes(repeat)
        ) {

            throw new Error(
                "Unsupported recurrence."
            );

        }

        let cursor = Date.parse(
            `${entry.startDate}T${entry.startTime}:00Z`
        );

        if (!Number.isFinite(cursor)) {

            throw new Error(
                "Invalid recurrence date."
            );

        }

        const interval = intervals[repeat];

        const occurrences = [];

        if (interval) {

            const earliest =
                horizonStart -
                duration * 1000 -
                7 * 3600000;

            const skipped = Math.max(
                0,
                Math.floor(
                    (earliest - cursor) / interval
                )
            );

            cursor += skipped * interval;

        }

        let iterations = 0;

        while (
            cursor < horizonEnd &&
            iterations < 10000
        ) {

            iterations++;

            const iso =
                new Date(cursor).toISOString();

            const date = iso.slice(0, 10);

            const time = iso.slice(11, 16);

            if (
                entry.endDate &&
                date > entry.endDate
            ) {

                break;

            }

            const start =
                centralTimeToTimestamp(date, time);

            const end =
                start + duration * 1000;

            if (
                start < horizonEnd &&
                end > horizonStart
            ) {

                occurrences.push({

                    entryId: entry.id,

                    title: video.title,

                    videoId: video.id,

                    start,

                    end

                });

            }

            if (repeat === "once") {
                break;
            }

            cursor += interval;

        }

        if (iterations >= 10000) {

            throw new Error(
                "Recurrence validation limit exceeded."
            );

        }

        return occurrences;

    }


    // ==================================================
    // CONFLICT DETECTION UTILITIES
    // ==================================================

    function overlaps(first, second) {

        return (
            first.start < second.end &&
            second.start < first.end
        );

    }

    function getValidationHorizon(entry) {

        const first = centralTimeToTimestamp(
            entry.startDate,
            entry.startTime
        );

        const video = findVideo(
            getVideoId(entry.youtubeUrl)
        );

        const duration =
            Number(video?.duration || 0) * 1000;

        const recurrenceEnd = entry.endDate
            ? centralTimeToTimestamp(
                entry.endDate,
                "23:59"
            ) + 60000
            : first + 14 * 86400000;

        const end = entry.repeat === "once"

            ? first + duration + 1800000

            : Math.max(
                first + duration + 1800000,
                Math.min(
                    recurrenceEnd,
                    first + 30 * 86400000
                ) + duration
            );

        return {

            start: Math.max(
                Date.now(),
                first - 86400000
            ),

            end

        };

    }


    // ==================================================
    // GENERATE PROTECTED FLAGSHIP AIRINGS
    // ==================================================

    function getFlagshipOccurrences(start, end) {

        const occurrences = [];

        const formatter = new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: TIMEZONE,
                weekday: "long",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23"
            }
        );

        const enabledSeries = state.series.filter(
            series => series.enabled !== false
        );

        let maximumDuration = 86400000;

        for (const series of enabledSeries) {

            if (
                !Array.isArray(series.days) ||
                !Array.isArray(series.airtimes)
            ) {

                throw new Error(
                    `Unable to verify airtimes for ${series.name}.`
                );

            }

            const episode = state.episodes[series.id];

            if (!validDuration(episode)) {

                throw new Error(
                    `Unable to verify ${series.name} runtime.`
                );

            }

            maximumDuration = Math.max(
                maximumDuration,
                Number(episode.duration) * 1000
            );

        }

        let cursor = Math.floor(
            (start - maximumDuration) / 60000
        ) * 60000;

        const halfHourGrid = enabledSeries.every(
            series => series.airtimes.every(
                time => /^\d{2}:(00|30)$/.test(time)
            )
        );

        const increment =
            halfHourGrid ? 1800000 : 60000;

        cursor = Math.floor(
            cursor / increment
        ) * increment;

        while (cursor < end) {

            const parts = formatter.formatToParts(
                new Date(cursor)
            );

            const get = type =>
                parts.find(p => p.type === type)?.value;

            const weekday = get("weekday");

            const airtime =
                `${get("hour")}:${get("minute")}`;

            for (const series of enabledSeries) {

                const days = series.days.map(
                    day => String(day).toLowerCase()
                );

                if (
                    !days.includes(weekday.toLowerCase()) &&
                    !days.includes(
                        weekday.slice(0, 3).toLowerCase()
                    )
                ) {

                    continue;

                }

                if (!series.airtimes.includes(airtime)) {
                    continue;
                }

                const episode =
                    state.episodes[series.id];

                const duration =
                    Number(episode.duration);

                occurrences.push({

                    title: series.name,

                    start: cursor,

                    end: cursor + duration * 1000

                });

            }

            cursor += increment;

        }


        // Protect flagship events already present
        // in the generated programming schedule.

        for (const event of state.schedule.programs) {

            if (event.source !== "flagship") {
                continue;
            }

            const eventStart =
                Date.parse(event.startTime);

            const eventEnd =
                Date.parse(event.endTime);

            if (
                Number.isFinite(eventStart) &&
                Number.isFinite(eventEnd) &&
                eventStart < end &&
                eventEnd > start
            ) {

                occurrences.push({

                    title:
                        event.seriesName ||
                        event.title,

                    start: eventStart,

                    end: eventEnd

                });

            }

        }

        return occurrences;

    }


    // ==================================================
    // VALIDATE PROPOSED PROGRAM
    // ==================================================

    function validateEntry(entry) {

        if (!state.dataAvailable) {

            throw new Error(
                "Programming validation data is unavailable."
            );

        }

        const horizon = getValidationHorizon(entry);

        const proposed = expandOccurrences(
            entry,
            horizon.start,
            horizon.end
        );

        const errors = [];

        const warnings = [];

        const replacedPrograms = new Map();

        const id = getVideoId(entry.youtubeUrl);

        const video = findVideo(id);

        if (state.draft.settings.enabled === false) {

            errors.push(
                "Manual programming is disabled."
            );

        }

        if (isExternalVideo(id)) {

            if (!externalProgrammingEnabled()) {

                errors.push(
                    "External programming is disabled."
                );

            }

            if (entry.rightsConfirmed !== true) {

                errors.push(
                    "External exhibition rights have not been confirmed."
                );

            }

            if (video?.embeddable !== true) {

                errors.push(
                    "External video embedding permission is unavailable."
                );

            }

        }

        if (!proposed.length) {

            errors.push(
                "No valid broadcast occurrences were found."
            );

        }


        // ----------------------------------------------
        // CHECK SELF-OVERLAP
        // ----------------------------------------------

        for (let i = 1; i < proposed.length; i++) {

            if (overlaps(proposed[i - 1], proposed[i])) {

                errors.push(
                    "The program runtime exceeds its " +
                    "recurrence interval."
                );

                break;

            }

        }


        // ----------------------------------------------
        // CHECK EXISTING MANUAL PROGRAMS
        // ----------------------------------------------

        for (const existing of state.draft.entries) {

            if (
                existing.id === entry.id ||
                existing.enabled === false
            ) {

                continue;

            }

            const existingOccurrences =
                expandOccurrences(
                    existing,
                    horizon.start,
                    horizon.end
                );

            for (const candidate of proposed) {

                for (const scheduled of existingOccurrences) {

                    if (overlaps(candidate, scheduled)) {

                        errors.push(
                            `Manual programming conflict: ` +
                            `${scheduled.title} at ` +
                            `${formatDateTime(scheduled.start)}.`
                        );

                    }

                }

            }

        }


        // ----------------------------------------------
        // CHECK PROTECTED FLAGSHIP PROGRAMS
        // ----------------------------------------------

        const flagships = getFlagshipOccurrences(
            horizon.start,
            horizon.end
        );

        for (const candidate of proposed) {

            for (const flagship of flagships) {

                if (!overlaps(candidate, flagship)) {
                    continue;
                }

                const message =
                    `${flagship.title} at ` +
                    `${formatDateTime(flagship.start)}.`;

                if (
                    state.draft.settings.allowFlagshipOverrides
                    === true
                ) {

                    warnings.push(
                        `Flagship override: ${message}`
                    );

                } else {

                    errors.push(
                        `Protected flagship conflict: ${message}`
                    );

                }

            }

        }


        // ----------------------------------------------
        // CHECK CURRENTLY AIRING PROGRAM
        // ----------------------------------------------

        const now = Date.now();

        for (const event of state.schedule.programs) {

            const start =
                Date.parse(event.startTime);

            const end =
                Date.parse(event.endTime);

            if (
                event.eventType === "video" &&
                start <= now &&
                now < end
            ) {

                for (const candidate of proposed) {

                    if (
                        overlaps(candidate, { start, end })
                    ) {

                        errors.push(
                            "The proposed program overlaps " +
                            "the currently scheduled broadcast: " +
                            `${event.title}.`
                        );

                    }

                }

            }

        }


        // ----------------------------------------------
        // IDENTIFY AUTOMATIC PROGRAMS AFFECTED
        // ----------------------------------------------

        for (const candidate of proposed) {

            for (const event of state.schedule.programs) {

                if (
                    !["automatic", "supplemental"]
                        .includes(event.source)
                ) {

                    continue;

                }

                const scheduled = {

                    start: Date.parse(event.startTime),

                    end: Date.parse(event.endTime)

                };

                if (overlaps(candidate, scheduled)) {

                    replacedPrograms.set(

                        `${event.videoId}:${event.startTime}`,

                        {

                            title: event.title,

                            start: scheduled.start

                        }

                    );

                }

            }

        }

        return {

            valid: errors.length === 0,

            errors: [...new Set(errors)],

            warnings: [...new Set(warnings)],

            occurrences: proposed,

            affected: [...replacedPrograms.values()],

            horizon

        };

    }


    // ==================================================
    // ESTIMATE PROGRAMMING BOARD FILLER
    // ==================================================

    function estimateAirtime(entry, video) {

        const duration = Number(video.duration);

        const start = centralTimeToTimestamp(
            entry.startDate,
            entry.startTime
        );

        const end = start + duration * 1000;

        const nextBoundary =
            Math.ceil(end / 1800000) * 1800000;

        const filler =
            Math.max(0, (nextBoundary - end) / 1000);

        return {

            duration,

            reserved: duration + filler,

            filler,

            end,

            nextBoundary

        };

    }


    // ==================================================
    // RENDER CONFLICT PREVIEW
    // ==================================================

    function renderValidation(entry, result) {

        const notice = $("manual-conflicts");

        notice.hidden = false;

        notice.className = result.valid
            ? "notice success"
            : "notice error";

        notice.replaceChildren();

        const id = getVideoId(entry.youtubeUrl);

        const video = findVideo(id);

        notice.appendChild(

            element(
                "h3",
                "",
                result.valid
                    ? "Programming preview passed"
                    : "Scheduling conflicts detected"
            )

        );

        notice.appendChild(

            element(
                "p",
                "",
                video?.title || entry.youtubeUrl
            )

        );

        notice.appendChild(

            element(
                "p",
                "",
                isExternalVideo(id)
                    ? "Source: External YouTube Video"
                    : "Source: UNO Television"
            )

        );

        if (validDuration(video)) {

            const airtime =
                estimateAirtime(entry, video);

            notice.appendChild(

                element(
                    "p",
                    "",
                    `Runtime: ${formatDuration(video.duration)}`
                )

            );

            notice.appendChild(

                element(
                    "p",
                    "",
                    `Estimated reserved airtime: ` +
                    formatDuration(airtime.reserved)
                )

            );

            notice.appendChild(

                element(
                    "p",
                    "",
                    `Estimated programming board filler: ` +
                    formatDuration(airtime.filler)
                )

            );

            notice.appendChild(

                element(
                    "p",
                    "",
                    `Estimated next half-hour boundary: ` +
                    formatDateTime(airtime.nextBoundary)
                )

            );

        }

        notice.appendChild(

            element(
                "p",
                "",
                `Occurrences checked: ${result.occurrences.length}`
            )

        );

        notice.appendChild(

            element(
                "p",
                "",
                "Validation through: " +
                formatDateTime(result.horizon.end)
            )

        );

        for (const error of result.errors.slice(0, 10)) {

            notice.appendChild(
                element("p", "status-error", error)
            );

        }

        for (const warning of result.warnings.slice(0, 10)) {

            notice.appendChild(
                element("p", "status-warning", warning)
            );

        }

        if (result.affected.length) {

            notice.appendChild(

                element(
                    "h3",
                    "",
                    "Automatic programming affected"
                )

            );

            for (const event of result.affected.slice(0, 10)) {

                notice.appendChild(

                    element(
                        "p",
                        "",
                        `${formatDateTime(event.start)} — ` +
                        event.title
                    )

                );

            }

            if (result.affected.length > 10) {

                notice.appendChild(

                    element(
                        "p",
                        "",
                        `Plus ${result.affected.length - 10} ` +
                        "additional affected broadcasts."
                    )

                );

            }

        }

        if (result.valid) {

            notice.appendChild(

                element(
                    "p",
                    "",
                    "This is a local draft validation. " +
                    "Filler airtime is an estimate. " +
                    "The Python scheduling engine must " +
                    "validate the complete regenerated schedule " +
                    "before publication."
                )

            );

        }

    }


    // ==================================================
    // PREVIEW MANUAL PROGRAM
    // ==================================================

    async function previewProgram() {

        invalidateValidation();

        try {

            const id = getVideoId(
                $("manual-youtube-url").value
            );

            if (state.selectedVideo?.id !== id) {

                const video = await lookupVideo(false);

                if (!video) {
                    return;
                }

            }

            const entry = readForm();

            const result = validateEntry(entry);

            renderValidation(entry, result);

            if (result.valid) {

                state.validatedSignature =
                    formSignature(entry);

                $("save-manual-program").disabled = false;

            }

        } catch (error) {

            setNotice(error.message, "error");

        }

    }


    // ==================================================
    // SAVE PROGRAM TO LOCAL DRAFT
    // ==================================================

    function saveProgram(event) {

        event.preventDefault();

        try {

            const entry = readForm();

            if (
                formSignature(entry) !==
                state.validatedSignature
            ) {

                throw new Error(
                    "Preview the current programming " +
                    "settings before saving."
                );

            }

            const result = validateEntry(entry);

            if (!result.valid) {

                renderValidation(entry, result);

                invalidateValidation();

                return;

            }

            if (result.warnings.length) {

                if (!window.confirm(
                    "This program overrides protected " +
                    "flagship programming. Save the draft?"
                )) {

                    return;

                }

            }

            const id = getVideoId(entry.youtubeUrl);

            const external = isExternalVideo(id);

            const index = state.draft.entries.findIndex(
                existing => existing.id === entry.id
            );

            if (index >= 0) {

                state.draft.entries[index] = entry;

            } else {

                state.draft.entries.push(entry);

            }

            state.dirty = true;

            if (external) {

                // Save external metadata and synchronize
                // the Video Library.

                saveExternalVideo(
                    state.selectedVideo
                );

            }

            renderManualPrograms();

            resetForm();

            notify(

                external

                    ? "External program saved to draft and " +
                      "added to the Video Library. " +
                      "Live schedule unchanged."

                    : "Program saved to local draft. " +
                      "Live schedule unchanged.",

                "success"

            );

        } catch (error) {

            setNotice(error.message, "error");

        }

    }


    // ==================================================
    // RESET MANUAL PROGRAM FORM
    // ==================================================

    function resetForm() {

        $("manual-entry-id").value = "";

        $("manual-youtube-url").value = "";

        $("manual-start-date").value =
            $("schedule-date").value || localDate();

        $("manual-start-time").value = "12:00";

        $("manual-repeat").value = "once";

        $("manual-end-date").value = "";

        $("manual-notes").value = "";

        $("manual-locked").checked = true;

        clearVideoSelection();

        clearNotice();

        invalidateValidation();

    }


    // ==================================================
    // EDIT EXISTING MANUAL PROGRAM
    // ==================================================

    async function editProgram(id) {

        const entry = state.draft.entries.find(
            item => item.id === id
        );

        if (!entry) {
            return;
        }

        resetForm();

        $("manual-entry-id").value = entry.id;

        $("manual-youtube-url").value =
            entry.youtubeUrl;

        $("manual-start-date").value =
            entry.startDate;

        $("manual-start-time").value =
            entry.startTime;

        $("manual-repeat").value =
            entry.repeat || "once";

        $("manual-end-date").value =
            entry.endDate || "";

        $("manual-notes").value =
            entry.notes || "";

        $("manual-locked").checked = true;

        const video = await lookupVideo(false);

        invalidateValidation();

        if (video) {

            setNotice(
                "Editing manual programming draft. " +
                "Preview your changes before saving."
            );

        }

        $("manual-program-form").scrollIntoView({

            behavior: "smooth",

            block: "start"

        });

    }


    // ==================================================
    // REMOVE MANUAL PROGRAM
    // ==================================================

    function removeProgram(id) {

        if (!window.confirm(
            "Remove this manual program from the draft?"
        )) {

            return;

        }

        state.draft.entries =
            state.draft.entries.filter(
                entry => entry.id !== id
            );

        state.dirty = true;

        invalidateValidation();

        if ($("manual-entry-id").value === id) {

            resetForm();

        }

        // External video metadata is intentionally retained.
        // Removing a broadcast does not remove its video
        // from the reusable external catalog.

        renderManualPrograms();

        notify(
            "Program removed from draft. " +
            "Live schedule unchanged.",
            "success"
        );

    }


    // ==================================================
    // ENABLE OR DISABLE MANUAL PROGRAM
    // ==================================================

    async function toggleProgram(id) {

        const entry = state.draft.entries.find(
            item => item.id === id
        );

        if (!entry) {
            return;
        }

        if (entry.enabled === false) {

            const videoId = getVideoId(entry.youtubeUrl);

            if (isExternalVideo(videoId)) {

                await editProgram(id);

                if (
                    state.selectedVideo?.id === videoId &&
                    state.selectedValidation?.eligible
                ) {

                    setNotice(
                        "Confirm exhibition rights, preview " +
                        "the schedule and save the program " +
                        "to enable this external broadcast."
                    );

                }

                return;

            }

            try {

                const result = validateEntry({

                    ...entry,

                    enabled: true

                });

                if (!result.valid) {

                    renderValidation(entry, result);

                    return;

                }

                if (
                    result.warnings.length &&
                    !window.confirm(
                        "Enabling this program overrides " +
                        "flagship programming. Continue?"
                    )
                ) {

                    return;

                }

            } catch (error) {

                setNotice(error.message, "error");

                return;

            }

        }

        entry.enabled = entry.enabled === false;

        state.dirty = true;

        invalidateValidation();

        renderManualPrograms();

        notify(
            "Manual program status updated in draft.",
            "success"
        );

    }


    // ==================================================
    // JSON EXPORT UTILITIES
    // ==================================================

    function downloadJSON(data, filename) {

        const blob = new Blob(

            [JSON.stringify(data, null, 2)],

            { type: "application/json" }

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


    // ==================================================
    // EXPORT MANUAL SCHEDULE DRAFT
    // ==================================================

    function exportDraft() {

        downloadJSON(

            state.draft,

            "manual_schedule.json"

        );

        notify(
            "Manual schedule draft exported. " +
            "Live channel unchanged.",
            "success"
        );

    }


    // ==================================================
    // EXPORT EXTERNAL VIDEO CATALOG
    // ==================================================

    function exportExternalCatalog() {

        downloadJSON(

            state.externalDraft,

            "external_videos.json"

        );

        notify(
            "External video catalog draft exported. " +
            "Live channel unchanged.",
            "success"
        );

    }


    // ==================================================
    // DISCARD LOCAL CHANGES
    // UPDATED IN VERSION 3.1.5
    // ==================================================

    function discardDraft() {

        if (!window.confirm(
            "Discard all local manual programming " +
            "and external catalog changes?"
        )) {

            return;

        }

        state.draft = clone(state.original);

        state.externalDraft =
            clone(state.externalOriginal);

        state.dirty = false;

        resetForm();

        renderManualPrograms();

        // Restore the Video Library to the original
        // published external catalog.

        emitExternalCatalogUpdate();

        notify(
            "Local programming drafts restored.",
            "success"
        );

    }


    // ==================================================
    // RENDER MANUAL PROGRAM LIST
    // ==================================================

    function renderManualPrograms() {

        const container = $("manual-program-list");

        container.replaceChildren();

        const toolbar = element("div", "toolbar");

        const status = element(

            "span",

            state.dirty
                ? "status-warning"
                : "status-muted",

            state.dirty
                ? "Unpublished local changes"
                : "Published configuration loaded"

        );

        const exportButton = element(

            "button",

            "button-primary",

            "Export Schedule Draft"

        );

        exportButton.type = "button";

        exportButton.addEventListener(

            "click",

            exportDraft

        );

        const externalButton = element(

            "button",

            "button-secondary",

            "Export External Catalog"

        );

        externalButton.type = "button";

        externalButton.addEventListener(

            "click",

            exportExternalCatalog

        );

        const discardButton = element(

            "button",

            "button-secondary",

            "Discard Draft"

        );

        discardButton.type = "button";

        discardButton.disabled = !state.dirty;

        discardButton.addEventListener(

            "click",

            discardDraft

        );

        toolbar.append(

            status,

            exportButton,

            externalButton,

            discardButton

        );

        container.appendChild(toolbar);

        container.appendChild(

            element(
                "p",
                "status-muted",
                `External catalog: ` +
                `${state.externalDraft.videos.length} video(s)`
            )

        );

        if (!state.draft.entries.length) {

            container.appendChild(

                element(
                    "div",
                    "empty-state",
                    "No manual programming overrides."
                )

            );

            return;

        }

        for (const entry of state.draft.entries) {

            const id =
                getVideoId(entry.youtubeUrl);

            const video =

                state.catalog.get(id) ||

                findExternalVideo(id);

            const external =
                isExternalVideo(id);

            const card = element(

                "div",

                "manual-program-card"

            );

            const header = element(

                "div",

                "manual-program-header"

            );

            header.append(

                element(
                    "h3",
                    "",
                    video?.title ||
                    entry.youtubeUrl
                ),

                element(
                    "span",
                    "source-badge manual",
                    entry.enabled === false
                        ? "Disabled"
                        : "Enabled"
                )

            );

            card.appendChild(header);

            card.appendChild(

                element(
                    "p",
                    external
                        ? "status-warning"
                        : "status-muted",
                    external
                        ? "External YouTube Video — Manual Only"
                        : "UNO Television"
                )

            );

            if (external && video?.channelName) {

                card.appendChild(

                    element(
                        "p",
                        "",
                        `Channel: ${video.channelName}`
                    )

                );

            }

            card.appendChild(

                element(
                    "p",
                    "",
                    `${entry.startDate} · ${entry.startTime} CT`
                )

            );

            const repeatLabel = ({

                once: "One-time broadcast",

                daily: "Every day",

                weekly: "Every week",

                three: "Every three hours"

            })[entry.repeat || "once"];

            card.appendChild(

                element(
                    "p",
                    "",
                    repeatLabel || "Unknown recurrence"
                )

            );

            if (video) {

                card.appendChild(

                    element(
                        "p",
                        "",
                        `Runtime: ${formatDuration(video.duration)}`
                    )

                );

            }

            if (external) {

                card.appendChild(

                    element(
                        "p",
                        entry.rightsConfirmed === true
                            ? "status-success"
                            : "status-warning",
                        entry.rightsConfirmed === true
                            ? "Exhibition rights confirmed"
                            : "Exhibition rights not confirmed"
                    )

                );

            }

            if (entry.endDate) {

                card.appendChild(

                    element(
                        "p",
                        "",
                        `Ends: ${entry.endDate}`
                    )

                );

            }

            if (entry.notes) {

                card.appendChild(

                    element(
                        "p",
                        "",
                        entry.notes
                    )

                );

            }

            const actions = element(

                "div",

                "form-actions"

            );

            const edit = element(

                "button",

                "button-secondary",

                "Edit"

            );

            edit.type = "button";

            edit.addEventListener(

                "click",

                () => editProgram(entry.id)

            );

            const toggle = element(

                "button",

                "button-secondary",

                entry.enabled === false
                    ? "Enable"
                    : "Disable"

            );

            toggle.type = "button";

            toggle.addEventListener(

                "click",

                () => toggleProgram(entry.id)

            );

            const remove = element(

                "button",

                "button-danger",

                "Remove"

            );

            remove.type = "button";

            remove.addEventListener(

                "click",

                () => removeProgram(entry.id)

            );

            actions.append(

                edit,

                toggle,

                remove

            );

            card.appendChild(actions);

            container.appendChild(card);

        }

    }


    // ==================================================
    // REFRESH VALIDATION DATA
    // ==================================================

    async function refreshValidationData() {

        if (state.refreshing) {
            return;
        }

        state.refreshing = true;

        try {

            const [
                schedule,
                catalog,
                series,
                episodes
            ] = await Promise.all([

                fetchJSON("schedule.json"),

                fetchJSON("videos.json"),

                fetchJSON("series.json"),

                fetchJSON("latest_episodes.json")

            ]);

            if (
                !Array.isArray(schedule.programs) ||
                !Array.isArray(catalog.videos) ||
                !Array.isArray(series.series) ||
                !episodes.episodes
            ) {

                throw new Error(
                    "Invalid refreshed programming data."
                );

            }

            const previous = JSON.stringify([

                state.schedule,

                [...state.catalog.values()],

                state.series,

                state.episodes

            ]);

            const incoming = JSON.stringify([

                schedule,

                catalog.videos,

                series.series,

                episodes.episodes

            ]);

            state.schedule = schedule;

            state.series = series.series;

            state.episodes = episodes.episodes;

            state.catalog = new Map(

                catalog.videos.map(video => [

                    video.id,

                    video

                ])

            );

            state.dataAvailable = true;

            if (previous !== incoming) {

                const selectedId =
                    state.selectedVideo?.id;

                if (
                    selectedId &&
                    state.catalog.has(selectedId)
                ) {

                    clearVideoSelection();

                    setNotice(
                        "The programming catalog changed. " +
                        "Click Find Video again before saving."
                    );

                }

                invalidateValidation();

            }

            // Local manual and external drafts are
            // intentionally preserved during refreshes.

        } catch (error) {

            state.dataAvailable = false;

            invalidateValidation();

            console.warn(

                "[UNO TV MANUAL]",

                "Validation data refresh failed.",

                error

            );

        } finally {

            state.refreshing = false;

        }

    }


    // ==================================================
    // API CONNECTION CHANGES
    // ==================================================

    function handleAPIStatus(event) {

        updateExternalNotice();

        if (
            !event.detail?.connected &&
            state.selectedVideo &&
            isExternalVideo(state.selectedVideo.id)
        ) {

            clearVideoSelection();

            setNotice(
                "Administrator API disconnected. " +
                "Reconnect and retrieve the external video again.",
                "warning"
            );

        }

    }


    // ==================================================
    // INITIALIZE MANUAL PROGRAMMING
    // ==================================================

    async function initialize() {

        if (state.initialized) {
            return;
        }

        state.initialized = true;

        $("lookup-video").disabled = true;

        $("preview-manual-program").disabled = true;

        $("save-manual-program").disabled = true;

        try {

            await loadProgrammingData();

            $("lookup-video").addEventListener(

                "click",

                () => lookupVideo(true)

            );

            $("preview-manual-program").addEventListener(

                "click",

                previewProgram

            );

            $("manual-program-form").addEventListener(

                "submit",

                saveProgram

            );

            const fields = [

                "manual-start-date",

                "manual-start-time",

                "manual-repeat",

                "manual-end-date",

                "manual-notes",

                "manual-locked",

                "external-rights-confirmed"

            ];

            for (const id of fields) {

                $(id).addEventListener(

                    "input",

                    invalidateValidation

                );

                $(id).addEventListener(

                    "change",

                    invalidateValidation

                );

            }

            $("manual-youtube-url").addEventListener(

                "input",

                () => {

                    clearVideoSelection();

                    clearNotice();

                }

            );

            $("manual-locked").checked = true;

            $("manual-locked").disabled = true;

            $("save-manual-program").textContent =
                "Save Program Draft";

            $("lookup-video").disabled = false;

            $("preview-manual-program").disabled = false;

            clearExternalPreview();

            invalidateValidation();

            renderManualPrograms();

            updateExternalNotice();


            // ------------------------------------------
            // INITIAL EXTERNAL CATALOG SYNCHRONIZATION
            // NEW IN VERSION 3.1.5
            // ------------------------------------------

            emitExternalCatalogUpdate();


            // ------------------------------------------
            // CONNECTION AND REFRESH EVENTS
            // ------------------------------------------

            window.addEventListener(

                "uno-tv-api-status",

                handleAPIStatus

            );

            window.addEventListener(

                "online",

                refreshValidationData

            );

            setInterval(

                refreshValidationData,

                60000

            );


            // ------------------------------------------
            // UNSAVED DRAFT PROTECTION
            // ------------------------------------------

            window.addEventListener(

                "beforeunload",

                event => {

                    if (state.dirty) {

                        event.preventDefault();

                        event.returnValue = "";

                    }

                }

            );


            // ------------------------------------------
            // INITIALIZATION CONFIRMATION
            // ------------------------------------------

            console.log(

                "[UNO TV MANUAL] " +

                "Version 3.1.5 initialized."

            );

            console.log(

                "[UNO TV MANUAL] " +

                "External YouTube programming supported."

            );

            console.log(

                "[UNO TV MANUAL] " +

                "External video library synchronization enabled."

            );

        } catch (error) {

            state.dataAvailable = false;

            console.error(

                "[UNO TV MANUAL]",

                error

            );

            setNotice(

                "Manual programming could not initialize: " +

                error.message,

                "error"

            );

            notify(

                "Manual programming could not initialize.",

                "error"

            );

        }

    }


    // ==================================================
    // START MODULE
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

/* =====================================================
   END OF UNO TELEVISION MANUAL PROGRAMMING MANAGEMENT
   VERSION 3.1.5
   ===================================================== */
