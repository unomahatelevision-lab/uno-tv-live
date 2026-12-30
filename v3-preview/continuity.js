
// ======================================================
// UNO TV V3 — BROADCAST CONTINUITY CONTROLLER
// ======================================================

class ContinuityController {

    constructor(options = {}) {

        this.boardUrl =
            options.boardUrl || "showcase.html";

        this.playerContainerId =
            options.playerContainerId || "player-container";

        this.board = null;

        this.visible = false;

        this.initialized = false;

        this.currentReason = null;

    }


    // ==================================================
    // INITIALIZE PROGRAMMING BOARD
    // ==================================================

    initialize() {

        if (this.initialized) {
            return;
        }

        const existing =
            document.getElementById("continuity-board");

        if (existing) {

            this.board = existing;

        } else {

            const iframe =
                document.createElement("iframe");

            iframe.id = "continuity-board";

            iframe.title =
                "UNO Television Programming Schedule";

            iframe.src = this.boardUrl;

            iframe.setAttribute(
                "aria-hidden",
                "true"
            );

            iframe.tabIndex = -1;

            Object.assign(iframe.style, {

                position: "fixed",

                top: "0",
                left: "0",

                width: "100%",
                height: "100%",

                border: "0",

                margin: "0",
                padding: "0",

                background: "#0b0b0b",

                zIndex: "9999",

                opacity: "0",

                visibility: "hidden",

                pointerEvents: "none"

            });

            document.body.appendChild(iframe);

            this.board = iframe;

        }

        this.initialized = true;

        console.log(
            "[UNO TV CONTINUITY] Board initialized."
        );

    }


    // ==================================================
    // SHOW PROGRAMMING BOARD
    // ==================================================

    show(reason = "scheduled_filler") {

        this.initialize();

        if (this.visible) {

            this.currentReason = reason;

            return;

        }

        this.currentReason = reason;

        this.board.style.visibility = "visible";

        this.board.style.opacity = "1";

        this.board.setAttribute(
            "aria-hidden",
            "false"
        );

        this.visible = true;

        console.log(

            "[UNO TV CONTINUITY] Board displayed:",

            reason

        );

    }


    // ==================================================
    // HIDE PROGRAMMING BOARD
    // ==================================================

    hide() {

        if (!this.initialized || !this.visible) {

            return;

        }

        this.board.style.opacity = "0";

        this.board.style.visibility = "hidden";

        this.board.setAttribute(
            "aria-hidden",
            "true"
        );

        this.visible = false;

        this.currentReason = null;

        console.log(

            "[UNO TV CONTINUITY] Returning to programming."

        );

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
    // RELOAD BOARD
    // ==================================================

    reload() {

        this.initialize();

        const separator =
            this.boardUrl.includes("?") ? "&" : "?";

        this.board.src =

            this.boardUrl +

            separator +

            "t=" +

            Date.now();

        console.log(

            "[UNO TV CONTINUITY] Board reloaded."

        );

    }

}
