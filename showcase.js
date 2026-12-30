
// ======================================================
// UNO TELEVISION
// VERSION 3.1 — ANIMATED PROGRAMMING BOARD
// WITH ADMINISTRATIVE APPEARANCE CUSTOMIZATION
// ======================================================

"use strict";


// ======================================================
// BOARD STATE
// ======================================================

let boardAppearance = null;
let publishedAppearance = null;
let adminPreviewAppearance = null;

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

    const result = {};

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

        } else {

            result[key] =

                custom[key] !== undefined

                    ? custom[key]

                    : defaults[key];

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

    if (value === null || value === "") {

        return fallback;

    }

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

    return (

        typeof value === "string" &&

        /^#[0-9a-f]{6}$/i.test(value)

    )

        ? value

        : fallback;

}


function setBoardText(id, value) {

    const node = boardElement(id);

    if (!node) {

        return;

    }

    const text = String(value ?? "");

    if (node.textContent !== text) {

        node.textContent = text;

    }

}


// ======================================================
// DETERMINE ACTIVE APPEARANCE
// ======================================================

function getActiveAppearance() {

    return (

        adminPreviewAppearance ||

        publishedAppearance ||

        mergeAppearance(DEFAULT_APPEARANCE)

    );

}


// ======================================================
// APPLY CUSTOM APPEARANCE
// ======================================================

function applyBoardAppearance() {

    if (!boardAppearance) {

        return;

    }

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

        settings.typography.fontFamily ||
            "Arial, Helvetica, sans-serif"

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

        settings.animation.easing ||
            "cubic-bezier(0.65, 0, 0.35, 1)"

    );


    // --------------------------------------------------
    // LABELS
    // --------------------------------------------------

    setBoardText(
        "header-label",
        settings.labels.header
    );

    setBoardText(
        "next-program-label",
        settings.labels.nextProgram
    );

    setBoardText(
        "upcoming-label",
        settings.labels.upcomingPrograms
    );

    setBoardText(
        "countdown-label",
        settings.labels.countdown
    );

    setBoardText(
        "footer-label",
        settings.labels.footer
    );

    setBoardText(
        "timezone-label",
        settings.labels.timezone
    );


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
    // BRANDING AND TYPOGRAPHY
    // --------------------------------------------------

    applyStationLogo();

    requestTypographyFit();

}


// ======================================================
// LOGO PATH VALIDATION
// ======================================================

function validateLogoPath(path) {

    if (typeof path !== "string" || !path.trim()) {

        return null;

    }

    // Allow supported image data URLs for local previews
    // and exported appearance drafts.

    if (

        /^data:image\/(png|jpeg|webp);base64,/i.test(path)

    ) {

        return path.length <= 3000000

            ? path

            : null;

    }

    try {

        const url = new URL(
            path,
            window.location.href
        );

        if (

            url.protocol === "https:" ||

            url.protocol === "http:"

        ) {

            return url.href;

        }

    } catch {

        return null;

    }

    return null;

}


// ======================================================
// STATION LOGO
// ======================================================

