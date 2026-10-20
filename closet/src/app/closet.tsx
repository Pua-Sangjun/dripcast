import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Image as RNImage, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { backfillCutouts, deleteItem, fetchCloset, fullImage, hasCleanPhoto, remainingToday, switchDisplay, type ClosetItem } from "../lib/closet";
import { clearDone, dismiss, enqueue, retry, useUploadJobs, type UploadJob } from "../lib/uploadQueue";
import { messageOf } from "../lib/errors";
import { BottomCTA, Button, Chip, ScreenTitle, Skeleton } from "../ui/components";
import { Wardrobe } from "../ui/Wardrobe";
import { AccountPanel } from "../ui/Login";
import { SymbolView } from "expo-symbols";
import { color, font, radius, space } from "../ui/theme";

const WARMTH = ["", "아주 얇아요", "얇아요", "보통 두께", "도톰해요", "아주 두꺼워요"];
const FORMALITY = ["", "아주 캐주얼", "캐주얼", "세미 캐주얼", "단정해요", "포멀해요"];
const MAX_PICK = 10;

export default function ClosetScreen() {
  const jobs = useUploadJobs();
  const [items, setItems] = useState<ClosetItem[] | null>(null);
  const [selected, setSelected] = useState<ClosetItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  // 처음 불러온 뒤에 생긴 옷 = 방금 추가된 옷 (등장 애니메이션용)
  const known = useRef<Set<string> | null>(null);
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());

  const reload = useCallback(
    () =>
      fetchCloset()
        .then((list) => {
          const ids = list.map((i) => i.id);
          if (known.current) {
            const fresh = ids.filter((id) => !known.current!.has(id));
            if (fresh.length) setFreshIds((prev) => new Set([...prev, ...fresh]));
          }
          known.current = new Set(ids);
          setItems(list);
          // 배경 지운 컷이 없는 옷은 기기에서 하나씩 채워 넣기
          backfillCutouts(list, (next) => setItems((prev) => prev?.map((i) => (i.id === next.id ? next : i)) ?? prev));
        })
        .catch((e) => setNotice(messageOf(e))),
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
      <ScreenTitle
        title="옷장"
        subtitle={items ? `${items.length}벌` : " "}
        right={
          <Pressable onPress={() => setAccountOpen(true)} hitSlop={8} style={s.account}>
            <SymbolView name="person.crop.circle" tintColor={color.grey600} size={28} />
          </Pressable>
        }
      />
      <Modal visible={accountOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setAccountOpen(false)}>
        <AccountPanel onClose={() => setAccountOpen(false)} />
      </Modal>

      <ScrollView contentContainerStyle={s.content}>
        {empty && (
          <Text style={[font.body, { color: color.grey600 }]}>
            {"아래 버튼으로 옷을 추가해보세요.\n바닥에 펼치거나 옷걸이에 걸어 찍으면 가장 잘 알아봐요"}
          </Text>
        )}
        {pending.length > 0 && <Uploads jobs={pending} />}
        <Wardrobe items={items} onPress={setSelected} freshIds={freshIds} />
      </ScrollView>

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
              <RNImage source={{ uri: j.uri }} style={[s.img, { opacity: 0.35 }]} resizeMode="cover" />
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
  const [full, setFull] = useState<{ key: string; uri: string; cacheKey: string } | null>(null);
  const item = p.item;

  // 썸네일을 먼저 보여주고, 원본 크기 이미지가 오면 교체
  const fullKey = item ? `${item.id}:${item.display}` : null;
  useEffect(() => {
    if (!item) return;
    let alive = true;
    const key = fullKey!;
    fullImage(item).then((f) => alive && f && setFull({ key, ...f }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey]);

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
              {item.imageUrl && (
                <Image
                  source={full?.key === fullKey ? full : { uri: item.imageUrl, cacheKey: item.imageKey }}
                  placeholder={{ uri: item.imageUrl, cacheKey: item.imageKey }}
                  cachePolicy="memory-disk"
                  contentFit="contain"
                  style={s.img}
                />
              )}
            </View>
            <Text style={font.heading}>{item.tags.name_ko ?? item.color}</Text>
            <View style={s.chips}>
              <Chip label={item.color} />
              <Chip label={WARMTH[item.warmth] ?? `두께 ${item.warmth}`} />
              <Chip label={FORMALITY[item.formality] ?? `포멀 ${item.formality}`} />
            </View>

            {hasCleanPhoto(item) && (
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

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.xxl },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  cell: { width: "31.8%", gap: space.xs },
  thumb: { width: "100%", aspectRatio: 1, borderRadius: radius.sm, backgroundColor: color.surface, overflow: "hidden" },
  img: { width: "100%", height: "100%" },
  account: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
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
