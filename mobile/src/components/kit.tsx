import type { ReactNode } from "react";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button } from "@/components/ui";
import { addDays, formatBusinessDate, indiaToday } from "@/lib/format";
import { colors, font, radius, space, touchTarget } from "@/theme";

export function SearchField({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      accessibilityLabel={placeholder}
      placeholderTextColor={colors.muted}
      autoCorrect={false}
      returnKeyType="search"
      style={styles.search}
    />
  );
}

/** A tappable row: title, optional subtitle, optional right-hand value. */
export function ListItem({
  title,
  subtitle,
  value,
  valueTone,
  onPress,
  label,
  disabled,
}: {
  title: string;
  subtitle?: string | null;
  value?: string;
  valueTone?: "danger" | "muted";
  onPress?: () => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={label ?? [title, subtitle, value].filter(Boolean).join(", ")}
      onPress={onPress}
      disabled={disabled || !onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.rowSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[styles.rowValue, valueTone === "danger" && styles.danger, valueTone === "muted" && styles.mutedText]}>
          {value}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Pick one of a few options (e.g. Not now / Full / Part). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.segmented}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, selected && styles.segmentSelected]}
          >
            <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function AmountRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.amountRow} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.amountLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.amountValue, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

export function Badge({ text, tone = "neutral" }: { text: string; tone?: "neutral" | "success" | "warning" | "danger" }) {
  return <Text style={[styles.badge, styles[`badge_${tone}`]]}>{text}</Text>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.section}>
      {children}
    </Text>
  );
}

export function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <Text accessibilityRole="alert" style={styles.fieldError}>
      {message}
    </Text>
  );
}

/** A full-screen list to pick from (customers, products), with search. */
export function PickerSheet<T>({
  visible,
  title,
  search,
  onSearch,
  searchPlaceholder,
  items,
  loading,
  emptyText,
  renderItem,
  keyOf,
  onClose,
  closeLabel,
  header,
}: {
  visible: boolean;
  title: string;
  search: string;
  onSearch: (text: string) => void;
  searchPlaceholder: string;
  items: T[];
  loading: boolean;
  emptyText: string;
  renderItem: (item: T) => ReactNode;
  keyOf: (item: T) => string;
  onClose: () => void;
  closeLabel: string;
  header?: ReactNode;
}) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet}>
        <View style={styles.sheetHeader}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            {title}
          </Text>
          <Button title={closeLabel} variant="outline" onPress={onClose} />
        </View>
        <SearchField value={search} onChangeText={onSearch} placeholder={searchPlaceholder} />
        {header}
        {loading ? (
          <ActivityIndicator color={colors.blue} style={{ marginTop: space.xl }} />
        ) : (
          <FlatList
            data={items}
            keyExtractor={keyOf}
            renderItem={({ item }) => <>{renderItem(item)}</>}
            keyboardShouldPersistTaps="handled"
            ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
            ListEmptyComponent={<Text style={styles.empty}>{emptyText}</Text>}
            contentContainerStyle={{ paddingVertical: space.md }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  search: {
    minHeight: touchTarget,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontSize: font.md,
    color: colors.text,
    backgroundColor: colors.card,
  },
  row: {
    minHeight: touchTarget + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: font.md, fontWeight: "600", color: colors.navy },
  rowSubtitle: { fontSize: font.sm, color: colors.muted },
  rowValue: { fontSize: font.md, fontWeight: "600", color: colors.text, fontVariant: ["tabular-nums"] },
  danger: { color: colors.danger },
  mutedText: { color: colors.muted },
  segmented: { flexDirection: "row", gap: space.sm, flexWrap: "wrap" },
  segment: {
    minHeight: touchTarget,
    minWidth: 72,
    paddingHorizontal: space.md,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  segmentSelected: { borderColor: colors.blue, backgroundColor: colors.tint },
  segmentText: { fontSize: font.md, color: colors.text },
  segmentTextSelected: { color: colors.blue, fontWeight: "700" },
  amountRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  amountLabel: { fontSize: font.md, color: colors.muted },
  amountValue: { fontSize: font.md, color: colors.text, fontVariant: ["tabular-nums"] },
  strong: { fontWeight: "700", color: colors.navy, fontSize: font.lg },
  badge: {
    alignSelf: "flex-start",
    fontSize: font.sm,
    fontWeight: "600",
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: "hidden",
  },
  badge_neutral: { backgroundColor: "#f1f5f9", color: colors.muted },
  badge_success: { backgroundColor: "#ecfdf5", color: colors.success },
  badge_warning: { backgroundColor: "#fffbeb", color: colors.warning },
  badge_danger: { backgroundColor: "#fef2f2", color: colors.danger },
  section: { fontSize: font.md, fontWeight: "700", color: colors.navy, marginTop: space.sm },
  fieldError: { fontSize: font.sm, color: colors.danger },
  sheet: { flex: 1, backgroundColor: colors.background, padding: space.lg, gap: space.md },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  sheetTitle: { flex: 1, fontSize: font.xl, fontWeight: "700", color: colors.navy },
  empty: { fontSize: font.sm, color: colors.muted, textAlign: "center", marginTop: space.xl },
  dateLabel: { fontSize: font.sm, fontWeight: "600", color: colors.text },
  dateValue: { fontSize: font.sm, color: colors.muted },
});

const PICK = "pick";
/** The calendar day the person tapped (a calendar date, so the phone's own time zone is right). */
const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** Quick date choices (India time from the phone's clock), or any date from the calendar. */
export function DateChoice({
  label,
  value,
  onChange,
  labels,
  allowNone,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  labels: { today: string; tomorrow: string; week: string; none: string; pick: string };
  allowNone?: boolean;
}) {
  const today = indiaToday();
  const quick = [today, addDays(today, 1), addDays(today, 7)];
  const options = [
    ...(allowNone ? [{ value: "none", label: labels.none }] : []),
    { value: quick[0], label: labels.today },
    { value: quick[1], label: labels.tomorrow },
    { value: quick[2], label: labels.week },
    ...(Platform.OS === "android" ? [{ value: PICK, label: labels.pick }] : []),
  ];
  const pick = () =>
    DateTimePickerAndroid.open({
      mode: "date",
      value: value ? fromIso(value) : fromIso(today),
      minimumDate: fromIso(today),
      onChange: (event, date) => {
        if (event.type === "set" && date) onChange(toIso(date));
      },
    });
  const shown = value && !quick.includes(value) ? PICK : (value ?? "none");
  return (
    <View style={{ gap: space.xs }}>
      <Text style={styles.dateLabel}>{label}</Text>
      <Segmented
        label={label}
        value={shown}
        onChange={(v) => (v === PICK ? pick() : onChange(v === "none" ? null : v))}
        options={options}
      />
      {value ? <Text style={styles.dateValue}>{formatBusinessDate(value)}</Text> : null}
    </View>
  );
}
