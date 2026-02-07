/**
 * @name BetterCompleter
 * @version 1.0.1
 * @description Automatically completes quests for you
 * @author BelgianPistachio
 * @authorId 1428901480588640336
 * @invite tkMrxeRZwG
 * @website https://discord.gg/tkMrxeRZwG
 * @source https://example.com/BetterCompleter.plugin.js
 */

const config = {
    info: {
        name: 'BetterCompleter',
        authorId: "1428901480588640336",
        version: "1.0.1",
        description: "Automatically completes quests for you",
        // If you host updates, set github_raw; otherwise updater quietly skips.
        // github_raw: "https://raw.githubusercontent.com/your/repo/main/BetterCompleter.plugin.js",
        author: [
            {
                name: "@Better",
                discord: "https://discord.gg/tkMrxeRZwG",
                plugin_author: "BelgianPistachio"
            }
        ]
    },
    changelog: [
        {
            title: "Fixes",
            type: "fixed",
            items: [
                "Fixed syntax error in author block (missing comma).",
                "Aligned class name and module export.",
                "Guarded updater when github_raw is missing.",
                "Made Data keys consistent for version info.",
                "Added cleanup for all listeners."
            ]
        }
    ],
    settingsPanel: [
        {
            type: "switch",
            id: "enableNotify",
            name: "New Quest Notification",
            note: "Enable/Disable notification when a new quest is available.",
            value: true
        }
    ]
};

const { Webpack, UI, Logger, Data, Utils } = BdApi;

class BetterCompleter {
    constructor() {
        this._config = config;
        this._questsStore = Webpack?.Stores?.QuestStore;
        this._boundHandleQuestChange = this.handleQuestChange.bind(this);
        this._boundNewQuestHandler = this.handleNewQuest.bind(this);
        this._activeQuestId = null;
        this._activeQuestName = null;
        this.settings = null;

        try {
            // Load or initialize version info
            let currentVersionInfo = {};
            try {
                currentVersionInfo = Object.assign(
                    {},
                    { version: this._config.info.version, hasShownChangelog: false },
                    Data.load(this._config.info.name, "currentVersionInfo")
                );
            } catch {
                currentVersionInfo = { version: this._config.info.version, hasShownChangelog: false };
            }

            if (this._config.info.version !== currentVersionInfo.version) {
                currentVersionInfo.hasShownChangelog = false;
            }
            currentVersionInfo.version = this._config.info.version;
            Data.save(this._config.info.name, "currentVersionInfo", currentVersionInfo);

            // Only check for updates if github_raw is provided
            if (this._config.info.github_raw) {
                this.checkForUpdate().catch(err => Logger.error(this._config.info.name, err));
            }

            if (!currentVersionInfo.hasShownChangelog) {
                UI.showChangelogModal({
                    title: `${this._config.info.name} Changelog`,
                    subtitle: this._config.info.version,
                    changes: this._config.changelog
                });
                currentVersionInfo.hasShownChangelog = true;
                Data.save(this._config.info.name, "currentVersionInfo", currentVersionInfo);
            }
        }
        catch (err) {
            Logger.error(this._config.info.name, err);
        }
    }

    start() {
        this.settings = Data.load(this._config.info.name, "settings") || this._config.settingsPanel.reduce((acc, setting) => {
            acc[setting.id] = setting.value;
            return acc;
        }, {});

        try {
            if (this._questsStore?.addChangeListener) {
                this._questsStore.addChangeListener(this._boundHandleQuestChange);
                this._questsStore.addChangeListener(this._boundNewQuestHandler);
            } else {
                Logger.warn(this._config.info.name, "QuestStore not found; plugin may not function.");
            }

            const quest = this._firstEligibleEnrolledQuest();

            if (this._questsStore && quest) {
                this._activeQuestId = quest.config.application.id;
                this._activeQuestName = quest.config.application.name;
                this.runQuest(quest);
            }
        } catch (e) {
            Logger.error(this._config.info.name, "Error while starting BetterCompleter", e);
            UI.showToast("Error while starting BetterCompleter", { type: "error" });
        }
    }

    stop() {
        if (this._questsStore?.removeChangeListener) {
            this._questsStore.removeChangeListener(this._boundHandleQuestChange);
            this._questsStore.removeChangeListener(this._boundNewQuestHandler);
        }
        if (this._restoreRunningGameStore) {
            try { this._restoreRunningGameStore(); } catch {}
            this._restoreRunningGameStore = null;
        }
        if (this._restoreStreamingStore) {
            try { this._restoreStreamingStore(); } catch {}
            this._restoreStreamingStore = null;
        }
        if (this._unsubscribeFlux) {
            try { this._unsubscribeFlux(); } catch {}
            this._unsubscribeFlux = null;
        }
    }

