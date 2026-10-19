import { useEffect, useState } from "react";
import { Animated, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import type { ClosetItem } from "../lib/closet";
import { Skeleton } from "./components";
import { color, font, radius, space } from "./theme";

// 원목 옷장 색 — 앱 전체 톤(흰색·회색)을 해치지 않게 옅게
const wood = {
  frame: "#E6D6C1",
  inside: "#FBF7F1",
  rod: "#B9A386",
  shelf: "#EADCC8",
  shelfEdge: "#D8C5AB",
} as const;

const ITEM_W = 92;

type Props = {
  items: ClosetItem[] | null; // null = 불러오는 중
  onPress: (item: ClosetItem) => void;
};

export function Wardrobe({ items, onPress }: Props) {
  const by = (c: ClosetItem["category"]) => items?.filter((i) => i.category === c) ?? null;
  const accessories = by("accessory");

  return (
    <View style={s.frame}>
      <View style={s.inside}>
        <Rail label="아우터" items={by("outer")} onPress={onPress} />
        <Rail label="상의" items={by("top")} onPress={onPress} />
        <Shelf label="하의" items={by("bottom")} onPress={onPress} />
        <Shelf label="신발" items={by("shoes")} onPress={onPress} small />
        {!!accessories?.length && <Shelf label="액세서리" items={accessories} onPress={onPress} small />}
      </View>
      {/* 옷장 다리 */}
      <View style={s.legs}>
        <View style={s.leg} />
        <View style={s.leg} />
      </View>
    </View>
  );
}

/** 봉에 옷걸이로 걸린 줄 (아우터·상의) */
function Rail({ label, items, onPress }: { label: string; items: ClosetItem[] | null; onPress: Props["onPress"] }) {
  return (
    <View style={s.block}>
      <SectionLabel label={label} count={items?.length} />
      <View>
        <View style={s.rod} />
        {items?.length ? (
          <FlatList
            horizontal
            data={items}
            keyExtractor={(i) => i.id}
            renderItem={({ item, index }) => <Hanging index={index} item={item} onPress={() => onPress(item)} />}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.row}
            initialNumToRender={5}
            windowSize={5}
          />
        ) : items === null ? (
          <ScrollView horizontal scrollEnabled={false} contentContainerStyle={s.row}>
            {[0, 1, 2].map((n) => <Hanging key={n} index={n} />)}
          </ScrollView>
        ) : (
          <EmptySlot />
        )}
      </View>
    </View>
  );
}

/** 옷걸이 + 옷. 처음 나타날 때 살짝 흔들리다 멈춤 */
function Hanging({ item, index, onPress }: { item?: ClosetItem; index: number; onPress?: () => void }) {
  const [swing] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Animated.spring(swing, { toValue: 0, delay: index * 60, useNativeDriver: true, stiffness: 120, damping: 6 }).start();
  }, [swing, index]);
  const rotate = swing.interpolate({ inputRange: [-1, 1], outputRange: ["-6deg", "6deg"] });

  return (
    <Pressable onPress={onPress} disabled={!item}>
      <Animated.View style={[s.hanging, { transform: [{ rotate }] }]}>
        <SymbolView name="hanger" tintColor={color.grey500} size={30} style={s.hanger} />
        {item ? (
          <Garment item={item} height={ITEM_W * 1.15} />
        ) : (
          <Skeleton style={{ width: ITEM_W, height: ITEM_W * 1.15, borderRadius: radius.sm }} />
        )}
      </Animated.View>
    </Pressable>
  );
}

/** 선반에 놓인 줄 (하의·신발) */
function Shelf({ label, items, onPress, small }: { label: string; items: ClosetItem[] | null; onPress: Props["onPress"]; small?: boolean }) {
  const size = small ? ITEM_W * 0.75 : ITEM_W;
  return (
    <View style={s.block}>
      <SectionLabel label={label} count={items?.length} />
      {items?.length ? (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(i) => i.id}
          renderItem={({ item }) => (
            <Pressable onPress={() => onPress(item)}>
              <Garment item={item} height={size} width={size} />
            </Pressable>
          )}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[s.row, s.shelfRow]}
          initialNumToRender={5}
          windowSize={5}
        />
      ) : items === null ? (
        <View style={[s.row, s.shelfRow, { flexDirection: "row" }]}>
          {[0, 1].map((n) => <Skeleton key={n} style={{ width: size, height: size, borderRadius: radius.sm }} />)}
        </View>
      ) : (
        <EmptySlot />
      )}
      <View style={s.shelf} />
    </View>
  );
}

/** 배경 지운 컷은 그대로, 원본 사진은 작은 카드로 */
function Garment({ item, height, width = ITEM_W }: { item: ClosetItem; height: number; width?: number }) {
  const cutout = item.display === "product" && !!item.cutout_path;
  return (
    <View style={[{ width, height }, !cutout && s.photoCard]}>
      {item.imageUrl && (
        <Image
          source={{ uri: item.imageUrl, cacheKey: item.imageKey }}
          cachePolicy="memory-disk"
          contentFit={cutout ? "contain" : "cover"}
          transition={150}
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </View>
  );
}

/** 빈 칸: 작게 한 줄만 */
function EmptySlot() {
  return <Text style={[font.caption, s.empty]}>아직 없어요</Text>;
}

function SectionLabel({ label, count }: { label: string; count?: number }) {
  return (
    <Text style={[font.caption, s.label]}>
      {label}{count ? ` ${count}` : ""}
    </Text>
  );
}

const s = StyleSheet.create({
  frame: { backgroundColor: wood.frame, borderRadius: radius.lg, padding: 10, paddingBottom: 0 },
  inside: { backgroundColor: wood.inside, borderRadius: radius.md, paddingVertical: space.lg, gap: space.xl, overflow: "hidden" },
  legs: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: space.xl, height: 14 },
  leg: { width: 18, height: 14, backgroundColor: wood.frame, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
  block: { gap: space.xs },
  label: { paddingHorizontal: space.lg, color: color.grey600 },
  rod: { position: "absolute", top: 7, left: space.sm, right: space.sm, height: 6, borderRadius: radius.pill, backgroundColor: wood.rod },
  row: { paddingHorizontal: space.lg, gap: space.md, alignItems: "flex-end" },
  hanging: { alignItems: "center", transformOrigin: "top" },
  hanger: { width: 30, height: 30, marginBottom: -6 },
  shelfRow: { paddingTop: space.xs, minHeight: 40 },
  shelf: { height: 10, marginHorizontal: space.sm, borderRadius: 3, backgroundColor: wood.shelf, borderBottomWidth: 3, borderBottomColor: wood.shelfEdge },
  empty: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm, color: color.grey400 },
  photoCard: { borderRadius: radius.sm, overflow: "hidden", backgroundColor: color.surface },
});
