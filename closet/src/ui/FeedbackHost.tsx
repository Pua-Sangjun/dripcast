import { useEffect, useState } from "react";
import {
  Animated, Easing, StyleSheet, Text, TextInput, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { closeDialog, dismissToast, useFeedback, type Dialog, type Toast } from "../lib/feedback";
import { haptic } from "../lib/haptics";
import { BottomSheet } from "./BottomSheet";
import { Button, Glass } from "./components";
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
      {/* 탭 바와 같은 리퀴드 글래스, 글자가 잘 읽히게 어둡게 물들임 */}
      <Glass style={s.toastBody} tint="rgba(24,24,27,0.55)" fallback="rgba(24,24,27,0.94)">
        <SymbolView name={icon} tintColor={iconColor} size={18} />
        <Text style={s.toastText} numberOfLines={2}>{toast.message}</Text>
      </Glass>
    </Animated.View>
  );
}

// ---------- 확인·입력 시트 ----------
function DialogSheet({ dialog }: { dialog: Dialog | null }) {
  const [value, setValue] = useState("");
  const [current, setCurrent] = useState<Dialog | null>(null);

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

  const d = current;
  return (
    <BottomSheet visible={!!dialog} onClose={() => finish(false)}>
      {d && (
        <View style={s.body}>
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
        </View>
      )}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  toast: { position: "absolute", left: space.xl, right: space.xl },
  toastBody: {
    flexDirection: "row", alignItems: "center", gap: space.sm,
    paddingVertical: 14, paddingHorizontal: space.lg, borderRadius: radius.lg,
  },
  toastText: { flex: 1, color: "#FFFFFF", fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },

  body: { paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.md },
  input: {
    height: 52, borderRadius: radius.md, backgroundColor: color.grey50, paddingHorizontal: space.lg,
    fontSize: 17, color: color.text,
  },
  actions: { flexDirection: "row", gap: space.sm, marginTop: space.sm },
});
