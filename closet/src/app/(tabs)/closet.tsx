import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Image as RNImage, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { SymbolView } from "expo-symbols";
import {
  backfillCutouts, deleteItem, fetchCloset, fullImage, remainingToday, shownPath, updateItem,
  type ClosetItem, type ItemEdit,
} from "../../lib/closet";
import { clearDone, dismiss, enqueue, retry, useUploadJobs, type UploadJob } from "../../lib/uploadQueue";
import { NAME_MAX, fetchProductPage, productPage, splitProductTitle } from "../../lib/registerGarment";
import { messageOf } from "../../lib/errors";
import { confirm, toast, toastError } from "../../lib/feedback";
import { haptic } from "../../lib/haptics";
import { askPickPermission } from "../../lib/permissions";
import { ItemFacts, hasWarmth } from "../../ui/ItemFacts";
import { AddDemo, Highlight, TourCard } from "../../ui/Onboarding";
import { shouldShowAddDemo, tourNext, useTourStep } from "../../lib/onboarding";
import { BottomCTA, Button, Choices, Field, ScreenTitle, Skeleton } from "../../ui/components";
import { Wardrobe } from "../../ui/Wardrobe";
import { SeasonalPile, type Viewport } from "../../ui/SeasonalDrift";
import { SEASON_THEME, inSeason, seasonOf, type Season } from "../../lib/season";
import { loadTodayWeather } from "../../lib/recommend";
import { useIsAdmin } from "../../lib/account";
import { color, font, radius, space } from "../../ui/theme";

const MAX_PICK = 10;

