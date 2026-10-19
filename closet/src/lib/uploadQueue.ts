// 여러 장 등록 대기열 — 화면과 독립적으로 돌아서 탭을 옮겨도 계속 처리됨
import { useSyncExternalStore } from "react";
import { registerGarment } from "./registerGarment";
import { messageOf } from "./errors";

export type UploadJob = {
  key: string;
  uri: string;
  status: "queued" | "working" | "done" | "failed";
  name?: string;
  error?: string;
};

const CONCURRENCY = 2; // Gemini 분당 요청 한도 고려
let jobs: UploadJob[] = [];
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());
const update = (key: string, patch: Partial<UploadJob>) => {
  jobs = jobs.map((j) => (j.key === key ? { ...j, ...patch } : j));
  emit();
};

function pump() {
  const running = jobs.filter((j) => j.status === "working").length;
  const next = jobs.filter((j) => j.status === "queued").slice(0, CONCURRENCY - running);
  for (const job of next) {
    update(job.key, { status: "working", error: undefined });
    registerGarment(job.uri)
      .then((r) => update(job.key, { status: "done", name: r.item.tags.name_ko }))
      .catch((e) => update(job.key, { status: "failed", error: messageOf(e) }))
      .finally(pump);
  }
}

let seq = 0;
export function enqueue(uris: string[]) {
  jobs = [...jobs, ...uris.map((uri) => ({ key: `${Date.now()}-${seq++}`, uri, status: "queued" as const }))];
  emit();
  pump();
}

export function retry(key: string) {
  update(key, { status: "queued" });
  pump();
}

export function dismiss(key: string) {
  jobs = jobs.filter((j) => j.key !== key);
  emit();
}

/** 완료된 작업 정리 (옷장 목록에 반영된 뒤 호출) */
export function clearDone() {
  if (!jobs.some((j) => j.status === "done")) return;
  jobs = jobs.filter((j) => j.status !== "done");
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useUploadJobs() {
  return useSyncExternalStore(subscribe, () => jobs);
}
