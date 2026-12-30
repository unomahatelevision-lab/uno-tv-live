
// ======================================================
// UNO TV V3 — ANIMATED PROGRAMMING BOARD
// ======================================================

let boardAppearance = null;
let boardSchedule = null;
let boardPrograms = [];

let boardPage = 0;
let boardPages = [];

let rotationTimer = null;
let countdownTimer = null;
let refreshTimer = null;

let animationGeneration = 0;
let boardRefreshing = false;
let currentNextKey = null;

const boardElement = id => document.getElementById(id);

const DEFAULT_APPEARANCE = {

    branding: {
        stationName: "UNO Television",
        logo: {
            enabled: true,
            path: "",
            widthPercent: 28
        }
    },

    colors: {
        background: "#0b0b0b",
        primaryText: "#ffffff",
        secondaryText: "#aaaaaa",
        divider: "#d71920"
    },

    typography: {
        fontFamily: "Arial, Helvetica, sans-serif",
        fontScale: 1
    },

    layout: {
        paddingPercent: 3,
        showHeader: true,
        showFooter: true,
        showCountdown: true,
        showNextProgram: true,
        showUpcomingPrograms: true,
        showTimeZone: true,
        upcomingProgramsPerPage: 4,
        upcomingHours: 24
    },

    animation: {
        enabled: true,
        holdSeconds: 15,
        scaleOutSeconds: 1.2,
        scaleInSeconds: 1.2,
        staggerSeconds: 0.15,
        minimumScale: 0.1,
        easing: "cubic-bezier(0.65, 0, 0.35, 1)"
    },

    labels: {
        header: "PROGRAMMING SCHEDULE",
        nextProgram: "COMING UP NEXT",
        upcomingPrograms: "UPCOMING PROGRAMS",
        countdown: "BEGINS IN",
        footer: "UNO Television",
        timezone: "All times Central"
    }

};


// ======================================================
// JSON RETRIEVAL
// ======================================================