export default function ClosetScreen() {
  const jobs = useUploadJobs();
  const [items, setItems] = useState<ClosetItem[] | null>(null);
  const [selected, setSelected] = useState<ClosetItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);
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
          setSelected((prev) => (prev && list.find((i) => i.id === prev.id)) ?? prev); // 열린 상세도 바뀐 사진으로
          // 배경 지운 컷이 없는 옷은 기기에서 하나씩 채워 넣기
          backfillCutouts(list, (next) => setItems((prev) => prev?.map((i) => (i.id === next.id ? next : i)) ?? prev));
          return list;
        })
        .catch((e) => toastError(messageOf(e))),
    [],
  );

  // 탭에 들어올 때마다 새로고침.
  // 오늘의 추천에서 옷을 누르면 /closet?item=<id>로 오고, 목록을 받은 뒤 그 옷 상세를 엶 (연 다음 주소에서 지움)
  const { item: openId } = useLocalSearchParams<{ item?: string }>();
  useFocusEffect(useCallback(() => {
    reload().then((list) => {
      if (!openId) return;
      const found = list?.find((i) => i.id === openId);
      if (found) setSelected(found);
      router.setParams({ item: undefined });
    });
  }, [reload, openId]));

  // 등록이 끝날 때마다 목록 반영 후 완료된 작업 정리
  const doneCount = jobs.filter((j) => j.status === "done").length;
  useEffect(() => {
    if (doneCount === 0) return;
    reload().then(clearDone);
  }, [doneCount, reload]);

  // 서버는 등록 응답 뒤 몇 초 동안 컷을 검증해서, 사람·그림자가 남았으면 상품컷으로 바꿈 → 결과가 올 때까지 다시 받아옴
  const verifying = !!items?.some((i) => freshIds.has(i.id) && !i.tags.cutout_check);
  const polls = useRef(0);
  useEffect(() => {
    if (!verifying) {
      polls.current = 0;
      return;
    }
    if (polls.current >= 10) return; // 검증이 실패해 결과가 안 오는 옷 때문에 계속 돌지 않게 (약 40초)
    const t = setTimeout(() => {
      polls.current++;
      reload();
    }, 4000);
    return () => clearTimeout(t);
  }, [verifying, items, reload]);

  const pending = jobs.filter((j) => j.status !== "done");

  // 옷장 탭을 보고 있을 때만 더미 위로 잎이 떨어짐 (다른 탭에선 멈춰서 배터리 아끼기)
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const viewport = useRef<Viewport>({ y: 0, h: 0 }); // 지금 보고 있는 화면 (더미 위 잎이 화면 맨 위부터 떨어지게)
  const [burstKey, setBurstKey] = useState(0); // 새로고침할 때마다 잎이 한꺼번에 몇 장 떨어짐
  const refresh = async () => {
    setBurstKey((k) => k + 1);
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  // 첫 로그인 안내(1·2단계)와, 처음 "앨범에서 선택"·"링크로 추가"를 누를 때의 시연
  const step = useTourStep();
  const [demo, setDemo] = useState<"album" | "link" | null>(null);
  const afterDemo = useRef<(() => void) | null>(null);
  const withDemo = async (kind: "album" | "link", action: () => void) => {
    if (!(await shouldShowAddDemo(kind))) return action();
    afterDemo.current = action;
    setDemo(kind);
  };

  const pick = async (fromCamera: boolean, title?: string) => {
    const left = (await remainingToday()) - pending.filter((j) => j.status !== "failed").length;
    if (left <= 0) {
      toast("오늘은 여기까지 추가할 수 있어요. 내일 또 넣어주세요", "info");
      return;
    }
    if (!(await askPickPermission(fromCamera ? "camera" : "photos"))) return;

    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 1,
          allowsMultipleSelection: !title, // 상품명을 적었으면 그 옷 사진 한 장만
          orderedSelection: true,
          selectionLimit: title ? 1 : Math.min(MAX_PICK, left),
        });
    if (res.canceled) return;
    enqueue(res.assets.map((a) => a.uri), title);
  };

  // 링크면 상품 페이지의 사진·이름으로 바로 등록, 상품명이면 앨범에서 사진 한 장을 골라 그 이름으로
  const addByText = () =>
    Alert.prompt("링크나 상품명으로 추가", "상품 링크를 붙여넣으면 사진과 이름을 가져와요.\n상품명만 적으면 사진은 앨범에서 골라요.", async (text) => {
      const input = text.trim();
      if (!input) return;
      // 쇼핑몰 앱의 "공유 → 복사"는 "[무신사] 상품명 https://…"처럼 글자 뒤에 링크가 붙어 와서, 글 안에서 링크를 찾음
      const url = input.match(/https?:\/\/\S+/i)?.[0];
      const rest = url ? input.replace(url, "").replace(/^\s*\[[^\]]*\]\s*/, "").trim() : input; // 앞의 [쇼핑몰명]은 뗌
      if (!url) return pick(false, input);
      if ((await remainingToday()) - pending.filter((j) => j.status !== "failed").length <= 0) {
        toast("오늘은 여기까지 추가할 수 있어요. 내일 또 넣어주세요", "info");
        return;
      }
      try {
        const page = await fetchProductPage(url);
        enqueue([page.uri], page.title ?? (rest || undefined), page.fabric);
      } catch {
        // 사진을 막아 둔 쇼핑몰(네이버 스마트스토어 등): 이유를 먼저 보여주고, 이름은 살려서 앨범에서 사진만 고르게
        // (토스트 뒤에 바로 앨범을 열면 안내가 가려져서 왜 앨범이 떴는지 모름)
        const ok = await confirm({
          title: "이 쇼핑몰은 사진을 가져올 수 없어요",
          message: "상품 사진을 저장하거나 캡처해서 앨범에서 골라주세요",
          confirmLabel: "앨범에서 고르기",
        });
        if (ok) pick(false, rest || undefined);
      }
    });

  // 시트 위에 시트를 못 띄우므로: 상세를 닫고 → 확인 시트 → 취소하면 상세를 다시 열기
  const remove = (item: ClosetItem) => {
    setSelected(null);
    setTimeout(async () => {
      const ok = await confirm({
        title: "옷장에서 뺄까요?",
        message: `${item.tags.name_ko ?? item.color} 사진도 함께 지워져요.`,
        confirmLabel: "빼기",
        destructive: true,
      });
      if (!ok) {
        setSelected(item);
        return;
      }
      try {
        await deleteItem(item);
        setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? prev);
        toast("옷장에서 뺐어요");
      } catch (e) {
        toastError(messageOf(e));
      }
    }, 450);
  };

  const empty = items !== null && items.length === 0 && pending.length === 0;

  // 이번 계절에 입을 옷만 (기본) / 전체. 계절은 오늘의 추천에서 받아둔 날씨를 우선 (없으면 날짜)
  // 탭에 들어올 때마다 다시 읽음: 추천을 나중에 받았거나 날이 바뀐 경우도 맞게 (기기 저장소만 읽어서 가벼움)
  const [temp, setTemp] = useState<{ min: number; max: number }>();
  useFocusEffect(useCallback(() => {
    loadTodayWeather().then((w) => setTemp(w ?? undefined)).catch(() => {});
  }, []));
  // 슈퍼어드민만: 계절 아이콘을 누르면 봄 → 여름 → 가을 → 겨울 → 자동(오늘 계절)으로 미리보기
  const isAdmin = useIsAdmin();
  const [previewSeason, setPreviewSeason] = useState<Season | null>(null);
  const nextPreview = () => {
    const order: (Season | null)[] = ["spring", "summer", "autumn", "winter", null];
    setPreviewSeason(order[(order.indexOf(previewSeason) + 1) % order.length]);
  };
  const season = previewSeason ?? seasonOf(new Date(), temp);
  const theme = SEASON_THEME[season];
  const [allSeasons, setAllSeasons] = useState(false);
  const shown = items && !allSeasons ? items.filter((i) => inSeason(i, season)) : items;

  return (
    <View style={s.screen}>
      <ScreenTitle
        title="옷장"
        subtitle={shown ? `${theme.label} 옷장 · ${shown.length}벌` : " "}
        // 링크 추가는 아이콘만 있으면 무엇인지 몰라서 글자 버튼으로. 계절 아이콘은 계절 색 장식(눌리지 않음)
        right={
          <View style={s.titleRight}>
            <Highlight on={step === 2} radius={radius.pill}>
              <Pressable onPress={() => withDemo("link", addByText)} hitSlop={8} style={s.linkBtn} accessibilityRole="button" accessibilityLabel="링크나 상품명으로 추가">
                <Text style={[font.caption, { color: color.grey800, fontWeight: "600" }]}>링크로 추가</Text>
              </Pressable>
            </Highlight>
            <Pressable onPress={nextPreview} disabled={!isAdmin} hitSlop={8} accessibilityLabel={`${theme.label} 옷장`}>
              <SymbolView name={theme.symbol} tintColor={theme.accent} size={26} />
            </Pressable>
          </View>
        }
      />

      {/* 안내 카드는 스크롤 밖 제목 아래에 고정: 목록 안에 두면 스크롤된 상태에선 카드가 화면 밖이라 전체가 덮여 먹통 */}
      {(step === 1 || step === 2) && (
        <View style={s.tour}>
          <TourCard
            step={step}
            onNext={step === 2 ? () => { tourNext(); router.navigate("/today"); } : undefined}
          />
        </View>
      )}

      <ScrollView
        contentContainerStyle={s.content}
        onScroll={(e) => { viewport.current.y = e.nativeEvent.contentOffset.y; }}
        onLayout={(e) => { viewport.current.h = e.nativeEvent.layout.height; }}
        scrollEventThrottle={32}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.grey400} />}
      >
        {empty && (
          <Text style={[font.body, { color: color.grey600 }]}>
            {"아래 버튼으로 옷을 추가해보세요.\n바닥에 펼치거나 옷걸이에 걸어 찍으면 가장 잘 알아봐요"}
          </Text>
        )}
        {pending.length > 0 && <Uploads jobs={pending} />}
        {!!items?.length && (
          <Choices
            options={[{ key: "season", label: theme.label }, { key: "all", label: "전체" }]}
            value={allSeasons ? "all" : "season"}
            onChange={(v) => setAllSeasons(v === "all")}
          />
        )}
        <Wardrobe items={shown} onPress={setSelected} freshIds={freshIds} theme={theme} />
        {!!items?.length && <SeasonalPile season={season} active={focused} burstKey={burstKey} viewport={viewport} />}
      </ScrollView>

      <BottomCTA overTabBar>
        <Highlight on={step === 2} style={{ flex: 1 }}>
          <Button label="앨범에서 선택" variant="secondary" onPress={() => withDemo("album", () => pick(false))} style={{ flex: 0 }} />
        </Highlight>
        <Highlight on={step === 2} style={{ flex: 1 }}>
          <Button label="촬영하기" onPress={() => pick(true)} style={{ flex: 0 }} />
        </Highlight>
      </BottomCTA>

      <AddDemo
        key={demo ?? "none"} // 열 때마다 처음부터 (끝남 표시 초기화)
        kind={demo}
        onDone={() => {
          setDemo(null);
          const next = afterDemo.current;
          afterDemo.current = null;
          setTimeout(() => next?.(), 400); // 시연 창이 닫힌 뒤 실제 앨범·링크 입력
        }}
      />

      <ItemSheet
        item={selected}
        onClose={() => setSelected(null)}
        onChanged={(next) => {
          setSelected(next);
          setItems((prev) => prev?.map((i) => (i.id === next.id ? next : i)) ?? prev);
        }}
        onRemove={remove}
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
              <Pressable onPress={() => retry(j.key)} hitSlop={8} accessibilityRole="button" accessibilityLabel="이 사진 다시 시도">
                <Text style={[font.caption, { color: color.text, fontWeight: "600" }]}>다시 시도</Text>
              </Pressable>
              <Pressable onPress={() => dismiss(j.key)} hitSlop={8} accessibilityRole="button" accessibilityLabel="이 사진 지우기">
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

