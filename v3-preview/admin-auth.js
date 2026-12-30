
// ======================================================
// UNO TELEVISION
// VERSION 3.1.4 — ADMINISTRATOR CONNECTION INTERFACE
// ======================================================

(() => {

    "use strict";

    const $ = id => document.getElementById(id);

    let initialized = false;
    let connecting = false;

    let dialog;
    let tokenInput;
    let connectButton;
    let disconnectButton;
    let statusIndicator;
    let message;
    let submitButton;
    let cancelButton;


    // ==================================================
    // ELEMENT UTILITIES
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


    function notify(text, type = "information") {

        const container = $("admin-notifications");

        if (!container) {
            return;
        }

        const notice = element(
            "div",
            `notification ${type}`,
            text
        );

        container.appendChild(notice);

        setTimeout(() => notice.remove(), 5000);

    }


    // ==================================================
    // CONNECTION MESSAGE
    // ==================================================

    function setMessage(text, type = "") {

        message.textContent = text;

        message.className = `notice ${type}`;

        message.hidden = !text;

    }


    // ==================================================
    // CONNECTION STATUS
    // ==================================================

    function renderStatus(status) {

        if (!statusIndicator || !status) {
            return;
        }

        statusIndicator.className = "";

        if (status.connecting) {

            statusIndicator.textContent =
                "API connecting...";

            statusIndicator.className =
                "status-warning";

        } else if (
            status.connected &&
            status.online === false
        ) {

            statusIndicator.textContent =
                "API connection interrupted";

            statusIndicator.className =
                "status-warning";

        } else if (status.connected) {

            statusIndicator.textContent =
                "API connected";

            statusIndicator.className =
                "status-success";

        } else if (status.online === false) {

            statusIndicator.textContent =
                "API unavailable";

            statusIndicator.className =
                "status-error";

        } else {

            statusIndicator.textContent =
                "API disconnected";

            statusIndicator.className =
                "status-muted";

        }

        connectButton.hidden = status.connected;

        connectButton.disabled = status.connecting;

        disconnectButton.hidden = !status.connected;

    }


    // ==================================================
    // OPEN CONNECTION WINDOW
    // ==================================================

    function openDialog() {

        if (!window.UNOTVApi) {

            notify(
                "The administrative API module is unavailable.",
                "error"
            );

            return;

        }

        tokenInput.value = "";

        setMessage("");

        if (!dialog.open) {
            dialog.showModal();
        }

        tokenInput.focus();

    }


    // ==================================================
    // CLOSE CONNECTION WINDOW
    // ==================================================

    function closeDialog() {

        tokenInput.value = "";

        setMessage("");

        if (dialog.open) {
            dialog.close();
        }

    }


    // ==================================================
    // AUTHENTICATE ADMINISTRATOR
    // ==================================================

    async function authenticate(event) {

        event.preventDefault();

        if (connecting) {
            return;
        }

        const token = tokenInput.value.trim();

        if (!/^[a-f0-9]{64}$/i.test(token)) {

            setMessage(
                "Enter your 64-character administrator token.",
                "error"
            );

            return;

        }

        connecting = true;

        tokenInput.value = "";
        tokenInput.disabled = true;
        submitButton.disabled = true;
        cancelButton.disabled = true;

        submitButton.textContent = "Connecting...";

        setMessage(
            "Verifying administrator credentials..."
        );

        try {

            const status =
                await window.UNOTVApi.connect(token);

            renderStatus(status);

            closeDialog();

            if (status.youtubeConfigured) {

                notify(
                    "Administrator connected. YouTube API available.",
                    "success"
                );

            } else {

                notify(
                    "Connected, but YouTube credentials are unavailable.",
                    "warning"
                );

            }

        } catch (error) {

            setMessage(
                error.message ||
                "Administrator authentication failed.",
                "error"
            );

        } finally {

            connecting = false;

            tokenInput.disabled = false;
            submitButton.disabled = false;
            cancelButton.disabled = false;

            submitButton.textContent =
                "Connect to API";

            if (dialog.open) {
                tokenInput.focus();
            }

        }

    }


    // ==================================================
    // DISCONNECT ADMINISTRATOR
    // ==================================================

    function disconnect() {

        window.UNOTVApi.disconnect();

        tokenInput.value = "";

        renderStatus(
            window.UNOTVApi.getStatus()
        );

        notify(
            "Administrator disconnected.",
            "information"
        );

    }


    // ==================================================
    // CREATE HEADER CONTROLS
    // ==================================================

    function createHeaderControls() {

        const container = $("header-actions");

        if (!container) {

            throw new Error(
                "Dashboard header could not be located."
            );

        }

        const group = element("div");

        group.id = "api-connection-controls";

        group.style.display = "flex";
        group.style.alignItems = "center";
        group.style.flexWrap = "wrap";
        group.style.gap = "10px";

        statusIndicator = element(
            "span",
            "status-muted",
            "API disconnected"
        );

        statusIndicator.id =
            "api-connection-status";

        statusIndicator.style.fontSize = "12px";

        statusIndicator.setAttribute(
            "aria-live",
            "polite"
        );

        connectButton = element(
            "button",
            "button-secondary",
            "Connect API"
        );

        connectButton.id = "connect-api";

        connectButton.type = "button";

        connectButton.addEventListener(
            "click",
            openDialog
        );

        disconnectButton = element(
            "button",
            "button-secondary",
            "Disconnect"
        );

        disconnectButton.id = "disconnect-api";

        disconnectButton.type = "button";

        disconnectButton.hidden = true;

        disconnectButton.addEventListener(
            "click",
            disconnect
        );

        group.append(
            statusIndicator,
            connectButton,
            disconnectButton
        );

        container.insertBefore(
            group,
            $("publish-changes") || null
        );

    }


    // ==================================================
    // CREATE AUTHENTICATION WINDOW
    // ==================================================

    function createDialog() {

        dialog = element("dialog");

        dialog.id = "api-auth-dialog";

        dialog.setAttribute(
            "aria-labelledby",
            "api-auth-title"
        );

        Object.assign(dialog.style, {

            width: "min(460px, calc(100vw - 32px))",

            maxWidth: "460px",

            padding: "28px",

            background: "#1b1b1b",

            color: "#ffffff",

            border: "1px solid #494949",

            borderRadius: "8px",

            boxShadow: "0 16px 60px rgba(0,0,0,.5)"

        });

        const title = element(
            "h2",
            "",
            "Administrator Connection"
        );

        title.id = "api-auth-title";

        const description = element(
            "p",
            "",
            "Connect to the secure UNO Television backend " +
            "to retrieve external YouTube programming."
        );

        const endpoint = element(
            "div",
            "notice",
            window.UNOTVApi.endpoint
        );

        endpoint.style.fontSize = "12px";

        endpoint.style.overflowWrap = "anywhere";

        const form = element("form");

        form.id = "api-auth-form";

        const field = element(
            "div",
            "form-field"
        );

        const label = element(
            "label",
            "",
            "Administrator Token"
        );

        label.htmlFor = "api-admin-token";

        tokenInput = element("input");

        tokenInput.id = "api-admin-token";

        tokenInput.type = "password";

        tokenInput.placeholder =
            "Enter your administrator token";

        tokenInput.autocomplete = "off";

        tokenInput.spellcheck = false;

        tokenInput.required = true;

        tokenInput.maxLength = 64;

        const help = element(
            "small",
            "",
            "Your token is retained in memory only. " +
            "Refreshing or closing the dashboard " +
            "will end the local connection."
        );

        field.append(
            label,
            tokenInput,
            help
        );

        message = element("div", "notice");

        message.hidden = true;

        message.setAttribute("role", "status");

        message.setAttribute("aria-live", "polite");

        const actions = element(
            "div",
            "form-actions"
        );

        cancelButton = element(
            "button",
            "button-secondary",
            "Cancel"
        );

        cancelButton.type = "button";

        cancelButton.addEventListener(
            "click",
            closeDialog
        );

        submitButton = element(
            "button",
            "button-primary",
            "Connect to API"
        );

        submitButton.type = "submit";

        actions.append(
            cancelButton,
            submitButton
        );

        form.append(
            field,
            message,
            actions
        );

        form.addEventListener(
            "submit",
            authenticate
        );

        dialog.append(
            title,
            description,
            endpoint,
            form
        );

        dialog.addEventListener(
            "cancel",
            event => {

                event.preventDefault();

                if (!connecting) {
                    closeDialog();
                }

            }
        );

        dialog.addEventListener(
            "close",
            () => {

                tokenInput.value = "";

            }
        );

        document.body.appendChild(dialog);

        const style = element("style");

        style.textContent = `
            #api-auth-dialog::backdrop {
                background: rgba(0, 0, 0, 0.75);
                backdrop-filter: blur(3px);
            }

            #api-auth-dialog h2 {
                margin-bottom: 12px;
            }

            #api-auth-dialog .notice {
                overflow-wrap: anywhere;
            }

            #api-connection-status {
                white-space: nowrap;
            }
        `;

        document.head.appendChild(style);

    }


    // ==================================================
    // INITIALIZATION
    // ==================================================

    function initialize() {

        if (initialized) {
            return;
        }

        if (!window.UNOTVApi) {

            console.error(
                "[UNO TV AUTH] admin-api.js must load first."
            );

            notify(
                "Administrative API module failed to load.",
                "error"
            );

            return;

        }

        initialized = true;

        try {

            createHeaderControls();

            createDialog();

            window.addEventListener(
                "uno-tv-api-status",
                event => {

                    renderStatus(event.detail);

                }
            );

            renderStatus(
                window.UNOTVApi.getStatus()
            );

            console.log(
                "[UNO TV AUTH] Connection interface initialized."
            );

        } catch (error) {

            console.error(
                "[UNO TV AUTH]",
                error
            );

            notify(
                "Administrator connection interface failed to initialize.",
                "error"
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
// END OF ADMINISTRATOR CONNECTION INTERFACE
// ======================================================
