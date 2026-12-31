
/* ======================================================
   UNO TELEVISION
   VERSION 3.1.5 — BROADCAST CONTINUITY CONTROLLER

   Programming board initialization
   Fullscreen broadcast support
   Contained playback testing support
   Automatic iframe source initialization
   Visibility management
   Diagnostic logging
   ====================================================== */

class ContinuityController {

    constructor(options = {}) {

        this.version = "3.1.5";

        this.boardUrl =
            options.boardUrl || "showcase.html?v=3.1.5";

        this.playerContainerId =
            options.playerContainerId || "player-container";

        this.board = null;

        this.visible = false;

        this.initialized = false;

        this.currentReason = null;

        this.boardLoaded = false;

        this.lastLoadTime = null;

        this.lastError = null;

    }


    // ==================================================
    // DIAGNOSTIC LOGGING
    // ==================================================

    log(...messages) {

        console.log(

            "[UNO TV CONTINUITY]",

            new Date().toISOString(),

            ...messages

        );

    }

    warn(...messages) {

        console.warn(

            "[UNO TV CONTINUITY]",

            new Date().toISOString(),

            ...messages

        );

    }


    // ==================================================
    // RESOLVE PROGRAMMING BOARD URL
    // ==================================================

    resolveBoardUrl() {

        const url = new URL(

            this.boardUrl,

            window.location.href

        );

        if (!url.searchParams.has("v")) {

            url.searchParams.set(

                "v",

                this.version

            );

        }

        return url.href;

    }


    // ==================================================
    // INITIALIZE PROGRAMMING BOARD
    // ==================================================

    initialize() {

        if (

            this.initialized &&

            this.board &&

            this.board.isConnected

        ) {

            return;

        }

        const existing =
            document.getElementById("continuity-board");

        if (existing) {

            this.board = existing;

            this.log(
                "Existing programming board iframe found."
            );

        } else {

            this.board =
                document.createElement("iframe");

            this.board.id = "continuity-board";

            const container =
                document.getElementById(
                    "broadcast-container"
                );

            if (container) {

                container.appendChild(this.board);

            } else {

                document.body.appendChild(this.board);

            }

            this.log(
                "Created programming board iframe."
            );

        }


        // ==============================================
        // CONFIGURE IFRAME ATTRIBUTES
        // ==============================================

        this.board.title =
            "UNO Television Programming Schedule";

        this.board.tabIndex = -1;

        this.board.setAttribute(

            "aria-hidden",

            "true"

        );

        this.board.hidden = false;


        // ==============================================
        // CONFIGURE BOARD POSITIONING
        //
        // Absolute positioning keeps the board inside
        // the playback test preview while also supporting
        // the fullscreen production broadcast container.
        // ==============================================

        const broadcastContainer =
            document.getElementById(
                "broadcast-container"
            );

        const contained = Boolean(

            broadcastContainer &&

            broadcastContainer.contains(this.board)

        );

        Object.assign(this.board.style, {

            position: contained

                ? "absolute"

                : "fixed",

            inset: "0",

            width: "100%",

            height: "100%",

            margin: "0",

            padding: "0",

            border: "0",

            background: "#0b0b0b",

            zIndex: contained

                ? "2"

                : "9999",

            opacity: "0",

            visibility: "hidden",

            pointerEvents: "none"

        });


        // ==============================================
        // ENSURE PLAYER LAYER REMAINS BELOW BOARD
        // ==============================================

        const playerContainer =
            document.getElementById(
                this.playerContainerId
            );

        if (playerContainer) {

            playerContainer.style.zIndex = "1";

        }


        // ==============================================
        // REGISTER BOARD LOAD DIAGNOSTICS
        // ==============================================

        this.board.addEventListener(

            "load",

            () => {

                this.boardLoaded = true;

                this.lastLoadTime = Date.now();

                this.lastError = null;

                this.log(

                    "Programming board iframe load completed:",

                    this.board.src

                );

            }

        );

        this.board.addEventListener(

            "error",

            () => {

                this.boardLoaded = false;

                this.lastError =
                    "Programming board iframe failed to load.";

                this.warn(this.lastError);

            }

        );


        // ==============================================
        // INITIALIZE MISSING IFRAME SOURCE
        //
        // Fixes the playback testing dashboard where
        // an existing iframe has no src attribute.
        // ==============================================

        const existingSource = (

            this.board.getAttribute("src") || ""

        ).trim();

        if (

            !existingSource ||

            existingSource === "about:blank"

        ) {

            this.board.src =
                this.resolveBoardUrl();

            this.log(

                "Assigned missing programming board URL:",

                this.board.src

            );

        } else {

            this.log(

                "Preserving existing programming board URL:",

                this.board.src

            );

        }


        // ==============================================
        // INITIALIZATION COMPLETE
        // ==============================================

        this.initialized = true;

        this.visible = false;

        this.currentReason = null;

        this.log(

            "Continuity controller initialized.",

            "Version:",

            this.version,

            "Contained preview:",

            contained

        );

    }