    getSettingsPanel() {
        for (const settings of this._config.settingsPanel) {
            settings.value = this.settings[settings.id];
        }

        return UI.buildSettingsPanel({
            settings: this._config.settingsPanel,
            onChange: (_category, id, value) => {
                this.settings[id] = value;
                Data.save(this._config.info.name, "settings", this.settings);
            }
        });
    }

    _firstEligibleEnrolledQuest() {
        if (!this._questsStore?.quests) return null;
        return [...this._questsStore.quests.values()].find(x =>
            x.id !== "1248385850622869556" &&
            x.userStatus?.enrolledAt &&
            !x.userStatus?.completedAt &&
            new Date(x.config.expiresAt).getTime() > Date.now()
        );
    }

    _firstEligibleNewQuest() {
        if (!this._questsStore?.quests) return null;
        return [...this._questsStore.quests.values()].find(x =>
            x.id !== "1248385850622869556" &&
            !x.userStatus?.enrolledAt &&
            !x.userStatus?.completedAt &&
            new Date(x.config.expiresAt).getTime() > Date.now()
        );
    }

    handleNewQuest() {
        const quest = this._firstEligibleEnrolledQuest();
        const newQuest = this._firstEligibleNewQuest();

        if (newQuest && newQuest !== quest && this.settings.enableNotify) {
            this.showQuestNotification(newQuest);
        }
    }

    showQuestNotification(quest, reminder = false) {
        const title = reminder ? `Reminder: New Quest Available!` : `New Quest Available!`;
        UI.showNotification({
            title,
            content: `Accept the quest "${quest.config.application.name}" to start auto completing.`,
            type: "info",
            duration: 5 * 60 * 1000,
            actions: [
                {
                    label: "Go to Quests",
                    onClick: () => {
                        open(`/quests/${quest.id}`);
                    }
                },
                {
                    label: "Remind Me Later",
                    onClick: () => {
                        setTimeout(() => {
                            this.showQuestNotification(quest, true);
                        }, 60 * 60 * 1000);
                    }
                }
            ]
        });
    }

    handleQuestChange() {
        const quest = this._firstEligibleEnrolledQuest();

        if (quest && quest.config.application.id !== this._activeQuestId) {
            this._activeQuestId = quest.config.application.id;
            this._activeQuestName = quest.config.application.name;
            UI.showToast(`New quest found: ${this._activeQuestName}`, { type: "info" });
            this.runQuest(quest);
        }
    }

