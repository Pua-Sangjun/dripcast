// 여러 장 등록 대기열 — 화면과 독립적으로 돌아서 탭을 옮겨도 계속 처리됨
import { useSyncExternalStore } from "react";
import { registerGarment } from "./registerGarment";
import { messageOf } from "./errors";
import { toast } from "./feedback";

export type UploadJob = {
  key: string;
  uri: string;
  title?: string; // 링크·상품명으로 등록할 때 이름
  fabric?: string; // 링크로 등록할 때 상품 페이지의 소재 혼용률 (두께 판단용)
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

// 한 번에 올린 묶음이 다 끝나면 결과를 토스트로 한 번만 알림
let batch = { done: 0, failed: 0 };
function reportIfIdle() {
  if (jobs.some((j) => j.status === "queued" || j.status === "working")) return;
  const { done, failed } = batch;
  batch = { done: 0, failed: 0 };
  if (done && failed) toast(`${done}벌 추가했어요. ${failed}벌은 다시 시도해주세요`, "info");
  else if (done) toast(`${done}벌을 옷장에 추가했어요`);
  else if (failed) toast(failed > 1 ? `${failed}벌을 추가하지 못했어요` : "옷을 추가하지 못했어요", "error");
}

function pump() {
  const running = jobs.filter((j) => j.status === "working").length;
  const next = jobs.filter((j) => j.status === "queued").slice(0, CONCURRENCY - running);
  for (const job of next) {
    update(job.key, { status: "working", error: undefined });
    registerGarment(job.uri, job.title, job.fabric)
      .then((r) => {
        batch.done++;
        update(job.key, { status: "done", name: r.item.tags.name_ko });
      })
      .catch((e) => {
        batch.failed++;
        update(job.key, { status: "failed", error: messageOf(e) });
      })
      .finally(() => {
        pump();
        reportIfIdle();
      });
  }
}

let seq = 0;
export function enqueue(uris: string[], title?: string, fabric?: string) {
  jobs = [...jobs, ...uris.map((uri) => ({ key: `${Date.now()}-${seq++}`, uri, title, fabric, status: "queued" as const }))];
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