    // ==================================================
    // SHOW PROGRAMMING BOARD
    // ==================================================

    show(reason = "scheduled_filler") {

        this.initialize();

        if (!this.board) {

            this.warn(
                "Programming board is unavailable."
            );

            return;

        }

        const changed = (

            !this.visible ||

            this.currentReason !== reason

        );

        this.currentReason = reason;


        // ==============================================
        // VERIFY BOARD SOURCE
        // ==============================================

        const source = (

            this.board.getAttribute("src") || ""

        ).trim();

        if (!source || source === "about:blank") {

            this.board.src =
                this.resolveBoardUrl();

            this.boardLoaded = false;

            this.log(
                "Restored missing programming board URL."
            );

        }


        // ==============================================
        // ENFORCE BOARD VISIBILITY
        //
        // Apply visibility even when already marked
        // visible, preventing stale CSS state.
        // ==============================================

        this.board.hidden = false;

        this.board.style.display = "block";

        this.board.style.visibility = "visible";

        this.board.style.opacity = "1";

        this.board.setAttribute(

            "aria-hidden",

            "false"

        );

        this.visible = true;

        if (changed) {

            this.log(

                "Programming board displayed:",

                reason

            );

        }

    }


    // ==================================================
    // HIDE PROGRAMMING BOARD
    // ==================================================

    hide() {

        if (!this.initialized || !this.board) {

            return;

        }

        const wasVisible = this.visible;

        this.board.style.opacity = "0";

        this.board.style.visibility = "hidden";

        this.board.setAttribute(

            "aria-hidden",

            "true"

        );

        this.visible = false;

        this.currentReason = null;

        if (wasVisible) {

            this.log(
                "Returning to video programming."
            );

        }

    }


    // ==================================================
    // DISPLAY STATUS
    // ==================================================

    isVisible() {

        return this.visible;

    }

    getReason() {

        return this.currentReason;

    }


    // ==================================================
    // RELOAD PROGRAMMING BOARD
    // ==================================================

    reload() {

        this.initialize();

        if (!this.board) {

            return;

        }

        const url = new URL(

            this.board.src || this.resolveBoardUrl(),

            window.location.href

        );

        url.searchParams.set(

            "v",

            this.version

        );

        url.searchParams.set(

            "t",

            Date.now()

        );

        this.boardLoaded = false;

        this.lastError = null;

        this.board.src = url.href;

        this.log(

            "Programming board reloaded:",

            url.href

        );

    }


    // ==================================================
    // CONTINUITY DIAGNOSTICS
    // ==================================================

    getStatus() {

        const computed = this.board

            ? window.getComputedStyle(this.board)

            : null;

        return {

            version: this.version,

            initialized: this.initialized,

            visible: this.visible,

            reason: this.currentReason,

            boardLoaded: this.boardLoaded,

            boardUrl: this.board?.src || null,

            lastLoadTime: this.lastLoadTime

                ? new Date(
                    this.lastLoadTime
                ).toISOString()

                : null,

            lastError: this.lastError,

            computedVisibility:

                computed?.visibility || null,

            computedOpacity:

                computed?.opacity || null,

            computedDisplay:

                computed?.display || null,

            computedZIndex:

                computed?.zIndex || null

        };

    }

}

/* ======================================================
   END OF UNO TELEVISION CONTINUITY CONTROLLER
   VERSION 3.1.5
   ====================================================== */