let currentLogoSource = null;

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


    // --------------------------------------------------
    // LOGO DISABLED
    // --------------------------------------------------

    if (!settings.enabled) {

        logo.hidden = true;

        placeholder.hidden = true;

        return;

    }


    // --------------------------------------------------
    // NO CUSTOM LOGO
    // --------------------------------------------------

    const source = validateLogoPath(settings.path);

    if (!source) {

        logo.hidden = true;

        placeholder.hidden = false;

        logo.removeAttribute("src");

        currentLogoSource = null;

        return;

    }


    // Avoid reloading an unchanged logo whenever
    // another appearance setting changes.

    if (

        source === currentLogoSource &&

        logo.complete &&

        logo.naturalWidth > 0

    ) {

        logo.hidden = false;

        placeholder.hidden = true;

        return;

    }


    // --------------------------------------------------
    // LOAD CUSTOM LOGO
    // --------------------------------------------------

    currentLogoSource = source;

    logo.hidden = true;

    placeholder.hidden = false;


    logo.onload = () => {

        if (

            currentLogoSource !== source ||

            !boardAppearance.branding.logo.enabled

        ) {

            return;

        }

        logo.hidden = false;

        placeholder.hidden = true;

        requestTypographyFit();

    };


    logo.onerror = () => {

        if (currentLogoSource !== source) {

            return;

        }

        logo.hidden = true;

        placeholder.hidden = false;

        currentLogoSource = null;

        console.warn(

            "[UNO TV BOARD] Station logo could not load."

        );

    };


    logo.src = source;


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

    if (!element || element.clientWidth === 0) {

        return;

    }

    maximumSize = Math.max(1, maximumSize);

    minimumSize = Math.min(

        maximumSize,

        Math.max(1, minimumSize)

    );


    // Reset previous overflow fallback.

    element.style.display = "block";

    element.style.webkitLineClamp = "unset";

    element.style.webkitBoxOrient = "unset";

    element.style.maxHeight = "";

    element.style.fontSize =
        `${maximumSize}px`;


    // Determine the available vertical space
    // from the parent container.

    const parent = element.parentElement;

    if (!parent) {

        return;

    }

    const parentStyle = getComputedStyle(parent);

    const elementStyle = getComputedStyle(element);

    const number = value =>

        parseFloat(value) || 0;


    let availableHeight =

        parent.clientHeight

        - number(parentStyle.paddingTop)

        - number(parentStyle.paddingBottom)

        - number(elementStyle.marginTop)

        - number(elementStyle.marginBottom);


    for (const sibling of parent.children) {

        if (

            sibling === element ||

            sibling.hidden ||

            getComputedStyle(sibling).display === "none"

        ) {

            continue;

        }

        const style = getComputedStyle(sibling);

        availableHeight -=

            sibling.offsetHeight

            + number(style.marginTop)

            + number(style.marginBottom);

    }


    const configuredMaximum = parseFloat(
        elementStyle.maxHeight
    );

    if (Number.isFinite(configuredMaximum)) {

        availableHeight = Math.min(

            availableHeight,

            configuredMaximum

        );

    }

    availableHeight = Math.floor(availableHeight);

    if (availableHeight <= 0) {

        return;

    }


    element.style.maxHeight =
        `${availableHeight}px`;


    function textFits() {

        return (

            element.scrollHeight <=
                availableHeight + 1

            &&

            element.scrollHeight <=
                element.clientHeight + 1

            &&

            element.scrollWidth <=
                element.clientWidth + 1

        );

    }


    // Short titles retain their maximum size.

    if (textFits()) {

        return;

    }


    // Binary search for the largest usable font size.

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

    if (!textFits()) {

        const computed = getComputedStyle(element);

        const lineHeight = parseFloat(
            computed.lineHeight
        );

        if (

            Number.isFinite(lineHeight) &&

            lineHeight > 0

        ) {

            const lines = Math.floor(

                availableHeight / lineHeight

            );

            if (lines >= 1) {

                element.style.display =
                    "-webkit-box";

                element.style.webkitBoxOrient =
                    "vertical";

                element.style.webkitLineClamp =
                    String(lines);

                element.style.maxHeight =
                    `${lines * lineHeight}px`;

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

                Math.max(8, width * 0.008)

            );

        });


    // --------------------------------------------------
    // COUNTDOWN WIDTH
    // --------------------------------------------------

    const countdown = boardElement("countdown");

    if (countdown && countdown.clientWidth > 0) {

        let size = width * 0.07 * scale;

        const minimum = Math.max(8, width * 0.02);

        countdown.style.fontSize =
            `${size}px`;

        while (

            countdown.scrollWidth >
                countdown.clientWidth + 1

            &&

            size > minimum

        ) {

            size = Math.max(minimum, size - 1);

            countdown.style.fontSize =
                `${size}px`;

        }

    }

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

    if (!boardAppearance) {

        return;

    }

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

            titleElement.title = "";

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
    // UPDATE COUNTDOWN
    // --------------------------------------------------

    const countdown = formatBoardCountdown(

        next.startTimestamp - now

    );


    if (

        countdownElement.textContent !==

        countdown

    ) {

        const previousLength =
            countdownElement.textContent.length;

        countdownElement.textContent =
            countdown;

        if (previousLength !== countdown.length) {

            requestTypographyFit();

        }

    }

}


// ======================================================
// BUILD UPCOMING PROGRAM GROUPS
// ======================================================

function rebuildBoardPages() {

    if (!boardAppearance) {

        return;

    }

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


    // Fit titles before the new rows animate in.

    fitProgrammingBoardTypography();

    requestTypographyFit();


    return rows;

}


