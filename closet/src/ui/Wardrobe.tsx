import { useEffect, useState, type ReactNode } from "react";
import { Animated, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import type { ClosetItem } from "../lib/closet";
import { Skeleton } from "./components";
import { color, font, radius, space } from "./theme";

// 깔끔한 바탕(흰 배경·얇은 선) + 귀여움은 작은 움직임으로
const ITEM_W = 92;
const HANGER = 30;
const HANGER_HEAVY = 36; // 두꺼운 옷걸이는 어깨 폭이 넓음
const WOOD = "#A9825C";

type Theme = { rod: string; shelf: string };

type Props = {
  items: ClosetItem[] | null; // null = 불러오는 중
  theme?: Theme; // 계절 색 (봉·선반)
  onPress: (item: ClosetItem) => void;
  freshIds?: Set<string>; // 방금 추가된 옷 → 등장 애니메이션
};

export function Wardrobe({ items, onPress, freshIds, theme }: Props) {
  const by = (c: ClosetItem["category"]) => items?.filter((i) => i.category === c) ?? null;
  const accessories = by("accessory");

  return (
    <View style={s.wardrobe}>
      <Rail label="아우터" items={by("outer")} onPress={onPress} freshIds={freshIds} theme={theme} />
      <Rail label="상의" items={by("top")} onPress={onPress} freshIds={freshIds} theme={theme} />
      <Shelf label="하의" items={by("bottom")} onPress={onPress} freshIds={freshIds} theme={theme} />
      <Shelf label="신발" items={by("shoes")} onPress={onPress} freshIds={freshIds} theme={theme} small />
      {!!accessories?.length && <Shelf label="액세서리" items={accessories} onPress={onPress} freshIds={freshIds} theme={theme} small />}
    </View>
  );
}

/** 봉에 옷걸이로 걸린 줄 (아우터·상의) */
function Rail({ label, items, onPress, freshIds, theme }: { label: string; items: ClosetItem[] | null; onPress: Props["onPress"]; freshIds?: Set<string>; theme?: Theme }) {
  return (
    <View style={s.block}>
      <SectionLabel label={label} count={items?.length} />
      <View style={s.bleed}>
        <View style={[s.rod, theme && { backgroundColor: theme.rod }]} />
        {items?.length ? (
          <FlatList
            horizontal
            data={items}
            keyExtractor={(i) => i.id}
            renderItem={({ item, index }) => (
              <Hanging index={index} item={item} fresh={freshIds?.has(item.id)} onPress={() => onPress(item)} />
            )}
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
          <EmptyRail />
        )}
      </View>
    </View>
  );
}

// 코트·무스탕·패딩처럼 무거운 아우터는 어깨가 처지지 않게 두꺼운 나무 옷걸이 (봄버처럼 애매한 건 두께로 판단)
const HEAVY = /coat|mustang|shearling|puffer|padding|parka|코트|무스탕|시어링|패딩|파카/i;
const isHeavy = (i: ClosetItem) =>
  i.category === "outer" && (i.warmth >= 4 || HEAVY.test(`${i.tags.type ?? ""} ${i.tags.name_ko ?? ""}`));

/** 옷걸이 + 옷. 나타날 때·누를 때 살랑 흔들림. 새 옷은 위에서 툭 떨어져 걸림 */
function Hanging({ item, index, fresh, onPress }: { item?: ClosetItem; index: number; fresh?: boolean; onPress?: () => void }) {
  const [swing] = useState(() => new Animated.Value(1));
  const [drop] = useState(() => new Animated.Value(fresh ? 1 : 0));
  const settle = (delay = 0) =>
    Animated.spring(swing, { toValue: 0, delay, useNativeDriver: true, stiffness: 120, damping: 6 }).start();
  useEffect(() => {
    if (fresh) {
      Animated.spring(drop, { toValue: 0, useNativeDriver: true, stiffness: 160, damping: 12 }).start();
      swing.setValue(1.6); // 떨어진 반동으로 더 크게 흔들림
    }
    settle(fresh ? 120 : index * 60);
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const rotate = swing.interpolate({ inputRange: [-2, 2], outputRange: ["-12deg", "12deg"] });
  const translateY = drop.interpolate({ inputRange: [0, 1], outputRange: [0, -60] });
  const opacity = drop.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 0.6, 0] });

  const press = () => {
    swing.setValue(0.8);
    settle();
    onPress?.();
  };

  return (
    <Pressable onPress={press} disabled={!item} accessibilityRole="button" accessibilityLabel={item ? itemLabel(item) : undefined} accessible={!!item}>
      <Animated.View style={[s.hanging, { opacity, transform: [{ translateY }, { rotate }] }]}>
        {item && isHeavy(item) ? (
          <SymbolView name="hanger" weight="heavy" tintColor={WOOD} size={HANGER_HEAVY} style={s.hangerHeavy} />
        ) : (
          <SymbolView name="hanger" tintColor={color.grey400} size={HANGER} style={s.hanger} />
        )}
        {item ? (
          <Garment item={item} height={ITEM_W * 1.15} hanging />
        ) : (
          <Skeleton style={{ width: ITEM_W, height: ITEM_W * 1.15, borderRadius: radius.sm }} />
        )}
      </Animated.View>
    </Pressable>
  );
}

const itemLabel = (i: ClosetItem) => `${i.tags.name_ko ?? i.color}, 자세히 보기`;

