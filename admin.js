
/* ======================================================
   UNO TELEVISION
   VERSION 3.1.5 — PROGRAMMING MANAGEMENT DASHBOARD
   INTERNAL AND EXTERNAL VIDEO LIBRARY SUPPORT
   ====================================================== */

(() => {

    "use strict";

    const SETTINGS = {
        timezone: "America/Chicago",
        libraryPageSize: 24,
        refreshInterval: 60000,
        requestTimeout: 15000
    };

    const state = {
        page: "schedule",
        schedule: null,
        catalog: null,
        externalCatalog: null,
        externalDraft: null,
        series: null,
        episodes: null,
        manual: null,
        appearance: null,
        clock: null,
        videos: [],
        internalVideos: [],
        externalVideos: [],
        videosById: new Map(),
        events: [],
        selectedDate: "",
        libraryPage: 0,
        loading: false,
        lastRefresh: null,
        errors: []
    };

    const $ = id => document.getElementById(id);


    // ==================================================
    // GENERAL UTILITIES
    // ==================================================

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

    function setText(id, value) {

        const node = $(id);

        if (node) {
            node.textContent = value;
        }

    }

    function bind(id, event, callback) {

        const node = $(id);

        if (node) {
            node.addEventListener(event, callback);
        }

    }

    function formatDuration(value) {

        const total = Math.max(
            0,
            Math.floor(Number(value) || 0)
        );

        const hours = Math.floor(total / 3600);

        const minutes = Math.floor(
            (total % 3600) / 60
        );

        const seconds = total % 60;

        const pad = number =>
            String(number).padStart(2, "0");

        return hours
            ? `${hours}:${pad(minutes)}:${pad(seconds)}`
            : `${minutes}:${pad(seconds)}`;

    }

    function dateKey(value = Date.now()) {

        const date = new Date(value);

        if (!Number.isFinite(date.getTime())) {
            return "";
        }

        const parts = new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: SETTINGS.timezone,
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }
        ).formatToParts(date);

        const get = type =>
            parts.find(part => part.type === type)?.value;

        return `${get("year")}-${get("month")}-${get("day")}`;

    }

    function formatTime(value, includeSeconds = false) {

        const date = new Date(value);

        if (!Number.isFinite(date.getTime())) {
            return "--";
        }

        const options = {
            timeZone: SETTINGS.timezone,
            hour: "numeric",
            minute: "2-digit",
            hour12: true
        };

        if (includeSeconds) {
            options.second = "2-digit";
        }

        return new Intl.DateTimeFormat(
            "en-US",
            options
        ).format(date);

    }

    function formatInputTime(value) {

        const date = new Date(value);

        if (!Number.isFinite(date.getTime())) {
            return "12:00";
        }

        return new Intl.DateTimeFormat(
            "en-GB",
            {
                timeZone: SETTINGS.timezone,
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23"
            }
        ).format(date);

    }

    function formatDate(value) {

        if (!value) {
            return "--";
        }

        const date = new Date(value);

        if (!Number.isFinite(date.getTime())) {
            return "--";
        }

        return new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: SETTINGS.timezone,
                month: "short",
                day: "numeric",
                year: "numeric"
            }
        ).format(date);

    }

    function shiftDate(value, days) {

        const date = new Date(
            `${value || dateKey()}T12:00:00Z`
        );

        if (!Number.isFinite(date.getTime())) {
            return dateKey();
        }

        date.setUTCDate(
            date.getUTCDate() + days
        );

        return date.toISOString().slice(0, 10);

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
    // NOTIFICATIONS
    // ==================================================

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

        setTimeout(
            () => notice.remove(),
            5000
        );

    }

    function sourceLabel(source) {

        return ({
            flagship: "Flagship",
            automatic: "Automatic",
            supplemental: "Supplemental",
            manual: "Manual",
            external: "External",
            continuity: "Programming Board",
            filler: "Programming Board"
        })[source] || "Unknown";

    }

    function emptyState(container, message) {

        container.replaceChildren(
            element(
                "div",
                "empty-state",
                message
            )
        );

    }


    // ==================================================
    // DATA RETRIEVAL
    // ==================================================

    async function fetchJSON(filename) {

        const controller = new AbortController();

        const timeout = setTimeout(
            () => controller.abort(),
            SETTINGS.requestTimeout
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


    // ==================================================
    // VIDEO CATALOG VALIDATION
    // ==================================================

    function validVideo(video) {

        return Boolean(
            video &&
            /^[A-Za-z0-9_-]{11}$/.test(video.id || "") &&
            Number.isFinite(Number(video.duration)) &&
            Number(video.duration) > 0
        );

    }

    function validExternalCatalog(catalog) {

        return Boolean(
            catalog &&
            Array.isArray(catalog.videos) &&
            catalog.settings &&
            catalog.settings.manualSchedulingOnly === true &&
            catalog.settings.allowAutomaticRotation === false
        );

    }


    // ==================================================
    // NORMALIZE INTERNAL AND EXTERNAL VIDEO CATALOGS
    // ==================================================

    function normalizeVideoCatalogs() {

        const internalMap = new Map();

        const externalMap = new Map();

        const internal = Array.isArray(state.catalog?.videos)
            ? state.catalog.videos
            : [];

        for (const video of internal) {

            if (!validVideo(video)) {
                continue;
            }

            internalMap.set(video.id, {

                ...video,

                librarySource: "uno",

                libraryDraft: false

            });

        }

        const external = state.externalDraft ||
            state.externalCatalog;

        const publishedIds = new Set(
            validExternalCatalog(state.externalCatalog)
                ? state.externalCatalog.videos
                    .filter(validVideo)
                    .map(video => video.id)
                : []
        );

        if (validExternalCatalog(external)) {

            for (const video of external.videos) {

                if (!validVideo(video)) {
                    continue;
                }

                // UNO TV catalog takes precedence
                // when the same video exists in both.

                if (internalMap.has(video.id)) {
                    continue;
                }

                externalMap.set(video.id, {

                    ...video,

                    librarySource: "external",

                    libraryDraft:
                        !publishedIds.has(video.id),

                    manualSchedulingOnly: true,

                    allowAutomaticRotation: false

                });

            }

        }

        state.internalVideos = [
            ...internalMap.values()
        ];

        state.externalVideos = [
            ...externalMap.values()
        ];

        state.videos = [

            ...state.internalVideos,

            ...state.externalVideos

        ];

        state.videosById = new Map(
            state.videos.map(video => [
                video.id,
                video
            ])
        );

    }


    // ==================================================
    // NORMALIZE PROGRAMMING SCHEDULE
    // ==================================================

    function normalizeSchedule() {

        const programs = Array.isArray(
            state.schedule?.programs
        )
            ? state.schedule.programs
            : [];

        state.events = programs

            .filter(
                event =>
                    event &&
                    typeof event === "object"
            )

            .map(event => ({

                ...event,

                startTimestamp: Date.parse(
                    event.startTime
                ),

                endTimestamp: Date.parse(
                    event.endTime
                )

            }))

            .filter(event =>

                Number.isFinite(event.startTimestamp) &&

                Number.isFinite(event.endTimestamp) &&

                event.endTimestamp > event.startTimestamp

            )

            .sort((a, b) =>
                a.startTimestamp - b.startTimestamp
            );

    }

    function normalizeData() {

        normalizeVideoCatalogs();

        normalizeSchedule();

    }


    // ==================================================
    // RECEIVE LOCAL EXTERNAL VIDEO DRAFTS
    // ==================================================

    function handleExternalCatalogUpdate(event) {

        const catalog = event.detail?.catalog;

        if (!validExternalCatalog(catalog)) {

            console.warn(
                "[UNO TV ADMIN]",
                "Invalid external catalog update ignored."
            );

            return;

        }

        state.externalDraft = JSON.parse(
            JSON.stringify(catalog)
        );

        normalizeVideoCatalogs();

        renderLibrary();

        renderSystemStatus();

        console.log(
            "[UNO TV ADMIN]",
            "External video library updated."
        );

    }


    // ==================================================
    // LOAD DASHBOARD DATA
    // ==================================================

    async function loadDashboardData(
        manualRefresh = false
    ) {

        if (state.loading) {
            return;
        }

        state.loading = true;

        $("refresh-data").disabled = true;

        setText(
            "connection-status",
            "Refreshing..."
        );

        const files = {

            schedule: "schedule.json",

            catalog: "videos.json",

            externalCatalog: "external_videos.json",

            series: "series.json",

            episodes: "latest_episodes.json",

            manual: "manual_schedule.json",

            appearance: "appearance.json",

            clock: "broadcast_clock.json"

        };

        const entries = Object.entries(files);

        try {

            const results = await Promise.allSettled(

                entries.map(
                    ([key, filename]) =>
                        fetchJSON(filename)
                )

            );

            state.errors = [];

            results.forEach((result, index) => {

                const [key, filename] = entries[index];

                if (result.status === "fulfilled") {

                    if (
                        key === "externalCatalog" &&
                        !validExternalCatalog(result.value)
                    ) {

                        state.errors.push(filename);

                        console.warn(
                            "[UNO TV ADMIN]",
                            "Invalid external catalog configuration."
                        );

                        return;

                    }

                    state[key] = result.value;

                } else {

                    state.errors.push(filename);

                    console.warn(
                        "[UNO TV ADMIN]",
                        filename,
                        result.reason
                    );

                }

            });

            normalizeData();

            const status = $("connection-status");

            status.classList.remove(
                "connected",
                "disconnected"
            );

            if (state.errors.length === 0) {

                status.textContent = "Data connected";

                status.classList.add("connected");

                state.lastRefresh = Date.now();

                setText(
                    "last-refresh-time",
                    `Last refreshed: ${
                        formatTime(state.lastRefresh, true)
                    } CT`
                );

            } else {

                status.textContent =
                    `${state.errors.length} data source(s) unavailable`;

                status.classList.add("disconnected");

            }

            renderSummary();

            renderSchedule();

            renderLibrary();

            renderRecurring();

            renderSystemStatus();

            renderBranding();

            // Local scheduling and appearance drafts
            // are managed by their respective modules.
            // Do not overwrite them during refresh.

            if (manualRefresh) {

                notify(

                    state.errors.length
                        ? "Some data sources could not be refreshed."
                        : "Dashboard data refreshed.",

                    state.errors.length
                        ? "warning"
                        : "success"

                );

            }

        } catch (error) {

            console.error(
                "[UNO TV ADMIN]",
                error
            );

            notify(
                "Unable to refresh dashboard.",
                "error"
            );

        } finally {

            state.loading = false;

            $("refresh-data").disabled = false;

        }

    }


    // ==================================================
    // NAVIGATION
    // ==================================================

    function showPage(page) {

        const target = $(`page-${page}`);

        if (!target) {
            return;
        }

        state.page = page;

        document.querySelectorAll(".admin-page")

            .forEach(section => {

                section.hidden =
                    section.id !== `page-${page}`;

            });

        document.querySelectorAll(".nav-button")

            .forEach(button => {

                const active =
                    button.dataset.page === page;

                button.classList.toggle(
                    "active",
                    active
                );

                if (active) {

                    button.setAttribute(
                        "aria-current",
                        "page"
                    );

                } else {

                    button.removeAttribute(
                        "aria-current"
                    );

                }

            });

        if (page === "appearance") {

            initializeAppearancePreview();

        }

        if (page === "schedule") {

            renderSchedule();

        }

        if (page === "library") {

            renderLibrary();

        }

        if (page === "recurring") {

            renderRecurring();

        }

        if (page === "system") {

            renderSystemStatus();

        }

        window.scrollTo(0, 0);

    }


    // ==================================================
    // SCHEDULE SUMMARY
    // ==================================================

    function renderSummary() {

        const videos = state.events.filter(
            event => event.eventType === "video"
        );

        const flagships = videos.filter(
            event => event.source === "flagship"
        );

        const manual = videos.filter(
            event => event.source === "manual"
        );

        const total = state.events.reduce(

            (sum, event) =>
                sum + (Number(event.duration) || 0),

            0

        );

        const filler = state.events

            .filter(
                event => event.eventType === "filler"
            )

            .reduce(

                (sum, event) =>
                    sum + (Number(event.duration) || 0),

                0

            );

        setText(
            "summary-programs",
            state.schedule ? videos.length : "--"
        );

        setText(
            "summary-flagships",
            state.schedule ? flagships.length : "--"
        );

        setText(
            "summary-manual",
            state.schedule ? manual.length : "--"
        );

        setText(
            "summary-filler",
            total
                ? `${(filler / total * 100).toFixed(2)}%`
                : "--"
        );

    }


    // ==================================================
    // DAILY PROGRAMMING SCHEDULE
    // ==================================================

    function renderSchedule() {

        const container = $("schedule-table-body");

        container.replaceChildren();

        const now = Date.now();

        const showFiller =
            $("show-filler-events").checked;

        const events = state.events.filter(event =>

            dateKey(event.startTimestamp) ===
                state.selectedDate

            &&

            (
                showFiller ||
                event.eventType !== "filler"
            )

        );

        if (!events.length) {

            const row = element("tr");

            const cell = element(
                "td",
                "empty-state",
                state.schedule
                    ? "No scheduled programming for this date."
                    : "Programming schedule unavailable."
            );

            cell.colSpan = 5;

            row.appendChild(cell);

            container.appendChild(row);

            return;

        }

        const fragment =
            document.createDocumentFragment();

        for (const event of events) {

            const row = element(
                "tr",
                "schedule-row"
            );

            const current =

                event.startTimestamp <= now &&

                now < event.endTimestamp;

            row.classList.toggle(
                "current",
                current
            );

            row.classList.toggle(
                "past",
                event.endTimestamp <= now
            );

            row.classList.toggle(
                "filler",
                event.eventType === "filler"
            );

            const time = element(

                "td",

                "",

                formatTime(

                    event.startTimestamp,

                    event.eventType === "filler" ||

                    event.source === "supplemental"

                )

            );

            const program = element("td");

            program.appendChild(

                element(

                    "div",

                    "schedule-program-title",

                    event.seriesName ||

                    event.title ||

                    (
                        event.eventType === "filler"
                            ? "Programming Board"
                            : "Scheduled Program"
                    )

                )

            );

            if (
                event.seriesName &&
                event.seriesName !== event.title
            ) {

                program.appendChild(

                    element(
                        "div",
                        "schedule-program-details",
                        event.title
                    )

                );

            }

            const video = state.videosById.get(
                event.videoId
            );

            const external =

                event.videoSource === "external" ||

                video?.librarySource === "external";

            if (external) {

                program.appendChild(

                    element(
                        "div",
                        "schedule-program-details",
                        "External YouTube Programming"
                    )

                );

            }

            if (current) {

                program.appendChild(

                    element(
                        "div",
                        "schedule-program-details",
                        "NOW SCHEDULED"
                    )

                );

            }

            const runtime = element(

                "td",

                "",

                formatDuration(

                    event.duration ??

                    (
                        event.endTimestamp -
                        event.startTimestamp
                    ) / 1000

                )

            );

            const source = element("td");

            const sourceType =
                event.eventType === "filler"
                    ? "continuity"
                    : event.source;

            source.appendChild(

                element(

                    "span",

                    `source-badge ${sourceType}`,

                    sourceLabel(sourceType)

                )

            );

            const actions = element("td");

            if (

                event.eventType === "video" &&

                event.startTimestamp > now &&

                ["automatic", "supplemental"]
                    .includes(event.source)

            ) {

                const button = element(
                    "button",
                    "button-small",
                    "Replace"
                );

                button.type = "button";

                button.addEventListener(
                    "click",
                    () => prepareReplacement(event)
                );

                actions.appendChild(button);

            } else if (
                event.source === "flagship"
            ) {

                actions.appendChild(

                    element(
                        "span",
                        "status-muted",
                        "Protected"
                    )

                );

            } else if (

                event.source === "manual" &&

                event.startTimestamp > now

            ) {

                const button = element(
                    "button",
                    "button-small",
                    "Manage"
                );

                button.type = "button";

                button.addEventListener(
                    "click",
                    () => {

                        showPage("add-program");

                        $("manual-program-list")
                            .scrollIntoView({

                                behavior: "smooth",

                                block: "start"

                            });

                    }
                );

                actions.appendChild(button);

            } else {

                actions.textContent = "—";

            }

            row.append(
                time,
                program,
                runtime,
                source,
                actions
            );

            fragment.appendChild(row);

        }

        container.appendChild(fragment);

    }

    function setScheduleDate(value) {

        if (!value) {
            return;
        }

        state.selectedDate = value;

        $("schedule-date").value = value;

        renderSchedule();

    }


    // ==================================================
    // MANUAL PROGRAM FORM PREPARATION
    // ==================================================

    function invalidateManualSelection() {

        const saveButton = $("save-manual-program");

        if (saveButton) {

            saveButton.disabled = true;

        }

        const urlField = $("manual-youtube-url");

        if (urlField) {

            urlField.dispatchEvent(

                new Event(
                    "input",
                    { bubbles: true }
                )

            );

        }

    }

    function resetManualForm() {

        $("manual-entry-id").value = "";

        $("manual-youtube-url").value = "";

        $("manual-start-date").value =
            state.selectedDate || dateKey();

        $("manual-start-time").value = "12:00";

        $("manual-repeat").value = "once";

        $("manual-end-date").value = "";

        $("manual-notes").value = "";

        $("manual-locked").checked = true;

        $("manual-video-preview").hidden = true;

        $("manual-conflicts").hidden = true;

        $("manual-conflicts").className = "notice";

        invalidateManualSelection();

    }


    // ==================================================
    // PREPARE PROGRAM REPLACEMENT
    // ==================================================

    function prepareReplacement(event) {

        if (event.startTimestamp <= Date.now()) {

            notify(
                "This program has already started.",
                "warning"
            );

            return;

        }

        if (

            !["automatic", "supplemental"]
                .includes(event.source)

        ) {

            notify(
                "This program is protected from direct replacement.",
                "warning"
            );

            return;

        }

        resetManualForm();

        $("manual-start-date").value =
            dateKey(event.startTimestamp);

        $("manual-start-time").value =
            formatInputTime(event.startTimestamp);

        const notice = $("manual-conflicts");

        notice.hidden = false;

        notice.className = "notice";

        notice.textContent =

            `Replacing: ${event.title}. ` +

            "Enter the new YouTube video URL, " +

            "then preview the scheduling change.";

        showPage("add-program");

    }


    // ==================================================
    // PREPARE PROGRAM FROM VIDEO LIBRARY
    // ==================================================

    function prepareLibraryProgram(video) {

        if (

            video.librarySource === "external" &&

            !window.UNOTVApi?.isConnected()

        ) {

            notify(
                "Connect API before scheduling an external video.",
                "warning"
            );

            return;

        }

        resetManualForm();

        $("manual-youtube-url").value =
            videoUrl(video.id);

        invalidateManualSelection();

        showPage("add-program");

        const lookupButton = $("lookup-video");

        if (lookupButton && !lookupButton.disabled) {

            lookupButton.click();

        }

    }


    // ==================================================
    // VIDEO LIBRARY FILTERING
    // ==================================================

    function getFilteredVideos() {

        const query = $("library-search")

            .value

            .trim()

            .toLowerCase();

        const durationFilter =
            $("library-duration-filter").value;

        const sourceFilter =
            $("library-source-filter")?.value || "all";

        const sort = $("library-sort").value;

        const videos = state.videos.filter(video => {

            if (

                sourceFilter !== "all" &&

                video.librarySource !== sourceFilter

            ) {

                return false;

            }

            const searchable = [

                video.title,

                video.description,

                video.seriesName,

                video.channelName,

                video.channelTitle,

                video.productionDate,

                video.publishedAt,

                video.librarySource === "external"
                    ? "external manual only"
                    : "uno television"

            ]

                .filter(Boolean)

                .join(" ")

                .toLowerCase();

            if (

                query &&

                !searchable.includes(query)

            ) {

                return false;

            }

            const duration = Number(video.duration);

            switch (durationFilter) {

                case "short":

                    return duration < 600;

                case "medium":

                    return duration >= 600 &&
                           duration < 1500;

                case "half-hour":

                    return duration >= 1500 &&
                           duration <= 1800;

                case "extended":

                    return duration > 1800;

                default:

                    return true;

            }

        });

        const published = video =>
            Date.parse(video.publishedAt) || 0;

        const views = video =>

            Number(

                video.views ??

                video.viewCount ??

                0

            ) || 0;

        videos.sort((a, b) => {

            switch (sort) {

                case "oldest":

                    return published(a) - published(b);

                case "popular":

                    return views(b) - views(a);

                case "title":

                    return String(a.title || "")

                        .localeCompare(
                            String(b.title || "")
                        );

                case "duration":

                    return Number(b.duration || 0) -

                           Number(a.duration || 0);

                default:

                    return published(b) - published(a);

            }

        });

        return videos;

    }


    // ==================================================
    // VIDEO LIBRARY SOURCE FILTER
    // ==================================================

    function initializeLibrarySourceFilter() {

        const filter = $("library-source-filter");

        if (!filter) {

            console.warn(
                "[UNO TV ADMIN]",
                "Library source filter not found."
            );

            return;

        }

        filter.hidden = false;

        filter.disabled = false;

        filter.value = "all";

        filter.addEventListener(

            "change",

            () => {

                state.libraryPage = 0;

                renderLibrary();

            }

        );

    }


    // ==================================================
    // VIDEO LIBRARY SUMMARY
    // ==================================================

    function renderLibrarySummary() {

        let summary = $("library-source-summary");

        if (!summary) {

            summary = element("div");

            summary.id = "library-source-summary";

            summary.className = "status-muted";

            summary.style.margin = "12px 0";

            summary.style.fontSize = "13px";

            const results = $("library-results");

            results.parentNode.insertBefore(
                summary,
                results
            );

        }

        const internalCount =
            state.internalVideos.length;

        const externalCount =
            state.externalVideos.length;

        const draftCount =
            state.externalVideos.filter(
                video => video.libraryDraft
            ).length;

        let text =

            `${internalCount.toLocaleString()} UNO TV videos` +

            ` · ${externalCount.toLocaleString()} external videos`;

        if (draftCount > 0) {

            text += ` · ${draftCount} unpublished`;

        }

        if (state.errors.includes("external_videos.json")) {

            text += " · External catalog refresh unavailable";

        }

        summary.textContent = text;

    }


    // ==================================================
    // VIDEO LIBRARY CARDS
    // ==================================================

    function createVideoCard(video) {

        const external =
            video.librarySource === "external";

        const card = element(
            "article",
            "video-card"
        );

        const wrapper = element(
            "div",
            "video-thumbnail-wrapper"
        );

        const image = element(
            "img",
            "video-thumbnail"
        );

        image.src = thumbnailUrl(video.id);

        image.alt = "";

        image.loading = "lazy";

        const duration = element(
            "span",
            "video-duration",
            formatDuration(video.duration)
        );

        wrapper.append(
            image,
            duration
        );

        const content = element(
            "div",
            "video-card-content"
        );

        const title = element(
            "div",
            "video-card-title",
            video.title || "Untitled Program"
        );

        const channel = element(

            "div",

            "video-card-metadata",

            external

                ? (
                    video.channelName ||
                    video.channelTitle ||
                    "External YouTube Channel"
                )

                : "UNO Television"

        );

        const viewCount = Number(

            video.views ??

            video.viewCount ??

            0

        ) || 0;

        const metadata = element(

            "div",

            "video-card-metadata",

            `${formatDate(video.publishedAt)} · ` +

            `${viewCount.toLocaleString()} views`

        );

        const source = element(

            "span",

            external
                ? "source-badge manual"
                : "source-badge automatic",

            external
                ? "External — Manual Only"
                : "UNO Television"

        );

        const sourceRow = element("div");

        sourceRow.style.margin = "8px 0";

        sourceRow.appendChild(source);

        if (video.libraryDraft) {

            const draft = element(
                "span",
                "status-warning",
                "Unpublished draft"
            );

            draft.style.display = "block";

            draft.style.fontSize = "12px";

            draft.style.marginTop = "5px";

            sourceRow.appendChild(draft);

        }

        if (external) {

            const rights = element(

                "div",

                video.rightsConfirmed === true

                    ? "status-success"

                    : "status-warning",

                video.rightsConfirmed === true

                    ? "Rights confirmation recorded"

                    : "Rights confirmation required"

            );

            rights.style.fontSize = "12px";

            rights.style.marginTop = "5px";

            sourceRow.appendChild(rights);

        }

        const actions = element(
            "div",
            "video-card-actions"
        );

        const watch = element(
            "button",
            "button-small",
            "Watch"
        );

        watch.type = "button";

        watch.addEventListener(

            "click",

            () => {

                window.open(

                    videoUrl(video.id),

                    "_blank",

                    "noopener,noreferrer"

                );

            }

        );

        const schedule = element(

            "button",

            "button-primary button-small",

            "Schedule"

        );

        schedule.type = "button";

        schedule.addEventListener(

            "click",

            () => prepareLibraryProgram(video)

        );

        actions.append(
            watch,
            schedule
        );

        content.append(

            title,

            channel,

            metadata,

            sourceRow,

            actions

        );

        card.append(
            wrapper,
            content
        );

        return card;

    }


    // ==================================================
    // RENDER VIDEO LIBRARY
    // ==================================================

    function renderLibrary() {

        const videos = getFilteredVideos();

        const pageCount = Math.max(

            1,

            Math.ceil(

                videos.length /
                SETTINGS.libraryPageSize

            )

        );

        state.libraryPage = Math.max(

            0,

            Math.min(

                state.libraryPage,

                pageCount - 1

            )

        );

        const start =

            state.libraryPage *
            SETTINGS.libraryPageSize;

        const page = videos.slice(

            start,

            start + SETTINGS.libraryPageSize

        );

        const container = $("library-results");

        container.replaceChildren();

        renderLibrarySummary();

        if (!page.length) {

            const filter =
                $("library-source-filter")?.value;

            let message = "No matching videos.";

            if (!state.catalog && !state.externalCatalog) {

                message = "Video library unavailable.";

            } else if (

                filter === "external" &&

                state.externalVideos.length === 0

            ) {

                message =

                    "No external videos have been added yet. " +

                    "Use Add Program to retrieve and save " +

                    "an external YouTube video.";

            }

            emptyState(
                container,
                message
            );

        } else {

            const fragment =
                document.createDocumentFragment();

            page.forEach(video => {

                fragment.appendChild(
                    createVideoCard(video)
                );

            });

            container.appendChild(fragment);

        }

        setText(

            "library-video-count",

            `${videos.length.toLocaleString()} videos`

        );

        setText(

            "library-page-number",

            `Page ${state.libraryPage + 1} of ${pageCount}`

        );

        $("library-previous").disabled =
            state.libraryPage === 0;

        $("library-next").disabled =
            state.libraryPage >= pageCount - 1;

    }


    // ==================================================
    // RECURRING PROGRAMMING
    // ==================================================

    function renderRecurring() {

        const container = $("recurring-series-list");

        container.replaceChildren();

        const series = Array.isArray(
            state.series?.series
        )
            ? state.series.series
            : [];

        if (!series.length) {

            emptyState(
                container,
                "No recurring series available."
            );

            return;

        }

        for (const item of series) {

            const card = element(
                "div",
                "recurring-series-card"
            );

            const header = element(
                "div",
                "recurring-series-header"
            );

            header.append(

                element(
                    "h3",
                    "",
                    item.name || item.id
                ),

                element(
                    "span",
                    "source-badge flagship",
                    item.enabled === false
                        ? "Disabled"
                        : "Enabled"
                )

            );

            card.appendChild(header);

            const episode =
                state.episodes?.episodes?.[item.id];

            card.appendChild(

                element(

                    "p",

                    "",

                    episode

                        ? `Latest episode: ${episode.title}`

                        : "Latest episode unavailable."

                )

            );

            if (episode) {

                card.appendChild(

                    element(

                        "p",

                        "",

                        `Runtime: ${
                            formatDuration(episode.duration)
                        } · Published: ${
                            formatDate(episode.publishedAt)
                        }`

                    )

                );

            }

            const configuredAirtimes =
                Array.isArray(item.airtimes)
                    ? item.airtimes
                    : [];

            card.appendChild(

                element(

                    "p",

                    "",

                    `${configuredAirtimes.length} ` +

                    "scheduled daily airings on enabled days."

                )

            );

            const airtimes = element(
                "div",
                "series-airtimes"
            );

            for (const time of configuredAirtimes) {

                airtimes.appendChild(

                    element(
                        "span",
                        "airtime-chip",
                        `${time} CT`
                    )

                );

            }

            card.appendChild(airtimes);

            if (Array.isArray(item.days)) {

                const days = element(

                    "p",

                    "",

                    `Broadcast days: ${item.days.join(", ")}`

                );

                days.style.marginTop = "12px";

                card.appendChild(days);

            }

            if (item.playlistId) {

                const link = element(
                    "a",
                    "",
                    "View YouTube playlist"
                );

                link.href =

                    "https://www.youtube.com/playlist?list=" +

                    encodeURIComponent(item.playlistId);

                link.target = "_blank";

                link.rel = "noopener noreferrer";

                const linkRow = element("p");

                linkRow.style.marginTop = "16px";

                linkRow.appendChild(link);

                card.appendChild(linkRow);

            }

            container.appendChild(card);

        }

    }


    // ==================================================
    // DASHBOARD BRANDING
    // ==================================================

    let currentBrandingSource = null;

    function renderBranding() {

        const branding = state.appearance?.branding;

        if (!branding) {
            return;
        }

        const name = String(

            branding.stationName ||

            "UNO Television"

        );

        setText(
            "admin-station-name",
            name.toUpperCase()
        );

        const logo = $("admin-logo");

        const fallback = $("admin-station-name");

        logo.alt = name;

        if (

            branding.logo?.enabled &&

            branding.logo?.path

        ) {

            const source = branding.logo.path;

            if (

                currentBrandingSource === source &&

                logo.complete &&

                logo.naturalWidth > 0

            ) {

                logo.hidden = false;

                fallback.hidden = true;

                return;

            }

            currentBrandingSource = source;

            logo.onload = () => {

                if (currentBrandingSource !== source) {
                    return;
                }

                logo.hidden = false;

                fallback.hidden = true;

            };

            logo.onerror = () => {

                if (currentBrandingSource !== source) {
                    return;
                }

                logo.hidden = true;

                fallback.hidden = false;

                currentBrandingSource = null;

            };

            logo.src = source;

        } else {

            currentBrandingSource = null;

            logo.onload = null;

            logo.onerror = null;

            logo.removeAttribute("src");

            logo.hidden = true;

            fallback.hidden = false;

        }

    }


    // ==================================================
    // APPEARANCE PREVIEW
    // ==================================================

    function initializeAppearancePreview() {

        const frame = $("appearance-preview");

        if (!frame) {
            return;
        }

        if (!frame.getAttribute("src")) {

            frame.src =

                frame.dataset.src ||

                "showcase.html";

        }

        console.log(
            "[UNO TV ADMIN] Appearance preview opened."
        );

    }


    // ==================================================
    // SYSTEM STATUS UTILITIES
    // ==================================================

    function statusRow(
        container,
        label,
        value,
        style = ""
    ) {

        const row = element(
            "div",
            "status-row"
        );

        row.append(

            element(
                "span",
                "",
                label
            ),

            element(
                "strong",
                style,
                value
            )

        );

        container.appendChild(row);

    }


    // ==================================================
    // ADMINISTRATIVE API STATUS
    // ==================================================

    function renderAPIStatus() {

        const container = $("system-api-status");

        if (!container) {
            return;
        }

        container.replaceChildren();

        const api = window.UNOTVApi;

        const status = api?.getStatus();

        statusRow(

            container,

            "Backend provider",

            "Cloudflare Workers"

        );

        statusRow(

            container,

            "Backend availability",

            status?.online === true

                ? "Online"

                : status?.online === false

                    ? "Unavailable"

                    : "Not verified",

            status?.online === true

                ? "status-success"

                : "status-warning"

        );

        statusRow(

            container,

            "Administrator authentication",

            status?.connected

                ? "Connected"

                : "Disconnected",

            status?.connected

                ? "status-success"

                : "status-muted"

        );

        statusRow(

            container,

            "YouTube API",

            status?.youtubeConfigured

                ? "Available"

                : "Not verified",

            status?.youtubeConfigured

                ? "status-success"

                : "status-muted"

        );

        statusRow(

            container,

            "Backend version",

            status?.serverVersion || "--"

        );

        statusRow(

            container,

            "Credential storage",

            "Cloudflare Secrets"

        );

        statusRow(

            container,

            "Administrator session",

            "Browser memory only"

        );

    }


    // ==================================================
    // SYSTEM STATUS
    // ==================================================

    function renderSystemStatus() {

        const schedule = $("system-schedule-status");

        const catalog = $("system-catalog-status");

        const series = $("system-series-status");

        schedule.replaceChildren();

        catalog.replaceChildren();

        series.replaceChildren();

        const now = Date.now();

        const current = state.events.find(event =>

            event.startTimestamp <= now &&

            now < event.endTimestamp

        );

        statusRow(

            schedule,

            "Schedule version",

            state.schedule?.version || "Unavailable"

        );

        statusRow(

            schedule,

            "Schedule generated",

            state.schedule?.generatedAt

                ? `${formatDate(
                    state.schedule.generatedAt
                )} ${formatTime(
                    state.schedule.generatedAt
                )} CT`

                : "--"

        );

        statusRow(

            schedule,

            "Schedule coverage",

            current
                ? "Active"
                : "No current event",

            current
                ? "status-success"
                : "status-warning"

        );

        statusRow(

            schedule,

            "Currently scheduled",

            current?.title ||

            (
                current?.eventType === "filler"
                    ? "Programming Board"
                    : "--"
            )

        );

        const scheduleEnd =

            state.schedule?.scheduleEnd ||

            state.events.at(-1)?.endTime;

        statusRow(

            schedule,

            "Schedule ends",

            scheduleEnd

                ? `${formatDate(scheduleEnd)} ${
                    formatTime(scheduleEnd)
                } CT`

                : "--"

        );

        statusRow(

            schedule,

            "Preserved events",

            String(
                state.schedule?.preservedEvents || 0
            )

        );

        statusRow(

            schedule,

            "Persistent history records",

            state.schedule?.playbackHistory

                ? String(

                    Object.keys(
                        state.schedule.playbackHistory
                    ).length

                )

                : "Not reported"

        );

        statusRow(

            schedule,

            "Published manual overrides",

            Array.isArray(state.manual?.entries)

                ? String(state.manual.entries.length)

                : "Unavailable"

        );


        // ----------------------------------------------
        // VIDEO CATALOG STATUS
        // ----------------------------------------------

        statusRow(

            catalog,

            "UNO TV catalog videos",

            state.internalVideos.length.toLocaleString()

        );

        statusRow(

            catalog,

            "External videos",

            state.externalVideos.length.toLocaleString()

        );

        statusRow(

            catalog,

            "Total library videos",

            state.videos.length.toLocaleString()

        );

        statusRow(

            catalog,

            "Unpublished external videos",

            String(

                state.externalVideos.filter(
                    video => video.libraryDraft
                ).length

            )

        );

        statusRow(

            catalog,

            "UNO TV catalog availability",

            state.catalog
                ? "Available"
                : "Unavailable",

            state.catalog
                ? "status-success"
                : "status-error"

        );

        statusRow(

            catalog,

            "External catalog availability",

            state.externalCatalog
                ? "Available"
                : "Unavailable",

            state.externalCatalog
                ? "status-success"
                : "status-warning"

        );

        statusRow(

            catalog,

            "External automatic rotation",

            "Disabled by catalog configuration",

            "status-muted"

        );


        // ----------------------------------------------
        // FLAGSHIP PROGRAMMING STATUS
        // ----------------------------------------------

        const configuredSeries = Array.isArray(
            state.series?.series
        )
            ? state.series.series
            : [];

        for (const item of configuredSeries) {

            const episode =
                state.episodes?.episodes?.[item.id];

            statusRow(

                series,

                item.name || item.id,

                episode?.title || "Unavailable"

            );

        }

        if (!configuredSeries.length) {

            emptyState(
                series,
                "Flagship programming data unavailable."
            );

        }

        statusRow(

            schedule,

            "Data refresh errors",

            state.errors.length

                ? state.errors.join(", ")

                : "None",

            state.errors.length

                ? "status-warning"

                : "status-success"

        );

        statusRow(

            schedule,

            "Actual display playback",

            "Not monitored remotely",

            "status-muted"

        );

        renderAPIStatus();


        // ----------------------------------------------
        // PUBLISHING STATUS
        // ----------------------------------------------

        const publishing = $("system-publishing-status");

        if (publishing) {

            publishing.replaceChildren();

            statusRow(

                publishing,

                "Appearance editing",

                "Local draft mode",

                "status-muted"

            );

            statusRow(

                publishing,

                "Manual programming",

                "Local draft mode",

                "status-muted"

            );

            statusRow(

                publishing,

                "External programming",

                "Local draft mode",

                "status-muted"

            );

            statusRow(

                publishing,

                "Secure publishing",

                "Not connected",

                "status-warning"

            );

            publishing.appendChild(

                element(

                    "p",

                    "",

                    "Exported drafts do not modify the live channel."

                )

            );

        }

    }


    // ==================================================
    // EVENT HANDLERS
    // ==================================================

    function initializeEvents() {

        // ----------------------------------------------
        // NAVIGATION
        // ----------------------------------------------

        document.querySelectorAll(".nav-button")

            .forEach(button => {

                button.addEventListener(

                    "click",

                    () => showPage(button.dataset.page)

                );

            });


        // ----------------------------------------------
        // DATA REFRESH
        // ----------------------------------------------

        bind(

            "refresh-data",

            "click",

            () => loadDashboardData(true)

        );


        // ----------------------------------------------
        // SCHEDULE NAVIGATION
        // ----------------------------------------------

        bind(

            "schedule-date",

            "change",

            event => setScheduleDate(event.target.value)

        );

        bind(

            "schedule-previous-day",

            "click",

            () => setScheduleDate(
                shiftDate(state.selectedDate, -1)
            )

        );

        bind(

            "schedule-next-day",

            "click",

            () => setScheduleDate(
                shiftDate(state.selectedDate, 1)
            )

        );

        bind(

            "schedule-today",

            "click",

            () => setScheduleDate(dateKey())

        );

        bind(

            "show-filler-events",

            "change",

            renderSchedule

        );


        // ----------------------------------------------
        // ADD PROGRAM NAVIGATION
        // ----------------------------------------------

        bind(

            "schedule-add-program",

            "click",

            () => {

                resetManualForm();

                showPage("add-program");

            }

        );


        // ----------------------------------------------
        // VIDEO LIBRARY FILTERS
        // ----------------------------------------------

        for (const id of [

            "library-search",

            "library-duration-filter",

            "library-sort"

        ]) {

            bind(

                id,

                "input",

                () => {

                    state.libraryPage = 0;

                    renderLibrary();

                }

            );

        }

        initializeLibrarySourceFilter();


        // ----------------------------------------------
        // VIDEO LIBRARY PAGINATION
        // ----------------------------------------------

        bind(

            "library-previous",

            "click",

            () => {

                state.libraryPage--;

                renderLibrary();

            }

        );

        bind(

            "library-next",

            "click",

            () => {

                state.libraryPage++;

                renderLibrary();

            }

        );


        // ----------------------------------------------
        // EXTERNAL CATALOG DRAFT UPDATES
        // ----------------------------------------------

        window.addEventListener(

            "uno-tv-external-catalog-updated",

            handleExternalCatalogUpdate

        );


        // ----------------------------------------------
        // ADMINISTRATIVE API STATUS UPDATES
        // ----------------------------------------------

        window.addEventListener(

            "uno-tv-api-status",

            () => {

                renderAPIStatus();

            }

        );


        // ----------------------------------------------
        // SECURE PUBLISHING RESTRICTIONS
        // ----------------------------------------------

        $("publish-changes").disabled = true;

        $("add-recurring-series").disabled = true;

        // admin-schedule.js manages Save Program Draft.
        // admin-appearance.js manages customization.
        // admin-auth.js manages administrator login.


        // ----------------------------------------------
        // INTERNET RECOVERY
        // ----------------------------------------------

        window.addEventListener(

            "online",

            () => {

                loadDashboardData();

            }

        );

        window.addEventListener(

            "offline",

            () => {

                const status = $("connection-status");

                status.textContent = "Offline";

                status.classList.remove("connected");

                status.classList.add("disconnected");

            }

        );

    }


    // ==================================================
    // APPLICATION INITIALIZATION
    // ==================================================

    let dashboardInitialized = false;

    async function initializeDashboard() {

        if (dashboardInitialized) {
            return;
        }

        dashboardInitialized = true;

        state.selectedDate = dateKey();

        $("schedule-date").value =
            state.selectedDate;

        $("manual-start-date").value =
            state.selectedDate;

        $("manual-start-time").value =
            "12:00";

        initializeEvents();

        showPage("schedule");

        await loadDashboardData();


        // ----------------------------------------------
        // REFRESH CURRENT PROGRAM HIGHLIGHTING
        // ----------------------------------------------

        setInterval(() => {

            if (state.page === "schedule") {

                renderSchedule();

            }

            if (state.page === "system") {

                renderSystemStatus();

            }

        }, 15000);


        // ----------------------------------------------
        // AUTOMATIC DATA REFRESH
        // ----------------------------------------------

        setInterval(

            () => loadDashboardData(),

            SETTINGS.refreshInterval

        );

        console.log(

            "[UNO TV ADMIN] Version 3.1.5 initialized."

        );

        console.log(

            "[UNO TV ADMIN] Internal and external video libraries enabled."

        );

        console.log(

            "[UNO TV ADMIN] Appearance, scheduling and authentication remain independent."

        );

    }


    // ==================================================
    // START DASHBOARD
    // ==================================================

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            initializeDashboard,

            { once: true }

        );

    } else {

        initializeDashboard();

    }

})();

/* ======================================================
   END OF UNO TELEVISION ADMINISTRATIVE DASHBOARD
   ====================================================== */
