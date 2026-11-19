// 시크릿: supabase secrets set KMA_SERVICE_KEY=<공공데이터포털 일반 인증키(Decoding)>

const KMA_KEY = Deno.env.get("KMA_SERVICE_KEY")!;

export type TodayWeather = {
  min: number;
  max: number;
  pop: number;
  rain: boolean;
  wind: number;
  feels: number;
};

export function toGrid(lat: number, lon: number) {
  const RE = 6371.00877, GRID = 5.0, SLAT1 = 30.0, SLAT2 = 60.0;
  const OLON = 126.0, OLAT = 38.0, XO = 43, YO = 136;
  const DEGRAD = Math.PI / 180.0;

  const re = RE / GRID;
  const slat1 = SLAT1 * DEGRAD, slat2 = SLAT2 * DEGRAD;
  const olon = OLON * DEGRAD, olat = OLAT * DEGRAD;

  let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sf = (Math.pow(sf, sn) * Math.cos(slat1)) / sn;
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
  ro = (re * sf) / Math.pow(ro, sn);

  let ra = Math.tan(Math.PI * 0.25 + lat * DEGRAD * 0.5);
  ra = (re * sf) / Math.pow(ra, sn);
  let theta = lon * DEGRAD - olon;
  if (theta > Math.PI) theta -= 2.0 * Math.PI;
  if (theta < -Math.PI) theta += 2.0 * Math.PI;
  theta *= sn;

  return {
    nx: Math.floor(ra * Math.sin(theta) + XO + 0.5),
    ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5),
  };
}

// 체감온도는 10도 이하·풍속 4.8km/h 초과일 때만 정의됨
function windChill(t: number, ms: number) {
  const v = ms * 3.6;
  if (t > 10 || v <= 4.8) return t;
  const p = v ** 0.16;
  return 13.12 + 0.6215 * t - 11.37 * p + 0.3965 * p * t;
}

function kstDate(offsetDays = 0) {
  const d = new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10).replaceAll("-", "");
}

/**
 * 오늘 날씨.
 * 02:00 발표분에 오늘 TMN/TMX가 들어있어서 그걸 기본으로 쓰고,
 * 아직 발표 전(02:10 이전)이면 전날 23:00 발표분을 씀.
 */
export async function fetchTodayWeather(lat: number, lon: number): Promise<TodayWeather> {
  const { nx, ny } = toGrid(lat, lon);
  const today = kstDate();
  const kstHour = new Date(Date.now() + 9 * 3600_000).getUTCHours();
  const kstMin = new Date(Date.now() + 9 * 3600_000).getUTCMinutes();
  const before0210 = kstHour < 2 || (kstHour === 2 && kstMin < 10);

  const params = new URLSearchParams({
    serviceKey: KMA_KEY,
    pageNo: "1",
    numOfRows: "1000",
    dataType: "JSON",
    base_date: before0210 ? kstDate(-1) : today,
    base_time: before0210 ? "2300" : "0200",
    nx: String(nx),
    ny: String(ny),
  });

  const res = await fetch(
    `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst?${params}`,
  );
  if (!res.ok) throw new Error(`KMA ${res.status}`);
  const json = await res.json();
  const items: { category: string; fcstDate: string; fcstTime: string; fcstValue: string }[] =
    json?.response?.body?.items?.item ?? [];
  if (!items.length) throw new Error(`KMA empty: ${json?.response?.header?.resultMsg}`);

  const todays = items.filter((i) => i.fcstDate === today);
  const num = (c: string) => todays.filter((i) => i.category === c).map((i) => Number(i.fcstValue));

  const tmp = num("TMP");
  const tmn = num("TMN")[0] ?? Math.min(...tmp);
  const tmx = num("TMX")[0] ?? Math.max(...tmp);

  const daytime = (c: string) =>
    todays.filter((i) => i.category === c && +i.fcstTime >= 700 && +i.fcstTime <= 2100)
      .map((i) => Number(i.fcstValue));
  const pop = Math.max(0, ...daytime("POP"));
  const rain = daytime("PTY").some((v) => v > 0);

  const wind = Math.max(0, ...daytime("WSD"));
  const min = Math.round(tmn);

  return { min, max: Math.round(tmx), pop, rain, wind, feels: Math.round(windChill(min, wind)) };
}
