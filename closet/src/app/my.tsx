import { useCallback, useState } from "react";
import { Alert, Image as RNImage, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { SymbolView } from "expo-symbols";
import { deleteAccount, loadAccount, loadStats, updateNickname, type Account, type Stats } from "../lib/account";
import { signOut } from "../lib/auth";
import { messageOf } from "../lib/errors";
import { FITS, SILHOUETTES, silhouetteImage, useProfile } from "../lib/profile";
import { SocialButtons } from "../ui/Login";
import { ProfileSetup } from "../ui/ProfileSetup";
import { ScreenTitle, Skeleton } from "../ui/components";
import { color, font, radius, space } from "../ui/theme";

const PROVIDER_NAME = { kakao: "카카오", google: "Google", apple: "Apple" } as const;

export default function MyScreen() {
  const profile = useProfile();
  const [account, setAccount] = useState<Account | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [editingSilhouette, setEditingSilhouette] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(() => {
    loadAccount().then(setAccount).catch((e) => setNotice(messageOf(e)));
    loadStats().then(setStats).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const editNickname = () =>
    Alert.prompt("닉네임", "1~20자로 적어주세요", [
      { text: "취소", style: "cancel" },
      {
        text: "저장",
        onPress: (value?: string) =>
          updateNickname(value ?? "").then(reload).catch((e) => setNotice(messageOf(e))),
      },
    ], "plain-text", account?.nickname ?? "");

  const logout = () =>
    Alert.alert("로그아웃할까요?", "다시 로그인하면 옷장이 그대로 돌아와요.", [
      { text: "취소", style: "cancel" },
      { text: "로그아웃", style: "destructive", onPress: () => signOut().catch((e) => setNotice(messageOf(e))) },
    ]);

  const withdraw = () =>
    Alert.alert(
      "정말 탈퇴할까요?",
      "옷장의 옷 사진과 착용 기록이 모두 지워지고, 되돌릴 수 없어요.",
      [
        { text: "취소", style: "cancel" },
        { text: "탈퇴하기", style: "destructive", onPress: () => deleteAccount().catch((e) => setNotice(messageOf(e))) },
      ],
    );

  const silhouetteName = profile
    ? SILHOUETTES.find((s) => s.key === profile.silhouette)?.name ?? "잘 모르겠어요"
    : "-";
  const fitName = profile ? FITS.find((f) => f.key === profile.fit)?.label : "-";

  return (
    <View style={s.screen}>
      <ScreenTitle title="마이" />
      <ScrollView contentContainerStyle={s.content}>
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
            <Pressable style={s.profileRow} onPress={account.anonymous ? undefined : editNickname} disabled={account.anonymous}>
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
                <Text style={font.heading}>{account.anonymous ? "게스트" : account.nickname ?? "이름 없음"}</Text>
                <Text style={font.caption}>
                  {account.anonymous
                    ? "로그인하지 않았어요"
                    : `${account.provider ? PROVIDER_NAME[account.provider] : "소셜"} 계정으로 로그인했어요`}
                </Text>
              </View>
              {!account.anonymous && <SymbolView name="pencil" tintColor={color.grey400} size={18} />}
            </Pressable>
          )}

          {account?.anonymous && (
            <View style={{ gap: space.md, marginTop: space.lg }}>
              <Text style={[font.body, { color: color.grey600, fontSize: 15 }]}>
                로그인하면 옷장을 안전하게 보관하고 다른 기기에서도 볼 수 있어요. 지금 옷장은 그대로 이어져요.
              </Text>
              <SocialButtons onSignedIn={reload} />
            </View>
          )}
        </View>

        {/* 작은 기록 */}
        <View style={s.stats}>
          <Stat label="옷장" value={stats ? `${stats.items}벌` : null} />
          <Stat label="이번 달 기록" value={stats ? `${stats.wornDaysThisMonth}일` : null} />
        </View>

        {/* 내 정보 */}
        <Section title="내 정보">
          {!account?.anonymous && <Row label="닉네임" value={account?.nickname ?? ""} onPress={editNickname} />}
          <Row label="내 실루엣" value={silhouetteName} onPress={() => setEditingSilhouette(true)} />
          <Row label="좋아하는 핏" value={fitName ?? ""} onPress={() => setEditingSilhouette(true)} />
        </Section>

        {/* 계정 */}
        {account && !account.anonymous && (
          <Section title="계정">
            <Row label="로그아웃" onPress={logout} />
            <Row label="회원 탈퇴" onPress={withdraw} muted />
          </Section>
        )}

        {!!notice && <Text style={[font.caption, { color: color.danger, textAlign: "center" }]}>{notice}</Text>}
      </ScrollView>

      <Modal visible={editingSilhouette} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setEditingSilhouette(false)}>
        <ProfileSetup initial={profile} onDone={() => setEditingSilhouette(false)} onClose={() => setEditingSilhouette(false)} />
      </Modal>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string | null }) {
  return (
    <View style={s.stat}>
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
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: color.grey100 }]}>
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
