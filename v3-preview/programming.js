// ======================================================
// UNO TV V2 — LINEAR TELEVISION PROGRAMMING ENGINE
// ======================================================

class ProgrammingEngine {

    constructor(config, schedule) {

        this.config = config;
        this.programs = [];

        this.updateSchedule(schedule);
    }


    // ==================================================
    // LOAD OR UPDATE PROGRAMMING SCHEDULE
    // ==================================================

    updateSchedule(schedule) {

        if (
            !schedule ||
            !Array.isArray(schedule.programs) ||
            !schedule.programs.length
        ) {
            throw new Error(
                "Invalid or empty programming schedule."
            );
        }

        const programs = schedule.programs.map(program => ({

            ...program,

            startTimestamp: Date.parse(
                program.startTime
            ),

            endTimestamp: Date.parse(
                program.endTime
            )

        })).sort(
            (a, b) => a.startTimestamp - b.startTimestamp
        );

        for (let i = 0; i < programs.length; i++) {

            const program = programs[i];

            if (
                !Number.isFinite(program.startTimestamp) ||
                !Number.isFinite(program.endTimestamp) ||
                program.endTimestamp <= program.startTimestamp
            ) {
                throw new Error(
                    "Invalid scheduled program."
                );
            }

            if (
                i > 0 &&
                program.startTimestamp !==
                programs[i - 1].endTimestamp
            ) {
                throw new Error(
                    "Schedule contains a gap or overlap."
                );
            }
        }

        this.schedule = schedule;
        this.programs = programs;

        console.log(
            `[UNO TV] Loaded ${this.programs.length} scheduled programs.`
        );
    }


    // ==================================================
    // IDENTIFY CURRENTLY SCHEDULED PROGRAM
    // ==================================================

    getCurrentProgram(timestamp = Date.now()) {

        return this.programs.find(program =>

            timestamp >= program.startTimestamp &&

            timestamp < program.endTimestamp

        ) || null;
    }


    // ==================================================
    // IDENTIFY NEXT SCHEDULED PROGRAM
    // ==================================================

    getNextProgram(timestamp = Date.now()) {

        return this.programs.find(program =>

            program.startTimestamp > timestamp

        ) || null;
    }


    // ==================================================
    // CALCULATE CURRENT PLAYBACK POSITION
    // ==================================================

    getPlaybackPosition(
        program,
        timestamp = Date.now()
    ) {

        if (!program) {
            return 0;
        }

        const elapsed = (
            timestamp - program.startTimestamp
        ) / 1000;

        return Math.max(
            0,
            Math.min(
                elapsed,
                program.duration - 1
            )
        );
    }


    // ==================================================
    // IDENTIFY PROGRAMMING PROGRESS
    // ==================================================

    getProgramProgress(
        program,
        timestamp = Date.now()
    ) {

        if (!program) {
            return 0;
        }

        const duration = (
            program.endTimestamp -
            program.startTimestamp
        );

        const elapsed = (
            timestamp -
            program.startTimestamp
        );

        return Math.max(
            0,
            Math.min(100, elapsed / duration * 100)
        );
    }


    // ==================================================
    // RETRIEVE UPCOMING PROGRAMMING
    // ==================================================

    getUpcomingPrograms(
        hours = 24,
        timestamp = Date.now()
    ) {

        const horizon = timestamp +
            hours * 60 * 60 * 1000;

        return this.programs.filter(program =>

            program.endTimestamp > timestamp &&

            program.startTimestamp < horizon

        );
    }


    // ==================================================
    // CHECK SCHEDULE COVERAGE
    // ==================================================

    hasScheduleCoverage(timestamp = Date.now()) {

        return this.getCurrentProgram(timestamp) !== null;
    }


    // ==================================================
    // GET SCHEDULE EXPIRATION
    // ==================================================

    getScheduleExpiration() {

        if (!this.programs.length) {
            return null;
        }

        return this.programs[
            this.programs.length - 1
        ].endTimestamp;
    }


    // ==================================================
    // REMAINING SCHEDULE COVERAGE
    // ==================================================

    getRemainingScheduleHours() {

        const expiration = this.getScheduleExpiration();

        if (!expiration) {
            return 0;
        }

        return Math.max(
            0,
            (expiration - Date.now()) / 3600000
        );
    }


    // ==================================================
    // FORMAT CENTRAL TIME
    // ==================================================

    formatTime(timestamp) {

        return new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: this.config.timezone,
                hour: "numeric",
                minute: "2-digit",
                hour12: true
            }
        ).format(new Date(timestamp));
    }


    // ==================================================
    // FORMAT CENTRAL DATE
    // ==================================================

    formatDate(timestamp) {

        return new Intl.DateTimeFormat(
            "en-US",
            {
                timeZone: this.config.timezone,
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric"
            }
        ).format(new Date(timestamp));
    }

}
