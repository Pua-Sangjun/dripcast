// 마이페이지·설정의 목록 줄 (회색 상자 묶음 + 눌러서 들어가는 줄 + 켜고 끄는 줄)
import { useEffect, useState, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { color, font, radius, space } from "./theme";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[font.caption, { paddingHorizontal: space.xs }]}>{title}</Text>
      <View style={s.section}>{children}</View>
    </View>
  );
}

export function Row({ label, value, onPress, muted }: { label: string; value?: string; onPress: () => void; muted?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: color.grey100 }]}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
    >
      <Text style={[font.label, { flex: 1, fontWeight: "500", color: muted ? color.grey500 : color.text }]}>{label}</Text>
      {/* 긴 값(내 스타일 문장)은 줄임표로: 라벨 자리를 밀어내지 않게 최대 60% */}
      {!!value && <Text style={[font.label, { fontWeight: "500", color: color.grey500, flexShrink: 1, maxWidth: "60%" }]} numberOfLines={1}>{value}</Text>}
      <SymbolView name="chevron.right" tintColor={color.grey400} size={13} />
    </Pressable>
  );
}

/**
 * 켜고 끄는 줄. iOS 기본 토글(Switch)은 iOS 26에서 크기가 바뀌었는데 React Native가 예전 크기로 자리를 잡아
 * 줄 위쪽으로 밀려 그려짐 → 크기를 직접 정한 토글. 줄 전체를 눌러도 바뀜
 */
export function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  const [x] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    Animated.spring(x, { toValue: value ? 1 : 0, useNativeDriver: true, stiffness: 320, damping: 26 }).start();
  }, [value, x]);
  return (
    <Pressable
      onPress={() => onChange(!value)}
      style={s.row}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
    >
      <Text style={[font.label, { flex: 1, fontWeight: "500", color: color.text }]}>{label}</Text>
      <View style={[s.track, { backgroundColor: value ? color.primary : color.grey200 }]}>
        <Animated.View style={[s.thumb, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, TRACK_W - THUMB - 4] }) }] }]} />
      </View>
    </Pressable>
  );
}
const TRACK_W = 48;
const THUMB = 24;

const s = StyleSheet.create({
  section: { borderRadius: radius.md, backgroundColor: color.grey50, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, height: 54 },
  track: { width: TRACK_W, height: THUMB + 4, borderRadius: (THUMB + 4) / 2, padding: 2 },
  thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: "#FFFFFF", shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
});
