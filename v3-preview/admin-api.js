
// ======================================================
// UNO TELEVISION
// VERSION 3.1.4 — ADMINISTRATIVE API CLIENT
//
// Secure communication with the Cloudflare Worker.
// ======================================================

(() => {

    "use strict";


    // ==================================================
    // CONFIGURATION
    // ==================================================

    const CONFIG = {

        version: "3.1.4",

        endpoint:
            "https://uno-tv-api.unomahatelevision.workers.dev",

        requestTimeout: 15000,

        healthCheckInterval: 60000

    };


    // ==================================================
    // CONNECTION STATE
    // ==================================================

    let adminToken = null;

    let connectionGeneration = 0;

    let healthTimer = null;

    const state = {

        connected: false,

        connecting: false,

        online: null,

        youtubeConfigured: false,

        authenticatedAt: null,

        lastHealthCheck: null,

        serverVersion: null,

        error: null

    };


    // ==================================================
    // CONNECTION STATE UTILITIES
    // ==================================================

    function getStatus() {

        return {

            ...state,

            endpoint: CONFIG.endpoint,

            clientVersion: CONFIG.version

        };

    }


    function emitStatus() {

        window.dispatchEvent(

            new CustomEvent(

                "uno-tv-api-status",

                {

                    detail: getStatus()

                }

            )

        );

    }


    function updateState(changes) {

        Object.assign(state, changes);

        emitStatus();

    }


    // ==================================================
    // API ERROR HANDLING
    // ==================================================

    class APIError extends Error {

        constructor(message, status = 0) {

            super(message);

            this.name = "UNO TV API Error";

            this.status = status;

        }

    }


    function friendlyError(status, fallback) {

        switch (status) {

            case 400:

                return fallback ||
                    "Invalid API request.";

            case 401:

                return "Administrator authentication failed.";

            case 403:

                return "Access to the API was denied.";

            case 404:

                return fallback ||
                    "The requested resource was not found.";

            case 429:

                return "API request limit reached. Try again later.";

            case 502:

                return fallback ||
                    "Unable to communicate with YouTube.";

            case 503:

                return "The requested service is unavailable.";

            default:

                return fallback ||
                    "An unexpected API error occurred.";

        }

    }


    // ==================================================
    // CORE API REQUEST
    // ==================================================

    async function request(

        path,

        {

            method = "GET",

            authenticated = true,

            token = adminToken,

            parameters = null,

            body = null

        } = {}

    ) {

        if (

            typeof path !== "string" ||

            !path.startsWith("/") ||

            path.startsWith("//")

        ) {

            throw new APIError(
                "Invalid API endpoint."
            );

        }


        const url = new URL(

            path,

            CONFIG.endpoint

        );


        if (

            url.origin !==

            new URL(CONFIG.endpoint).origin

        ) {

            throw new APIError(
                "API origin not permitted."
            );

        }


        if (parameters) {

            for (

                const [key, value] of

                Object.entries(parameters)

            ) {

                if (

                    value !== undefined &&

                    value !== null

                ) {

                    url.searchParams.set(

                        key,

                        String(value)

                    );

                }

            }

        }


        const headers = {

            "Accept": "application/json"

        };


        // Attach the administrator token only
        // to authenticated requests.

        if (authenticated) {

            if (!token) {

                throw new APIError(

                    "Connect to the administrator API first.",

                    401

                );

            }

            headers.Authorization =

                `Bearer ${token}`;

        }


        if (body !== null) {

            headers["Content-Type"] =

                "application/json";

        }


        const controller = new AbortController();


        const timeout = setTimeout(

            () => controller.abort(),

            CONFIG.requestTimeout

        );


        try {

            const response = await fetch(

                url.toString(),

                {

                    method,

                    headers,

                    body: body === null

                        ? undefined

                        : JSON.stringify(body),

                    signal: controller.signal,

                    cache: "no-store",

                    credentials: "omit",

                    redirect: "error",

                    referrerPolicy: "no-referrer"

                }

            );


            let data;


            try {

                data = await response.json();

            } catch {

                throw new APIError(

                    "The API returned an invalid response.",

                    response.status

                );

            }


            if (

                !response.ok ||

                data?.success === false

            ) {

                throw new APIError(

                    friendlyError(

                        response.status,

                        data?.error

                    ),

                    response.status

                );

            }


            return data;


        } catch (error) {

            if (error instanceof APIError) {

                throw error;

            }


            if (error.name === "AbortError") {

                throw new APIError(

                    "The API request timed out."

                );

            }


            throw new APIError(

                "Unable to connect to the UNO Television API. " +

                "Check your internet connection and browser settings."

            );


        } finally {

            clearTimeout(timeout);

        }

    }


    // ==================================================
    // PUBLIC HEALTH CHECK
    // ==================================================

    async function checkHealth() {

        try {

            const result = await request(

                "/health",

                {

                    authenticated: false

                }

            );


            updateState({

                online: true,

                lastHealthCheck:

                    new Date().toISOString(),

                serverVersion:

                    result.version || null

            });


            return result;


        } catch (error) {

            updateState({

                online: false,

                lastHealthCheck:

                    new Date().toISOString()

            });


            throw error;

        }

    }


    // ==================================================
    // ADMINISTRATOR CONNECTION
    // ==================================================

    async function connect(token) {

        const candidate =

            String(token || "").trim();


        if (!/^[a-f0-9]{64}$/i.test(candidate)) {

            throw new APIError(

                "Enter a valid 64-character administrator token."

            );

        }


        if (state.connecting) {

            throw new APIError(

                "An authentication request is already in progress."

            );

        }


        const generation = ++connectionGeneration;

        adminToken = null;


        updateState({

            connecting: true,

            connected: false,

            youtubeConfigured: false,

            authenticatedAt: null,

            error: null

        });


        try {

            const result = await request(

                "/api/status",

                {

                    token: candidate

                }

            );


            if (

                generation !== connectionGeneration

            ) {

                throw new APIError(

                    "Connection request cancelled."

                );

            }


            if (

                result.authenticated !== true

            ) {

                throw new APIError(

                    "Administrator authentication was not confirmed.",

                    401

                );

            }


            // Store the token in memory only.

            adminToken = candidate;


            updateState({

                connected: true,

                connecting: false,

                online: true,

                youtubeConfigured:

                    result.youtubeConfigured === true,

                authenticatedAt:

                    new Date().toISOString(),

                serverVersion:

                    result.version || null,

                error: null

            });


            console.log(

                "[UNO TV API] Administrator authenticated."

            );


            return getStatus();


        } catch (error) {

            if (

                generation === connectionGeneration

            ) {

                adminToken = null;


                updateState({

                    connected: false,

                    connecting: false,

                    youtubeConfigured: false,

                    authenticatedAt: null,

                    error: error.message

                });

            }


            throw error;

        }

    }


    // ==================================================
    // ADMINISTRATOR DISCONNECTION
    // ==================================================

    function disconnect() {

        connectionGeneration++;

        adminToken = null;


        updateState({

            connected: false,

            connecting: false,

            youtubeConfigured: false,

            authenticatedAt: null,

            error: null

        });


        console.log(

            "[UNO TV API] Administrator disconnected."

        );

    }


    // ==================================================
    // AUTHENTICATED STATUS CHECK
    // ==================================================

    async function checkAuthentication() {

        if (!adminToken) {

            throw new APIError(

                "Administrator is not connected.",

                401

            );

        }


        const generation = connectionGeneration;


        try {

            const result = await request(

                "/api/status"

            );


            if (

                generation !== connectionGeneration

            ) {

                throw new APIError(

                    "Connection changed during request."

                );

            }


            if (result.authenticated !== true) {

                throw new APIError(

                    "Authentication could not be verified.",

                    401

                );

            }


            updateState({

                connected: true,

                online: true,

                youtubeConfigured:

                    result.youtubeConfigured === true,

                serverVersion:

                    result.version || null,

                error: null

            });


            return getStatus();


        } catch (error) {

            if (

                generation === connectionGeneration &&

                error.status === 401

            ) {

                disconnect();

            }


            throw error;

        }

    }


    // ==================================================
    // YOUTUBE VIDEO ID EXTRACTION
    // ==================================================

    function getVideoId(value) {

        const input =

            String(value || "").trim();


        const validId =

            /^[A-Za-z0-9_-]{11}$/;


        if (validId.test(input)) {

            return input;

        }


        try {

            const url = new URL(input);


            if (

                !["https:", "http:"].includes(

                    url.protocol

                )

            ) {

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

                        [

                            "embed",

                            "shorts",

                            "live"

                        ].includes(parts[0])

                    ) {

                        id = parts[1] || "";

                    }

                }

            }


            return validId.test(id)

                ? id

                : null;


        } catch {

            return null;

        }

    }


    // ==================================================
    // EXTERNAL YOUTUBE VIDEO LOOKUP
    // ==================================================

    async function lookupVideo(value) {

        if (!state.connected || !adminToken) {

            throw new APIError(

                "Connect to the administrator API " +

                "before looking up external videos.",

                401

            );

        }


        if (!state.youtubeConfigured) {

            throw new APIError(

                "The YouTube API is not configured.",

                503

            );

        }


        const id = getVideoId(value);


        if (!id) {

            throw new APIError(

                "Enter a valid YouTube video URL or ID.",

                400

            );

        }


        const generation = connectionGeneration;


        try {

            const result = await request(

                "/api/youtube/video",

                {

                    parameters: {

                        id

                    }

                }

            );


            if (

                generation !== connectionGeneration

            ) {

                throw new APIError(

                    "Connection changed during video lookup."

                );

            }


            if (

                !result.video ||

                !result.validation ||

                result.video.id !== id ||

                typeof result.validation.eligible !== "boolean"

            ) {

                throw new APIError(

                    "The API returned incomplete video metadata."

                );

            }


            const video = {

                ...result.video,

                source: "external",

                manualSchedulingOnly: true,

                allowAutomaticRotation: false,

                rightsConfirmed: false

            };


            const validation = {

                eligible:

                    result.validation.eligible === true &&

                    Number.isFinite(Number(video.duration)) &&

                    Number(video.duration) > 0 &&

                    video.embeddable === true,

                errors:

                    Array.isArray(result.validation.errors)

                        ? result.validation.errors

                        : [],

                warnings:

                    Array.isArray(result.validation.warnings)

                        ? result.validation.warnings

                        : []

            };


            console.log(

                "[UNO TV API] External video retrieved:",

                video.id

            );


            return {

                video,

                validation

            };


        } catch (error) {

            if (

                generation === connectionGeneration &&

                error.status === 401

            ) {

                disconnect();

            }


            throw error;

        }

    }


    // ==================================================
    // CONNECTION MONITORING
    // ==================================================

    function startMonitoring() {

        clearInterval(healthTimer);


        healthTimer = setInterval(

            async () => {

                try {

                    await checkHealth();

                } catch {

                    console.warn(

                        "[UNO TV API] Health check failed."

                    );

                }

            },

            CONFIG.healthCheckInterval

        );

    }


    function stopMonitoring() {

        clearInterval(healthTimer);

        healthTimer = null;

    }


    // ==================================================
    // INTERNET RECOVERY
    // ==================================================

    window.addEventListener(

        "online",

        async () => {

            try {

                await checkHealth();


                if (adminToken) {

                    await checkAuthentication();

                }

            } catch (error) {

                console.warn(

                    "[UNO TV API] Connection recovery failed:",

                    error.message

                );

            }

        }

    );


    window.addEventListener(

        "offline",

        () => {

            updateState({

                online: false

            });

        }

    );


    // ==================================================
    // SESSION CLEANUP
    // ==================================================

    window.addEventListener(

        "pagehide",

        () => {

            disconnect();

            stopMonitoring();

        }

    );


    window.addEventListener(

        "pageshow",

        event => {

            if (event.persisted) {

                initialize();

            }

        }

    );


    // ==================================================
    // PUBLIC MODULE INTERFACE
    // ==================================================

    // The administrator token is deliberately excluded
    // from the public module interface.

    window.UNOTVApi = Object.freeze({

        version: CONFIG.version,

        endpoint: CONFIG.endpoint,

        connect,

        disconnect,

        getStatus,

        checkHealth,

        checkAuthentication,

        lookupVideo,

        getVideoId,

        isConnected: () =>

            state.connected && Boolean(adminToken)

    });


    // ==================================================
    // INITIALIZATION
    // ==================================================

    async function initialize() {

        startMonitoring();


        try {

            await checkHealth();


            console.log(

                "[UNO TV API] Backend is online."

            );


        } catch (error) {

            console.warn(

                "[UNO TV API] Backend connection unavailable:",

                error.message

            );

        }

    }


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


// ======================================================
// END OF UNO TELEVISION ADMINISTRATIVE API CLIENT
// ======================================================
