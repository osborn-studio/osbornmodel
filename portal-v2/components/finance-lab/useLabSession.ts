"use client";
import { useWorkspaceDrafts } from "@/components/experience/DraftMemory";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  draftFromSaved,
  endpointFor,
  errorMessage,
  feedbackRequest,
  runBody,
  sampleDraft,
  validateDraft,
  type Data,
  type SavedRun,
} from "@/lib/finance-lab/model";
export type HistoryItem = { id: string; createdAt: string; modelId?: string };
type Session = {
  editor: string;
  saved: SavedRun | null;
  history: HistoryItem[];
  busy: boolean;
  error: string;
  notice: string;
  tab: string;
  feedback: string;
  loadedInitialRunId: string | null;
  failedInitialRunId: string | null;
  initialReadError: boolean;
};
const fresh = (id: string): Session => ({
  editor: JSON.stringify(sampleDraft(id), null, 2),
  saved: null,
  history: [],
  busy: false,
  error: "",
  notice: "",
  tab: "results",
  feedback: "",
  loadedInitialRunId: null,
  failedInitialRunId: null,
  initialReadError: false,
});
export function useLabSession(
  id: string,
  allowed: boolean,
  initialRunId?: string,
) {
  const cache = useWorkspaceDrafts();
  const [sessions, setSessions] = useState<Record<string, Session>>(() => {
    const editor = !initialRunId && cache?.get("finance:" + id);
    return typeof editor === "string" ? { [id]: { ...fresh(id), editor } } : {};
  });
  const s = sessions[id] ?? fresh(id);
  const update = useCallback(
    (patch: Partial<Session>) =>
      setSessions((all) => ({
        ...all,
        [id]: { ...(all[id] ?? fresh(id)), ...patch },
      })),
    [id],
  );
  const initialLoading = !!(
    allowed &&
    initialRunId &&
    s.loadedInitialRunId !== initialRunId &&
    s.failedInitialRunId !== initialRunId
  );
  useEffect(() => {
    if (
      allowed &&
      !initialLoading &&
      !(initialRunId && s.failedInitialRunId === initialRunId)
    )
      cache?.set("finance:" + id, s.editor);
  }, [
    cache,
    id,
    allowed,
    initialLoading,
    initialRunId,
    s.failedInitialRunId,
    s.editor,
  ]);
  const active = useRef(id);
  active.current = id;
  const operation = useRef<AbortController | null>(null),
    pending = useRef<Record<string, { fingerprint: string; key: string }>>({}),
    retry = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    retry.current = null;
    if (!allowed) return;
    const controller = new AbortController();
    fetch(endpointFor(id), { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(errorMessage(r.status, data.error ?? ""));
        if (!controller.signal.aborted && active.current === id)
          setSessions((all) => ({
            ...all,
            [id]: { ...(all[id] ?? fresh(id)), history: data.runs ?? [] },
          }));
      })
      .catch((e) => {
        if (!controller.signal.aborted && active.current === id)
          setSessions((all) => ({
            ...all,
            [id]: {
              ...(all[id] ?? fresh(id)),
              error: e instanceof Error ? e.message : "历史加载失败。",
            },
          }));
      });
    return () => {
      controller.abort();
      operation.current?.abort();
    };
  }, [id, allowed]);
  useEffect(() => {
    if (
      !allowed ||
      !initialRunId ||
      s.loadedInitialRunId === initialRunId ||
      s.failedInitialRunId === initialRunId
    )
      return;
    const controller = new AbortController();
    fetch(endpointFor(id) + "?runId=" + encodeURIComponent(initialRunId), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        const saved = await r.json();
        if (!r.ok) throw Error(errorMessage(r.status, saved.error ?? ""));
        if (!saved.runId || !saved.input || !saved.output || !saved.trial)
          throw Error("保存结果不完整，请重新读取。");
        if (!controller.signal.aborted)
          update({
            saved,
            editor: JSON.stringify(draftFromSaved(id, saved), null, 2),
            loadedInitialRunId: initialRunId,
            failedInitialRunId: null,
            notice: "已读取保存结果。",
          });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          update({
            failedInitialRunId: initialRunId,
            initialReadError: true,
            error: e instanceof Error ? e.message : "保存结果加载失败。",
          });
      });
    return () => controller.abort();
  }, [
    id,
    allowed,
    initialRunId,
    s.loadedInitialRunId,
    s.failedInitialRunId,
    update,
  ]);

  let draft: Data | null = null,
    validation: string[] = [];
  try {
    const value = JSON.parse(s.editor);
    if (value && typeof value === "object" && !Array.isArray(value))
      draft = value;
    else if (value !== null) validation = ["输入必须为对象。"];
  } catch {
    validation = ["高级 JSON 格式无效，请修正后再运行。"];
  }
  if (!validation.length) validation = validateDraft(id, draft);
  const dirty =
    !!s.saved &&
    JSON.stringify(draft) !== JSON.stringify(draftFromSaved(id, s.saved));
  async function request(url: string, body?: object, signal?: AbortSignal) {
    const r = await fetch(
      url,
      body
        ? {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
            signal,
          }
        : { cache: "no-store", signal },
    );
    if (!r.ok) {
      let detail = "";
      try {
        detail = (await r.json()).error ?? "";
      } catch {}
      throw Error(errorMessage(r.status, detail));
    }
    return r;
  }
  async function act(work: (signal: AbortSignal) => Promise<Partial<Session>>) {
    if (
      !allowed ||
      initialLoading ||
      (operation.current && !operation.current.signal.aborted && s.busy)
    )
      return;
    const controller = new AbortController();
    operation.current = controller;
    retry.current = () => act(work);
    update({ busy: true, error: "", notice: "", initialReadError: false });
    try {
      const patch = await work(controller.signal);
      if (!controller.signal.aborted && active.current === id) {
        update(patch);
        retry.current = null;
      }
    } catch (e) {
      if (!controller.signal.aborted && active.current === id)
        update({
          error: e instanceof Error ? e.message : "网络请求失败，请重试。",
        });
    } finally {
      setSessions((all) => ({
        ...all,
        [id]: { ...(all[id] ?? fresh(id)), busy: false },
      }));
      if (operation.current === controller) operation.current = null;
    }
  }
  const open = (saved: SavedRun): Partial<Session> => ({
    saved,
    editor: JSON.stringify(draftFromSaved(id, saved), null, 2),
    tab: "results",
    notice: "云端运行已保留。",
  });
  async function run(action: "sample" | "run" | "replay") {
    if (action === "run" && validation.length) return;
    if (action === "replay" && !s.saved) return;
    const body =
      action === "replay"
        ? { action, runId: s.saved!.runId }
        : action === "sample"
          ? runBody(id, draft, "sample")
          : runBody(id, draft, "run");
    const fingerprint = JSON.stringify(body);
    if (pending.current[id]?.fingerprint !== fingerprint)
      pending.current[id] = { fingerprint, key: crypto.randomUUID() };
    const idempotencyKey = pending.current[id].key;
    await act(async (signal) => {
      const saved: SavedRun = await (
        await request(endpointFor(id), { ...body, idempotencyKey }, signal)
      ).json();
      if (signal.aborted || active.current !== id) return {};
      if (!saved.runId || !saved.input || !saved.output || !saved.trial)
        throw Error("云端响应不完整，未更新结果，请重试。");
      delete pending.current[id];
      const baselineId =
        typeof saved.input.baselineRunId === "string"
          ? saved.input.baselineRunId
          : null;
      return {
        ...(action === "replay"
          ? {
              saved,
              tab: "results",
              notice: "已重放保留运行；当前编辑草稿不变。",
            }
          : open(saved)),
        history: [
          {
            id: saved.runId,
            createdAt: new Date().toISOString(),
            modelId:
              id === "research.company-update"
                ? "finance-company-update"
                : undefined,
          },
          ...(baselineId && !s.history.some((h) => h.id === baselineId)
            ? [
                {
                  id: baselineId,
                  createdAt: "当前保留基线",
                  modelId: "已保留基线",
                },
              ]
            : []),
          ...s.history.filter((h) => h.id !== saved.runId),
        ],
      };
    });
  }
  const refresh = () =>
    act(async (signal) => ({
      history:
        (await (await request(endpointFor(id), undefined, signal)).json())
          .runs ?? [],
    }));
  const load = (runId: string) =>
    act(async (signal) => ({
      ...open(
        await (
          await request(
            endpointFor(id) + "?runId=" + encodeURIComponent(runId),
            undefined,
            signal,
          )
        ).json(),
      ),
      ...(runId === initialRunId
        ? { loadedInitialRunId: runId, failedInitialRunId: null }
        : {}),
      initialReadError: false,
    }));
  const baseline = (runId: string) =>
    act(async (signal) => {
      const b = await (
        await request(
          endpointFor(id) + "?baselineRunId=" + encodeURIComponent(runId),
          undefined,
          signal,
        )
      ).json();
      const current = structuredClone(b.snapshot),
        next = new Date(Date.parse(current.as_of) + 86400000)
          .toISOString()
          .slice(0, 10);
      current.version_id = current.version_id.slice(0, 140) + ":next";
      current.as_of = next;
      return {
        editor: JSON.stringify({ baselineRunId: b.runId, current }, null, 2),
        notice: "基线已载入，请编辑当前快照；日期须晚于基线且不得晚于今天。",
      };
    });
  const exportRun = (format: string) => {
    if (!s.saved) return;
    const runId = s.saved.runId;
    return act(async (signal) => {
      const r = await request(
          endpointFor(id),
          { action: "export", runId, format },
          signal,
        ),
        blob = await r.blob();
      if (signal.aborted || active.current !== id) return {};
      const url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = `${id}-${runId}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return { notice: `已导出保留运行 ${runId}。` };
    });
  };
  const feedback = (rating: string) => {
    if (!s.saved) return;
    const req = feedbackRequest(id, s.saved.runId, rating, s.feedback);
    return act(async (signal) => {
      const d = await (await request(req.url, req.body, signal)).json();
      return { notice: `反馈已保存 · ${d.eventId}`, feedback: "" };
    });
  };
  return {
    s: { ...s, busy: s.busy || initialLoading },
    draft,
    dirty,
    validation,
    update,
    run,
    refresh,
    load,
    baseline,
    exportRun,
    feedback,
    retry: () => (retry.current ? retry.current() : refresh()),
  };
}
