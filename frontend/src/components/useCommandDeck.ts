"use client";

import { useCallback, useRef, useState } from "react";

import { BuzzEvent, streamBuzz, streamVerifyProject } from "@/lib/api";
import { CommandDeckState, createDeckLine, DeckLineTone } from "./CommandDeckModal";

const INITIAL_DECK: CommandDeckState = {
  open: false,
  mode: "buzz",
  projectSlug: "4dlabs",
  region: "ASN",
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
  return `${addr.slice(0, 6)}..${addr.slice(-4)}`;
}

function fmtIdx(index: number | undefined, total: number | undefined) {
  const width = String(total || 10).length;
  const idx = index ? String(index).padStart(width, "0") : "-".repeat(width);
  const tot = total ? String(total).padStart(width, "0") : "--";
  return `[${idx}/${tot}]`;
}

export function useCommandDeck() {
  const [deck, setDeck] = useState<CommandDeckState>(INITIAL_DECK);
  const lineIdRef = useRef(0);
  const totalRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const pushLine = useCallback(
    (text: string, tone: DeckLineTone = "cmd", tag = "proc") => {
      lineIdRef.current += 1;
      const entry = createDeckLine(lineIdRef.current, text, tone, tag);
      setDeck((prev) => ({
        ...prev,
        lines: [...prev.lines.slice(-24), entry],
      }));
    },
    []
  );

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
        const nextTotal = ev.total || totalRef.current || 0;
        totalRef.current = nextTotal;
        setDeck((prev) => ({
          ...prev,
          total: nextTotal || prev.total,
        }));
        pushLine(
          mode === "verify"
            ? `session ready · ${nextTotal} wallet(s) queued`
            : `session ready · ${nextTotal} wallet(s) queued`,
          "cmd",
          "init"
        );
      } else if (ev.type === "log") {
        const msg = ev.message || "Working...";
        const isWait = /wait|cool|rate limit|privy|429/i.test(msg);
        const tag = /bsc|on-chain/i.test(msg)
          ? "bsc.rpc"
          : /privy/i.test(msg)
            ? "privy"
            : /sign/i.test(msg)
              ? "signer"
              : "engine";
        pushLine(msg, isWait ? "wait" : "cmd", tag);
      } else if (ev.type === "progress") {
        const nextTotal = ev.total || totalRef.current;
        if (nextTotal) totalRef.current = nextTotal;
        setDeck((prev) => ({
          ...prev,
          total: nextTotal || prev.total,
        }));
        const slot = fmtIdx(ev.index, nextTotal);
        const addr = ev.metamask_address ? ` (${shortAddr(ev.metamask_address)})` : "";
        pushLine(
          `${ev.profile_name || "wallet"}${addr} — ${
            mode === "verify" ? "verifying siwe & on-chain..." : "checking state & signing..."
          }`,
          "cmd",
          slot
        );
      } else if (ev.type === "result") {
        const status = ev.status || "";
        const addr = ev.metamask_address ? ` · ${shortAddr(ev.metamask_address)}` : "";
        if (mode === "verify") {
          if (status === "VerifiedPending" && ev.profile_id && pendingCollector) {
            pendingCollector.push(ev.profile_id);
          }
          const score =
            ev.website_score !== null && ev.website_score !== undefined
              ? ` · ${ev.website_score.toLocaleString()} pts`
              : "";
          const rank =
            ev.cumulative_rank && ev.cumulative_rank > 0
              ? ` · #${ev.cumulative_rank.toLocaleString()}`
              : "";
          if (status === "VerifiedDone") {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, ok: prev.stats.ok + 1 },
            }));
            pushLine(`${ev.profile_name}${addr} · checked in${score}${rank}`, "ok", "verified");
          } else if (status === "VerifiedPending") {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, skip: prev.stats.skip + 1 },
            }));
            pushLine(`${ev.profile_name}${addr} · pending today${score}${rank}`, "skip", "pending");
          } else if (status === "Skipped") {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, skip: prev.stats.skip + 1 },
            }));
            pushLine(`${ev.profile_name}${addr} · ${ev.reason || "skipped"}`, "skip", "skip");
          } else {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, fail: prev.stats.fail + 1 },
            }));
            pushLine(`${ev.profile_name}${addr} · ${ev.error || "verify failed"}`, "fail", "error");
          }
        } else {
          if (status === "Success") {
            const tx = ev.tx_hash ? ` · tx ${shortAddr(ev.tx_hash)}` : "";
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, ok: prev.stats.ok + 1 },
            }));
            pushLine(`${ev.profile_name}${addr} · +${ev.score_delta ?? 5} pts${tx}`, "ok", "confirm");
          } else if (status === "Skipped") {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, skip: prev.stats.skip + 1 },
            }));
            pushLine(`${ev.profile_name}${addr} · ${ev.reason || "already checked in"}`, "skip", "skip");
          } else {
            setDeck((prev) => ({
              ...prev,
              current: prev.current + 1,
              stats: { ...prev.stats, fail: prev.stats.fail + 1 },
            }));
            pushLine(`${ev.profile_name}${addr} · ${ev.error || "tx failed"}`, "fail", "error");
          }
        }
      } else if (ev.type === "done") {
        if (seenDoneRef) seenDoneRef.current = true;
        const summary =
          mode === "verify"
            ? `${ev.done_today ?? 0} checked in · ${ev.pending_today ?? 0} pending · ${ev.unready ?? 0} err/skip`
            : `${ev.success ?? 0} confirmed · ${ev.skipped ?? 0} skipped · ${ev.failed ?? 0} failed`;
        setDeck((prev) => ({
          ...prev,
          busy: false,
          finished: true,
          current: prev.total > 0 ? prev.total : prev.current,
          summary,
        }));
        pushLine(summary, "done", "exit 0");
      } else if (ev.type === "error") {
        if (seenDoneRef) seenDoneRef.current = true;
        const msg = ev.detail || "Stream error.";
        setDeck((prev) => ({
          ...prev,
          busy: false,
          finished: true,
          summary: msg,
        }));
        pushLine(msg, "fail", "exit 1");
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
      totalRef.current = estimatedTotal;
      lineIdRef.current += 1;
      const bootLine = createDeckLine(
        lineIdRef.current,
        `connecting vault + bsc rpc (${region})...`,
        "cmd",
        "init"
      );

      setDeck({
        open: true,
        mode: "buzz",
        projectSlug: slug,
        region,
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
          pushLine("connection closed early — inspect history", "fail", "eof");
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
        pushLine(msg, "fail", "exit 1");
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
      totalRef.current = estimatedTotal;
      lineIdRef.current += 1;
      const bootLine = createDeckLine(
        lineIdRef.current,
        `handshaking dapp.4dlabs.space & bsc logs...`,
        "cmd",
        "init"
      );

      setDeck({
        open: true,
        mode: "verify",
        projectSlug: slug,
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
          pushLine("sync interrupted — retry pending wallets", "fail", "eof");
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
        pushLine(msg, "fail", "exit 1");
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