const CATEGORIES: { key: ClosetItem["category"]; label: string }[] = [
  { key: "top", label: "상의" },
  { key: "bottom", label: "하의" },
  { key: "outer", label: "아우터" },
  { key: "shoes", label: "신발" },
  { key: "accessory", label: "액세서리" },
];
const WARMTH_SHORT = ["아주 얇음", "얇음", "보통", "도톰", "아주 두꺼움"];
const FORMALITY_SHORT = ["아주 캐주얼", "캐주얼", "세미", "단정", "포멀"];

function ItemSheet(p: {
  item: ClosetItem | null;
  onClose: () => void;
  onChanged: (item: ClosetItem) => void;
  onRemove: (item: ClosetItem) => void;
}) {
  // 고친 게 있을 때 끌어 내리면 시트는 튕겨 돌아오고, 버릴지 묻고 나서 닫음 (고친 내용이 말없이 사라지지 않게)
  // 시트 위에 앱 시트를 못 띄워서 iOS 기본 경고창(Alert)으로
  const [dirty, setDirty] = useState(false);
  return (
    <Modal
      visible={!!p.item}
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal={!dirty}
      onRequestClose={() =>
        dirty
          ? Alert.alert("고친 내용을 버릴까요?", "저장하지 않은 내용은 사라져요.", [
              { text: "계속 고치기", style: "cancel" },
              { text: "버리기", style: "destructive", onPress: p.onClose },
            ])
          : p.onClose()
      }
      onDismiss={() => setDirty(false)}
    >
      {/* 옷이 바뀌면 상태(편집 중·큰 이미지)를 새로 시작 */}
      {p.item && <ItemDetail key={p.item.id} {...p} item={p.item} onDirty={setDirty} />}
    </Modal>
  );
}

