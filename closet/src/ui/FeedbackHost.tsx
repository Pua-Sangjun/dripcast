import { useEffect, useState } from "react";
import {
  Animated, Dimensions, Easing, Keyboard, Modal, PanResponder, Pressable, StyleSheet, Text, TextInput, View, type KeyboardEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { closeDialog, dismissToast, useFeedback, type Dialog, type Toast } from "../lib/feedback";
import { haptic } from "../lib/haptics";
import { Button } from "./components";
import { color, font, radius, space } from "./theme";

const TAB_BAR = 84; // 탭바 위로 띄우기

/** 앱 맨 위에 한 번만: 토스트와 시트를 그림 */
export function FeedbackHost() {
  const { toast, dialog } = useFeedback();
  return (
    <>
      {toast && <ToastView key={toast.id} toast={toast} />}
      <DialogSheet dialog={dialog} />
    </>
  );
}

// ---------- 토스트 ----------
function ToastView({ toast }: { toast: Toast }) {
  const { bottom } = useSafeAreaInsets();
  const [t] = useState(() => new Animated.Value(0));

  useEffect(() => {
    haptic(toast.kind === "error" ? "error" : "success");
    Animated.timing(t, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const hide = setTimeout(() => {
      Animated.timing(t, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => dismissToast(toast.id));
    }, toast.kind === "error" ? 3200 : 2200);
    return () => clearTimeout(hide);
  }, [t, toast]);

  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [16, 0] });
  const icon = toast.kind === "error" ? "exclamationmark.circle.fill" : toast.kind === "success" ? "checkmark.circle.fill" : "info.circle.fill";
  const iconColor = toast.kind === "error" ? "#FF8A8E" : toast.kind === "success" ? "#6EE7A0" : color.grey200;

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={[s.toast, { bottom: bottom + TAB_BAR, opacity: t, transform: [{ translateY }] }]}
    >
      <SymbolView name={icon} tintColor={iconColor} size={18} />
      <Text style={s.toastText} numberOfLines={2}>{toast.message}</Text>
    </Animated.View>
  );
}

// ---------- 확인·입력 시트 ----------
// iOS 키보드가 올라오는 곡선에 가깝게 (시트가 키보드에 붙어서 같이 움직이게)
const KEYBOARD_EASING = Easing.bezier(0.38, 0.7, 0.125, 1);

