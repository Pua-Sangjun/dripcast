import { useEffect, useState } from "react";
import { Animated, Image as RNImage, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { silhouetteImage, type Profile } from "../lib/profile";
import type { Recommendation } from "../lib/recommend";
import { color, radius } from "./theme";

const WIDTH = 240;
const HEIGHT = (WIDTH * 16) / 9; // dress-outfit이 9:16으로 그림

/** 실루엣에 입힌 오늘의 코디. 그리는 동안(10~20초)은 실루엣이 은은하게 깜빡이는 스켈레톤 */
export function DressedLook({ rec, profile }: { rec: Recommendation; profile: Profile }) {
  return (
    <View style={s.frame}>
      {rec.dressed ? (
        <Image
          source={{ uri: rec.dressed.url, cacheKey: rec.dressed.path }}
          cachePolicy="memory-disk"
          contentFit="contain"
          transition={400}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <Dressing profile={profile} />
      )}
    </View>
  );
}

function Dressing({ profile }: { profile: Profile }) {
  const [pulse] = useState(() => new Animated.Value(0.45));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.9, duration: 900, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.45, duration: 900, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: pulse, alignItems: "center", justifyContent: "center" }]}>
      <RNImage
        source={silhouetteImage(profile.body_set, profile.silhouette)}
        style={{ height: HEIGHT * 0.94, width: (HEIGHT * 0.94 * 300) / 640 }}
        resizeMode="contain"
      />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  frame: {
    width: WIDTH, height: HEIGHT, alignSelf: "center",
    borderRadius: radius.lg, overflow: "hidden", backgroundColor: color.silhouetteBg,
  },
});
