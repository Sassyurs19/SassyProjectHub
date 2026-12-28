"use client";

import { useCallback, useRef, useState } from "react";

import { BuzzEvent, streamBuzz, streamVerifyProject } from "@/lib/api";
import { CommandDeckState, createDeckLine, DeckLineTone } from "./CommandDeckModal";

const INITIAL_DECK: CommandDeckState = {
  open: false,
  mode: "buzz",
  title: "4DLabs · Live Buzz",
  busy: false,
  finished: false,
  aborted: false,
  current: 0,
  total: 0,
  stats: { ok: 0, skip: 0, fail: 0 },
  lines: [],
  startedAt: 0,
  summary: "",
};

function shortAddr(addr?: string) {
  if (!addr) return "";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function useCommandDeck() {
  const [deck, setDeck] = useState<CommandDeckState>(INITIAL_DECK);
  const lineIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const pushLine = useCallback((text: string, tone: DeckLineTone = "cmd") => {
    lineIdRef.current += 1;
    const entry = createDeckLine(lineIdRef.current, text, tone);
    setDeck((prev) => ({
      ...prev,
      lines: [...prev.lines.slice(-24), entry],
    }));
  }, []);

  const closeDeck = useCallback(() => {
    setDeck((prev) => ({ ...prev, open: false }));
  }, []);

  const abortAndClose = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setDeck((prev) => ({
      ...prev,
      open: false,
      busy: false,
      aborted: true,
    }));
  }, []);

  const handleEvent = useCallback(
    (
      ev: BuzzEvent,
      mode: "buzz" | "verify",
      pendingCollector?: string[],
      seenDoneRef?: { current: boolean }
    ) => {
      if (ev.type === "start") {
        setDeck((prev) => ({
          ...prev,
          total: ev.total || prev.total || 0,
        }));
        pushLine(
          mode === "verify"
            ? `verify_queue --count ${ev.total || 0}`
            : `buzz_queue --target ${ev.project || "4dlabs"} --count ${ev.total || 0}`,
          "cmd"
        );
      } else if (ev.type === "log") {
        const msg = ev.message || "Working...";
        const isWait = /wait|cool|rate limit|privy limit/i.test(msg);
        pushLine(msg, isWait ? "wait" : "cmd");
      } else if (ev.type === "progress") {
        setDeck((prev) => ({
          ...prev,
          total: ev.total || prev.total,
        }));
        pushLine(
          `[${ev.index ?? "?"}/${ev.total ?? "?"}] ${ev.profile_name || "wallet"}`,
          "cmd"
        );
      } else if (ev.type === "result") {
        const status = ev.status || "";
        if (mode === "verify") {
          if (status === "VerifiedPending" && ev.profile_id && pendingCollector) {
            pendingCollector.push(ev.profile_id);
          }
          const score =
            ev.website_score !== null && ev.website_score !== undefined
              ? ` · ${ev.website_score} pts`
              : "";
          const rank =
            ev.cumulative_rank && ev.cumulative_rank > 0
              ? ` · #${ev.cumulative_rank}`
              : "";
          if (status === "VerifiedDone") {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, ok: prev.stats.ok + 1 },
            }));
            pushLine(`${ev.profile_name}: Checked in${score}${rank}`, "ok");
          } else if (status === "VerifiedPending") {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, skip: prev.stats.skip + 1 },
            }));
            pushLine(`${ev.profile_name}: Pending buzz${score}${rank}`, "skip");
          } else if (status === "Skipped") {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, skip: prev.stats.skip + 1 },
            }));
            pushLine(`${ev.profile_name}: ${ev.reason || "Skipped"}`, "skip");
          } else {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, fail: prev.stats.fail + 1 },
            }));
            pushLine(`${ev.profile_name}: ${ev.error || "Check failed"}`, "fail");
          }
        } else {
          if (status === "Success") {
            const tx = ev.tx_hash ? ` · ${shortAddr(ev.tx_hash)}` : "";
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, ok: prev.stats.ok + 1 },
            }));
            pushLine(`${ev.profile_name}: +${ev.score_delta ?? 5} pts${tx}`, "ok");
          } else if (status === "Skipped") {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, skip: prev.stats.skip + 1 },
            }));
            pushLine(`${ev.profile_name}: ${ev.reason || "Already done"}`, "skip");
          } else {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, fail: prev.stats.fail + 1 },
            }));
            pushLine(`${ev.profile_name}: ${ev.error || "Failed"}`, "fail");
          }
        }
      } else if (ev.type === "done") {
        if (seenDoneRef) seenDoneRef.current = true;
        const summary =
          mode === "verify"
            ? `${ev.done_today ?? 0} checked in · ${ev.pending_today ?? 0} pending · ${ev.unready ?? 0} skipped/err`
            : `${ev.success ?? 0} success · ${ev.skipped ?? 0} skipped · ${ev.failed ?? 0} failed`;
        setDeck((prev) => ({
          ...prev,
          busy: false,
          finished: true,
          current: prev.total > 0 ? prev.total : prev.current,
          summary,
        }));
        pushLine(summary, "done");
      } else if (ev.type === "error") {
        if (seenDoneRef) seenDoneRef.current = true;
        const msg = ev.detail || "Stream error.";
        setDeck((prev) => ({
          ...prev,
          busy: false,
          finished: true,
          summary: msg,
        }));
        pushLine(msg, "fail");
      }
    },
    [pushLine]
  );

  const startBuzz = useCallback(
    async ({
      slug,
      profileId = null,
      profileIds = null,
      region = "ASN",
      estimatedTotal = 0,
      title = "4DLabs · Live Buzz",
      onComplete,
    }: {
      slug: string;
      profileId?: string | null;
      profileIds?: string[] | null;
      region?: string;
      estimatedTotal?: number;
      title?: string;
      onComplete?: () => Promise<void> | void;
    }) => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seenDone = { current: false };
      lineIdRef.current += 1;
      const bootLine = createDeckLine(
        lineIdRef.current,
        `connect --project ${slug} --region ${region}`,
        "cmd"
      );

      setDeck({
        open: true,
        mode: "buzz",
        title,
        busy: true,
        finished: false,
        aborted: false,
        current: 0,
        total: estimatedTotal,
        stats: { ok: 0, skip: 0, fail: 0 },
        lines: [bootLine],
        startedAt: Date.now(),
        summary: "",
      });

      try {
        await streamBuzz(
          slug,
          { profile_id: profileId, profile_ids: profileIds, region },
          (ev) => handleEvent(ev, "buzz", undefined, seenDone),
          controller.signal
        );
        if (!controller.signal.aborted && !seenDone.current) {
          setDeck((prev) => ({
            ...prev,
            busy: false,
            finished: true,
            summary: "Stream closed before completion summary.",
          }));
          pushLine("Connection ended early — check history.", "fail");
        }
        if (onComplete) await onComplete();
      } catch (err) {
        if (controller.signal.aborted) {
          if (onComplete) await onComplete();
          return;
        }
        const msg = err instanceof Error ? err.message : "Buzz failed.";
        setDeck((prev) => ({
          ...prev,
          busy: false,
          finished: true,
          summary: msg,
        }));
        pushLine(msg, "fail");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [handleEvent, pushLine]
  );

  const startVerify = useCallback(
    async ({
      slug,
      profileId = null,
      profileIds = null,
      estimatedTotal = 0,
      title = "4DLabs · Verify & Sync",
      onComplete,
    }: {
      slug: string;
      profileId?: string | null;
      profileIds?: string[] | null;
      estimatedTotal?: number;
      title?: string;
      onComplete?: (pendingIds: string[]) => Promise<void> | void;
    }) => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const pendingIds: string[] = [];
      const seenDone = { current: false };
      lineIdRef.current += 1;
      const bootLine = createDeckLine(
        lineIdRef.current,
        `verify --source dapp.4dlabs.space,bsc`,
        "cmd"
      );

      setDeck({
        open: true,
        mode: "verify",
        title,
        busy: true,
        finished: false,
        aborted: false,
        current: 0,
        total: estimatedTotal,
        stats: { ok: 0, skip: 0, fail: 0 },
        lines: [bootLine],
        startedAt: Date.now(),
        summary: "",
      });

      try {
        await streamVerifyProject(
          slug,
          { profile_id: profileId, profile_ids: profileIds },
          (ev) => handleEvent(ev, "verify", pendingIds, seenDone),
          controller.signal
        );
        if (!controller.signal.aborted && !seenDone.current) {
          setDeck((prev) => ({
            ...prev,
            busy: false,
            finished: true,
            summary: "Stream closed before completion summary.",
          }));
          pushLine("Sync interrupted — retry remaining wallets.", "fail");
        }
        if (onComplete) await onComplete(pendingIds);
      } catch (err) {
        if (controller.signal.aborted) {
          if (onComplete) await onComplete(pendingIds);
          return;
        }
        const msg = err instanceof Error ? err.message : "Verification failed.";
        setDeck((prev) => ({
          ...prev,
          busy: false,
          finished: true,
          summary: msg,
        }));
        pushLine(msg, "fail");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [handleEvent, pushLine]
  );

  return {
    deck,
    startBuzz,
    startVerify,
    closeDeck,
    abortAndClose,
  };
}
