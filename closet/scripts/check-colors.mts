// 서버(register-garment FASHION_COLORS)와 앱(ItemFacts COLORS)의 표준색이 같은지 확인 — 따로 배포돼서 한쪽만 고치기 쉬움
// 실행: node closet/scripts/check-colors.mts
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const server = read("../../supabase/functions/register-garment/index.ts");
const app = read("../src/ui/ItemFacts.tsx");

const table = server.slice(server.indexOf("const FASHION_COLORS"), server.indexOf("};", server.indexOf("const FASHION_COLORS")));
const serverHex = [...table.matchAll(/(\w+): "(#[0-9A-Fa-f]{6})"/g)].map(([, name, hex]) => [name, hex.toUpperCase()] as const);
const appRows = [...app.matchAll(/\[\/(.+?)\/, "([^"]+)", "(#[0-9A-Fa-f]{6})?"\]/g)].map(([, re, label, hex]) => ({ re: new RegExp(re), label, hex: hex?.toUpperCase() }));

let bad = 0;
for (const [name, hex] of serverHex) {
  const row = appRows.find((r) => r.re.test(name)); // 앱이 색 이름을 찾는 방식 그대로 (위에서부터 처음 맞는 줄)
  if (!row) { console.error(`앱에 없는 색: ${name}`); bad++; }
  else if (row.hex !== hex) { console.error(`표준색 다름: ${name} 서버 ${hex} / 앱 ${row.label} ${row.hex}`); bad++; }
}
if (!app.includes('/multi/')) { console.error("앱에 멀티컬러 없음"); bad++; }
console.log(bad ? `${bad}개 다름` : `${serverHex.length}색 모두 같음`);
process.exit(bad ? 1 : 0);
