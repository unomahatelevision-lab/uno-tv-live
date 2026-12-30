
// ======================================================
// UNO TELEVISION
// VERSION 3.1 — ANIMATED PROGRAMMING BOARD
// ======================================================


// ======================================================
// BOARD STATE
// ======================================================

let boardAppearance = null;
let boardSchedule = null;
let boardPrograms = [];

let boardPage = 0;
let boardPages = [];

let rotationTimer = null;
let countdownTimer = null;
let refreshTimer = null;
let typographyFrame = null;

let animationGeneration = 0;

let boardRefreshing = false;
let boardInitialized = false;

let currentNextKey = null;

const boardElement = id => document.getElementById(id);


// ======================================================
// DEFAULT APPEARANCE
// ======================================================

const DEFAULT_APPEARANCE = {

    branding: {

        stationName: "UNO Television",

        logo: {
            enabled: true,
            path: "",
            widthPercent: 28,
            position: "top-left"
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

        aspectRatio: "16:9",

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
// LOGGING
// ======================================================

function boardLog(...messages) {

    console.log(
        "[UNO TV BOARD]",
        ...messages
    );

}


// ======================================================
// JSON RETRIEVAL
// ======================================================

async function fetchBoardJSON(filename) {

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
                `Unable to load ${filename}: ${response.status}`
            );

        }

        return await response.json();

    } finally {

        clearTimeout(timeout);

    }

}


// ======================================================
// APPEARANCE UTILITIES
// ======================================================

