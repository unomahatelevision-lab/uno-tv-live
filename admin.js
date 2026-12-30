
// ======================================================
// UNO TELEVISION
// VERSION 3.1.3 — PROGRAMMING MANAGEMENT DASHBOARD
//
// Independent appearance and manual scheduling modules.
// ======================================================

(() => {

    "use strict";


    // ==================================================
    // CONFIGURATION
    // ==================================================

    const SETTINGS = {

        timezone: "America/Chicago",

        libraryPageSize: 24,

        refreshInterval: 60000,

        requestTimeout: 15000

    };


    // ==================================================
    // APPLICATION STATE
    // ==================================================

    const state = {

        page: "schedule",

        schedule: null,

        catalog: null,

        series: null,

        episodes: null,

        manual: null,

        appearance: null,

        clock: null,

        videos: [],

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

            parts.find(
                part => part.type === type
            )?.value;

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
    // NORMALIZE DATA
    // ==================================================

    function normalizeData() {

        state.videos = Array.isArray(

            state.catalog?.videos

        )

            ? state.catalog.videos.filter(

                video =>

                    video &&

                    /^[A-Za-z0-9_-]{11}$/.test(

                        video.id || ""

                    )

            )

            : [];


        state.videosById = new Map(

            state.videos.map(

                video => [video.id, video]

            )

        );


        const programs = Array.isArray(

            state.schedule?.programs

        )

            ? state.schedule.programs

            : [];


        state.events = programs

            .filter(event => event && typeof event === "object")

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


    // ==================================================
    // LOAD DASHBOARD DATA
    // ==================================================

    async function loadDashboardData(manualRefresh = false) {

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

                    ([key, filename]) => fetchJSON(filename)

                )

            );


            state.errors = [];


            results.forEach((result, index) => {

                const [key, filename] = entries[index];

                if (result.status === "fulfilled") {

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

                    `Last refreshed: ${formatTime(

                        state.lastRefresh,

                        true

                    )} CT`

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


            // IMPORTANT:
            //
            // Do not render the manual programming list.
            //
            // admin-schedule.js owns manual programming
            // drafts, editing and conflict validation.
            //
            // Do not populate appearance controls.
            //
            // admin-appearance.js owns appearance drafts.
            //
            // Automatic dashboard refreshes must never
            // overwrite either module's local changes.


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


        const fragment = document.createDocumentFragment();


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


            // ------------------------------------------
            // FUTURE AUTOMATIC PROGRAMMING
            // ------------------------------------------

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


            // ------------------------------------------
            // PROTECTED FLAGSHIP PROGRAMMING
            // ------------------------------------------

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


            // ------------------------------------------
            // EXISTING MANUAL PROGRAMMING
            // ------------------------------------------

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
    //
    // The core dashboard may prepare the form when
    // selecting a program from the schedule or library.
    //
    // All validation, saving, editing and draft
    // management belong to admin-schedule.js.
    //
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


        // Invalidate any previously validated draft.

        invalidateManualSelection();

    }


    // ==================================================
    // PREPARE PROGRAM REPLACEMENT
    // ==================================================

    function prepareReplacement(event) {

        resetManualForm();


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

        resetManualForm();


        $("manual-youtube-url").value =

            videoUrl(video.id);


        // Notify the scheduling module that the
        // selected video has changed.

        invalidateManualSelection();


        showPage("add-program");


        // Delegate metadata lookup to admin-schedule.js.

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


        const sort = $("library-sort").value;


        const videos = state.videos.filter(video => {

            const searchable = [

                video.title,

                video.description,

                video.seriesName,

                video.productionDate,

                video.publishedAt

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
    // VIDEO LIBRARY CARDS
    // ==================================================

    function createVideoCard(video) {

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


        wrapper.append(image, duration);


        const content = element(

            "div",

            "video-card-content"

        );


        const title = element(

            "div",

            "video-card-title",

            video.title || "Untitled Program"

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


        watch.addEventListener("click", () => {

            window.open(

                videoUrl(video.id),

                "_blank",

                "noopener,noreferrer"

            );

        });


        const schedule = element(

            "button",

            "button-primary button-small",

            "Schedule"

        );


        schedule.type = "button";


        schedule.addEventListener("click", () => {

            prepareLibraryProgram(video);

        });


        actions.append(

            watch,

            schedule

        );


        content.append(

            title,

            metadata,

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

                videos.length / SETTINGS.libraryPageSize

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

            state.libraryPage * SETTINGS.libraryPageSize;


        const page = videos.slice(

            start,

            start + SETTINGS.libraryPageSize

        );


        const container = $("library-results");

        container.replaceChildren();


        if (!page.length) {

            emptyState(

                container,

                state.catalog

                    ? "No matching videos."

                    : "Video library unavailable."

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

                        `Runtime: ${formatDuration(

                            episode.duration

                        )} · Published: ${formatDate(

                            episode.publishedAt

                        )}`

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
    //
    // admin-appearance.js independently manages:
    //
    // - Background and text colors
    // - Font family and scale
    // - Logo upload and sizing
    // - Animation settings
    // - Layout controls
    // - Restore defaults
    // - Export appearance draft
    //
    // This function ONLY loads the preview iframe.
    //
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

            state.schedule?.version ||

            "Unavailable"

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

                ? `${formatDate(

                    scheduleEnd

                )} ${formatTime(

                    scheduleEnd

                )} CT`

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


        statusRow(

            catalog,

            "Eligible videos",

            state.videos.length.toLocaleString()

        );


        statusRow(

            catalog,

            "Catalog availability",

            state.catalog

                ? "Available"

                : "Unavailable",

            state.catalog

                ? "status-success"

                : "status-error"

        );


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

                episode?.title ||

                "Unavailable"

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
        // MANUAL PROGRAMMING MODULE
        // ----------------------------------------------
        //
        // admin-schedule.js independently handles:
        //
        // - YouTube URL input
        // - Video metadata lookup
        // - Program preview
        // - Conflict detection
        // - Save Program Draft
        // - Edit manual program
        // - Enable / disable manual program
        // - Remove manual program
        // - Export Schedule Draft
        // - Discard Draft
        //
        // Do not register duplicate event listeners
        // or render the manual programming list here.
        //
        // ----------------------------------------------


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
        // APPEARANCE CUSTOMIZATION MODULE
        // ----------------------------------------------
        //
        // All appearance controls are managed by
        // admin-appearance.js.
        //
        // Do not disable, reset or populate them here.
        //
        // ----------------------------------------------


        // ----------------------------------------------
        // SECURE PUBLISHING RESTRICTIONS
        // ----------------------------------------------

        $("publish-changes").disabled = true;

        $("add-recurring-series").disabled = true;


        // IMPORTANT:
        //
        // Do not permanently disable save-manual-program.
        //
        // admin-schedule.js enables it after successful
        // scheduling conflict validation.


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

            "[UNO TV ADMIN] Dashboard initialized."

        );


        console.log(

            "[UNO TV ADMIN] Appearance controls are managed independently."

        );


        console.log(

            "[UNO TV ADMIN] Manual programming is managed independently."

        );

    }


    // ==================================================
    // START DASHBOARD
    // ==================================================

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            initializeDashboard

        );

    } else {

        initializeDashboard();

    }

})();


// ======================================================
// END OF UNO TV ADMINISTRATIVE DASHBOARD
// ======================================================
