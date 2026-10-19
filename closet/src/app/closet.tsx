import { useCallback, useEffect, useState } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { deleteItem, fetchCloset, remainingToday, switchDisplay, type ClosetItem } from "../lib/closet";
import { clearDone, dismiss, enqueue, retry, useUploadJobs, type UploadJob } from "../lib/uploadQueue";
import { messageOf } from "../lib/errors";
import { BottomCTA, Button, Chip, Notice, ScreenTitle, Skeleton } from "../ui/components";
import { color, font, radius, space } from "../ui/theme";

const SECTIONS: { key: ClosetItem["category"]; label: string }[] = [
  { key: "outer", label: "아우터" },
  { key: "top", label: "상의" },
  { key: "bottom", label: "하의" },
  { key: "shoes", label: "신발" },
  { key: "accessory", label: "액세서리" },
];
const WARMTH = ["", "아주 얇아요", "얇아요", "보통 두께", "도톰해요", "아주 두꺼워요"];
const FORMALITY = ["", "아주 캐주얼", "캐주얼", "세미 캐주얼", "단정해요", "포멀해요"];
const MAX_PICK = 10;

export default function ClosetScreen() {
  const jobs = useUploadJobs();
  const [items, setItems] = useState<ClosetItem[] | null>(null);
  const [selected, setSelected] = useState<ClosetItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(
    () => fetchCloset().then(setItems).catch((e) => setNotice(messageOf(e))),
    [],
  );

  // 탭에 들어올 때마다 새로고침
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  // 등록이 끝날 때마다 목록 반영 후 완료된 작업 정리
  const doneCount = jobs.filter((j) => j.status === "done").length;
  useEffect(() => {
    if (doneCount === 0) return;
    reload().then(clearDone);
  }, [doneCount, reload]);

  const pending = jobs.filter((j) => j.status !== "done");

  const pick = async (fromCamera: boolean) => {
    setNotice(null);
    const left = (await remainingToday()) - pending.filter((j) => j.status !== "failed").length;
    if (left <= 0) {
      setNotice("오늘은 더 추가할 수 없어요. 내일 다시 추가해주세요");
      return;
    }

    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setNotice(fromCamera ? "설정에서 카메라 접근을 허용해주세요" : "설정에서 사진 접근을 허용해주세요");
      return;
    }

    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 1,
          allowsMultipleSelection: true,
          orderedSelection: true,
          selectionLimit: Math.min(MAX_PICK, left),
        });
    if (res.canceled) return;
    enqueue(res.assets.map((a) => a.uri));
  };

  const empty = items !== null && items.length === 0 && pending.length === 0;

  return (
    <View style={s.screen}>
      <ScreenTitle title="옷장" subtitle={items ? `${items.length}벌` : " "} />

      {empty ? (
        <Notice title="옷장이 비어 있어요" description={"바닥에 펼치거나 옷걸이에 걸어서 찍으면\n가장 잘 알아봐요. 여러 장도 한 번에 고를 수 있어요"} />
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          {pending.length > 0 && <Uploads jobs={pending} />}

          {items === null ? (
            <GridSkeleton />
          ) : (
            SECTIONS.map(({ key, label }) => {
              const list = items.filter((i) => i.category === key);
              if (!list.length) return null;
              return (
                <View key={key} style={s.section}>
                  <Text style={font.label}>{label} <Text style={font.caption}>{list.length}</Text></Text>
                  <View style={s.grid}>
                    {list.map((i) => (
                      <Pressable key={i.id} style={s.cell} onPress={() => setSelected(i)}>
                        <View style={s.thumb}>
                          {i.imageUrl && <Image source={{ uri: i.imageUrl }} style={s.img} resizeMode="contain" />}
                        </View>
                        <Text style={[font.caption, { color: color.grey800 }]} numberOfLines={1}>
                          {i.tags.name_ko ?? i.color}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {!!notice && <Text style={s.notice}>{notice}</Text>}
      <BottomCTA>
        <Button label="앨범에서 선택" variant="secondary" onPress={() => pick(false)} />
        <Button label="촬영하기" onPress={() => pick(true)} />
      </BottomCTA>

      <ItemSheet
        item={selected}
        onClose={() => setSelected(null)}
        onChanged={(next) => {
          setSelected(next);
          setItems((prev) => prev?.map((i) => (i.id === next.id ? next : i)) ?? prev);
        }}
        onDeleted={(id) => {
          setSelected(null);
          setItems((prev) => prev?.filter((i) => i.id !== id) ?? prev);
        }}
      />
    </View>
  );
}

function Uploads({ jobs }: { jobs: UploadJob[] }) {
  return (
    <View style={s.grid}>
      {jobs.map((j) =>
        j.status === "failed" ? (
          <View key={j.key} style={s.cell}>
            <View style={[s.thumb, s.failedThumb]}>
              <Image source={{ uri: j.uri }} style={[s.img, { opacity: 0.35 }]} resizeMode="cover" />
            </View>
            <View style={s.failedActions}>
              <Pressable onPress={() => retry(j.key)} hitSlop={8}>
                <Text style={[font.caption, { color: color.text, fontWeight: "600" }]}>다시 시도</Text>
              </Pressable>
              <Pressable onPress={() => dismiss(j.key)} hitSlop={8}>
                <Text style={font.caption}>지우기</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          // 처리 중: 완성될 자리에 그대로 스켈레톤
          <View key={j.key} style={s.cell}>
            <Skeleton style={{ width: "100%", aspectRatio: 1, borderRadius: radius.sm }} />
            <Skeleton style={{ width: "70%", height: 12, borderRadius: radius.sm }} />
          </View>
        ),
      )}
    </View>
  );
}

function ItemSheet(p: {
  item: ClosetItem | null;
  onClose: () => void;
  onChanged: (item: ClosetItem) => void;
  onDeleted: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const item = p.item;

  const change = async (display: "product" | "original") => {
    if (!item || item.display === display) return;
    setBusy(true);
    setError(null);
    try {
      p.onChanged(await switchDisplay(item, display));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    if (!item) return;
    Alert.alert("옷장에서 뺄까요?", item.tags.name_ko, [
      { text: "취소", style: "cancel" },
      {
        text: "빼기",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await deleteItem(item);
            p.onDeleted(item.id);
          } catch (e) {
            setError(messageOf(e));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <Modal visible={!!item} animationType="slide" presentationStyle="pageSheet" onRequestClose={p.onClose}>
      {item && (
        <View style={s.sheet}>
          <View style={s.sheetBody}>
            <View style={s.sheetImg}>
              {item.imageUrl && <Image source={{ uri: item.imageUrl }} style={s.img} resizeMode="contain" />}
            </View>
            <Text style={font.heading}>{item.tags.name_ko ?? item.color}</Text>
            <View style={s.chips}>
              <Chip label={item.color} />
              <Chip label={WARMTH[item.warmth] ?? `두께 ${item.warmth}`} />
              <Chip label={FORMALITY[item.formality] ?? `포멀 ${item.formality}`} />
            </View>

            {item.product_path && (
              <View style={s.segment}>
                {(["product", "original"] as const).map((d) => (
                  <Pressable key={d} style={[s.segmentItem, item.display === d && s.segmentOn]} onPress={() => change(d)} disabled={busy}>
                    <Text style={[font.label, { fontSize: 14, color: item.display === d ? color.text : color.grey500 }]}>
                      {d === "product" ? "정리된 사진" : "원본"}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            {!!error && <Text style={[font.caption, { color: color.danger }]}>{error}</Text>}
          </View>

          <BottomCTA>
            <Button label="옷장에서 빼기" variant="secondary" onPress={remove} disabled={busy} />
            <Button label="닫기" onPress={p.onClose} />
          </BottomCTA>
        </View>
      )}
    </Modal>
  );
}

function GridSkeleton() {
  return (
    <View style={s.grid}>
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <View key={n} style={s.cell}>
          <Skeleton style={{ width: "100%", aspectRatio: 1 }} />
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.xxl },
  section: { gap: space.md },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  cell: { width: "31.8%", gap: space.xs },
  thumb: { width: "100%", aspectRatio: 1, borderRadius: radius.sm, backgroundColor: color.surface, overflow: "hidden" },
  img: { width: "100%", height: "100%" },
  failedThumb: { borderWidth: 1, borderColor: color.danger },
  failedActions: { flexDirection: "row", justifyContent: "space-between" },
  notice: { ...font.caption, color: color.danger, textAlign: "center", paddingHorizontal: space.xl },
  sheet: { flex: 1, backgroundColor: color.bg },
  sheetBody: { flex: 1, padding: space.xl, gap: space.lg },
  sheetImg: { width: "100%", aspectRatio: 1, borderRadius: radius.lg, backgroundColor: color.surface, overflow: "hidden" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  segment: { flexDirection: "row", padding: 4, borderRadius: radius.md, backgroundColor: color.grey100 },
  segmentItem: { flex: 1, alignItems: "center", paddingVertical: space.sm, borderRadius: radius.sm },
  segmentOn: { backgroundColor: color.bg },
});
