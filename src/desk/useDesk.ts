import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { advanceStage, applyCsvLeads, type IdFactory } from "../domain/actions.ts";
import type { ActionResult } from "../domain/actions.ts";
import { failureCopy } from "../domain/copy.ts";
import { exportOutreachCsv, importOutreachCsv } from "../domain/csv.ts";
import type { CsvIssue } from "../domain/csv.ts";
import { monthKey, todayInDesk } from "../domain/dates.ts";
import { movePipeline } from "../domain/pipeline.ts";
import type { DeskSnapshot, Lead, PipelineStage, Stage } from "../domain/types.ts";
import { createBridgeProviders, createDemoProviders } from "../adapters/index.ts";
import { createDemoSnapshot } from "../data/seed.ts";
import { loadSnapshot, saveSnapshot } from "../data/storage.ts";
import { pullBridge, pushBridge } from "./bridgeClient.ts";

export type DeskView = "today" | "fleet" | "pipeline";

const VIEWS: readonly DeskView[] = ["today", "fleet", "pipeline"];

function viewFromHash(hash: string): DeskView {
  const name = hash.replace("#", "");
  return VIEWS.find((view) => view === name) ?? "today";
}

function newId(): string {
  return crypto.randomUUID();
}

export function useDesk() {
  const [snapshot, setSnapshot] = useState<DeskSnapshot>(() => loadSnapshot() ?? createDemoSnapshot(new Date()));
  const [view, setViewState] = useState<DeskView>(() => viewFromHash(window.location.hash));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [importIssues, setImportIssues] = useState<CsvIssue[]>([]);
  const [dataOpen, setDataOpen] = useState(false);
  const snapshotRef = useRef(snapshot);

  useEffect(() => {
    snapshotRef.current = snapshot;
    saveSnapshot(snapshot);
  }, [snapshot]);

  useEffect(() => {
    const titles: Record<DeskView, string> = {
      today: "Today",
      fleet: "Bot fleet",
      pipeline: "Pipeline",
    };
    document.title = `${titles[view]} | Dispatch Desk`;
  }, [view]);

  useEffect(() => {
    const onHash = () => setViewState(viewFromHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const setView = useCallback((next: DeskView) => {
    setViewState(next);
    const hash = `#${next}`;
    if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
  }, []);

  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setClock(new Date());
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const today = todayInDesk(clock);
  const month = monthKey(today);

  const commit = useCallback(async (next: DeskSnapshot, success: string) => {
    const previous = snapshotRef.current;
    snapshotRef.current = next;
    setSnapshot(next);
    setToast(success);
    if (next.mode !== "bridge" || !next.bridgeUrl) return;
    const result = await pushBridge(next.bridgeUrl, next);
    if (!result.ok) {
      snapshotRef.current = previous;
      setSnapshot(previous);
      setToast(result.message);
      return;
    }
    const warning = result.warnings[0];
    if (warning) setToast(warning);
  }, []);

  const runLead = useCallback(
    (leadId: string, mutate: (lead: Lead, ids: IdFactory) => ActionResult<Lead>, success: string) => {
      const current = snapshotRef.current;
      const found = current.leads.find((item) => item.id === leadId);
      if (!found) {
        setToast(failureCopy("missing_lead"));
        return;
      }
      const result = mutate(found, newId);
      if (!result.ok) {
        setToast(failureCopy(result.reason));
        return;
      }
      void commit(
        { ...current, leads: current.leads.map((item) => (item.id === leadId ? result.value : item)) },
        success,
      );
    },
    [commit],
  );

  const importText = useCallback(
    (text: string) => {
      const parsed = importOutreachCsv(text);
      setImportIssues(parsed.issues);
      if (parsed.leads.length === 0) {
        setToast(parsed.issues[0]?.message ?? "Nothing in that CSV could be read.");
        return;
      }
      const current = snapshotRef.current;
      const prior = current.mode === "demo" ? [] : current.leads;
      const next: DeskSnapshot = {
        ...current,
        mode: "csv",
        leads: applyCsvLeads(prior, parsed.leads),
        bots: current.mode === "demo" ? [] : current.bots,
        appointments: current.mode === "demo" ? [] : current.appointments,
      };
      const skipped = parsed.issues.length;
      const summary =
        skipped === 0
          ? `Imported ${parsed.leads.length} shops from CSV.`
          : `Imported ${parsed.leads.length} shops. ${skipped} ${skipped === 1 ? "row needs" : "rows need"} a look.`;
      void commit(next, summary);
      setDataOpen(true);
    },
    [commit],
  );

  const exportCsv = useCallback(() => {
    const csv = exportOutreachCsv(snapshotRef.current.leads);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "outreach.csv";
    link.click();
    URL.revokeObjectURL(url);
    setToast("Exported outreach.csv. Keep that file on this machine.");
  }, []);

  const resetDemo = useCallback(() => {
    const next = createDemoSnapshot(new Date());
    next.bridgeUrl = snapshotRef.current.bridgeUrl;
    setImportIssues([]);
    setSelectedId(null);
    void commit(next, "Demo data reset. These shops are fictional.");
  }, [commit]);

  const loadBridge = useCallback(async (url: string) => {
    const result = await pullBridge(url);
    if (!result.ok) {
      setToast(result.message);
      return;
    }
    const appointments = await createBridgeProviders(url).calendar.listToday("", new Date());
    setImportIssues([]);
    setSelectedId(null);
    setSnapshot({
      version: 1,
      mode: "bridge",
      bridgeUrl: url.trim(),
      leads: result.leads,
      bots: result.bots,
      appointments: [...appointments],
    });
    setToast(result.warnings[0] ?? `Loaded ${result.leads.length} shops from the local bridge.`);
  }, []);

  const setBridgeUrl = useCallback((bridgeUrl: string) => {
    setSnapshot((current) => ({ ...current, bridgeUrl }));
  }, []);

  const setWebhook = useCallback((botId: string, webhookUrl: string) => {
    const next: DeskSnapshot = {
      ...snapshotRef.current,
      bots: snapshotRef.current.bots.map((bot) => (bot.id === botId ? { ...bot, webhookUrl } : bot)),
    };
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  const flushBridge = useCallback(async () => {
    const current = snapshotRef.current;
    if (current.mode !== "bridge" || !current.bridgeUrl) return;
    const result = await pushBridge(current.bridgeUrl, current);
    if (!result.ok) setToast(result.message);
  }, []);

  const assignAppointment = useCallback((appointmentId: string, botId: string | null) => {
    const current = snapshotRef.current;
    void (async () => {
      if (current.mode === "bridge" && current.bridgeUrl) {
        try {
          await createBridgeProviders(current.bridgeUrl).calendar.assignBot(appointmentId, botId);
        } catch (error) {
          setToast(error instanceof Error ? error.message : "The bridge did not save the bot assignment.");
          return;
        }
      }
      const appointments = await createDemoProviders(current).calendar.assignBot(appointmentId, botId);
      if (appointments === current.appointments) return;
      void commit({ ...current, appointments: [...appointments] }, botId ? "Bot assigned." : "Bot unassigned.");
    })();
  }, [commit]);

  const closeShop = useCallback(() => setSelectedId(null), []);

  const selected = useMemo(
    () => snapshot.leads.find((lead) => lead.id === selectedId) ?? null,
    [snapshot.leads, selectedId],
  );

  const moveSalesStage = useCallback(
    (leadId: string, stage: PipelineStage, reason = "") => {
      runLead(leadId, (lead, ids) => movePipeline(lead, stage, new Date(), ids, reason), `Stage set to ${stage}.`);
    },
    [runLead],
  );

  const advance = useCallback(
    (leadId: string, stage: Stage, skippedReason: string) => {
      runLead(leadId, (lead, ids) => advanceStage(lead, stage, new Date(), ids, skippedReason), `Stage set to ${stage}.`);
    },
    [runLead],
  );

  return {
    snapshot,
    view,
    setView,
    today,
    now: clock,
    month,
    toast,
    importIssues,
    dataOpen,
    setDataOpen,
    selected,
    selectedId,
    setSelectedId,
    closeShop,
    runLead,
    advance,
    moveSalesStage,
    importText,
    exportCsv,
    resetDemo,
    loadBridge,
    setBridgeUrl,
    setWebhook,
    assignAppointment,
    flushBridge,
  };
}

export type DeskController = ReturnType<typeof useDesk>;
