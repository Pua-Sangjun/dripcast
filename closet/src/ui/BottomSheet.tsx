import { useEffect, useState, type ReactNode } from "react";
import {
  Animated, Dimensions, Easing, Keyboard, Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions,
  type KeyboardEvent, type PanResponderCallbacks,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, radius, space } from "./theme";

// iOS 키보드가 올라오는 곡선에 가깝게 (시트가 키보드에 붙어서 같이 움직이게)
const KEYBOARD_EASING = Easing.bezier(0.38, 0.7, 0.125, 1);

/**
 * 내용 높이만큼만 올라오는 시트 (최대 화면 92%, 넘치면 안에서 스크롤).
 * 아래에서 밀려 올라오고, 키보드에 붙어 움직이고, 손잡이 줄을 아래로 끌면 닫힘. 아래 홈 바 여백은 시트가 채움
 */
export function BottomSheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();

  // KeyboardAvoidingView는 모달 안에서 키보드 높이를 늦게·틀리게 잡아 시트가 튀고 키보드와 사이가 떠서,
  // 키보드가 실제로 갈 위치(screenY)를 받아 직접 처리. 한글 추천 단어 줄이 생기고 없어질 때도 따라감.
  // 시트를 통째로 들어 올리면 긴 시트는 위가 화면 밖으로 나가서, 시트 맨 아래에 키보드만큼 빈 칸을 키움:
  // 짧은 시트는 그만큼 위로 자라고, 긴 시트(최대 높이)는 위는 그대로 두고 내용 영역이 줄어 스크롤됨
  const [keyboardSpace] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const move = (e: KeyboardEvent, to: number) =>
      // 높이(레이아웃)는 네이티브 드라이버로 못 움직여서 JS로. 키보드가 움직이는 동안만 (약 0.25초)
      Animated.timing(keyboardSpace, { toValue: to, duration: e.duration || 250, easing: KEYBOARD_EASING, useNativeDriver: false }).start();
    // 시트 아래 여백(홈 바 높이)은 키보드 뒤로 숨김
    const subs = [
      Keyboard.addListener("keyboardWillChangeFrame", (e) =>
        move(e, Math.max(0, Dimensions.get("window").height - e.endCoordinates.screenY - bottom))),
      Keyboard.addListener("keyboardWillHide", (e) => move(e, 0)),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, [keyboardSpace, bottom]);

  // 열릴 때 아래에서 밀려 올라옴 (배경은 Modal이 흐리게)
  const [slide] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!visible) return;
    drag.setValue(0); // 지난번 끌던 위치 지우기
    slide.setValue(320);
    Animated.timing(slide, { toValue: 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [visible, slide, drag]);

  // 아래로 끌어서 닫기: 손가락을 따라 내려가고, 충분히(80pt) 끌었거나 빠르게 튕기면 닫힘, 아니면 제자리로.
  // 그릴 때마다 새로 만듦: 끄는 동안엔 Animated 값만 바뀌어 다시 그리지 않아서 끊기지 않고, onClose는 항상 최신
  const dragging: PanResponderCallbacks = {
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 80 || g.vy > 1) {
        Keyboard.dismiss();
        onClose();
      } else {
        Animated.spring(drag, { toValue: 0, useNativeDriver: true, stiffness: 300, damping: 26 }).start();
      }
    },
    onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(),
  };
  // 끌기는 손잡이 줄에서만, 닿는 순간 바로 가져감. 시트 전체가 끄는 동작을 받으면 안쪽 카드·스크롤과 터치를 주고받느라
  // 시트가 늦게 따라오거나 내용을 만질 때마다 흔들림
  const grab = PanResponder.create({ ...dragging, onStartShouldSetPanResponder: () => true });
  const translateY = Animated.add(slide, drag); // 열림 + 끌기

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.wrap}>
        <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="닫기" />
        <Animated.View
          style={[s.sheet, { maxHeight: screenH * 0.92, paddingBottom: bottom, transform: [{ translateY }] }]}
        >
          <View style={s.grab} {...grab.panHandlers} accessibilityLabel="끌어서 닫기">
            <View style={s.handle} />
          </View>
          {children}
          <Animated.View style={{ height: keyboardSpace }} />
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "flex-end" },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { backgroundColor: color.bg, borderTopLeftRadius: radius.lg + 4, borderTopRightRadius: radius.lg + 4 },
  // 손잡이는 5pt지만 잡는 영역은 시트 폭 전체 × 29pt
  grab: { alignItems: "center", paddingTop: space.md, paddingBottom: space.md },
  handle: { width: 36, height: 5, borderRadius: 3, backgroundColor: color.grey200 },
});
