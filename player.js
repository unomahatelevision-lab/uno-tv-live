let player = null;
let engine = null;
let config = null;
let currentVideo = null;

let playerReady = false;
let refreshTimer = null;

const failedVideos = new Set();

const statusElement = document.getElementById("status");
const startButton = document.getElementById("start-button");


// ======================================================
// STATUS DISPLAY
// ======================================================

function setStatus(message = "") {
    statusElement.textContent = message;
    statusElement.hidden = !message;
}


// ======================================================
// JSON DATA RETRIEVAL
// ======================================================

async function fetchJSON(filename) {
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
// BROADCAST INITIALIZATION
// ======================================================

async function initializeBroadcast() {
    try {
        setStatus("Loading UNO Television programming...");

        const [settings, catalog] = await Promise.all([
            fetchJSON("config.json"),
            fetchJSON("videos.json")
        ]);

        config = settings;

        if (!catalog.videos || !catalog.videos.length) {
            throw new Error("Video catalog is empty.");
        }

        engine = new ProgrammingEngine(
            config,
            catalog.videos
        );

        console.log(
            `[UNO TV] Loaded ${catalog.videos.length} videos.`
        );

        createPlayer();

    } catch (error) {
        console.error("[UNO TV]", error);

        setStatus("Unable to initialize broadcast.");

        setTimeout(initializeBroadcast, 30000);
    }
}


// ======================================================
// YOUTUBE PLAYER CREATION
// ======================================================

function createPlayer() {
    player = new YT.Player("player", {
        width: "100%",
        height: "100%",

        playerVars: {
            autoplay: 1,
            controls: config.playback.controls ? 1 : 0,
            playsinline: 1,
            rel: 0,
            fs: 0,
            iv_load_policy: 3,
            origin: window.location.origin
        },

        events: {
            onReady: onPlayerReady,
            onStateChange: onPlayerStateChange,
            onError: onPlayerError,
            onAutoplayBlocked: onAutoplayBlocked
        }
    });
}


// ======================================================
// PLAYER READY
// ======================================================

function onPlayerReady(event) {
    playerReady = true;

    event.target.setVolume(config.playback.volume);

    if (config.playback.muted) {
        event.target.mute();
    } else {
        event.target.unMute();
    }

    console.log("[UNO TV] YouTube player initialized.");

    // Begin continuous programming
    playNextVideo();

    // Activate automatic playback health monitoring
    startWatchdog();

    // Clear any existing catalog refresh timer
    if (refreshTimer) {
        clearInterval(refreshTimer);
    }

    // Automatically refresh the video catalog
    refreshTimer = setInterval(
        refreshCatalog,
        config.playback.catalogRefreshMinutes * 60000
    );
}


// ======================================================
// SELECT AND PLAY NEXT VIDEO
// ======================================================

function playNextVideo() {
    if (!playerReady || !engine) {
        return;
    }

    const excluded = [...failedVideos];

    if (currentVideo) {
        excluded.push(currentVideo.id);
    }

    const nextVideo = engine.selectNext(excluded);

    if (!nextVideo) {
        setStatus("Waiting for available programming...");

        setTimeout(() => {
            failedVideos.clear();
            playNextVideo();
        }, 30000);

        return;
    }

    currentVideo = nextVideo;

    setStatus("");
    startButton.hidden = true;

    console.log(
        `[UNO TV] Now playing: ${currentVideo.title}`
    );

    player.loadVideoById(currentVideo.id);
}


// ======================================================
// PLAYER STATE MONITORING
// ======================================================

function onPlayerStateChange(event) {
    switch (event.data) {

        case YT.PlayerState.PLAYING:

            setStatus("");
            startButton.hidden = true;

            if (currentVideo) {
                engine.markPlayed(currentVideo.id);
            }

            break;

        case YT.PlayerState.ENDED:

            console.log("[UNO TV] Program completed.");

            playNextVideo();

            break;

        case YT.PlayerState.BUFFERING:

            console.log("[UNO TV] Buffering...");

            break;

        case YT.PlayerState.PAUSED:

            console.log("[UNO TV] Playback paused.");

            break;
    }
}


// ======================================================
// PLAYBACK ERROR HANDLING
// ======================================================

function onPlayerError(event) {
    console.error(
        "[UNO TV] YouTube playback error:",
        event.data
    );

    if (currentVideo) {
        failedVideos.add(currentVideo.id);
    }

    setTimeout(playNextVideo, 2000);
}


// ======================================================
// AUTOPLAY RESTRICTION HANDLING
// ======================================================

function onAutoplayBlocked() {
    console.warn("[UNO TV] Autoplay was blocked.");

    setStatus("Playback requires activation.");

    startButton.hidden = false;
}


// ======================================================
// MANUAL PLAYBACK ACTIVATION
// ======================================================

startButton.addEventListener("click", () => {
    if (!playerReady) {
        return;
    }

    player.setVolume(config.playback.volume);

    if (!config.playback.muted) {
        player.unMute();
    }

    player.playVideo();

    startButton.hidden = true;

    setStatus("");
});


// ======================================================
// AUTOMATIC VIDEO CATALOG REFRESH
// ======================================================

async function refreshCatalog() {
    try {
        const catalog = await fetchJSON("videos.json");

        if (catalog.videos && catalog.videos.length) {
            engine.updateCatalog(catalog.videos);

            failedVideos.clear();

            console.log(
                `[UNO TV] Catalog refreshed: ` +
                `${catalog.videos.length} videos.`
            );
        }

    } catch (error) {
        console.warn(
            "[UNO TV] Catalog refresh failed.",
            error
        );
    }
}


// ======================================================
// YOUTUBE API INITIALIZATION CALLBACK
// ======================================================

window.onYouTubeIframeAPIReady = function () {
    initializeBroadcast();
};
