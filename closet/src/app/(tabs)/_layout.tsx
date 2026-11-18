// iOS 기본 탭 바(UITabBarController): iOS 26에서 화면 위에 떠 있는 리퀴드 글래스 모양이 저절로 됨
import { NativeTabs } from "expo-router/native-tabs";
import { color } from "../../ui/theme";

export default function TabsLayout() {
  return (
    <NativeTabs tintColor={color.text}>
      <NativeTabs.Trigger name="today">
        <NativeTabs.Trigger.Label>오늘의 추천</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "tshirt", selected: "tshirt.fill" }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="closet">
        <NativeTabs.Trigger.Label>옷장</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "cabinet", selected: "cabinet.fill" }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="history">
        <NativeTabs.Trigger.Label>기록</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="my">
        <NativeTabs.Trigger.Label>마이페이지</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "person", selected: "person.fill" }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
