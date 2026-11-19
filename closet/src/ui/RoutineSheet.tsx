import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { DAYS, MOODS, saveRoutines, useProfile, type Routine } from "../lib/profile";
import { messageOf } from "../lib/errors";
import { haptic } from "../lib/haptics";
import { BottomSheet } from "./BottomSheet";
import { BottomCTA, Button, Choices, Field } from "./components";
import { color, font, radius, space } from "./theme";

const WEEK = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ key: d, label: DAYS[d] }));

export function RoutineSheet({ index, onClose }: { index: number | "new" | null; onClose: () => void }) {
  return (
    <BottomSheet visible={index !== null} onClose={onClose}>
      {index !== null && <RoutineForm key={String(index)} index={index} onClose={onClose} />}
    </BottomSheet>
  );
}

function RoutineForm({ index, onClose }: { index: number | "new"; onClose: () => void }) {
  const routines = useProfile()?.routines ?? [];
  const editing = index === "new" ? null : routines[index];
  const [draft, setDraft] = useState<Routine>(editing ?? { days: [1, 2, 3, 4, 5], title: "", mood: "casual" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleDay = (d: number) =>
    setDraft({ ...draft, days: draft.days.includes(d) ? draft.days.filter((x) => x !== d) : [...draft.days, d] });

  const save = (next: Routine[]) => async () => {
    setBusy(true);
    setError(null);
    try {
      await saveRoutines(next);
      haptic("success");
      onClose();
    } catch (e) {
      setError(messageOf(e));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const title = draft.title.trim();
  const valid = !!title && draft.days.length > 0;
  const updated = { ...draft, title, days: [...draft.days].sort() };
  const next = index === "new" ? [...routines, updated] : routines.map((r, n) => (n === index ? updated : r));

  return (
    <View style={s.sheet}>
      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled" // 키보드가 떠 있어도 요일·분위기 칩이 한 번에 눌림
        alwaysBounceVertical={false}
      >
        <Text style={font.heading}>{editing ? "고정 일정 고치기" : "고정 일정 추가"}</Text>
        <Text style={[font.body, { color: color.grey600 }]}>캘린더에 안 적어도 그 요일엔 이 일정에 맞춰 골라드려요.</Text>

        <Field label="일정">
          <TextInput
            value={draft.title}
            onChangeText={(t) => setDraft({ ...draft, title: t })}
            placeholder="예: 학교, 회사, 교회"
            placeholderTextColor={color.grey500}
            maxLength={20}
            returnKeyType="done"
            style={s.input}
            accessibilityLabel="일정 이름"
          />
        </Field>
        <Field label="요일">
          <Choices options={WEEK} value={draft.days} onChange={toggleDay} />
        </Field>
        <Field label="옷은">
          <Choices options={MOODS} value={draft.mood} onChange={(mood) => setDraft({ ...draft, mood })} />
        </Field>

        {/* 시트 위라 토스트가 가려져서 오류는 여기 */}
        {!!error && <Text style={[font.caption, { color: color.danger }]}>{error}</Text>}
      </ScrollView>

      <BottomCTA>
        {editing ? (
          <Button label="삭제" variant="secondary" onPress={save(routines.filter((_, n) => n !== index))} disabled={busy} />
        ) : (
          <Button label="취소" variant="secondary" onPress={onClose} disabled={busy} />
        )}
        <Button label="저장" onPress={save(next)} loading={busy} disabled={!valid} />
      </BottomCTA>
    </View>
  );
}

const s = StyleSheet.create({
  sheet: { flexShrink: 1 },
  scroll: { flexGrow: 0 },
  body: { paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.lg, gap: space.xl },
  input: { height: 52, borderRadius: radius.md, backgroundColor: color.grey50, paddingHorizontal: space.lg, fontSize: 17, color: color.text },
});
