
/* =====================================================
   UNO TELEVISION
   VERSION 3.1 — MANUAL PROGRAMMING MANAGEMENT
   ===================================================== */

(() => {

    "use strict";

    const $ = id => document.getElementById(id);

    const TIMEZONE = "America/Chicago";

    const state = {
        original: null,
        draft: null,
        schedule: null,
        catalog: new Map(),
        series: [],
        episodes: {},
        selectedVideo: null,
        initialized: false,
        dirty: false,
        validatedSignature: null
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

        const notice = element(
            "div",
            `notification ${type}`,
            message
        );

        $("admin-notifications").appendChild(notice);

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

        const parts = new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: TIMEZONE,
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }
        ).formatToParts(new Date(timestamp));

        const get = type =>
            parts.find(part => part.type === type)?.value;

        return `${get("year")}-${get("month")}-${get("day")}`;

    }

    function createId() {

        return "manual-" + crypto.randomUUID();

    }


    // ==================================================
    // CENTRAL TIME CONVERSION
    // Handles daylight saving time explicitly.
    // ==================================================

    function centralTimeToTimestamp(date, time) {

        if (
            !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !/^\d{2}:\d{2}$/.test(time)
        ) {
            throw new Error("Invalid broadcast date or time.");
        }

        const target = `${date}T${time}`;

        const naive = Date.parse(`${target}:00Z`);

        if (!Number.isFinite(naive)) {
            throw new Error("Invalid broadcast date or time.");
        }

        const formatter = new Intl.DateTimeFormat(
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

        const matches = [];

        // Central Time uses UTC-5 or UTC-6.

        for (const offset of [5, 6]) {

            const candidate =
                naive + offset * 3600000;

            const parts = formatter.formatToParts(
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
                        ["embed", "live"].includes(parts[0])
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
            episodes
        ] = await Promise.all([

            fetchJSON("manual_schedule.json"),
            fetchJSON("schedule.json"),
            fetchJSON("videos.json"),
            fetchJSON("series.json"),
            fetchJSON("latest_episodes.json")

        ]);

        if (
            !Array.isArray(manual.entries) ||
            !manual.settings ||
            !Array.isArray(schedule.programs) ||
            !Array.isArray(catalog.videos) ||
            !Array.isArray(series.series) ||
            !episodes.episodes
        ) {

            throw new Error(
                "Invalid programming configuration."
            );

        }

        state.original = clone(manual);

        state.draft = clone(manual);

        state.schedule = schedule;

        state.series = series.series;

        state.episodes = episodes.episodes;

        state.catalog = new Map(
            catalog.videos.map(video => [
                video.id,
                video
            ])
        );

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


    // ==================================================
    // VIDEO LOOKUP
    // ==================================================

    function lookupVideo(showNotification = true) {

        invalidateValidation();

        state.selectedVideo = null;

        $("manual-video-preview").hidden = true;

        const id = getVideoId(
            $("manual-youtube-url").value
        );

        if (!id) {

            setNotice(
                "Enter a valid YouTube video URL.",
                "warning"
            );

            return null;

        }

        const video = state.catalog.get(id);

        if (
            !video ||
            !Number.isFinite(Number(video.duration)) ||
            Number(video.duration) <= 0
        ) {

            setNotice(
                "This video is not in the eligible UNO TV catalog.",
                "warning"
            );

            return null;

        }

        state.selectedVideo = video;

        $("manual-youtube-url").value =
            videoUrl(id);

        $("manual-video-thumbnail").src =
            `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

        $("manual-video-title").textContent =
            video.title;

        $("manual-video-duration").textContent =
            `Runtime: ${formatDuration(video.duration)}`;

        $("manual-video-published").textContent =
            video.publishedAt
                ? `Published: ${localDate(video.publishedAt)}`
                : "Publication date unavailable";

        $("manual-video-preview").hidden = false;

        clearNotice();

        if (showNotification) {

            notify("Video found.", "success");

        }

        return video;

    }


    // ==================================================
    // READ MANUAL PROGRAM FORM
    // ==================================================

    function readForm() {

        const id = getVideoId(
            $("manual-youtube-url").value
        );

        const video = state.catalog.get(id);

        if (!video || Number(video.duration) <= 0) {

            throw new Error(
                "Select a valid video from the catalog."
            );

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

            throw new Error("Invalid repeat frequency.");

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

        if (endDate && endDate < startDate) {

            throw new Error(
                "The recurrence end date cannot precede " +
                "the first broadcast."
            );

        }

        if (!$("manual-locked").checked) {

            throw new Error(
                "Manual programming must remain protected " +
                "from automatic scheduling in this version."
            );

        }

        const existingId =
            $("manual-entry-id").value;

        const existing = state.draft.entries.find(
            entry => entry.id === existingId
        );

        return {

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

    }

    function formSignature(entry) {

        const copy = clone(entry);

        delete copy.id;

        return JSON.stringify(copy);

    }


    // ==================================================
    // RECURRENCE EXPANSION
    // ==================================================

    function expandOccurrences(
        entry,
        horizonStart,
        horizonEnd
    ) {

        const video = state.catalog.get(
            getVideoId(entry.youtubeUrl)
        );

        if (!video) {

            throw new Error(
                `Unavailable video in manual entry ${entry.id}.`
            );

        }

        const duration = Number(video.duration);

        if (!Number.isFinite(duration) || duration <= 0) {

            throw new Error("Invalid program runtime.");

        }

        const intervals = {

            daily: 86400000,

            weekly: 7 * 86400000,

            three: 3 * 3600000

        };

        const repeat = entry.repeat || "once";

        if (!["once", ...Object.keys(intervals)].includes(repeat)) {

            throw new Error("Unsupported recurrence.");

        }

        let cursor = Date.parse(
            `${entry.startDate}T${entry.startTime}:00Z`
        );

        if (!Number.isFinite(cursor)) {

            throw new Error("Invalid recurrence date.");

        }

        const interval = intervals[repeat];

        const occurrences = [];

        // Skip older recurrence instances efficiently.

        if (interval) {

            const earliest =
                horizonStart - duration * 1000 - 7 * 3600000;

            const skipped = Math.max(
                0,
                Math.floor((earliest - cursor) / interval)
            );

            cursor += skipped * interval;

        }

        let iterations = 0;

        while (
            cursor < horizonEnd &&
            iterations < 10000
        ) {

            iterations++;

            const iso = new Date(cursor).toISOString();

            const date = iso.slice(0, 10);

            const time = iso.slice(11, 16);

            if (entry.endDate && date > entry.endDate) {

                break;

            }

            const start = centralTimeToTimestamp(
                date,
                time
            );

            const end = start + duration * 1000;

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
    // CONFLICT DETECTION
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

        const end = entry.endDate
            ? centralTimeToTimestamp(
                entry.endDate,
                "23:59"
            ) + 60000
            : first + 14 * 86400000;

        return {

            start: Math.max(
                Date.now(),
                first - 86400000
            ),

            end: Math.max(
                first + 86400000,
                Math.min(
                    end,
                    first + 30 * 86400000
                )
            )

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

        let cursor = Math.floor(
            (start - 86400000) / 1800000
        ) * 1800000;

        while (cursor < end) {

            const parts = formatter.formatToParts(
                new Date(cursor)
            );

            const get = type =>
                parts.find(p => p.type === type)?.value;

            const weekday = get("weekday");

            const airtime =
                `${get("hour")}:${get("minute")}`;

            for (const series of state.series) {

                if (series.enabled === false) {
                    continue;
                }

                if (
                    !series.days?.includes(weekday) ||
                    !series.airtimes?.includes(airtime)
                ) {
                    continue;
                }

                const episode = state.episodes[series.id];

                const duration = Number(episode?.duration);

                if (!Number.isFinite(duration) || duration <= 0) {

                    throw new Error(
                        `Unable to verify ${series.name} runtime.`
                    );

                }

                occurrences.push({

                    title: series.name,

                    start: cursor,

                    end: cursor + duration * 1000

                });

            }

            cursor += 1800000;

        }

        return occurrences;

    }


    // ==================================================
    // VALIDATE PROPOSED PROGRAM
    // ==================================================

    function validateEntry(entry) {

        const horizon = getValidationHorizon(entry);

        const proposed = expandOccurrences(
            entry,
            horizon.start,
            horizon.end
        );

        const errors = [];

        const warnings = [];

        const replacedPrograms = new Map();

        if (state.draft.settings.enabled === false) {

            errors.push(
                "Manual programming is disabled in the " +
                "current channel configuration."
            );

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

            const existingOccurrences = expandOccurrences(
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

            const start = Date.parse(event.startTime);

            const end = Date.parse(event.endTime);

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
                            `The proposed program overlaps ` +
                            `the currently scheduled broadcast: ` +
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
    // RENDER CONFLICT PREVIEW
    // ==================================================

    function renderValidation(entry, result) {

        const notice = $("manual-conflicts");

        notice.hidden = false;

        notice.className = result.valid
            ? "notice success"
            : "notice error";

        notice.replaceChildren();

        const video = state.catalog.get(
            getVideoId(entry.youtubeUrl)
        );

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
                video.title
            )

        );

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
                `Occurrences checked: ${result.occurrences.length}`
            )

        );

        notice.appendChild(

            element(
                "p",
                "",
                `Validation through: ` +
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
                    "The Python scheduling engine must " +
                    "validate the complete regenerated " +
                    "schedule before publication."
                )

            );

        }

    }


    // ==================================================
    // PREVIEW MANUAL PROGRAM
    // ==================================================

    function previewProgram() {

        invalidateValidation();

        try {

            if (!lookupVideo(false)) {
                return;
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

            const index = state.draft.entries.findIndex(
                existing => existing.id === entry.id
            );

            if (index >= 0) {

                state.draft.entries[index] = entry;

            } else {

                state.draft.entries.push(entry);

            }

            state.dirty = true;

            renderManualPrograms();

            resetForm();

            notify(
                "Program saved to local draft. " +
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

        $("manual-video-preview").hidden = true;

        state.selectedVideo = null;

        clearNotice();

        invalidateValidation();

    }


    // ==================================================
    // EDIT EXISTING MANUAL PROGRAM
    // ==================================================

    function editProgram(id) {

        const entry = state.draft.entries.find(
            item => item.id === id
        );

        if (!entry) {
            return;
        }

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

        lookupVideo(false);

        invalidateValidation();

        setNotice(
            "Editing manual programming draft. " +
            "Preview your changes before saving."
        );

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

        if ($("manual-entry-id").value === id) {

            resetForm();

        }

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

    function toggleProgram(id) {

        const entry = state.draft.entries.find(
            item => item.id === id
        );

        if (!entry) {
            return;
        }

        if (entry.enabled === false) {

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

        renderManualPrograms();

        notify(
            "Manual program status updated in draft.",
            "success"
        );

    }


    // ==================================================
    // EXPORT MANUAL SCHEDULE DRAFT
    // ==================================================

    function exportDraft() {

        const blob = new Blob(
            [JSON.stringify(state.draft, null, 2)],
            { type: "application/json" }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;

        link.download = "manual_schedule.json";

        document.body.appendChild(link);

        link.click();

        link.remove();

        setTimeout(
            () => URL.revokeObjectURL(url),
            1000
        );

        notify(
            "Manual schedule draft exported. " +
            "Live channel unchanged.",
            "success"
        );

    }


    // ==================================================
    // DISCARD LOCAL CHANGES
    // ==================================================

    function discardDraft() {

        if (!window.confirm(
            "Discard all local manual programming changes?"
        )) {
            return;
        }

        state.draft = clone(state.original);

        state.dirty = false;

        resetForm();

        renderManualPrograms();

        notify(
            "Local programming draft restored.",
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
            state.dirty ? "status-warning" : "status-muted",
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
            discardButton
        );

        container.appendChild(toolbar);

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

            const video = state.catalog.get(
                getVideoId(entry.youtubeUrl)
            );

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
                    repeatLabel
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
                    element("p", "", entry.notes)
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

            state.schedule = schedule;

            state.series = series.series;

            state.episodes = episodes.episodes;

            state.catalog = new Map(
                catalog.videos.map(video => [
                    video.id,
                    video
                ])
            );

            invalidateValidation();

        } catch (error) {

            console.warn(
                "[UNO TV MANUAL]",
                "Validation data refresh failed.",
                error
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

                "manual-youtube-url",

                "manual-start-date",

                "manual-start-time",

                "manual-repeat",

                "manual-end-date",

                "manual-notes",

                "manual-locked"

            ];

            for (const id of fields) {

                $(id).addEventListener(
                    "input",
                    invalidateValidation
                );

            }

            $("manual-youtube-url").addEventListener(
                "input",
                () => {

                    state.selectedVideo = null;

                    $("manual-video-preview").hidden = true;

                }
            );

            $("manual-locked").checked = true;

            $("manual-locked").disabled = true;

            $("save-manual-program").textContent =
                "Save Program Draft";

            invalidateValidation();

            renderManualPrograms();

            setInterval(
                refreshValidationData,
                60000
            );

            window.addEventListener(
                "beforeunload",
                event => {

                    if (state.dirty) {

                        event.preventDefault();

                        event.returnValue = "";

                    }

                }
            );

            console.log(
                "[UNO TV MANUAL] Manual scheduling initialized."
            );

        } catch (error) {

            console.error(
                "[UNO TV MANUAL]",
                error
            );

            notify(
                "Manual programming could not initialize.",
                "error"
            );

        }

    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            initialize
        );

    } else {

        initialize();

    }

})();

/* =====================================================
   END OF MANUAL PROGRAMMING MANAGEMENT
   ===================================================== */
