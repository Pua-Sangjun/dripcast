import { useEffect, useState, type ReactNode } from "react";
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { haptic } from "../lib/haptics";
import { color, font, radius, space } from "./theme";

/** 눌렀을 때 살짝 작아지는 버튼 */
export function Button(p: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  disabled?: boolean;
  loading?: boolean;
  destructive?: boolean; // 되돌릴 수 없는 동작 (빨간 버튼)
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const [scale] = useState(() => new Animated.Value(1));
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 0 }).start();
  const primary = (p.variant ?? "primary") === "primary";
  const inactive = p.disabled || p.loading;

  return (
    <Pressable
      onPress={p.onPress}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
      disabled={inactive}
      style={[{ flex: 1 }, p.style]}
      accessibilityRole="button"
      accessibilityLabel={p.accessibilityLabel ?? p.label}
      accessibilityState={{ disabled: !!p.disabled, busy: !!p.loading }}
    >
      <Animated.View
        style={[s.btn, primary ? s.btnPrimary : s.btnSecondary, p.destructive && s.btnDanger, p.disabled && { opacity: 0.4 }, { transform: [{ scale }] }]}
      >
        {p.loading
          ? <ActivityIndicator color={primary ? color.onPrimary : color.text} />
          : <Text style={[font.label, { color: primary ? color.onPrimary : color.text }]}>{p.label}</Text>}
      </Animated.View>
    </Pressable>
  );
}

/**
 * 화면 하단 고정 버튼 영역. overTabBar = 탭 화면: 리퀴드 글래스 탭 바가 화면 위에 떠 있어서 그만큼 올려야 버튼이 안 가려짐
 * (시트 안에서는 시트가 처리)
 */
export function BottomCTA({ children, overTabBar }: { children: ReactNode; overTabBar?: boolean }) {
  const { bottom } = useSafeAreaInsets();
  // 탭 화면 내용은 탭 바 일부를 피해서 끝나지만 홈 표시줄 높이는 그대로 남음 → 그만큼 + 여유 (실기기 캡처로 맞춤: 버튼과 탭 바 사이 약 12pt)
  return <View style={[s.cta, overTabBar && { paddingBottom: bottom + space.md }]}>{children}</View>;
}

const GLASS = isLiquidGlassAvailable(); // iOS 26 이상

/** 화면 위에 떠 있는 작은 요소의 리퀴드 글래스 바탕. iOS 26 전에는 fallback 색 */
export function Glass({ style, tint, fallback = color.grey50, children }: { style?: ViewStyle; tint?: string; fallback?: string; children: ReactNode }) {
  return GLASS
    ? <GlassView style={style} tintColor={tint} isInteractive>{children}</GlassView>
    : <View style={[style, { backgroundColor: fallback }]}>{children}</View>;
}

/** 동그란 글래스 아이콘 버튼 (뒤로·설정) */
export function GlassIconButton({ symbol, label, onPress }: { symbol: string; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label}>
      <Glass style={s.glassIcon}>
        <SymbolView name={symbol as never} tintColor={color.text} size={18} weight="semibold" />
      </Glass>
    </Pressable>
  );
}

/** 큰 왼쪽 정렬 타이틀 (네이티브 헤더 대신) */
export function ScreenTitle({ title, subtitle, right, onBack }: { title: string; subtitle?: string; right?: ReactNode; onBack?: () => void }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: top + space.lg, paddingHorizontal: space.xl, paddingBottom: space.lg, flexDirection: "row", alignItems: "flex-end" }}>
      <View style={{ flex: 1, gap: space.xs }}>
        {onBack && (
          <View style={{ alignSelf: "flex-start", marginBottom: space.sm }}>
            <GlassIconButton symbol="chevron.left" label="뒤로" onPress={onBack} />
          </View>
        )}
        {!!subtitle && <Text style={font.caption}>{subtitle}</Text>}
        <Text style={font.title}>{title}</Text>
      </View>
      {right}
    </View>
  );
}

/** 로딩 자리 표시 (깜빡이는 회색 블록) */
export function Skeleton({ style }: { style?: ViewStyle }) {
  const [opacity] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[{ backgroundColor: color.grey100, borderRadius: radius.md, opacity }, style]} />;
}

/** 빈 화면·에러 화면 안내 */
export function Notice(p: { title: string; description?: string; children?: ReactNode }) {
  return (
    <View style={s.notice}>
      <Text style={[font.heading, { textAlign: "center" }]}>{p.title}</Text>
      {!!p.description && <Text style={[font.body, { color: color.grey600, textAlign: "center" }]}>{p.description}</Text>}
      {p.children}
    </View>
  );
}

/** 작은 태그 칩 */
export function Chip({ label }: { label: string }) {
  return (
    <View style={s.chip}>
      <Text style={[font.caption, { color: color.grey600 }]}>{label}</Text>
    </View>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={font.caption}>{label}</Text>
      {children}
    </View>
  );
}

/** 칩 묶음. value가 배열이면 여러 개 고르기(누를 때마다 onChange로 토글은 부르는 쪽에서) */
export function Choices<T extends string | number>({ options, value, onChange }: {
  options: { key: T; label: string }[];
  value: T | T[];
  onChange: (v: T) => void;
}) {
  const multi = Array.isArray(value);
  return (
    <View style={s.choices} accessibilityRole={multi ? undefined : "radiogroup"}>
      {options.map((o) => {
        const on = multi ? value.includes(o.key) : o.key === value;
        return (
          <Pressable
            key={String(o.key)}
            onPress={() => {
              haptic("selection");
              onChange(o.key);
            }}
            style={[s.choice, on && s.choiceOn]}
            accessibilityRole={multi ? "checkbox" : "radio"}
            accessibilityState={multi ? { checked: on } : { selected: on }}
          >
            <Text style={[font.label, { fontSize: 14, color: on ? color.onPrimary : color.grey600 }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  btn: { height: 56, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  btnPrimary: { backgroundColor: color.primary },
  btnSecondary: { backgroundColor: color.grey100 },
  btnDanger: { backgroundColor: color.danger },
  glassIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  cta: { flexDirection: "row", gap: space.sm, paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: space.lg, backgroundColor: color.bg },
  notice: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.xxl },
  chip: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.grey50 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  choice: { paddingHorizontal: space.lg, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: color.grey100 },
  choiceOn: { backgroundColor: color.primary },
});
