import { useCallback, useState } from "react";
import { Image as RNImage, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { SymbolView } from "expo-symbols";
import { deleteAccount, loadAccount, loadStats, updateNickname, type Account, type Stats } from "../lib/account";
import { signOut } from "../lib/auth";
import { messageOf } from "../lib/errors";
import { confirm, prompt, toast, toastError } from "../lib/feedback";
import { FITS, SILHOUETTES, silhouetteImage, useProfile } from "../lib/profile";
import { ProfileSetup } from "../ui/ProfileSetup";
import { ScreenTitle, Skeleton } from "../ui/components";
import { color, font, radius, space } from "../ui/theme";

const PROVIDER_NAME = { kakao: "카카오", google: "Google", apple: "Apple" } as const;

export default function MyScreen() {
  const profile = useProfile();
  const [account, setAccount] = useState<Account | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [editingSilhouette, setEditingSilhouette] = useState(false);

  const [refreshing, setRefreshing] = useState(false);

  const reload = useCallback(
    () =>
      Promise.all([
        loadAccount().then(setAccount).catch((e) => toastError(messageOf(e))),
        loadStats().then(setStats).catch(() => {}),
      ]),
    [],
  );
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const refresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  const editNickname = async () => {
    const value = await prompt({
      title: "닉네임",
      message: "1~20자로 적어주세요",
      initial: account?.nickname ?? "",
      placeholder: "닉네임",
      maxLength: 20,
      confirmLabel: "저장",
    });
    if (value === null || value === account?.nickname) return;
    try {
      await updateNickname(value);
      reload();
      toast("닉네임을 바꿨어요");
    } catch (e) {
      toastError(messageOf(e));
    }
  };

  const logout = async () => {
    const ok = await confirm({
      title: "로그아웃할까요?",
      message: "다시 로그인하면 옷장이 그대로 돌아와요.",
      confirmLabel: "로그아웃",
    });
    if (ok) signOut().catch((e) => toastError(messageOf(e)));
  };

  const withdraw = async () => {
    const ok = await confirm({
      title: "정말 탈퇴할까요?",
      message: "옷장의 옷 사진과 착용 기록이 모두 지워지고, 되돌릴 수 없어요.",
      confirmLabel: "탈퇴하기",
      destructive: true,
    });
    if (ok) deleteAccount().catch((e) => toastError(messageOf(e)));
  };

  const silhouetteName = profile
    ? SILHOUETTES.find((s) => s.key === profile.silhouette)?.name ?? "잘 모르겠어요"
    : "-";
  const fitName = profile ? FITS.find((f) => f.key === profile.fit)?.label : "-";

  return (
    <View style={s.screen}>
      <ScreenTitle title="마이" />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.grey400} />}
      >
        {/* 프로필 카드 */}
        <View style={s.card}>
          {account === null ? (
            <View style={s.profileRow}>
              <Skeleton style={s.avatar} />
              <View style={{ gap: space.sm, flex: 1 }}>
                <Skeleton style={{ width: 120, height: 20 }} />
                <Skeleton style={{ width: 90, height: 14 }} />
              </View>
            </View>
          ) : (
            <Pressable style={s.profileRow} onPress={editNickname} accessibilityRole="button" accessibilityLabel={`${account.nickname ?? "이름 없음"}, 닉네임 바꾸기`}>
              {account.avatarUrl ? (
                <Image source={{ uri: account.avatarUrl }} style={s.avatar} cachePolicy="memory-disk" />
              ) : (
                <View style={[s.avatar, s.avatarFallback]}>
                  {profile && (
                    <RNImage source={silhouetteImage(profile.body_set, profile.silhouette)} style={s.avatarSilhouette} resizeMode="cover" />
                  )}
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={font.heading}>{account.nickname ?? "이름 없음"}</Text>
                <Text style={font.caption}>
                  {`${account.provider ? PROVIDER_NAME[account.provider] : "소셜"} 계정으로 로그인했어요`}
                </Text>
              </View>
              <SymbolView name="pencil" tintColor={color.grey400} size={18} />
            </Pressable>
          )}

        </View>

        {/* 작은 기록 */}
        <View style={s.stats}>
          <Stat label="옷장" value={stats ? `${stats.items}벌` : null} />
          <Stat label="이번 달 기록" value={stats ? `${stats.wornDaysThisMonth}일` : null} />
        </View>

        {/* 내 정보 */}
        <Section title="내 정보">
          <Row label="닉네임" value={account?.nickname ?? ""} onPress={editNickname} />
          <Row label="내 실루엣" value={silhouetteName} onPress={() => setEditingSilhouette(true)} />
          <Row label="좋아하는 핏" value={fitName ?? ""} onPress={() => setEditingSilhouette(true)} />
        </Section>

        {/* 계정 */}
        <Section title="계정">
          <Row label="로그아웃" onPress={logout} />
          <Row label="회원 탈퇴" onPress={withdraw} muted />
        </Section>

      </ScrollView>

      <Modal visible={editingSilhouette} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setEditingSilhouette(false)}>
        <ProfileSetup
          initial={profile}
          onDone={() => {
            setEditingSilhouette(false);
            toast("내 실루엣을 바꿨어요");
          }}
          onClose={() => setEditingSilhouette(false)}
        />
      </Modal>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string | null }) {
  return (
    <View style={s.stat} accessible accessibilityLabel={value ? `${label} ${value}` : label}>
      <Text style={font.caption}>{label}</Text>
      {value === null ? <Skeleton style={{ width: 48, height: 22 }} /> : <Text style={font.heading}>{value}</Text>}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[font.caption, { paddingHorizontal: space.xs }]}>{title}</Text>
      <View style={s.section}>{children}</View>
    </View>
  );
}

function Row({ label, value, onPress, muted }: { label: string; value?: string; onPress: () => void; muted?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: color.grey100 }]}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
    >
      <Text style={[font.label, { flex: 1, fontWeight: "500", color: muted ? color.grey500 : color.text }]}>{label}</Text>
      {!!value && <Text style={[font.label, { fontWeight: "500", color: color.grey500 }]} numberOfLines={1}>{value}</Text>}
      <SymbolView name="chevron.right" tintColor={color.grey400} size={13} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xxl, gap: space.xl },
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: color.grey50 },
  profileRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  avatarFallback: { backgroundColor: color.silhouetteBg, overflow: "hidden", alignItems: "center" },
  avatarSilhouette: { width: 56, height: 120, marginTop: 4 }, // 얼굴·어깨만 보이게
  stats: { flexDirection: "row", gap: space.md },
  stat: { flex: 1, padding: space.lg, borderRadius: radius.md, backgroundColor: color.grey50, gap: space.xs },
  section: { borderRadius: radius.md, backgroundColor: color.grey50, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, height: 54 },
});
