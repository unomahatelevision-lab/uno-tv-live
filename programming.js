class ProgrammingEngine {
    constructor(config, videos) {
        this.config = config.programming;
        this.historyKey = "uno-tv-playback-history";
        this.history = this.loadHistory();

        this.updateCatalog(videos);
    }

    updateCatalog(videos) {
        this.videos = [...videos].sort(
            (a, b) => b.views - a.views
        );
    }

    loadHistory() {
        try {
            const history = JSON.parse(
                localStorage.getItem(this.historyKey) || "[]"
            );

            return Array.isArray(history) ? history : [];
        } catch {
            return [];
        }
    }

    saveHistory() {
        try {
            localStorage.setItem(
                this.historyKey,
                JSON.stringify(this.history)
            );
        } catch {
            console.warn("Unable to save playback history.");
        }
    }

    getTiers() {
        const total = this.videos.length;

        const tiers = this.config.tiers.map(tier => ({
            name: tier.name,
            weight: tier.weight,
            videos: this.videos.slice(
                Math.floor(total * tier.percentileStart / 100),
                Math.floor(total * tier.percentileEnd / 100)
            )
        }));

        if (this.config.newReleases.enabled) {
            const cutoff = Date.now() -
                this.config.newReleases.days *
                24 * 60 * 60 * 1000;

            tiers.push({
                name: "New Releases",
                weight: this.config.newReleases.weight,
                videos: this.videos.filter(video =>
                    new Date(video.publishedAt).getTime() >= cutoff
                )
            });
        }

        return tiers;
    }

    weightedChoice(items) {
        const totalWeight = items.reduce(
            (sum, item) => sum + item.weight,
            0
        );

        let random = Math.random() * totalWeight;

        for (const item of items) {
            random -= item.weight;

            if (random < 0) {
                return item;
            }
        }

        return items[items.length - 1];
    }

    selectNext(excludedIds = []) {
        const blocked = new Set(excludedIds);

        const recent = new Set(
            this.history.slice(
                -this.config.repeatHistory
            )
        );

        let tiers = this.getTiers().map(tier => ({
            ...tier,
            videos: tier.videos.filter(video =>
                !recent.has(video.id) &&
                !blocked.has(video.id)
            )
        })).filter(tier =>
            tier.videos.length > 0 &&
            tier.weight > 0
        );

        if (!tiers.length) {
            tiers = this.getTiers().map(tier => ({
                ...tier,
                videos: tier.videos.filter(video =>
                    !blocked.has(video.id)
                )
            })).filter(tier =>
                tier.videos.length > 0 &&
                tier.weight > 0
            );
        }

        if (!tiers.length) {
            return null;
        }

        const tier = this.weightedChoice(tiers);

        const video = tier.videos[
            Math.floor(Math.random() * tier.videos.length)
        ];

        console.log(
            `[UNO TV] Selected: ${video.title}`,
            {
                tier: tier.name,
                views: video.views,
                duration: video.duration
            }
        );

        return {
            ...video,
            programmingTier: tier.name
        };
    }

    markPlayed(videoId) {
        this.history = this.history.filter(
            id => id !== videoId
        );

        this.history.push(videoId);

        this.history = this.history.slice(
            -this.config.repeatHistory
        );

        this.saveHistory();
    }
}
