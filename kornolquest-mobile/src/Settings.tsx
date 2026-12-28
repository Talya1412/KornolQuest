/*
 * Questify, a Discord client mod plugin
 * Copyright (c) 2026 Etorix and contributors
 * Mobile port by Talya
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { React } from "@vendetta/metro/common";
import { useProxy } from "@vendetta/storage";
import { storage } from "@vendetta/plugin";
import { Forms } from "@vendetta/ui/components";
import { copyToClipboard, getLogBuffer, isClipboardAvailable, notify } from "./api";
import {
    getEngineSnapshot,
    listQuestsForDisplay,
    pauseEngine,
    runScanNow,
    startQuest,
} from "./engine";
import { getSettings, updateSettings } from "./settings";
import { checkForUpdates, PLUGIN_NAME, PLUGIN_VERSION } from "./updates";
import { QuestDisplayItem, QuestRunMode, SpeedMode } from "./types";

const { FormSection, FormRow, FormSwitchRow, FormText, FormDivider } = (Forms ?? {}) as any;

function Section({ title, children }: any) {
    if (FormSection) return <FormSection title={title}>{children}</FormSection>;
    return <>{children}</>;
}

function SwitchRow({ label, subLabel, settingKey }: any) {
    const settings = getSettings();
    const value = !!settings[settingKey as keyof typeof settings];
    if (FormSwitchRow) {
        return (
            <FormSwitchRow
                label={label}
                subLabel={subLabel}
                value={value}
                onValueChange={(next: boolean) => updateSettings({ [settingKey]: next })}
            />
        );
    }
    if (FormRow) {
        return (
            <FormRow
                label={label}
                subLabel={`${subLabel ?? ""} Currently ${value ? "on" : "off"}.`}
                onPress={() => updateSettings({ [settingKey]: !value })}
            />
        );
    }
    return null;
}

const SPEED_MODES: Array<{ mode: SpeedMode; label: string; subLabel: string }> = [
    { mode: "realtime", label: "Realtime", subLabel: "Small reports close to the real mobile player." },
    { mode: "balanced", label: "Balanced", subLabel: "Larger reports with fewer requests." },
    { mode: "fast", label: "Fast", subLabel: "Chunky reports with the same server elapsed-time cap." },
];

export default function SettingsPage() {
    useProxy(storage);
    const settings = getSettings();
    const [quests, setQuests] = React.useState<QuestDisplayItem[] | null>(null);
    const [updateStatus, setUpdateStatus] = React.useState<string | null>(null);
    const [checkingUpdate, setCheckingUpdate] = React.useState(false);
    const [consoleFilter, setConsoleFilter] = React.useState<"All" | "Progress" | "Errors">("All");
    const [, setRefreshTick] = React.useState(0);

    const loadQuests = () => {
        listQuestsForDisplay().then(setQuests).catch(() => setQuests([]));
        setRefreshTick(tick => tick + 1);
    };

    React.useEffect(() => {
        loadQuests();
        const timer = setInterval(loadQuests, 10_000);
        return () => clearInterval(timer);
    }, []);

    const runUpdateCheck = () => {
        if (checkingUpdate) return;
        setCheckingUpdate(true);
        setUpdateStatus("Checking for updates...");
        checkForUpdates()
            .then(result => setUpdateStatus(result.message))
            .catch(() => setUpdateStatus("Couldn't check for updates. Check your connection and try again."))
            .finally(() => setCheckingUpdate(false));
    };

    const snapshot = getEngineSnapshot();
    const claimable = (quests ?? []).filter(quest => quest.claimable);
    const eligible = (quests ?? []).filter(quest => quest.eligible);
    const selectedExists = !!settings.targetQuestId && eligible.some(quest => quest.id === settings.targetQuestId);
    const activeProgress = snapshot.activeTarget > 0
        ? `${Math.floor(snapshot.activeProgress)} / ${snapshot.activeTarget}`
        : "No active quest";
    const engineSummary = [
        `Engine: ${snapshot.state}`,
        `Active: ${snapshot.activeQuestName ?? "None"}`,
        `Progress: ${activeProgress}`,
        `Tracked: ${snapshot.trackedCount}`,
        `Claimable: ${snapshot.claimableCount}`,
    ].join("\n");

    const logLines = getLogBuffer();
    const filteredLogs = logLines.filter(line => {
        if (consoleFilter === "All") return true;
        if (consoleFilter === "Errors") return /\b(WARN|ERROR)\b/.test(line);
        return /\b(INFO|DEBUG)\b/.test(line);
    }).slice(-80);

    const setMode = (mode: QuestRunMode) => {
        updateSettings({ runMode: mode });
        setRefreshTick(tick => tick + 1);
    };

    const startSelectedOrQueue = () => {
        if (settings.runMode === "selected") {
            if (!settings.targetQuestId || !selectedExists) {
                notify("Choose an eligible quest first.");
                return;
            }
            startQuest(settings.targetQuestId, "selected");
            return;
        }
        startQuest(null, "auto");
    };

    return (
        <>
            <Section title="Status Summary">
                {FormText && <FormText>{`${PLUGIN_NAME} v${PLUGIN_VERSION}`}</FormText>}
                {FormText && <FormText>{engineSummary}</FormText>}
                {FormRow && (
                    <FormRow
                        label="Start Quest"
                        subLabel={settings.runMode === "selected" ? "Start the selected quest and enable auto complete." : "Start the soonest-expiring eligible quest and chain until done."}
                        onPress={startSelectedOrQueue}
                    />
                )}
                {FormRow && (
                    <FormRow
                        label="Stop / Pause"
                        subLabel="Pause automation and send a terminal heartbeat if one is active."
                        onPress={() => pauseEngine()}
                    />
                )}
            </Section>

            <Section title="Quest Target">
                {FormRow && (
                    <FormRow
                        label="Specific Quest"
                        subLabel="Run only the quest selected below."
                        trailing={settings.runMode === "selected" ? "Selected" : undefined}
                        onPress={() => setMode("selected")}
                    />
                )}
                {FormRow && (
                    <FormRow
                        label="Auto Until Done"
                        subLabel="Chain eligible quests, soonest expiring first."
                        trailing={settings.runMode === "auto" ? "Selected" : undefined}
                        onPress={() => setMode("auto")}
                    />
                )}
                {settings.runMode === "selected" && (
                    <>
                        {eligible.length === 0 && FormText && <FormText>No eligible quests loaded. Refresh the quest list.</FormText>}
                        {eligible.map(quest => (
                            FormRow
                                ? <FormRow
                                    key={quest.id}
                                    label={quest.name}
                                    subLabel={quest.detail}
                                    trailing={settings.targetQuestId === quest.id ? "Selected" : undefined}
                                    onPress={() => updateSettings({ targetQuestId: quest.id })}
                                />
                                : FormText ? <FormText key={quest.id}>{quest.name}: {quest.detail}</FormText> : null
                        ))}
                    </>
                )}
            </Section>

            <Section title="Claimable Links">
                {FormRow && (
                    <FormRow
                        label="Copy claimable links"
                        subLabel={claimable.length ? `${claimable.length} completed quest(s) ready to claim.` : "No completed-unclaimed quests found."}
                        onPress={() => {
                            if (!claimable.length) {
                                notify("No claimable quests found.");
                                return;
                            }
                            const links = claimable.map(quest => `https://discord.com/quests/${quest.id}`).join("\n");
                            notify(copyToClipboard(links) ? "Claimable links copied." : "Copying to the clipboard failed.");
                        }}
                    />
                )}
                {claimable.map(quest => (
                    FormRow
                        ? <FormRow
                            key={quest.id}
                            label={quest.name}
                            subLabel={`https://discord.com/quests/${quest.id}`}
                            onPress={() => notify(copyToClipboard(`https://discord.com/quests/${quest.id}`) ? "Quest link copied." : "Copying to the clipboard failed.")}
                        />
                        : FormText ? <FormText key={quest.id}>{quest.name}: https://discord.com/quests/{quest.id}</FormText> : null
                ))}
            </Section>

            <Section title="Live Console">
                {(["All", "Progress", "Errors"] as const).map(filter => (
                    FormRow
                        ? <FormRow
                            key={filter}
                            label={filter}
                            subLabel={consoleFilter === filter ? "Selected" : `Show ${filter.toLowerCase()} log lines.`}
                            trailing={consoleFilter === filter ? "Selected" : undefined}
                            onPress={() => setConsoleFilter(filter)}
                        />
                        : null
                ))}
                {FormRow && (
                    <FormRow
                        label="Refresh console"
                        subLabel="Refresh quest state and re-read the bounded log buffer."
                        onPress={loadQuests}
                    />
                )}
                {isClipboardAvailable() && FormRow && (
                    <FormRow
                        label="Copy logs"
                        subLabel={`Copy ${filteredLogs.length} visible log line(s).`}
                        onPress={() => notify(copyToClipboard(filteredLogs.join("\n")) ? "Logs copied." : "Copying to the clipboard failed.")}
                    />
                )}
                {FormText && <FormText>{filteredLogs.length ? filteredLogs.join("\n") : "No log lines match this filter."}</FormText>}
            </Section>

            <Section title="Automation">
                <SwitchRow label="Auto enroll" subLabel="Accept eligible quests, one at a time, soonest expiring first." settingKey="autoEnroll" />
                {FormDivider && <FormDivider />}
                <SwitchRow label="Auto complete" subLabel="Complete enrolled quests in the background." settingKey="autoComplete" />
                {FormDivider && <FormDivider />}
                <SwitchRow label="Auto claim rewards" subLabel="Opt-in only. Rewards are claimed by the plugin." settingKey="autoClaim" />
            </Section>

            <Section title="Video Speed">
                {SPEED_MODES.map(({ mode, label, subLabel }) => (
                    FormRow ? (
                        <FormRow
                            key={mode}
                            label={label}
                            subLabel={subLabel}
                            trailing={settings.speedMode === mode ? "Selected" : undefined}
                            onPress={() => updateSettings({ speedMode: mode })}
                        />
                    ) : null
                ))}
            </Section>

            <Section title="Experimental">
                <SwitchRow
                    label="Play and Activity heartbeats"
                    subLabel="Experimental and opt-in. Discord usually refuses phone-identity heartbeats."
                    settingKey="experimentalHeartbeats"
                />
            </Section>

            <Section title="Developer">
                <SwitchRow
                    label="Debug mode"
                    subLabel="Enable verbose engine, quest protocol and update logs."
                    settingKey="debugMode"
                />
            </Section>

            <Section title="Quests">
                {FormRow && (
                    <FormRow label="Run a scan now" subLabel="Fetch quests and continue automation immediately." onPress={() => runScanNow()} />
                )}
                {FormRow && (
                    <FormRow label="Refresh quest list" subLabel="Load current quests and progress." onPress={loadQuests} />
                )}
                {quests === null && FormText && <FormText>Tap "Refresh quest list" to see your quests.</FormText>}
                {Array.isArray(quests) && quests.length === 0 && FormText && <FormText>No quests found.</FormText>}
                {Array.isArray(quests) && quests.map(quest => (
                    FormRow
                        ? <FormRow key={quest.id} label={quest.name} subLabel={quest.detail} />
                        : FormText ? <FormText key={quest.id}>{quest.name}: {quest.detail}</FormText> : null
                ))}
            </Section>

            <Section title="Updates">
                {FormRow && (
                    <FormRow
                        label="Check for updates"
                        subLabel={updateStatus ?? `You have v${PLUGIN_VERSION}. Tap to check the remote manifest.`}
                        onPress={runUpdateCheck}
                    />
                )}
                {FormText && (
                    <FormText>
                        The client plugin manager applies updates. Refresh or re-add the plugin after a newer release is available.
                    </FormText>
                )}
            </Section>

            <Section title="About">
                {FormText && (
                    <FormText>
                        {PLUGIN_NAME} v{PLUGIN_VERSION}, GPL-3.0-or-later.
                        Stream quests are never automated. Mobile heartbeat completion is experimental and usually refused.
                        Automating quests can violate Discord's Terms of Service. Use at your own risk.
                    </FormText>
                )}
            </Section>
        </>
    );
}