// ======================================================
// SCHEDULE ROTATION
// ======================================================

function scheduleBoardRotation() {

    clearTimeout(rotationTimer);


    if (

        boardPages.length <= 1 ||

        !boardAppearance.layout.showUpcomingPrograms

    ) {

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

    if (

        boardPages.length <= 1 ||

        !boardAppearance.layout.showUpcomingPrograms

    ) {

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


        // Force the initial scaled state to render.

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
// UPDATE ACTIVE APPEARANCE
// ======================================================

function updateActiveAppearance() {

    const updated = getActiveAppearance();

    const previous = boardAppearance;


    if (

        previous &&

        JSON.stringify(previous) ===

        JSON.stringify(updated)

    ) {

        return false;

    }


    const layoutChanged =

        !previous ||

        JSON.stringify(previous.layout) !==

        JSON.stringify(updated.layout);


    const animationChanged =

        !previous ||

        JSON.stringify(previous.animation) !==

        JSON.stringify(updated.animation);


    boardAppearance = updated;

    applyBoardAppearance();


    // Only restart the schedule rotation when
    // its layout or animation settings change.

    if (layoutChanged || animationChanged) {

        rebuildBoardPages();

    } else {

        requestTypographyFit();

    }

    return true;

}


// ======================================================
// ADMINISTRATIVE APPEARANCE PREVIEW
// ======================================================

window.addEventListener("message", event => {

    // Only accept messages from the same origin.

    if (event.origin !== window.location.origin) {

        return;

    }


    // The board must be embedded inside a parent page.

    if (

        window.parent === window ||

        event.source !== window.parent

    ) {

        return;

    }


    // --------------------------------------------------
    // RESET PREVIEW
    // --------------------------------------------------

    if (

        event.data?.type ===

        "UNO_TV_APPEARANCE_RESET"

    ) {

        adminPreviewAppearance = null;

        if (boardInitialized) {

            updateActiveAppearance();

        }

        boardLog("Administrative preview cleared.");

        return;

    }


    // --------------------------------------------------
    // APPLY PREVIEW
    // --------------------------------------------------

    if (

        event.data?.type !==

        "UNO_TV_APPEARANCE_PREVIEW"

    ) {

        return;

    }


    const incoming = event.data.appearance;


    if (

        !incoming ||

        typeof incoming !== "object" ||

        Array.isArray(incoming)

    ) {

        return;

    }


    adminPreviewAppearance = mergeAppearance(

        DEFAULT_APPEARANCE,

        incoming

    );


    if (boardInitialized) {

        updateActiveAppearance();

        updateBoardCountdown();

        requestTypographyFit();

    }

});


// ======================================================
// REFRESH SCHEDULE AND PUBLISHED APPEARANCE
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


        // ------------------------------------------------
        // UPDATE SCHEDULE
        // ------------------------------------------------

        if (schedule.status === "fulfilled") {

            try {

                const newSchedule =
                    schedule.value;


                if (

                    !boardSchedule ||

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

            } catch (error) {

                console.warn(

                    "[UNO TV BOARD] Invalid schedule.",

                    error

                );

            }

        } else {

            console.warn(

                "[UNO TV BOARD] Schedule refresh failed.",

                schedule.reason

            );

        }


        // ------------------------------------------------
        // UPDATE PUBLISHED APPEARANCE
        // ------------------------------------------------

        if (appearance.status === "fulfilled") {

            const updated = mergeAppearance(

                DEFAULT_APPEARANCE,

                appearance.value

            );


            if (

                JSON.stringify(updated) !==

                JSON.stringify(publishedAppearance)

            ) {

                publishedAppearance = updated;

                boardLog(

                    "Published appearance settings updated."

                );

            }

        } else {

            console.warn(

                "[UNO TV BOARD] Appearance refresh failed.",

                appearance.reason

            );

        }


        // Administrative drafts take precedence over
        // published appearance settings.

        updateActiveAppearance();


        // ------------------------------------------------
        // UPDATE PROGRAMMING IF SCHEDULE CHANGED
        // ------------------------------------------------

        if (scheduleChanged) {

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


    publishedAppearance = mergeAppearance(

        DEFAULT_APPEARANCE

    );


    boardAppearance = getActiveAppearance();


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