function ItemDetail(p: {
  item: ClosetItem;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
  onChanged: (item: ClosetItem) => void;
  onRemove: (item: ClosetItem) => void;
}) {
  const item = p.item;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState<{ key: string; uri: string; cacheKey: string } | null>(null);
  const [draft, setDraft] = useState<ItemEdit | null>(null); // null = 보기, 값 = 고치는 중
  // 고치기를 눌렀어도 처음 값 그대로면 안 고친 것 (끌어 내릴 때 묻지 않음)
  const dirty = !!draft && (
    draft.name.trim() !== (item.tags.name_ko ?? "") ||
    draft.category !== item.category || draft.warmth !== item.warmth || draft.formality !== item.formality
  );
  useEffect(() => p.onDirty(dirty), [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const nameFromLink = async (url: string) => {
    setDraft((d) => d && { ...d, name: "" });
    setError(null);
    const page = await productPage(url);
    if (!page?.title) return setError("링크에서 상품명을 찾지 못했어요. 직접 적어주세요");
    const { name, brand } = await splitProductTitle(page.title);
    setDraft((d) => d && { ...d, name, brand: brand ?? d.brand, fabric: page.fabric ?? d.fabric });
  };

  // 썸네일을 먼저 보여주고, 원본 크기 이미지가 오면 교체
  const fullKey = `${item.id}:${shownPath(item)}`; // 서버가 컷을 상품컷으로 바꿔도 다시 받게 경로 기준
  useEffect(() => {
    let alive = true;
    fullImage(item).then((f) => alive && f && setFull({ key: fullKey, ...f }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey]);

  const run = async (work: () => Promise<ClosetItem>) => {
    setBusy(true);
    setError(null);
    try {
      p.onChanged(await work());
      return true;
    } catch (e) {
      setError(messageOf(e));
      haptic("error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startEdit = () => {
    setError(null);
    setDraft({ name: item.tags.name_ko ?? "", category: item.category, warmth: item.warmth, formality: item.formality });
  };

  const save = async () => {
    if (!draft) return;
    if (await run(() => updateItem(item, draft))) {
      haptic("success");
      setDraft(null);
    }
  };

  return (
    <View style={s.sheet}>
      <ScrollView contentContainerStyle={s.sheetBody} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={[s.sheetImg, draft && s.sheetImgSmall]}>
          {item.imageUrl && (
            <Image
              source={full?.key === fullKey ? full : { uri: item.imageUrl, cacheKey: item.imageKey }}
              placeholder={{ uri: item.imageUrl, cacheKey: item.imageKey }}
              cachePolicy="memory-disk"
              contentFit="contain"
              style={s.img}
              accessibilityLabel={item.tags.name_ko ?? item.color}
            />
          )}
        </View>

        {draft ? (
          <View style={{ gap: space.xl }}>
            <Field label="이름">
              <TextInput
                value={draft.name}
                // 상품 링크를 붙여넣으면 그 상품명으로 바꿔 줌 (길이 제한은 여기서: maxLength면 붙여넣은 링크가 잘림)
                onChangeText={(name) => (/^https?:\/\//i.test(name.trim()) ? nameFromLink(name.trim()) : setDraft({ ...draft, name: name.slice(0, NAME_MAX) }))}
                placeholder="이름이나 상품 링크"
                placeholderTextColor={color.grey500}
                returnKeyType="done"
                style={s.input}
                accessibilityLabel="이름"
              />
              <Text style={font.caption}>상품 링크를 붙여넣으면 상품명으로 바꿔드려요</Text>
            </Field>
            <Field label="종류">
              <Choices options={CATEGORIES} value={draft.category} onChange={(category) => setDraft({ ...draft, category })} />
            </Field>
            {hasWarmth(draft.category) && (
              <Field label="두께">
                <Choices
                  options={WARMTH_SHORT.map((label, n) => ({ key: n + 1, label }))}
                  value={draft.warmth}
                  onChange={(warmth) => setDraft({ ...draft, warmth })}
                />
              </Field>
            )}
            <Field label="분위기">
              <Choices
                options={FORMALITY_SHORT.map((label, n) => ({ key: n + 1, label }))}
                value={draft.formality}
                onChange={(formality) => setDraft({ ...draft, formality })}
              />
            </Field>
          </View>
        ) : (
          <>
            <View style={s.titleRow}>
              <Text style={[font.heading, { flex: 1 }]}>{item.tags.name_ko ?? item.color}</Text>
              <Pressable onPress={startEdit} hitSlop={10} style={s.editBtn} accessibilityRole="button" accessibilityLabel="옷 정보 고치기">
                <SymbolView name="pencil" tintColor={color.grey600} size={14} />
                <Text style={[font.caption, { color: color.grey600, fontWeight: "600" }]}>고치기</Text>
              </Pressable>
            </View>
            <ItemFacts item={item} categoryLabel={CATEGORIES.find((c) => c.key === item.category)?.label ?? item.category} />
          </>
        )}
        {/* 시트 위라 토스트가 가려져서 오류는 여기 */}
        {!!error && <Text style={[font.caption, { color: color.danger }]}>{error}</Text>}
      </ScrollView>

      <BottomCTA>
        {draft ? (
          <>
            <Button label="취소" variant="secondary" onPress={() => setDraft(null)} disabled={busy} />
            <Button label="저장" onPress={save} loading={busy} />
          </>
        ) : (
          <>
            <Button label="옷장에서 빼기" variant="secondary" onPress={() => p.onRemove(item)} disabled={busy} />
            <Button label="닫기" onPress={p.onClose} />
          </>
        )}
      </BottomCTA>
    </View>
  );
}

const s = StyleSheet.create({
  tour: { paddingHorizontal: space.xl, paddingBottom: space.md },
  screen: { flex: 1, backgroundColor: color.bg },
  titleRight: { flexDirection: "row", alignItems: "center", gap: space.md },
  linkBtn: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.grey100 },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.xxl },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  cell: { width: "31.8%", gap: space.xs },
  thumb: { width: "100%", aspectRatio: 1, borderRadius: radius.sm, backgroundColor: color.surface, overflow: "hidden" },
  img: { width: "100%", height: "100%" },
  failedThumb: { borderWidth: 1, borderColor: color.danger },
  failedActions: { flexDirection: "row", justifyContent: "space-between" },
  sheet: { flex: 1, backgroundColor: color.bg },
  sheetBody: { padding: space.xl, gap: space.lg },
  sheetImg: { width: "100%", aspectRatio: 1, borderRadius: radius.lg, backgroundColor: color.surface, overflow: "hidden" },
  sheetImgSmall: { width: 120, alignSelf: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  editBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.grey100 },
  input: { height: 52, borderRadius: radius.md, backgroundColor: color.grey50, paddingHorizontal: space.lg, fontSize: 17, color: color.text },
});
