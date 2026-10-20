// dripcast 디자인 기준값 — 화면에서는 숫자·색을 직접 쓰지 말고 여기서 가져다 쓰기

export const color = {
  bg: "#FFFFFF",
  surface: "#F4F4F4", // 상품컷 배경과 동일 (옷 이미지 카드)
  silhouetteBg: "#F3F3F3", // 실루엣 이미지 배경과 동일 (카드에 테두리 안 생기게)
  grey50: "#F7F7F8",
  grey100: "#EFEFF1",
  grey200: "#E3E3E6",
  grey400: "#A9A9B0",
  grey500: "#71717A", // 흰 배경 위 글자 대비 4.5:1 이상
  grey600: "#52525B",
  grey800: "#2E2E33",
  text: "#18181B",
  primary: "#18181B",
  onPrimary: "#FFFFFF",
  danger: "#E5484D",
  success: "#2F9E5B",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 8, md: 14, lg: 20, pill: 999 } as const;

export const font = {
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.6, color: color.text },
  heading: { fontSize: 20, fontWeight: "700", letterSpacing: -0.4, color: color.text },
  body: { fontSize: 16, fontWeight: "500", lineHeight: 24, letterSpacing: -0.2, color: color.grey800 },
  label: { fontSize: 15, fontWeight: "600", letterSpacing: -0.2, color: color.text },
  caption: { fontSize: 13, fontWeight: "500", color: color.grey500 },
} as const;
