import { useEffect, useState } from "react";
import { Animated, Image as RNImage, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import type { RecItem } from "../lib/recommend";
import { shownPath } from "../lib/closet";
import { silhouetteImage, type Profile } from "../lib/profile";
import { radius } from "./theme";

// 실루엣 이미지(300×640) 기준 옷 위치 (비율). 실루엣들은 같은 틀로 잘라서 공통으로 씀
const SLOTS: Record<"outer" | "top" | "bottom" | "shoes", { top: number; height: number; width: number }> = {
  outer: { top: 0.18, height: 0.42, width: 0.86 },  // 상의 뒤로 소매·끝단이 보이게 조금 크게
  top: { top: 0.2, height: 0.36, width: 0.7 },
  bottom: { top: 0.5, height: 0.42, width: 0.52 },
  shoes: { top: 0.9, height: 0.1, width: 0.46 },
};
// 그리는 순서: 뒤 → 앞
const LAYERS = ["outer", "bottom", "top", "shoes"] as const;

/** 배경 지운 옷이 있어야 자연스러움 → 상의·하의 둘 다 컷이 있을 때만 사용 */
export const canDress = (items: RecItem[]) =>
  (["top", "bottom"] as const).every((c) =>
    items.some((i) => i.category === c && i.display === "product" && !!i.cutout_path));

/** 실루엣 위에 오늘의 코디를 겹쳐 입힘. 옷이 위에서부터 차례로 톡톡 입혀짐 */
export function OutfitDoll({ items, profile, width }: { items: RecItem[]; profile: Profile; width: number }) {
  const height = (width * 640) / 300;
  return (
    <View style={{ width, height, alignSelf: "center" }}>
      <RNImage source={silhouetteImage(profile.body_set, profile.silhouette)} style={StyleSheet.absoluteFill} resizeMode="contain" />
      {LAYERS.map((cat, n) => {
        const item = items.find((i) => i.category === cat);
        if (!item?.imageUrl) return null;
        const slot = SLOTS[cat];
        return (
          <Layer key={item.id} index={n} style={{
            position: "absolute",
            top: slot.top * height,
            height: slot.height * height,
            width: slot.width * width,
            left: ((1 - slot.width) / 2) * width,
          }}>
            <Image
              source={{ uri: item.imageUrl, cacheKey: shownPath(item) }}
              cachePolicy="memory-disk"
              contentFit="contain"
              contentPosition="top"
              style={{ width: "100%", height: "100%", borderRadius: radius.sm }}
            />
          </Layer>
        );
      })}
    </View>
  );
}

function Layer({ index, style, children }: { index: number; style: object; children: React.ReactNode }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(t, { toValue: 1, delay: 120 * index, useNativeDriver: true, stiffness: 180, damping: 12 }).start();
  }, [t, index]);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] });
  return <Animated.View style={[style, { opacity: t, transform: [{ translateY }] }]}>{children}</Animated.View>;
}
