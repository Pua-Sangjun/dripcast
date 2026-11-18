import { useEffect, useState, type ReactNode } from "react";
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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

/** 화면 하단 고정 버튼 영역 (탭바 위) */
export function BottomCTA({ children }: { children: ReactNode }) {
  return <View style={s.cta}>{children}</View>;
}

/** 큰 왼쪽 정렬 타이틀 (네이티브 헤더 대신) */
export function ScreenTitle({ title, subtitle, right, onBack }: { title: string; subtitle?: string; right?: ReactNode; onBack?: () => void }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: top + space.lg, paddingHorizontal: space.xl, paddingBottom: space.lg, flexDirection: "row", alignItems: "flex-end" }}>
      <View style={{ flex: 1, gap: space.xs }}>
        {onBack && (
          <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="뒤로" style={{ alignSelf: "flex-start", marginLeft: -4 }}>
            <SymbolView name="chevron.left" tintColor={color.text} size={22} />
          </Pressable>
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
  cta: { flexDirection: "row", gap: space.sm, paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: space.lg, backgroundColor: color.bg },
  notice: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.xxl },
  chip: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.grey50 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  choice: { paddingHorizontal: space.lg, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: color.grey100 },
  choiceOn: { backgroundColor: color.primary },
});