function DialogSheet({ dialog }: { dialog: Dialog | null }) {
  const { bottom } = useSafeAreaInsets();
  const [value, setValue] = useState("");
  const [current, setCurrent] = useState<Dialog | null>(null);

  // KeyboardAvoidingView는 모달 안에서 키보드 높이를 늦게·틀리게 잡아 시트가 튀고 키보드와 사이가 떠서,
  // 키보드가 실제로 갈 위치(screenY)를 받아 시트를 그만큼 직접 올림. 한글 추천 단어 줄이 생기고 없어질 때도 따라감
  const [lift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const move = (e: KeyboardEvent, to: number) =>
      Animated.timing(lift, { toValue: to, duration: e.duration || 250, easing: KEYBOARD_EASING, useNativeDriver: true }).start();
    // 시트 아래 여백(홈 바 높이)은 키보드 뒤로 숨기고, 버튼 아래 space.lg만 보이게
    const subs = [
      Keyboard.addListener("keyboardWillChangeFrame", (e) =>
        move(e, Math.max(0, Dimensions.get("window").height - e.endCoordinates.screenY - bottom))),
      Keyboard.addListener("keyboardWillHide", (e) => move(e, 0)),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, [lift, bottom]);

  // 열릴 때 시트는 아래에서 밀려 올라옴 (배경은 Modal이 흐리게)
  const [slide] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!dialog) return;
    slide.setValue(320);
    Animated.timing(slide, { toValue: 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [dialog, slide]);

  // 열릴 때 내용 고정 (닫히는 애니메이션 동안 내용이 사라지지 않게)
  if (dialog && dialog !== current) {
    setCurrent(dialog);
    setValue(dialog.type === "prompt" ? dialog.initial ?? "" : "");
  }

  const finish = (result: boolean) => {
    if (!current) return;
    if (current.type === "confirm") current.resolve(result);
    else current.resolve(result ? value.trim() : null);
    closeDialog();
  };

  // 아래로 끌어서 닫기: 손가락을 따라 내려가고, 충분히(80pt) 끌었거나 빠르게 튕기면 닫힘, 아니면 제자리로
  // 제스처는 그릴 때마다 새로 만듦: 끄는 동안엔 Animated 값만 바뀌어 다시 그리지 않아서 끊기지 않고, finish는 항상 최신 입력값
  const [drag] = useState(() => new Animated.Value(0));
  const pan = PanResponder.create({
    // 탭(버튼·입력창)은 그대로 두고, 아래로 확실히 끌 때만 가로챔
    onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 80 || g.vy > 1) {
        Keyboard.dismiss();
        finish(false);
      } else {
        Animated.spring(drag, { toValue: 0, useNativeDriver: true, stiffness: 300, damping: 26 }).start();
      }
    },
    onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(),
  });
  useEffect(() => {
    if (dialog) drag.setValue(0); // 새로 열릴 때 지난번 끌던 위치 지우기
  }, [dialog, drag]);
  const translateY = Animated.add(Animated.subtract(slide, lift), drag); // 열림 + 키보드 + 끌기

  const d = current;
  return (
    <Modal visible={!!dialog} transparent animationType="fade" onRequestClose={() => finish(false)}>
      <View style={s.backdropWrap}>
        <Pressable style={s.backdrop} onPress={() => finish(false)} accessibilityLabel="닫기" />
        {d && (
          <Animated.View style={[s.sheet, { paddingBottom: bottom + space.lg, transform: [{ translateY }] }]} {...pan.panHandlers}>
            <View style={s.handle} />
            <Text style={font.heading}>{d.title}</Text>
            {!!d.message && <Text style={[font.body, { color: color.grey600 }]}>{d.message}</Text>}

            {d.type === "prompt" && (
              <TextInput
                value={value}
                onChangeText={setValue}
                placeholder={d.placeholder}
                placeholderTextColor={color.grey500}
                maxLength={d.maxLength}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={() => value.trim() && finish(true)}
                style={s.input}
                accessibilityLabel={d.title}
              />
            )}

            <View style={s.actions}>
              <Button label={d.type === "confirm" ? d.cancelLabel ?? "취소" : "취소"} variant="secondary" onPress={() => finish(false)} />
              <Button
                label={d.confirmLabel ?? "저장"}
                onPress={() => finish(true)}
                disabled={d.type === "prompt" && !value.trim()}
                destructive={d.type === "confirm" && d.destructive}
              />
            </View>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  toast: {
    position: "absolute", left: space.xl, right: space.xl,
    flexDirection: "row", alignItems: "center", gap: space.sm,
    paddingVertical: 14, paddingHorizontal: space.lg, borderRadius: radius.md,
    backgroundColor: "rgba(24,24,27,0.94)",
  },
  toastText: { flex: 1, color: "#FFFFFF", fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },

  backdropWrap: { flex: 1, justifyContent: "flex-end" },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: {
    backgroundColor: color.bg, borderTopLeftRadius: radius.lg + 4, borderTopRightRadius: radius.lg + 4,
    paddingHorizontal: space.xl, paddingTop: space.md, gap: space.md,
  },
  handle: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: color.grey200, marginBottom: space.sm },
  input: {
    height: 52, borderRadius: radius.md, backgroundColor: color.grey50, paddingHorizontal: space.lg,
    fontSize: 17, color: color.text,
  },
  actions: { flexDirection: "row", gap: space.sm, marginTop: space.sm },
});
