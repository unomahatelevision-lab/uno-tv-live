// UNO TV V2 — ELECTRONIC PROGRAM GUIDE

let guideEngine = null;
let guideConfig = null;
let guideSchedule = null;

let lastRenderedProgramKey = null;
let refreshing = false;

const element = id => document.getElementById(id);


// ======================================================
// LOAD GUIDE DATA
// ======================================================

async function fetchGuideJSON(filename) {

    const response = await fetch(
        `${filename}?t=${Date.now()}`,
        { cache: "no-store" }
    );

    if (!response.ok) {
        throw new Error(`Unable to load ${filename}`);
    }

    return response.json();

}


async function initializeGuide() {

    try {

        const [config, schedule] = await Promise.all([
            fetchGuideJSON("config.json"),
            fetchGuideJSON("schedule.json")
        ]);

        guideConfig = config;
        guideSchedule = schedule;

        guideEngine = new ProgrammingEngine(
            config,
            schedule
        );

        updateClock();
        updateGuide(true);

        setInterval(updateClock, 1000);

        setInterval(
            updateGuide,
            (guideConfig.guide.refreshSeconds || 30) * 1000
        );

        setInterval(
            refreshGuideSchedule,
            (guideConfig.playback.scheduleRefreshMinutes || 15)
                * 60000
        );

    } catch (error) {

        console.error("[UNO TV GUIDE]", error);

        element("now-title").textContent =
            "Waiting for programming schedule...";

        setTimeout(initializeGuide, 30000);

    }

}


// ======================================================
// CENTRAL TIME CLOCK
// ======================================================

function updateClock() {

    const now = new Date();

    element("clock").textContent =
        new Intl.DateTimeFormat("en-US", {
            timeZone: guideConfig.timezone,
            hour: "numeric",
            minute: "2-digit",
            hour12: true
        }).format(now);

    element("current-date").textContent =
        new Intl.DateTimeFormat("en-US", {
            timeZone: guideConfig.timezone,
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric"
        }).format(now);

}


// ======================================================
// PRODUCTION DATE FORMATTING
// ======================================================

function formatProductionDate(program) {

    const date = program.productionDate ||
        program.publishedAt;

    if (!date) {
        return "";
    }

    if (
        program.productionDateSource ===
        "youtube_publication" ||
        !program.productionDate
    ) {
        return `Uploaded: ${date.slice(0, 10)}`;
    }

    if (program.productionDatePrecision === "year") {
        return `Production year: ${date.slice(0, 4)}`;
    }

    return "Production date: " +
        new Intl.DateTimeFormat("en-US", {
            timeZone: "UTC",
            month: "long",
            day: "numeric",
            year: "numeric"
        }).format(new Date(date));

}


// ======================================================
// PROGRAM DURATION
// ======================================================

function formatDuration(seconds) {

    const minutes = Math.max(
        1,
        Math.round(seconds / 60)
    );

    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;

    if (hours > 0) {
        return `${hours}h ${remainder}m`;
    }

    return `${minutes} min`;

}


// ======================================================
// NOW SCHEDULED
// ======================================================

function updateNowPlaying() {

    const program = guideEngine.getCurrentProgram();

    if (!program) {

        element("now-title").textContent =
            "Waiting for updated programming...";

        element("now-thumbnail").hidden = true;
        element("now-daypart").textContent = "";
        element("now-airtime").textContent = "";
        element("now-production-date").textContent = "";
        element("now-progress").style.width = "0%";
        element("now-remaining").textContent = "";

        return null;

    }

    const key = `${program.videoId}:${program.startTime}`;

    element("now-title").textContent =
        program.title;

    element("now-daypart").textContent =
        program.daypartName;

    element("now-airtime").textContent =
        `${guideEngine.formatTime(program.startTimestamp)} – ` +
        guideEngine.formatTime(program.endTimestamp);

    element("now-production-date").textContent =
        formatProductionDate(program);

    const thumbnail = element("now-thumbnail");

    if (thumbnail.dataset.programKey !== key) {

        thumbnail.src = program.thumbnail;
        thumbnail.alt = program.title;
        thumbnail.dataset.programKey = key;

    }

    thumbnail.hidden = false;

    const progress =
        guideEngine.getProgramProgress(program);

    element("now-progress").style.width =
        `${progress}%`;

    const remaining = Math.max(
        0,
        Math.ceil(
            (program.endTimestamp - Date.now()) / 60000
        )
    );

    element("now-remaining").textContent =
        `${remaining} minutes remaining`;

    return key;

}


// ======================================================
// UPCOMING PROGRAMMING
// ======================================================

function renderUpcomingPrograms() {

    const container = element("program-list");

    container.replaceChildren();

    const now = Date.now();

    const programs = guideEngine.getUpcomingPrograms(
        guideConfig.guide.hoursToDisplay || 24,
        now
    ).filter(
        program => program.startTimestamp > now
    );

    let previousDate = "";

    for (const program of programs) {

        const date = guideEngine.formatDate(
            program.startTimestamp
        );

        if (date !== previousDate) {

            const heading =
                document.createElement("div");

            heading.className = "date-heading";
            heading.textContent = date;

            container.appendChild(heading);

            previousDate = date;

        }

        const row = document.createElement("div");
        row.className = "program-row";

        const time = document.createElement("div");
        time.className = "program-time";

        time.textContent = guideEngine.formatTime(
            program.startTimestamp
        );

        const thumbnail = document.createElement("img");

        thumbnail.className = "program-thumbnail";
        thumbnail.src = program.thumbnail;
        thumbnail.alt = program.title;
        thumbnail.loading = "lazy";

        const details = document.createElement("div");

        const title = document.createElement("div");

        title.className = "program-title";
        title.textContent = program.title;

        const metadata = document.createElement("div");

        metadata.className = "program-meta";

        metadata.textContent =
            `${program.daypartName} · ` +
            formatProductionDate(program);

        details.append(title, metadata);

        const duration = document.createElement("div");

        duration.className = "program-duration";

        duration.textContent =
            formatDuration(program.duration);

        row.append(
            time,
            thumbnail,
            details,
            duration
        );

        container.appendChild(row);

    }

    if (!programs.length) {

        container.textContent =
            "Upcoming programming is not yet available.";

    }

}


// ======================================================
// GUIDE REFRESH
// ======================================================

function updateGuide(force = false) {

    if (!guideEngine) {
        return;
    }

    const key = updateNowPlaying();

    if (force || key !== lastRenderedProgramKey) {

        renderUpcomingPrograms();

        lastRenderedProgramKey = key;

    }

    const updated = new Date(
        guideSchedule.generatedAt
    );

    element("schedule-updated").textContent =
        "Schedule updated: " +
        guideEngine.formatDate(updated) +
        " at " +
        guideEngine.formatTime(updated);

}


async function refreshGuideSchedule() {

    if (refreshing) {
        return;
    }

    refreshing = true;

    try {

        const schedule = await fetchGuideJSON(
            "schedule.json"
        );

        guideEngine.updateSchedule(schedule);

        guideSchedule = schedule;

        updateGuide(true);

    } catch (error) {

        console.warn(
            "[UNO TV GUIDE] Schedule refresh failed.",
            error
        );

    } finally {

        refreshing = false;

    }

}


// ======================================================
// START PROGRAM GUIDE
// ======================================================

initializeGuide();
