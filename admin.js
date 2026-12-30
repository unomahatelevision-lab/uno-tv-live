
// ======================================================
// UNO TELEVISION
// VERSION 3.1 — PROGRAMMING MANAGEMENT DASHBOARD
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
        selectedVideo: null,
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

        const parts = new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: SETTINGS.timezone,
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }
        ).formatToParts(new Date(value));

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

    function formatDate(value) {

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
            `${value}T12:00:00Z`
        );

        date.setUTCDate(
            date.getUTCDate() + days
        );

        return date.toISOString().slice(0, 10);

    }

    function getVideoId(value) {

        const input = String(value || "").trim();

        if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
            return input;
        }

        try {

            const url = new URL(input);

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

    function notify(message, type = "information") {

        const container = $("admin-notifications");

        const notice = element(
            "div",
            `notification ${type}`,
            message
        );

        container.appendChild(notice);

        setTimeout(() => notice.remove(), 5000);

    }

    function sourceLabel(source) {

        return ({
            flagship: "Flagship",
            automatic: "Automatic",
            supplemental: "Supplemental",
            manual: "Manual",
            continuity: "Programming Board"
        })[source] || "Unknown";

    }

    function emptyState(container, message) {

        container.replaceChildren(
            element("div", "empty-state", message)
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

    function normalizeData() {

        state.videos = Array.isArray(
            state.catalog?.videos
        )
            ? state.catalog.videos.filter(
                video => /^[A-Za-z0-9_-]{11}$/.test(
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

            .map(event => ({
                ...event,
                startTimestamp: Date.parse(event.startTime),
                endTimestamp: Date.parse(event.endTime)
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

    async function loadDashboardData(manualRefresh = false) {

        if (state.loading) {
            return;
        }

        state.loading = true;

        $("refresh-data").disabled = true;

        setText("connection-status", "Refreshing...");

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
            renderManualList();
            renderSystemStatus();
            renderBranding();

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

            console.error("[UNO TV ADMIN]", error);

            notify("Unable to refresh dashboard.", "error");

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

            .filter(event => event.eventType === "filler")

            .reduce(
                (sum, event) =>
                    sum + (Number(event.duration) || 0),
                0
            );

        setText("summary-programs", videos.length);
        setText("summary-flagships", flagships.length);
        setText("summary-manual", manual.length);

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
                "No scheduled programming for this date."
            );

            cell.colSpan = 5;

            row.appendChild(cell);

            container.appendChild(row);

            return;

        }

        for (const event of events) {

            const row = element(
                "tr",
                "schedule-row"
            );

            const current =

                event.startTimestamp <= now &&
                now < event.endTimestamp;

            row.classList.toggle("current", current);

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
                    event.seriesName || event.title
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
                        "NOW AIRING"
                    )

                );

            }

            const runtime = element(
                "td",
                "",
                formatDuration(event.duration)
            );

            const source = element("td");

            source.appendChild(

                element(
                    "span",
                    `source-badge ${event.source}`,
                    sourceLabel(event.source)
                )

            );

            const actions = element("td");

            if (
                event.eventType === "video" &&
                event.startTimestamp > now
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

            container.appendChild(row);

        }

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
    // MANUAL PROGRAM PREPARATION
    // ==================================================

    function prepareReplacement(event) {

        $("manual-entry-id").value = "";

        $("manual-youtube-url").value = "";

        $("manual-start-date").value =
            dateKey(event.startTimestamp);

        $("manual-start-time").value =

            new Intl.DateTimeFormat(
                "en-GB",
                {
                    timeZone: SETTINGS.timezone,
                    hour: "2-digit",
                    minute: "2-digit",
                    hourCycle: "h23"
                }
            ).format(
                new Date(event.startTimestamp)
            );

        $("manual-repeat").value = "once";

        $("manual-end-date").value = "";

        $("manual-notes").value = "";

        state.selectedVideo = null;

        $("manual-video-preview").hidden = true;

        $("manual-conflicts").hidden = false;

        $("manual-conflicts").textContent =

            `Replacing: ${event.title}. ` +
            "Enter the new YouTube video URL.";

        showPage("add-program");

    }

    function displaySelectedVideo(video) {

        state.selectedVideo = video;

        $("manual-video-thumbnail").src =
            thumbnailUrl(video.id);

        setText(
            "manual-video-title",
            video.title
        );

        setText(
            "manual-video-duration",
            `Runtime: ${formatDuration(video.duration)}`
        );

        setText(
            "manual-video-published",
            `Published: ${formatDate(video.publishedAt)}`
        );

        $("manual-video-preview").hidden = false;

        $("manual-youtube-url").value =
            videoUrl(video.id);

    }

    function lookupManualVideo() {

        const id = getVideoId(
            $("manual-youtube-url").value
        );

        if (!id) {

            notify(
                "Enter a valid YouTube video URL.",
                "warning"
            );

            return;

        }

        const video = state.videosById.get(id);

        if (!video) {

            state.selectedVideo = null;

            $("manual-video-preview").hidden = true;

            notify(
                "This video is not in the eligible UNO TV catalog.",
                "warning"
            );

            return;

        }

        displaySelectedVideo(video);

        notify("Video found.", "success");

    }

    function previewManualProgram() {

        lookupManualVideo();

        if (!state.selectedVideo) {
            return;
        }

        const date = $("manual-start-date").value;

        const time = $("manual-start-time").value;

        if (!date || !time) {

            notify(
                "Select a broadcast date and time.",
                "warning"
            );

            return;

        }

        const notice = $("manual-conflicts");

        notice.hidden = false;

        notice.className = "notice";

        notice.textContent =

            `${state.selectedVideo.title} — ` +

            `${date} at ${time} Central Time. ` +

            `Runtime: ${formatDuration(
                state.selectedVideo.duration
            )}. ` +

            "This is a draft preview. Conflict validation " +

            "and secure publishing are not connected yet.";

    }

    function renderManualList() {

        const container = $("manual-program-list");

        container.replaceChildren();

        const entries = state.manual?.entries || [];

        if (!entries.length) {

            emptyState(
                container,
                "No manual programming overrides."
            );

            return;

        }

        for (const entry of entries) {

            const video = state.videosById.get(
                getVideoId(entry.youtubeUrl)
            );

            const card = element(
                "div",
                "manual-program-card"
            );

            card.append(

                element(
                    "h3",
                    "",
                    video?.title || entry.youtubeUrl
                ),

                element(
                    "p",
                    "",
                    `${entry.startDate} · ${entry.startTime} CT`
                ),

                element(
                    "p",
                    "",
                    `Repeat: ${entry.repeat || "once"}`
                ),

                element(
                    "span",
                    "source-badge manual",
                    entry.enabled === false
                        ? "Disabled"
                        : "Enabled"
                )

            );

            container.appendChild(card);

        }

    }


    // ==================================================
    // VIDEO LIBRARY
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
                video.productionDate,
                video.publishedAt

            ].filter(Boolean)
                .join(" ")
                .toLowerCase();

            if (query && !searchable.includes(query)) {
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

        videos.sort((a, b) => {

            switch (sort) {

                case "oldest":
                    return published(a) - published(b);

                case "popular":
                    return Number(b.views || 0) -
                           Number(a.views || 0);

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
            video.title
        );

        const metadata = element(
            "div",
            "video-card-metadata",
            `${formatDate(video.publishedAt)} · ` +
            `${Number(video.views || 0).toLocaleString()} views`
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

            $("manual-entry-id").value = "";

            $("manual-start-date").value =
                state.selectedDate;

            $("manual-repeat").value = "once";

            $("manual-end-date").value = "";

            $("manual-notes").value = "";

            $("manual-conflicts").hidden = true;

            displaySelectedVideo(video);

            showPage("add-program");

        });

        actions.append(watch, schedule);

        content.append(title, metadata, actions);

        card.append(wrapper, content);

        return card;

    }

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
                "No matching videos."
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

        const series = state.series?.series || [];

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

                element("h3", "", item.name),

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

            card.appendChild(

                element(
                    "p",
                    "",
                    `${item.airtimes?.length || 0} ` +
                    "scheduled daily airings on enabled days."
                )

            );

            const airtimes = element(
                "div",
                "series-airtimes"
            );

            for (const time of item.airtimes || []) {

                airtimes.appendChild(

                    element(
                        "span",
                        "airtime-chip",
                        `${time} CT`
                    )

                );

            }

            card.appendChild(airtimes);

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
    // BRANDING
    // ==================================================

    function renderBranding() {

        const branding = state.appearance?.branding;

        if (!branding) {
            return;
        }

        const name =
            branding.stationName || "UNO Television";

        setText(
            "admin-station-name",
            name.toUpperCase()
        );

        const logo = $("admin-logo");

        const fallback = $("admin-station-name");

        if (branding.logo?.enabled && branding.logo?.path) {

            logo.onload = () => {

                logo.hidden = false;

                fallback.hidden = true;

            };

            logo.onerror = () => {

                logo.hidden = true;

                fallback.hidden = false;

            };

            logo.src = branding.logo.path;

        } else {

            logo.hidden = true;

            fallback.hidden = false;

        }

    }


    // ==================================================
    // APPEARANCE PREVIEW
    // Read-only during this development stage.
    // ==================================================

    function initializeAppearancePreview() {

        const frame = $("appearance-preview");

        if (!frame.getAttribute("src")) {

            frame.src =
                frame.dataset.src || "showcase.html";

        }

        const appearance = state.appearance;

        if (!appearance) {
            return;
        }

        const values = {

            "appearance-station-name":
                appearance.branding?.stationName,

            "appearance-logo-width":
                appearance.branding?.logo?.widthPercent,

            "appearance-background":
                appearance.colors?.background,

            "appearance-primary-text":
                appearance.colors?.primaryText,

            "appearance-secondary-text":
                appearance.colors?.secondaryText,

            "appearance-divider":
                appearance.colors?.divider,

            "appearance-font":
                appearance.typography?.fontFamily,

            "appearance-font-scale":
                appearance.typography?.fontScale,

            "appearance-hold":
                appearance.animation?.holdSeconds,

            "appearance-scale-out":
                appearance.animation?.scaleOutSeconds,

            "appearance-scale-in":
                appearance.animation?.scaleInSeconds,

            "appearance-stagger":
                appearance.animation?.staggerSeconds,

            "appearance-programs-per-page":
                appearance.layout?.upcomingProgramsPerPage,

            "appearance-upcoming-hours":
                appearance.layout?.upcomingHours

        };

        Object.entries(values).forEach(([id, value]) => {

            if ($(id) && value !== undefined) {

                $(id).value = value;

            }

        });

        const checks = {

            "appearance-animation-enabled":
                appearance.animation?.enabled,

            "appearance-show-header":
                appearance.layout?.showHeader,

            "appearance-show-footer":
                appearance.layout?.showFooter,

            "appearance-show-countdown":
                appearance.layout?.showCountdown

        };

        Object.entries(checks).forEach(([id, value]) => {

            $(id).checked = value !== false;

        });

        setText(
            "logo-width-value",
            `${$("appearance-logo-width").value}%`
        );

        setText(
            "font-scale-value",
            `${Math.round(
                Number($("appearance-font-scale").value) * 100
            )}%`
        );

    }


    // ==================================================
    // SYSTEM STATUS
    // ==================================================

    function statusRow(container, label, value, style = "") {

        const row = element(
            "div",
            "status-row"
        );

        row.append(

            element("span", "", label),

            element("strong", style, value)

        );

        container.appendChild(row);

    }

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
            current ? "Active" : "No current event",
            current ? "status-success" : "status-warning"
        );

        statusRow(
            schedule,
            "Currently scheduled",
            current?.title || "--"
        );

        statusRow(
            schedule,
            "Schedule ends",
            state.schedule?.scheduleEnd
                ? `${formatDate(
                    state.schedule.scheduleEnd
                )} ${formatTime(
                    state.schedule.scheduleEnd
                )} CT`
                : "--"
        );

        statusRow(
            schedule,
            "Preserved events",
            String(state.schedule?.preservedEvents || 0)
        );

        statusRow(
            schedule,
            "Persistent history records",
            String(
                Object.keys(
                    state.schedule?.playbackHistory || {}
                ).length
            )
        );

        statusRow(
            catalog,
            "Eligible videos",
            state.videos.length.toLocaleString()
        );

        statusRow(
            catalog,
            "Catalog availability",
            state.catalog ? "Available" : "Unavailable",
            state.catalog ? "status-success" : "status-error"
        );

        for (const item of state.series?.series || []) {

            const episode =
                state.episodes?.episodes?.[item.id];

            statusRow(
                series,
                item.name,
                episode?.title || "Unavailable"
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

    }


    // ==================================================
    // EVENT HANDLERS
    // ==================================================

    function initializeEvents() {

        document.querySelectorAll(".nav-button")

            .forEach(button => {

                button.addEventListener(
                    "click",
                    () => showPage(button.dataset.page)
                );

            });

        bind(
            "refresh-data",
            "click",
            () => loadDashboardData(true)
        );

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

        bind(
            "schedule-add-program",
            "click",
            () => showPage("add-program")
        );

        bind(
            "lookup-video",
            "click",
            lookupManualVideo
        );

        bind(
            "manual-youtube-url",
            "input",
            () => {

                state.selectedVideo = null;

                $("manual-video-preview").hidden = true;

                $("manual-conflicts").hidden = true;

            }
        );

        bind(
            "preview-manual-program",
            "click",
            previewManualProgram
        );

        bind(
            "manual-program-form",
            "submit",
            event => {

                event.preventDefault();

                notify(
                    "Secure publishing is not connected yet.",
                    "warning"
                );

            }
        );

        for (const id of [

            "library-search",

            "library-duration-filter",

            "library-sort"

        ]) {

            bind(id, "input", () => {

                state.libraryPage = 0;

                renderLibrary();

            });

        }

        bind("library-previous", "click", () => {

            state.libraryPage--;

            renderLibrary();

        });

        bind("library-next", "click", () => {

            state.libraryPage++;

            renderLibrary();

        });

        // Appearance editing will be activated
        // by the dedicated customization module.

        document.querySelectorAll(

            "#appearance-controls input, " +

            "#appearance-controls select, " +

            "#appearance-controls button"

        ).forEach(control => {

            control.disabled = true;

        });

        $("reset-appearance").disabled = true;

        $("publish-changes").disabled = true;

        $("save-manual-program").disabled = true;

        $("add-recurring-series").disabled = true;

        window.addEventListener("online", () => {

            loadDashboardData();

        });

    }


    // ==================================================
    // APPLICATION INITIALIZATION
    // ==================================================

    async function initializeDashboard() {

        state.selectedDate = dateKey();

        $("schedule-date").value =
            state.selectedDate;

        $("manual-start-date").value =
            state.selectedDate;

        $("manual-start-time").value = "12:00";

        initializeEvents();

        showPage("schedule");

        await loadDashboardData();

        setInterval(() => {

            if (state.page === "schedule") {

                renderSchedule();

            }

            if (state.page === "system") {

                renderSystemStatus();

            }

        }, 15000);

        setInterval(

            loadDashboardData,

            SETTINGS.refreshInterval

        );

        console.log(
            "[UNO TV ADMIN] Dashboard initialized."
        );

    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            initializeDashboard
        );

    } else {

        initializeDashboard();

    }

})();