/** 빈 봉: 빈 옷걸이 하나가 천천히 흔들림 */
function EmptyRail() {
  const [swing] = useState(() => new Animated.Value(-1));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(swing, { toValue: 1, duration: 1600, useNativeDriver: true }),
        Animated.timing(swing, { toValue: -1, duration: 1600, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [swing]);
  const rotate = swing.interpolate({ inputRange: [-1, 1], outputRange: ["-5deg", "5deg"] });

  return (
    <View style={[s.row, s.emptyRail]}>
      <Animated.View style={[s.hanging, { transform: [{ rotate }] }]}>
        <SymbolView name="hanger" tintColor={color.grey200} size={HANGER} style={s.hanger} />
      </Animated.View>
      <Text style={[font.caption, s.emptyRailText, { color: color.grey500 }]}>아직 없어요</Text>
    </View>
  );
}

/** 선반 줄 (하의·신발): 옅은 회색 판 위에 놓임 */
function Shelf({ label, items, onPress, small, freshIds, theme }: { label: string; items: ClosetItem[] | null; onPress: Props["onPress"]; small?: boolean; freshIds?: Set<string>; theme?: Theme }) {
  const size = small ? ITEM_W * 0.75 : ITEM_W;
  return (
    <View style={s.block}>
      <SectionLabel label={label} count={items?.length} />
      <View style={[s.shelf, theme && { backgroundColor: theme.shelf }]}>
        {items?.length ? (
          <FlatList
            horizontal
            data={items}
            keyExtractor={(i) => i.id}
            renderItem={({ item }) => (
              <Pressable onPress={() => onPress(item)} accessibilityRole="button" accessibilityLabel={itemLabel(item)}>
                <Pop fresh={freshIds?.has(item.id)}>
                  <Garment item={item} height={size} width={size} />
                </Pop>
              </Pressable>
            )}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.shelfRow}
            initialNumToRender={5}
            windowSize={5}
          />
        ) : items === null ? (
          <View style={[s.shelfRow, { flexDirection: "row" }]}>
            {[0, 1].map((n) => <Skeleton key={n} style={{ width: size, height: size, borderRadius: radius.sm }} />)}
          </View>
        ) : (
          <Text style={[font.caption, s.emptyShelf]}>아직 없어요</Text>
        )}
      </View>
    </View>
  );
}

/** 새로 놓인 옷: 뿅 하고 커지며 등장 */
function Pop({ fresh, children }: { fresh?: boolean; children: ReactNode }) {
  const [scale] = useState(() => new Animated.Value(fresh ? 0.4 : 1));
  useEffect(() => {
    if (fresh) Animated.spring(scale, { toValue: 1, useNativeDriver: true, stiffness: 220, damping: 11 }).start();
  }, [fresh, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

/** 배경 지운 컷은 그림자와 함께 그대로, 원본 사진은 작은 카드로 */
function Garment({ item, height, width = ITEM_W, hanging }: { item: ClosetItem; height: number; width?: number; hanging?: boolean }) {
  const cutout = item.display === "product" && !!item.cutout_path;
  return (
    <View style={[{ width, height }, cutout ? s.cutoutShadow : s.photoCard]}>
      {item.imageUrl && (
        <Image
          source={{ uri: item.imageUrl, cacheKey: item.imageKey }}
          cachePolicy="memory-disk"
          contentFit={cutout ? "contain" : "cover"}
          // 봉에 건 옷은 위쪽 맞춤: 가로로 넓은 옷도 옷걸이 바로 아래에 붙음 (가운데 맞춤이면 옷걸이와 옷 사이가 뜸)
          contentPosition={hanging ? "top" : "center"}
          transition={150}
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </View>
  );
}

function SectionLabel({ label, count }: { label: string; count?: number }) {
  return (
    <Text style={font.label}>
      {label}
      {!!count && <Text style={font.caption}>  {count}</Text>}
    </Text>
  );
}

const s = StyleSheet.create({
  wardrobe: { gap: space.xxl },
  block: { gap: space.md },
  // 가로 스크롤은 화면 끝까지 (부모 좌우 여백 상쇄)
  bleed: { marginHorizontal: -space.xl },
  // 봉은 화면 끝까지: 옷이 가로로 스크롤돼도 보이는 옷걸이는 항상 봉에 걸려 있게
  rod: { position: "absolute", top: 8, left: 0, right: 0, height: 3, backgroundColor: color.grey200 },
  row: { paddingHorizontal: space.xl, gap: space.md, alignItems: "flex-start" },
  hanging: { alignItems: "center", transformOrigin: "top" },
  hanger: { width: HANGER, height: HANGER, marginBottom: -6 },
  hangerHeavy: { width: HANGER_HEAVY, height: HANGER_HEAVY, marginBottom: -8 },
  // 문구는 봉 아래(옷걸이 몸통 높이)에
  emptyRail: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, paddingBottom: space.xs },
  emptyRailText: { marginTop: 18 },
  shelf: { borderRadius: radius.md, backgroundColor: color.grey50, overflow: "visible" },
  shelfRow: { padding: space.md, gap: space.md },
  emptyShelf: { padding: space.lg, color: color.grey500 },
  cutoutShadow: { shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 4 } },
  photoCard: { borderRadius: radius.sm, overflow: "hidden", backgroundColor: color.surface },
});