function mergeAppearance(defaults, custom = {}) {

    if (!custom || typeof custom !== "object") {
        custom = {};
    }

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


function boundedNumber(
    value,
    fallback,
    minimum,
    maximum
) {

    const number = Number(value);

    if (!Number.isFinite(number)) {
        return fallback;
    }

    return Math.min(
        maximum,
        Math.max(minimum, number)
    );

}


function validColor(value, fallback) {

    return /^#[0-9a-f]{6}$/i.test(value)

        ? value

        : fallback;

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


    // --------------------------------------------------
    // COLORS
    // --------------------------------------------------

    css(

        "--background",

        validColor(
            settings.colors.background,
            "#0b0b0b"
        )

    );

    css(

        "--primary-text",

        validColor(
            settings.colors.primaryText,
            "#ffffff"
        )

    );

    css(

        "--secondary-text",

        validColor(
            settings.colors.secondaryText,
            "#aaaaaa"
        )

    );

    css(

        "--divider",

        validColor(
            settings.colors.divider,
            "#d71920"
        )

    );


    // --------------------------------------------------
    // TYPOGRAPHY
    // --------------------------------------------------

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


    // --------------------------------------------------
    // LAYOUT
    // --------------------------------------------------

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


    // --------------------------------------------------
    // ANIMATION
    // --------------------------------------------------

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


    // --------------------------------------------------
    // LABELS
    // --------------------------------------------------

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


    // --------------------------------------------------
    // VISIBILITY
    // --------------------------------------------------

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


    // --------------------------------------------------
    // LOGO AND TYPOGRAPHY
    // --------------------------------------------------

    applyStationLogo();

    requestTypographyFit();

}


// ======================================================
// STATION LOGO
// ======================================================

function applyStationLogo() {

    const logo = boardElement("station-logo");

    const placeholder = boardElement(
        "logo-placeholder"
    );

    const settings = boardAppearance.branding.logo;

    const stationName =
        boardAppearance.branding.stationName ||
        "UNO Television";

    placeholder.textContent =
        stationName.toUpperCase();

    logo.alt = stationName;

    logo.onload = null;
    logo.onerror = null;


    if (!settings.enabled) {

        logo.hidden = true;

        placeholder.hidden = true;

        return;

    }


    if (!settings.path) {

        logo.hidden = true;

        placeholder.hidden = false;

        logo.removeAttribute("src");

        return;

    }


    logo.hidden = true;

    placeholder.hidden = false;


    logo.onload = () => {

        logo.hidden = false;

        placeholder.hidden = true;

        requestTypographyFit();

    };


    logo.onerror = () => {

        logo.hidden = true;

        placeholder.hidden = false;

        console.warn(
            "[UNO TV BOARD] Station logo could not load."
        );

    };


    logo.src = settings.path;


    if (logo.complete && logo.naturalWidth > 0) {

        logo.hidden = false;

        placeholder.hidden = true;

    }

}


// ======================================================
// AUTOMATIC TYPOGRAPHY FITTING
// ======================================================

function fitBoardText(
    element,
    maximumSize,
    minimumSize
) {

    if (!element) {
        return;
    }

    if (
        element.clientWidth === 0 ||
        element.clientHeight === 0
    ) {
        return;
    }

    maximumSize = Math.max(1, maximumSize);

    minimumSize = Math.min(
        maximumSize,
        minimumSize
    );

    // Reset any previous overflow fallback.

    element.style.display = "block";

    element.style.webkitLineClamp = "unset";

    element.style.webkitBoxOrient = "unset";

    element.style.fontSize =
        `${maximumSize}px`;


    function textFits() {

        return (

            element.scrollHeight <=
                element.clientHeight + 1

            &&

            element.scrollWidth <=
                element.clientWidth + 1

        );

    }


    // Short titles retain the maximum font size.

    if (textFits()) {
        return;
    }


    // Binary search finds the largest font size
    // that fits the available space.

    let low = minimumSize;

    let high = maximumSize;

    let best = minimumSize;


    for (let attempt = 0; attempt < 14; attempt++) {

        if (high - low < 0.25) {
            break;
        }

        const size = (low + high) / 2;

        element.style.fontSize =
            `${size}px`;

        if (textFits()) {

            best = size;

            low = size;

        } else {

            high = size;

        }

    }


    element.style.fontSize =
        `${best}px`;


    // Final fallback for exceptionally long titles.
    // Use complete lines with an ellipsis rather
    // than allowing a partial line to be clipped.

    if (!textFits()) {

        const computed = getComputedStyle(element);

        const lineHeight = parseFloat(
            computed.lineHeight
        );

        if (Number.isFinite(lineHeight) && lineHeight > 0) {

            const lines = Math.floor(
                element.clientHeight / lineHeight
            );

            if (lines >= 1) {

                element.style.display = "-webkit-box";

                element.style.webkitBoxOrient = "vertical";

                element.style.webkitLineClamp =
                    String(lines);

            }

        }

    }

}


// ======================================================
// FIT ALL PROGRAMMING BOARD TITLES
// ======================================================

function fitProgrammingBoardTypography() {

    if (!boardAppearance) {
        return;
    }

    const width = window.innerWidth;

    const scale = boundedNumber(

        boardAppearance.typography.fontScale,

        1,

        0.5,

        1.5

    );


    // --------------------------------------------------
    // MAIN PROGRAM TITLE
    // --------------------------------------------------

    const nextTitle = boardElement(
        "next-program-title"
    );

    fitBoardText(

        nextTitle,

        width * 0.048 * scale,

        Math.max(10, width * 0.012)

    );


    // --------------------------------------------------
    // UPCOMING PROGRAM TITLES
    // --------------------------------------------------

    document.querySelectorAll(".program-title")

        .forEach(title => {

            fitBoardText(

                title,

                width * 0.021 * scale,

                Math.max(10, width * 0.008)

            );

        });

}


// ======================================================
// REQUEST TYPOGRAPHY REFIT
// ======================================================

function requestTypographyFit() {

    if (typographyFrame !== null) {

        cancelAnimationFrame(
            typographyFrame
        );

    }

    typographyFrame = requestAnimationFrame(() => {

        typographyFrame = null;

        fitProgrammingBoardTypography();

    });

}


// ======================================================
// NORMALIZE SCHEDULE DATA
// ======================================================

function normalizeBoardSchedule(schedule) {

    if (!Array.isArray(schedule.programs)) {

        throw new Error(
            "Invalid programming schedule."
        );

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

            Number.isFinite(
                program.startTimestamp
            )

            &&

            Number.isFinite(
                program.endTimestamp
            )

            &&

            program.endTimestamp >
                program.startTimestamp

        )

        .sort((a, b) =>

            a.startTimestamp -
            b.startTimestamp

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

    return program.title ||
        "Scheduled Program";

}


// ======================================================
// CENTRAL TIME FORMATTING
// ======================================================

function formatBoardTime(timestamp) {

    const timezone =
        boardSchedule?.timezone ||
        "America/Chicago";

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

        options.month = "short";

        options.day = "numeric";

    }


    return new Intl.DateTimeFormat(

        "en-US",

        options

    ).format(date);

}


// ======================================================
// FIND NEXT SCHEDULED VIDEO
// ======================================================

function getNextBoardProgram(
    now = Date.now()
) {

    return boardPrograms.find(

        program =>

            program.startTimestamp > now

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

    const hours = Math.floor(
        seconds / 3600
    );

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

    const titleElement = boardElement(
        "next-program-title"
    );

    const airtimeElement = boardElement(
        "next-program-airtime"
    );

    const countdownElement = boardElement(
        "countdown"
    );


    // --------------------------------------------------
    // NO UPCOMING PROGRAM
    // --------------------------------------------------

    if (!next) {

        const unavailableMessage =
            "Upcoming programming unavailable";

        if (
            titleElement.textContent !==
            unavailableMessage
        ) {

            titleElement.textContent =
                unavailableMessage;

            requestTypographyFit();

        }

        airtimeElement.textContent = "";

        countdownElement.textContent = "--:--";


        if (currentNextKey !== null) {

            currentNextKey = null;

            rebuildBoardPages();

        }

        return;

    }


    // --------------------------------------------------
    // DETECT PROGRAM CHANGE
    // --------------------------------------------------

    const key =

        `${next.videoId}:${next.startTime}`;


    if (key !== currentNextKey) {

        currentNextKey = key;

        titleElement.textContent =
            getDisplayTitle(next);

        // Preserve the full title for inspection.

        titleElement.title =
            next.title || getDisplayTitle(next);

        airtimeElement.textContent =
            formatBoardTime(
                next.startTimestamp
            );

        rebuildBoardPages();

        requestTypographyFit();

    }


    // --------------------------------------------------
    // UPDATE COUNTDOWN ONLY WHEN NECESSARY
    // --------------------------------------------------

    const countdown = formatBoardCountdown(

        next.startTimestamp - now

    );


    if (
        countdownElement.textContent !==
        countdown
    ) {

        countdownElement.textContent =
            countdown;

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


    const horizon =
        now + hours * 3600000;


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

            program.startTimestamp > now

            &&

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

function renderBoardPage(
    entering = false
) {

    const container = boardElement(
        "upcoming-programs"
    );

    container.replaceChildren();


    const programs =
        boardPages[boardPage] || [];


    if (!programs.length) {

        const message =
            document.createElement("div");

        message.className =
            "program-entry";

        message.textContent =
            "Upcoming programming unavailable";

        container.appendChild(message);

        return [];

    }


    const rows = [];


    for (const program of programs) {

        const row =
            document.createElement("div");

        row.className = "program-entry";


        if (entering) {

            row.classList.add("entering");

        }


        const time =
            document.createElement("div");

        time.className = "program-time";

        time.textContent = formatBoardTime(

            program.startTimestamp

        );


        const title =
            document.createElement("div");

        title.className = "program-title";

        title.textContent =
            getDisplayTitle(program);

        title.title =
            program.title ||
            getDisplayTitle(program);


        row.append(time, title);

        container.appendChild(row);

        rows.push(row);

    }


    // Fit the new titles before they animate in.

    fitProgrammingBoardTypography();

    requestTypographyFit();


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
// SCALE-OUT / SCALE-IN ANIMATION
// ======================================================

function rotateBoardPage() {

    if (boardPages.length <= 1) {

        return;

    }


    const generation =
        ++animationGeneration;


    const animation =
        boardAppearance.animation;


    // --------------------------------------------------
    // ANIMATION DISABLED
    // --------------------------------------------------

    if (!animation.enabled) {

        boardPage =

            (boardPage + 1) %
            boardPages.length;

        renderBoardPage();

        scheduleBoardRotation();

        return;

    }


    // --------------------------------------------------
    // ANIMATION TIMING
    // --------------------------------------------------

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

        boardElement(
            "upcoming-programs"
        ).children

    );


    // --------------------------------------------------
    // SCALE EXISTING PROGRAMS OUT
    // --------------------------------------------------

    rows.forEach((row, index) => {

        setTimeout(() => {

            if (
                generation !==
                animationGeneration
            ) {

                return;

            }

            row.classList.add("exiting");

        }, index * stagger);

    });


    const totalExitTime =

        exitDuration +

        Math.max(
            0,
            rows.length - 1
        ) * stagger;


    // --------------------------------------------------
    // REPLACE PROGRAM LISTINGS
    // --------------------------------------------------

    setTimeout(() => {

        if (
            generation !==
            animationGeneration
        ) {

            return;

        }


        boardPage =

            (boardPage + 1) %
            boardPages.length;


        const nextRows =
            renderBoardPage(true);


        // Ensure initial scaled state is rendered.

        void boardElement(
            "upcoming-programs"
        ).offsetHeight;


        // ------------------------------------------------
        // SCALE NEW PROGRAMS IN
        // ------------------------------------------------

        nextRows.forEach((row, index) => {

            setTimeout(() => {

                if (
                    generation !==
                    animationGeneration
                ) {

                    return;

                }

                row.classList.remove(
                    "entering"
                );

            }, 50 + index * stagger);

        });


        const totalEnterTime =

            50 +

            enterDuration +

            Math.max(
                0,
                nextRows.length - 1
            ) * stagger;


        setTimeout(() => {

            if (
                generation !==
                animationGeneration
            ) {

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

        const [schedule, appearance] =

            await Promise.allSettled([

                fetchBoardJSON(
                    "schedule.json"
                ),

                fetchBoardJSON(
                    "appearance.json"
                )

            ]);


        let scheduleChanged = false;

        let appearanceChanged = false;


        // ------------------------------------------------
        // UPDATE SCHEDULE
        // ------------------------------------------------

        if (schedule.status === "fulfilled") {

            const newSchedule =
                schedule.value;


            if (

                !boardSchedule

                ||

                newSchedule.generatedAt !==
                    boardSchedule.generatedAt

            ) {

                const normalized =
                    normalizeBoardSchedule(
                        newSchedule
                    );


                boardSchedule =
                    newSchedule;

                boardPrograms =
                    normalized;

                scheduleChanged = true;


                boardLog(

                    "Schedule loaded:",

                    boardPrograms.length,

                    "video programs."

                );

            }

        } else {

            console.warn(

                "[UNO TV BOARD] Schedule refresh failed.",

                schedule.reason

            );

        }


        // ------------------------------------------------
        // UPDATE APPEARANCE
        // ------------------------------------------------

        if (appearance.status === "fulfilled") {

            const updated = mergeAppearance(

                DEFAULT_APPEARANCE,

                appearance.value

            );


            if (

                JSON.stringify(updated)

                !==

                JSON.stringify(boardAppearance)

            ) {

                boardAppearance =
                    updated;

                applyBoardAppearance();

                appearanceChanged = true;

                boardLog(
                    "Appearance settings updated."
                );

            }

        } else {

            console.warn(

                "[UNO TV BOARD] Appearance refresh failed.",

                appearance.reason

            );

        }


        // ------------------------------------------------
        // UPDATE BOARD ONLY WHEN DATA CHANGES
        // ------------------------------------------------

        if (
            scheduleChanged ||
            appearanceChanged
        ) {

            currentNextKey = null;

            updateBoardCountdown();

            if (!getNextBoardProgram()) {

                rebuildBoardPages();

            }

            requestTypographyFit();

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

    if (boardInitialized) {

        return;

    }


    boardInitialized = true;


    clearTimeout(rotationTimer);

    clearInterval(countdownTimer);

    clearInterval(refreshTimer);


    boardAppearance = mergeAppearance(

        DEFAULT_APPEARANCE

    );


    applyBoardAppearance();


    await refreshBoardData();


    updateBoardCountdown();


    if (!boardPages.length) {

        rebuildBoardPages();

    }


    requestTypographyFit();


    // --------------------------------------------------
    // LIVE BROADCAST COUNTDOWN
    // --------------------------------------------------

    countdownTimer = setInterval(

        updateBoardCountdown,

        250

    );


    // --------------------------------------------------
    // SCHEDULE AND APPEARANCE REFRESH
    // --------------------------------------------------

    refreshTimer = setInterval(

        refreshBoardData,

        60000

    );


    boardLog(

        "Programming board initialized."

    );

}


// ======================================================
// DISPLAY RESOLUTION RECOVERY
// ======================================================

window.addEventListener(

    "resize",

    requestTypographyFit

);


window.addEventListener(

    "load",

    requestTypographyFit

);


// ======================================================
// FONT LOADING
// ======================================================

if (document.fonts) {

    document.fonts.ready.then(

        requestTypographyFit

    );

    document.fonts.addEventListener(

        "loadingdone",

        requestTypographyFit

    );

}


// ======================================================
// INTERNET RECOVERY
// ======================================================

window.addEventListener("online", () => {

    boardLog(
        "Internet connection restored."
    );

    refreshBoardData();

});


// ======================================================
// DISPLAY VISIBILITY RECOVERY
// ======================================================

document.addEventListener(

    "visibilitychange",

    () => {

        if (
            document.visibilityState ===
            "visible"
        ) {

            updateBoardCountdown();

            requestTypographyFit();

            refreshBoardData();

        }

    }

);


// ======================================================
// START PROGRAMMING BOARD
// ======================================================

if (document.readyState === "loading") {

    document.addEventListener(

        "DOMContentLoaded",

        initializeBoard

    );

} else {

    initializeBoard();

}


// ======================================================
// END OF UNO TV PROGRAMMING BOARD
// ======================================================