    runQuest(quest) {
        delete window.$;

        const ApplicationStreamingStore = Webpack?.Stores?.ApplicationStreamingStore;
        const FluxDispatcher = Webpack.getByKeys?.('dispatch', 'subscribe', 'register', { searchExports: true });
        const api = Webpack.getModule?.(m => m?.Bo?.get)?.Bo;
        const RunningGameStore = Webpack?.Stores?.RunningGameStore;

        if (!quest) {
            Logger.info(this._config.info.name, "No uncompleted quests found.");
            UI.showToast("No uncompleted quests found.", { type: "info" });
            return;
        }

        if (!api || !FluxDispatcher) {
            Logger.error(this._config.info.name, "Required modules not available.");
            UI.showToast("Required modules not available.", { type: "error" });
            return;
        }

        const pid = Math.floor(Math.random() * 30000) + 1000;
        const taskName = ["WATCH_VIDEO", "PLAY_ON_DESKTOP", "STREAM_ON_DESKTOP", "PLAY_ACTIVITY", "WATCH_VIDEO_ON_MOBILE"]
            .find(x => quest.config.taskConfigV2?.tasks?.[x] != null);

        if (!taskName) {
            Logger.info(this._config.info.name, "No supported task type found.");
            return;
        }

        const secondsNeeded = quest.config.taskConfigV2.tasks[taskName].target;
        let secondsDone = quest.userStatus?.progress?.[taskName]?.value ?? 0;

        if (taskName === "WATCH_VIDEO" || taskName === "WATCH_VIDEO_ON_MOBILE") {
            const maxPreview = 10, speed = 7, intervalTime = 1;
            const enrolledAt = new Date(quest.userStatus.enrolledAt).getTime();
            let isFinished = false;

            (async () => {
                while (true) {
                    const maxAllowedTime = Math.floor((Date.now() - enrolledAt) / 1000) + maxPreview;
                    const diff = maxAllowedTime - secondsDone;
                    const timestamp = secondsDone + speed;

                    if (diff >= speed) {
                        const response = await api.post({ url: `/quests/${quest.id}/video-progress`, body: { timestamp: Math.min(secondsNeeded, timestamp + Math.random()) } });
                        isFinished = response.body.completed_at != null;
                        secondsDone = Math.min(secondsNeeded, timestamp);
                    }

                    if (timestamp >= secondsNeeded) break;
                    await new Promise(resolve => setTimeout(resolve, intervalTime * 1000));
                }
                if (!isFinished) {
                    await api.post({ url: `/quests/${quest.id}/video-progress`, body: { timestamp: secondsNeeded } });
                }
                Logger.info(this._config.info.name, "Quest completed!");
                UI.showToast("Quest completed!", { type: "success" });
            })();

            Logger.info(this._config.info.name, `Spoofing video for ${this._activeQuestName}.`);
            UI.showToast(`Spoofing video for ${this._activeQuestName}. Wait ~${Math.ceil((secondsNeeded - secondsDone) / speed)} sec.`, { type: "info" });
        }
        else if (taskName === "PLAY_ON_DESKTOP") {
            if (!RunningGameStore) {
                UI.showToast("RunningGameStore unavailable.", { type: "error" });
                return;
            }
            api.get({ url: `/applications/public?application_ids=${this._activeQuestId}` }).then(res => {
                const appData = res.body[0];
                const exeName = appData.executables.find(x => x.os === "win32").name.replace(">", "");
                const fakeGame = {
                    cmdLine: `C:\\Program Files\\${appData.name}\\${exeName}`,
                    exeName,
                    exePath: `c:/program files/${appData.name.toLowerCase()}/${exeName}`,
                    hidden: false,
                    isLauncher: false,
                    id: this._activeQuestId,
                    name: appData.name,
                    pid,
                    pidPath: [pid],
                    processName: appData.name,
                    start: Date.now(),
                };

                const realGames = RunningGameStore.getRunningGames();
                const realGetRunningGames = RunningGameStore.getRunningGames;
                const realGetGameForPID = RunningGameStore.getGameForPID;

                const fakeGames = [fakeGame];
                RunningGameStore.getRunningGames = () => fakeGames;
                RunningGameStore.getGameForPID = (p) => fakeGames.find(x => x.pid === p);
                FluxDispatcher.dispatch({ type: "RUNNING_GAMES_CHANGE", removed: realGames, added: [fakeGame], games: fakeGames });

                const onHeartbeat = data => {
                    const progress = quest.config.configVersion === 1
                        ? data.userStatus.streamProgressSeconds
                        : Math.floor(data.userStatus.progress.PLAY_ON_DESKTOP.value);

                    Logger.info(this._config.info.name, `Quest progress: ${progress}/${secondsNeeded}`);
                    UI.showToast(`Quest progress: ${progress}/${secondsNeeded}`, { type: "info" });

                    if (progress >= secondsNeeded) {
                        Logger.info(this._config.info.name, "Quest completed!");
                        UI.showToast("Quest completed!", { type: "success" });

                        RunningGameStore.getRunningGames = realGetRunningGames;
                        RunningGameStore.getGameForPID = realGetGameForPID;
                        FluxDispatcher.dispatch({ type: "RUNNING_GAMES_CHANGE", removed: [fakeGame], added: [], games: [] });
                        FluxDispatcher.unsubscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
                        this._unsubscribeFlux = null;
                        if (this._restoreRunningGameStore) this._restoreRunningGameStore();
                    }
                };

                FluxDispatcher.subscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
                this._unsubscribeFlux = () => FluxDispatcher.unsubscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
                this._restoreRunningGameStore = () => {
                    RunningGameStore.getRunningGames = realGetRunningGames;
                    RunningGameStore.getGameForPID = realGetGameForPID;
                };

                Logger.info(this._config.info.name, `Spoofed game to ${this._activeQuestName}. Wait ~${Math.ceil((secondsNeeded - secondsDone) / 60)} min.`);
                UI.showToast(`Spoofed game to ${this._activeQuestName}. Wait ~${Math.ceil((secondsNeeded - secondsDone) / 60)} min.`, { type: "info" });
            });
        }
        else if (taskName === "STREAM_ON_DESKTOP") {
            if (!ApplicationStreamingStore) {
                UI.showToast("ApplicationStreamingStore unavailable.", { type: "error" });
                return;
            }
            const original = ApplicationStreamingStore.getStreamerActiveStreamMetadata;
            ApplicationStreamingStore.getStreamerActiveStreamMetadata = () => ({
                id: this._activeQuestId,
                pid,
                sourceName: null
            });
            this._restoreStreamingStore = () => {
                ApplicationStreamingStore.getStreamerActiveStreamMetadata = original;
            };

            const onHeartbeat = data => {
                const progress = quest.config.configVersion === 1
                    ? data.userStatus.streamProgressSeconds
                    : Math.floor(data.userStatus.progress.STREAM_ON_DESKTOP.value);

                Logger.info(this._config.info.name, `Quest progress: ${progress}/${secondsNeeded}`);
                UI.showToast(`Quest progress: ${progress}/${secondsNeeded}`, { type: "info" });

                if (progress >= secondsNeeded) {
                    Logger.info(this._config.info.name, "Quest completed!");
                    UI.showToast("Quest completed!", { type: "success" });
                    if (this._restoreStreamingStore) this._restoreStreamingStore();
                    FluxDispatcher.unsubscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
                    this._unsubscribeFlux = null;
                }
            };
            FluxDispatcher.subscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);
            this._unsubscribeFlux = () => FluxDispatcher.unsubscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHeartbeat);

