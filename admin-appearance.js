
(() => {
    "use strict";

    const $ = id => document.getElementById(id);

    let original = null;
    let draft = null;
    let logoData = null;
    let initialized = false;

    const DEFAULTS = {
        version: "3.0",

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


    // ==================================================
    // UTILITIES
    // ==================================================

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function merge(defaults, custom) {

        const result = clone(defaults);

        for (const [key, value] of Object.entries(custom || {})) {

            if (
                value &&
                typeof value === "object" &&
                !Array.isArray(value) &&
                result[key] &&
                typeof result[key] === "object"
            ) {

                result[key] = merge(result[key], value);

            } else {

                result[key] = value;

            }

        }

        return result;

    }

    function notify(message, type = "information") {

        const notice = document.createElement("div");

        notice.className = `notification ${type}`;

        notice.textContent = message;

        $("admin-notifications").appendChild(notice);

        setTimeout(() => notice.remove(), 5000);

    }

    function bounded(value, fallback, min, max) {

        const number = Number(value);

        return Number.isFinite(number)
            ? Math.min(max, Math.max(min, number))
            : fallback;

    }


    // ==================================================
    // CONTROL MAPPING
    // ==================================================

    const controls = {

        "appearance-station-name":
            ["branding", "stationName"],

        "appearance-logo-width":
            ["branding", "logo", "widthPercent"],

        "appearance-background":
            ["colors", "background"],

        "appearance-primary-text":
            ["colors", "primaryText"],

        "appearance-secondary-text":
            ["colors", "secondaryText"],

        "appearance-divider":
            ["colors", "divider"],

        "appearance-font":
            ["typography", "fontFamily"],

        "appearance-font-scale":
            ["typography", "fontScale"],

        "appearance-animation-enabled":
            ["animation", "enabled"],

        "appearance-hold":
            ["animation", "holdSeconds"],

        "appearance-scale-out":
            ["animation", "scaleOutSeconds"],

        "appearance-scale-in":
            ["animation", "scaleInSeconds"],

        "appearance-stagger":
            ["animation", "staggerSeconds"],

        "appearance-programs-per-page":
            ["layout", "upcomingProgramsPerPage"],

        "appearance-upcoming-hours":
            ["layout", "upcomingHours"],

        "appearance-show-header":
            ["layout", "showHeader"],

        "appearance-show-footer":
            ["layout", "showFooter"],

        "appearance-show-countdown":
            ["layout", "showCountdown"]

    };

    function getValue(object, path) {

        return path.reduce(
            (value, key) => value?.[key],
            object
        );

    }

    function setValue(object, path, value) {

        const target = path.slice(0, -1).reduce(
            (current, key) => current[key],
            object
        );

        target[path[path.length - 1]] = value;

    }


    // ==================================================
    // LOAD CURRENT APPEARANCE
    // ==================================================

    async function loadAppearance() {

        try {

            const response = await fetch(
                `appearance.json?t=${Date.now()}`,
                { cache: "no-store" }
            );

            if (!response.ok) {
                throw new Error("Appearance unavailable");
            }

            original = merge(
                DEFAULTS,
                await response.json()
            );

        } catch (error) {

            original = clone(DEFAULTS);

            notify(
                "Unable to load appearance. Using defaults.",
                "warning"
            );

        }

        draft = clone(original);

        populateControls();

        updatePreview();

    }


    // ==================================================
    // POPULATE CONTROLS
    // ==================================================

    function populateControls() {

        if (!draft) {
            return;
        }

        for (const [id, path] of Object.entries(controls)) {

            const control = $(id);

            if (!control) {
                continue;
            }

            const value = getValue(draft, path);

            if (control.type === "checkbox") {

                control.checked = Boolean(value);

            } else {

                control.value = value;

            }

        }

        updateControlLabels();

    }

    function updateControlLabels() {

        $("logo-width-value").textContent =
            `${draft.branding.logo.widthPercent}%`;

        $("font-scale-value").textContent =
            `${Math.round(
                draft.typography.fontScale * 100
            )}%`;

    }


    // ==================================================
    // HANDLE CONTROL CHANGES
    // ==================================================

    function handleControlChange(event) {

        if (!draft) {
            return;
        }

        const control = event.target;

        const path = controls[control.id];

        if (!path) {
            return;
        }

        let value;

        if (control.type === "checkbox") {

            value = control.checked;

        } else if (
            control.type === "number" ||
            control.type === "range"
        ) {

            if (control.value === "") {
                return;
            }

            value = bounded(
                control.value,
                getValue(draft, path),
                Number(control.min),
                Number(control.max)
            );

        } else {

            value = control.value;

        }

        setValue(draft, path, value);

        updateControlLabels();

        updatePreview();

    }


    // ==================================================
    // LIVE PREVIEW
    // ==================================================

    function updatePreview() {

        if (!draft) {
            return;
        }

        const frame = $("appearance-preview");

        if (!frame?.contentWindow) {
            return;
        }

        const preview = clone(draft);

        if (logoData) {

            preview.branding.logo.enabled = true;

            preview.branding.logo.path = logoData;

        }

        frame.contentWindow.postMessage(
            {
                type: "UNO_TV_APPEARANCE_PREVIEW",
                appearance: preview
            },
            window.location.origin
        );

    }


    // ==================================================
    // LOGO PREVIEW
    // ==================================================

    async function handleLogoUpload(event) {

        const file = event.target.files?.[0];

        if (!file) {
            return;
        }

        const allowedTypes = [
            "image/png",
            "image/jpeg",
            "image/webp"
        ];

        if (!allowedTypes.includes(file.type)) {

            notify(
                "Please select a PNG, JPEG or WebP image.",
                "warning"
            );

            event.target.value = "";

            return;

        }

        if (file.size > 2 * 1024 * 1024) {

            notify(
                "Please use a logo smaller than 2 MB.",
                "warning"
            );

            event.target.value = "";

            return;

        }

        const reader = new FileReader();

        reader.onload = () => {

            const image = new Image();

            image.onload = () => {

                logoData = reader.result;

                draft.branding.logo.enabled = true;

                updatePreview();

                notify(
                    "Logo loaded into the local preview.",
                    "success"
                );

            };

            image.onerror = () => {

                notify(
                    "The selected image could not be decoded.",
                    "error"
                );

            };

            image.src = reader.result;

        };

        reader.onerror = () => {

            notify("Unable to read logo file.", "error");

        };

        reader.readAsDataURL(file);

    }


    // ==================================================
    // RESTORE DEFAULTS
    // ==================================================

    function restoreDefaults() {

        if (!window.confirm(
            "Restore the default programming board appearance?"
        )) {
            return;
        }

        draft = clone(DEFAULTS);

        logoData = null;

        $("appearance-logo-file").value = "";

        populateControls();

        updatePreview();

        notify(
            "Default appearance restored in preview.",
            "success"
        );

    }


    // ==================================================
    // EXPORT LOCAL APPEARANCE DRAFT
    // ==================================================

    function exportAppearance() {

        if (!draft) {
            return;
        }

        const exported = clone(draft);

        if (logoData) {

            exported.branding.logo.path = logoData;

        }

        const blob = new Blob(
            [JSON.stringify(exported, null, 2)],
            { type: "application/json" }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;

        link.download = "appearance.json";

        document.body.appendChild(link);

        link.click();

        link.remove();

        setTimeout(
            () => URL.revokeObjectURL(url),
            1000
        );

        notify(
            "Appearance draft exported. Live channel unchanged.",
            "success"
        );

    }


    // ==================================================
    // INITIALIZE CUSTOMIZATION
    // ==================================================

    async function initializeAppearance() {

        if (initialized) {
            return;
        }

        initialized = true;

        await loadAppearance();

        for (const id of Object.keys(controls)) {

            const control = $(id);

            if (!control) {
                continue;
            }

            control.disabled = false;

            control.addEventListener(
                "input",
                handleControlChange
            );

        }

        $("appearance-logo-file").disabled = false;

        $("appearance-logo-file").accept =
            ".png,.jpg,.jpeg,.webp";

        $("appearance-logo-file").addEventListener(
            "change",
            handleLogoUpload
        );

        $("reset-appearance").disabled = false;

        $("reset-appearance").addEventListener(
            "click",
            restoreDefaults
        );

        $("appearance-preview").addEventListener(
            "load",
            updatePreview
        );

        $("save-appearance").disabled = false;

        $("save-appearance").textContent =
            "Export Appearance Draft";

        $("save-appearance").addEventListener(
            "click",
            exportAppearance
        );

        // Restore draft controls when returning
        // to the Customization page.

        document.querySelectorAll(
            '[data-page="appearance"]'
        ).forEach(button => {

            button.addEventListener("click", () => {

                populateControls();

                updatePreview();

            });

        });

        updatePreview();

        console.log(
            "[UNO TV ADMIN] Appearance customization initialized."
        );

    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            initializeAppearance
        );

    } else {

        initializeAppearance();

    }

})();