async function fetchBoardJSON(filename) {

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
// MERGE APPEARANCE DEFAULTS
// ======================================================

function mergeAppearance(defaults, custom = {}) {

    const result = { ...defaults };

    for (const key of Object.keys(defaults)) {

        if (
            defaults[key] &&
            typeof defaults[key] === "object" &&
            !Array.isArray(defaults[key])
        ) {

            result[key] = mergeAppearance(
                defaults[key],
                custom[key] || {}
            );

        } else if (custom[key] !== undefined) {

            result[key] = custom[key];

        }

    }

    return result;

}


function boundedNumber(value, fallback, minimum, maximum) {

    const number = Number(value);

    if (!Number.isFinite(number)) {
        return fallback;
    }

    return Math.min(maximum, Math.max(minimum, number));

}


// ======================================================
// APPLY CUSTOM APPEARANCE
// ======================================================

function applyBoardAppearance() {

    const settings = boardAppearance;

    const root = document.documentElement;

    const css = (name, value) => {

        root.style.setProperty(name, value);

    };

    const validColor = (value, fallback) => {

        return /^#[0-9a-f]{6}$/i.test(value)
            ? value
            : fallback;

    };

    // COLORS

    css(
        "--background",
        validColor(settings.colors.background, "#0b0b0b")
    );

    css(
        "--primary-text",
        validColor(settings.colors.primaryText, "#ffffff")
    );

    css(
        "--secondary-text",
        validColor(settings.colors.secondaryText, "#aaaaaa")
    );

    css(
        "--divider",
        validColor(settings.colors.divider, "#d71920")
    );

    // TYPOGRAPHY

    css(
        "--font-family",
        settings.typography.fontFamily
    );

    css(
        "--font-scale",
        boundedNumber(
            settings.typography.fontScale,
            1,
            0.5,
            1.5
        )
    );

    // LAYOUT

    css(
        "--board-padding",
        boundedNumber(
            settings.layout.paddingPercent,
            3,
            0,
            10
        ) + "%"
    );

    css(
        "--logo-width",
        boundedNumber(
            settings.branding.logo.widthPercent,
            28,
            5,
            60
        ) + "%"
    );

    // ANIMATION

    css(
        "--scale-out-duration",
        boundedNumber(
            settings.animation.scaleOutSeconds,
            1.2,
            0,
            5
        ) + "s"
    );

    css(
        "--scale-in-duration",
        boundedNumber(
            settings.animation.scaleInSeconds,
            1.2,
            0,
            5
        ) + "s"
    );

    css(
        "--minimum-scale",
        boundedNumber(
            settings.animation.minimumScale,
            0.1,
            0,
            1
        )
    );

    css(
        "--animation-easing",
        settings.animation.easing
    );

    // LABELS

    boardElement("header-label").textContent =
        settings.labels.header;

    boardElement("next-program-label").textContent =
        settings.labels.nextProgram;

    boardElement("upcoming-label").textContent =
        settings.labels.upcomingPrograms;

    boardElement("countdown-label").textContent =
        settings.labels.countdown;

    boardElement("footer-label").textContent =
        settings.labels.footer;

    boardElement("timezone-label").textContent =
        settings.labels.timezone;

    // VISIBILITY

    boardElement("board-header").hidden =
        !settings.layout.showHeader;

    boardElement("board-footer").hidden =
        !settings.layout.showFooter;

    boardElement("countdown-panel").hidden =
        !settings.layout.showCountdown;

    boardElement("next-program-panel").hidden =
        !settings.layout.showNextProgram;

    boardElement("upcoming-panel").hidden =
        !settings.layout.showUpcomingPrograms;

    boardElement("timezone-label").hidden =
        !settings.layout.showTimeZone;

    applyStationLogo();

}


// ======================================================
// STATION LOGO
// ======================================================

function applyStationLogo() {

    const logo = boardElement("station-logo");

    const placeholder = boardElement("logo-placeholder");

    const settings = boardAppearance.branding.logo;

    placeholder.textContent =
        boardAppearance.branding.stationName.toUpperCase();

    logo.alt = boardAppearance.branding.stationName;

    if (!settings.enabled) {

        logo.hidden = true;
        placeholder.hidden = true;

        return;

    }

    if (!settings.path) {

        logo.hidden = true;
        placeholder.hidden = false;

        return;

    }

    logo.hidden = true;
    placeholder.hidden = false;

    logo.onload = () => {

        logo.hidden = false;
        placeholder.hidden = true;

    };

    logo.onerror = () => {

        logo.hidden = true;
        placeholder.hidden = false;

        console.warn("[UNO TV BOARD] Logo could not load.");

    };

    logo.src = settings.path;

    if (logo.complete && logo.naturalWidth > 0) {

        logo.hidden = false;
        placeholder.hidden = true;

    }

}


// ======================================================
// NORMALIZE SCHEDULE DATA
// ======================================================

function normalizeBoardSchedule(schedule) {

    if (!Array.isArray(schedule.programs)) {

        throw new Error("Invalid programming schedule.");

    }

    return schedule.programs

        .filter(program =>

            program.eventType === "video" &&
            program.videoId

        )

        .map(program => ({

            ...program,

            startTimestamp: Date.parse(
                program.startTime
            ),

            endTimestamp: Date.parse(
                program.endTime
            )

        }))

        .filter(program =>

            Number.isFinite(program.startTimestamp) &&
            Number.isFinite(program.endTimestamp) &&
            program.endTimestamp > program.startTimestamp

        )

        .sort((a, b) =>

            a.startTimestamp - b.startTimestamp

        );

}


// ======================================================
// PROGRAM TITLE FORMATTING
// ======================================================

function getDisplayTitle(program) {

    if (!program) {
        return "";
    }

    if (
        program.source === "flagship" &&
        program.seriesName
    ) {

        return program.seriesName;

    }

    return program.title || "Scheduled Program";

}


// ======================================================
// CENTRAL TIME FORMATTING
// ======================================================

function formatBoardTime(timestamp) {

    const timezone =
        boardSchedule?.timezone || "America/Chicago";

    const now = new Date();

    const date = new Date(timestamp);

    const dayFormatter = new Intl.DateTimeFormat(

        "en-US",

        {
            timeZone: timezone,
            year: "numeric",
            month: "numeric",
            day: "numeric"
        }

    );

    const sameDay =
        dayFormatter.format(now) ===
        dayFormatter.format(date);

    const options = {

        timeZone: timezone,

        hour: "numeric",
        minute: "2-digit",
        hour12: true

    };

    if (!sameDay) {

        options.weekday = "short";

    }

    return new Intl.DateTimeFormat(
        "en-US",
        options
    ).format(date);

}


// ======================================================
// FIND NEXT SCHEDULED VIDEO
// ======================================================

function getNextBoardProgram(now = Date.now()) {

    return boardPrograms.find(

        program => program.startTimestamp > now

    ) || null;

}


// ======================================================
// COUNTDOWN FORMATTING
// ======================================================

function formatBoardCountdown(milliseconds) {

    const seconds = Math.max(

        0,

        Math.ceil(milliseconds / 1000)

    );

    const hours = Math.floor(seconds / 3600);

    const minutes = Math.floor(
        (seconds % 3600) / 60
    );

    const remainder = seconds % 60;

    const pad = value =>

        String(value).padStart(2, "0");

    if (hours > 0) {

        return (
            `${pad(hours)}:` +
            `${pad(minutes)}:` +
            `${pad(remainder)}`
        );

    }

    return `${pad(minutes)}:${pad(remainder)}`;

}


// ======================================================
// UPDATE NEXT PROGRAM AND COUNTDOWN
// ======================================================

function updateBoardCountdown() {

    const now = Date.now();

    const next = getNextBoardProgram(now);

    if (!next) {

        boardElement("next-program-title").textContent =
            "Upcoming programming unavailable";

        boardElement("next-program-airtime").textContent =
            "";

        boardElement("countdown").textContent =
            "--:--";

        if (currentNextKey !== null) {

            currentNextKey = null;

            rebuildBoardPages();

        }

        return;

    }

    const key =

        `${next.videoId}:${next.startTime}`;

    boardElement("next-program-title").textContent =
        getDisplayTitle(next);

    boardElement("next-program-airtime").textContent =
        formatBoardTime(next.startTimestamp);

    boardElement("countdown").textContent =
        formatBoardCountdown(
            next.startTimestamp - now
        );

    if (key !== currentNextKey) {

        currentNextKey = key;

        rebuildBoardPages();

    }

}


// ======================================================
// BUILD UPCOMING PROGRAM GROUPS
// ======================================================

function rebuildBoardPages() {

    animationGeneration++;

    clearTimeout(rotationTimer);

    const now = Date.now();

    const hours = boundedNumber(

        boardAppearance.layout.upcomingHours,

        24,

        1,

        168

    );

    const horizon = now + hours * 3600000;

    const perPage = Math.floor(

        boundedNumber(

            boardAppearance.layout.upcomingProgramsPerPage,

            4,

            1,

            8

        )

    );

    const upcoming = boardPrograms.filter(

        program =>

            program.startTimestamp > now &&

            program.startTimestamp <= horizon

    );

    boardPages = [];

    for (
        let index = 0;
        index < upcoming.length;
        index += perPage
    ) {

        boardPages.push(

            upcoming.slice(
                index,
                index + perPage
            )

        );

    }

    boardPage = 0;

    renderBoardPage();

    scheduleBoardRotation();

}


// ======================================================
// RENDER PROGRAM LISTINGS
// ======================================================

function renderBoardPage(entering = false) {

    const container =
        boardElement("upcoming-programs");

    container.replaceChildren();

    const programs = boardPages[boardPage] || [];

    if (!programs.length) {

        const message = document.createElement("div");

        message.className = "program-entry";

        message.textContent =
            "Upcoming programming unavailable";

        container.appendChild(message);

        return [];

    }

    const rows = [];

    for (const program of programs) {

        const row = document.createElement("div");

        row.className = "program-entry";

        if (entering) {

            row.classList.add("entering");

        }

        const time = document.createElement("div");

        time.className = "program-time";

        time.textContent = formatBoardTime(

            program.startTimestamp

        );

        const title = document.createElement("div");

        title.className = "program-title";

        title.textContent = getDisplayTitle(program);

        row.append(time, title);

        container.appendChild(row);

        rows.push(row);

    }

    return rows;

}


// ======================================================
// SCHEDULE ROTATION
// ======================================================

function scheduleBoardRotation() {

    clearTimeout(rotationTimer);

    if (boardPages.length <= 1) {

        return;

    }

    const holdMilliseconds = boundedNumber(

        boardAppearance.animation.holdSeconds,

        15,

        1,

        120

    ) * 1000;

    rotationTimer = setTimeout(

        rotateBoardPage,

        holdMilliseconds

    );

}


// ======================================================
// SCALE OUT / SCALE IN ANIMATION
// ======================================================

function rotateBoardPage() {

    if (boardPages.length <= 1) {
        return;
    }

    const generation = ++animationGeneration;

    const animation = boardAppearance.animation;

    if (!animation.enabled) {

        boardPage =

            (boardPage + 1) % boardPages.length;

        renderBoardPage();

        scheduleBoardRotation();

        return;

    }

    const stagger = boundedNumber(

        animation.staggerSeconds,

        0.15,

        0,

        2

    ) * 1000;

    const exitDuration = boundedNumber(

        animation.scaleOutSeconds,

        1.2,

        0,

        5

    ) * 1000;

    const enterDuration = boundedNumber(

        animation.scaleInSeconds,

        1.2,

        0,

        5

    ) * 1000;

    const rows = Array.from(

        boardElement("upcoming-programs").children

    );

    // SCALE OUT

    rows.forEach((row, index) => {

        setTimeout(() => {

            if (generation !== animationGeneration) {
                return;
            }

            row.classList.add("exiting");

        }, index * stagger);

    });

    const totalExitTime =

        exitDuration +

        Math.max(0, rows.length - 1) * stagger;

    // REPLACE PROGRAM LISTINGS

    setTimeout(() => {

        if (generation !== animationGeneration) {
            return;
        }

        boardPage =

            (boardPage + 1) % boardPages.length;

        const nextRows = renderBoardPage(true);

        // Ensure initial scaled state is rendered.

        void boardElement("upcoming-programs").offsetHeight;

        // SCALE IN

        nextRows.forEach((row, index) => {

            setTimeout(() => {

                if (generation !== animationGeneration) {
                    return;
                }

                row.classList.remove("entering");

            }, 50 + index * stagger);

        });

        const totalEnterTime =

            50 +

            enterDuration +

            Math.max(0, nextRows.length - 1) * stagger;

        setTimeout(() => {

            if (generation !== animationGeneration) {
                return;
            }

            scheduleBoardRotation();

        }, totalEnterTime);

    }, totalExitTime + 50);

}


// ======================================================
// REFRESH SCHEDULE AND APPEARANCE
// ======================================================

async function refreshBoardData() {

    if (boardRefreshing) {

        return;

    }

    boardRefreshing = true;

    try {

        const [schedule, appearance] = await Promise.allSettled([

            fetchBoardJSON("schedule.json"),

            fetchBoardJSON("appearance.json")

        ]);

        let changed = false;

        if (schedule.status === "fulfilled") {

            const newSchedule = schedule.value;

            if (
                !boardSchedule ||
                newSchedule.generatedAt !==
                    boardSchedule.generatedAt
            ) {

                const normalized =
                    normalizeBoardSchedule(newSchedule);

                boardSchedule = newSchedule;

                boardPrograms = normalized;

                changed = true;

            }

        } else {

            console.warn(
                "[UNO TV BOARD] Schedule refresh failed.",
                schedule.reason
            );

        }

        if (appearance.status === "fulfilled") {

            const updated = mergeAppearance(

                DEFAULT_APPEARANCE,

                appearance.value

            );

            if (

                JSON.stringify(updated) !==

                JSON.stringify(boardAppearance)

            ) {

                boardAppearance = updated;

                applyBoardAppearance();

                changed = true;

            }

        } else {

            console.warn(
                "[UNO TV BOARD] Appearance refresh failed.",
                appearance.reason
            );

        }

        if (changed) {

            currentNextKey = null;

            updateBoardCountdown();

            rebuildBoardPages();

        }

    } catch (error) {

        console.warn(

            "[UNO TV BOARD] Refresh failed.",

            error

        );

    } finally {

        boardRefreshing = false;

    }

}


// ======================================================
// INITIALIZE PROGRAMMING BOARD
// ======================================================

async function initializeBoard() {

    clearTimeout(rotationTimer);
    clearInterval(countdownTimer);
    clearInterval(refreshTimer);

    boardAppearance = mergeAppearance(
        DEFAULT_APPEARANCE
    );

    applyBoardAppearance();

    await refreshBoardData();

    updateBoardCountdown();

    rebuildBoardPages();

    // Maintain an accurate wall-clock countdown.

    countdownTimer = setInterval(

        updateBoardCountdown,

        250

    );

    // Retrieve updated schedule and appearance settings.

    refreshTimer = setInterval(

        refreshBoardData,

        60000

    );

    console.log(

        "[UNO TV BOARD] Programming board initialized."

    );

}


// ======================================================
// INTERNET RECOVERY
// ======================================================

window.addEventListener("online", () => {

    refreshBoardData();

});


// ======================================================
// DISPLAY VISIBILITY RECOVERY
// ======================================================

document.addEventListener("visibilitychange", () => {

    if (document.visibilityState === "visible") {

        updateBoardCountdown();

        refreshBoardData();

    }

});


// ======================================================
// START PROGRAMMING BOARD
// ======================================================

initializeBoard();