            Logger.info(this._config.info.name, `Spoofed stream to ${this._activeQuestName}. Stream ~${Math.ceil((secondsNeeded - secondsDone) / 60)} min. (Need at least one VC peer)`);
            UI.showToast(`Spoofed stream to ${this._activeQuestName}. Stream ~${Math.ceil((secondsNeeded - secondsDone) / 60)} min. (Need at least one VC peer)`, { type: "info" });
        }
        else if (taskName === "PLAY_ACTIVITY") {
            const channelId =
                Webpack?.Stores?.ChannelStore?.getSortedPrivateChannels?.()[0]?.id ||
                Object.values(Webpack?.Stores?.GuildChannelStore?.getAllGuilds?.() || {}).find(x => x && x.VOCAL?.length > 0)?.VOCAL?.[0]?.channel?.id;

            if (!channelId) {
                UI.showToast("No suitable channel found for PLAY_ACTIVITY.", { type: "error" });
                return;
            }

            const streamKey = `call:${channelId}:1`;
            (async () => {
                Logger.info(this._config.info.name, "Completing quest", this._activeQuestName, "-", quest.config.messages.questName);
                UI.showToast(`Completing quest ${this._activeQuestName} - ${quest.config.messages.questName}`, { type: "info" });
                while (true) {
                    const res = await api.post({ url: `/quests/${quest.id}/heartbeat`, body: { stream_key: streamKey, terminal: false } });
                    const progress = res.body.progress.PLAY_ACTIVITY.value;
                    Logger.info(this._config.info.name, `Quest progress: ${progress}/${secondsNeeded}`);
                    UI.showToast(`Quest progress: ${progress}/${secondsNeeded}`, { type: "info" });
                    await new Promise(resolve => setTimeout(resolve, 20000));
                    if (progress >= secondsNeeded) {
                        await api.post({ url: `/quests/${quest.id}/heartbeat`, body: { stream_key: streamKey, terminal: true } });
                        break;
                    }
                }
                Logger.info(this._config.info.name, "Quest complete");
                UI.showToast("Quest complete, start next quest", { type: "success" });
            })();
        }
    }

    async checkForUpdate() {
        try {
            if (!this._config.info.github_raw) return;
            const res = await fetch(this._config.info.github_raw, { headers: { "User-Agent": "BetterDiscord" } });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const fileContent = await res.text();
            const remoteMeta = this.parseMeta(fileContent);

            if (Utils?.semverCompare && Utils.semverCompare(this._config.info.version, remoteMeta.version) > 0) {
                this.newUpdateNotify(remoteMeta, fileContent);
            }
        } catch (err) {
            Logger.error(this._config.info.name, err);
        }
    }

    newUpdateNotify(remoteMeta, remoteFile) {
        Logger.info(this._config.info.name, "A new update is available");

        UI.showNotification({
            title: `${this._config.info.name} Update Available!`,
            content: `Version ${remoteMeta.version} is now available!`,
            type: "info",
            duration: 1 / 0,
            actions: [
                {
                    label: "Update Now",
                    onClick: async () => {
                        if (remoteFile) {
                            const fs = require("fs");
                            const path = require("path");
                            await new Promise(r =>
                                fs.writeFile(path.join(BdApi.Plugins.folder, `${this._config.info.name}.plugin.js`), remoteFile, r)
                            );
                            try {
                                let currentVersionInfo = Data.load(this._config.info.name, "currentVersionInfo") || { version: remoteMeta.version, hasShownChangelog: false };
                                currentVersionInfo.hasShownChangelog = false;
                                currentVersionInfo.version = remoteMeta.version;
                                Data.save(this._config.info.name, "currentVersionInfo", currentVersionInfo);
                                UI.showToast("Updated. Please reload plugins.", { type: "success" });
                            } catch (err) {
                                UI.showToast("An error occurred when trying to finalize the update", { type: "error" });
                                Logger.error(this._config.info.name, "Finalize update error", err);
                            }
                        }
                    }
                },
                {
                    label: "Later",
                    onClick: () => {}
                }
            ]
        });
    }

    parseMeta(fileContent) {
        const meta = {};
        const regex = /@([a-zA-Z]+)\s+(.+)/g;
        let match;
        while ((match = regex.exec(fileContent)) !== null) {
            meta[match[1]] = match[2].trim();
        }
        return meta;
    }
}

module.exports = BetterCompleter;
