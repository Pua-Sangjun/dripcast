// AI 상품컷 모델별 속도·결과 비교 (register-garment generateProductShot과 같은 요청)
// 실행: GEMINI_API_KEY=... node closet/scripts/bench-image.mts <사진.jpg> <모델> [모델...]
// 결과 이미지는 <사진>.<모델>.png 로 저장, 모델당 3번 재서 초를 출력
/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";

const [photo, ...models] = process.argv.slice(2);
const key = process.env.GEMINI_API_KEY;
if (!key || !photo || !models.length) throw new Error("usage: GEMINI_API_KEY=... node bench-image.mts <photo> <model...>");

const data = readFileSync(photo).toString("base64");
const mime = photo.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
const prompt = [
  "Recreate the garment in this photo as a clean e-commerce product photo.",
  "Requirements:",
  "- Front view, laid flat, neatly shaped, no wrinkles, centered with even margins",
  "- Solid #F4F4F4 background with a very soft, subtle shadow",
  "- Preserve the EXACT color, fabric texture, logo size and position",
  "- No hanger, no mannequin, no person, no props, no added text or logos",
  "- Square 1:1 composition",
].join("\n");

for (const model of models) {
  const secs: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t = Date.now();
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: mime, data } }, { text: prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } },
      }),
    });
    const s = (Date.now() - t) / 1000;
    if (!res.ok) { console.log(`${model} #${i + 1} ${res.status} ${(await res.text()).slice(0, 200)}`); break; }
    const json = await res.json();
    const part = json.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData || p.inline_data);
    const img = (part?.inlineData ?? part?.inline_data)?.data;
    if (img) writeFileSync(`${photo}.${model}.${i + 1}.png`, Buffer.from(img, "base64"));
    secs.push(s);
    console.log(`${model} #${i + 1} ${s.toFixed(1)}s ${img ? "" : "(no image)"}`);
  }
  if (secs.length) console.log(`${model} 평균 ${(secs.reduce((a, b) => a + b) / secs.length).toFixed(1)}s\n`);
}
