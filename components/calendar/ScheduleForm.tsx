import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { radius, spacing, typography } from "../../constants/theme";
import { useTheme } from "../../hooks/use-theme";
import { supabase } from "../../lib/supabase";
import { AppSelect, SelectOption } from "../ui/AppSelect";
import { AppInput } from "../ui/AppInput";
import type { WallTime } from "../../services/scheduling/timeZone";

import type { Database } from "../../types/database";

type PlatformType = Database["public"]["Enums"]["platform_type"];

interface ScheduleFormProps {
  workspaceId: string;
  platform: PlatformType;
  scheduledFor: WallTime;
  timeZone: string;
  onChangeTimeZone: (timeZone: string) => void;
  socialAccountId: string | null;
  onChangeDate: (date: WallTime) => void;
  onChangeSocialAccount: (id: string) => void;
  /** When true, the account selector is hidden (rendered by the parent instead) */
  hideAccountSelector?: boolean;
  hideTimeZone?: boolean;
}

export function ScheduleForm({
  workspaceId,
  platform,
  scheduledFor,
  timeZone,
  onChangeTimeZone,
  socialAccountId,
  onChangeDate,
  onChangeSocialAccount,
  hideAccountSelector = false,
  hideTimeZone = false,
}: ScheduleFormProps) {
  const { colors } = useTheme();
  const [accounts, setAccounts] = useState<SelectOption[]>([]);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);

  useEffect(() => {
    if (hideAccountSelector) return;
    supabase
      .from("social_accounts")
      .select("id, account_name, platform")
      .eq("workspace_id", workspaceId)
      .eq("platform", platform)
      .eq("status", "active")
      .then(({ data }) => {
        const options = (data ?? []).map((a) => ({
          label: a.account_name,
          value: a.id,
        }));
        setAccounts(options);
        if (options.length === 1 && !socialAccountId) {
          onChangeSocialAccount(options[0].value);
        }
      });
  }, [workspaceId, platform, socialAccountId, onChangeSocialAccount, hideAccountSelector]);

  const pickerValue = new Date(`${scheduledFor.date}T${scheduledFor.time}:00Z`);

  const handleDateChange = (_: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS !== "ios") setShowDatePicker(false);
    if (selected) {
      onChangeDate({ ...scheduledFor, date: selected.toISOString().slice(0, 10) });
    }
  };

  const handleTimeChange = (_: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS !== "ios") setShowTimePicker(false);
    if (selected) {
      onChangeDate({ ...scheduledFor, time: selected.toISOString().slice(11, 16) });
    }
  };

  const inputStyle = {
    height: 48,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingLeft: spacing.lg,
    paddingRight: spacing.lg,
    color: colors.textPrimary,
    fontSize: 15,
    fontFamily: "System",
    width: "100%",
    boxSizing: "border-box",
    outline: "none",
  } as unknown as object;

  return (
    <View style={{ gap: spacing.lg }}>
      {/* Date */}
      <View style={{ gap: spacing.xs }}>
        <Text style={{ ...typography.caption, color: colors.textSecondary }}>
          Date
        </Text>

        {Platform.OS === "web" ? (
          <input
            type="date"
            title="Select date"
            aria-label="Select date"
            value={scheduledFor.date}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              if (!e.target.value) return;
              onChangeDate({ ...scheduledFor, date: e.target.value });
            }}
            style={inputStyle}
          />
        ) : (
          <>
            <Pressable
              onPress={() => setShowDatePicker(true)}
              style={{
                height: 48,
                backgroundColor: colors.surfaceAlt,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.border,
                paddingHorizontal: spacing.lg,
                justifyContent: "center",
              }}
              accessibilityRole="button"
              accessibilityLabel="Select date"
            >
              <Text style={{ ...typography.body, color: colors.textPrimary }}>
                {scheduledFor.date}
              </Text>
            </Pressable>
            {showDatePicker && (
              <DateTimePicker
                value={pickerValue}
                mode="date"
                timeZoneName="UTC"
                display={Platform.OS === "ios" ? "inline" : "default"}
                onChange={handleDateChange}
              />
            )}
          </>
        )}
      </View>

      {/* Time */}
      <View style={{ gap: spacing.xs }}>
        <Text style={{ ...typography.caption, color: colors.textSecondary }}>
          Time
        </Text>

        {Platform.OS === "web" ? (
          <input
            type="time"
            title="Select time"
            aria-label="Select time"
            value={scheduledFor.time}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              if (!e.target.value) return;
              onChangeDate({ ...scheduledFor, time: e.target.value });
            }}
            style={inputStyle}
          />
        ) : (
          <>
            <Pressable
              onPress={() => setShowTimePicker(true)}
              style={{
                height: 48,
                backgroundColor: colors.surfaceAlt,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.border,
                paddingHorizontal: spacing.lg,
                justifyContent: "center",
              }}
              accessibilityRole="button"
              accessibilityLabel="Select time"
            >
              <Text style={{ ...typography.body, color: colors.textPrimary }}>
                {scheduledFor.time}
              </Text>
            </Pressable>
            {showTimePicker && (
              <DateTimePicker
                value={pickerValue}
                mode="time"
                timeZoneName="UTC"
                display={Platform.OS === "ios" ? "spinner" : "default"}
                onChange={handleTimeChange}
              />
            )}
          </>
        )}
      </View>

      {!hideTimeZone && (
        <AppInput
          label="Timezone"
          value={timeZone}
          onChangeText={onChangeTimeZone}
          placeholder="America/New_York"
          autoCapitalize="none"
          autoCorrect={false}
        />
      )}

      {/* Social account selector — hidden when parent renders it at a higher level */}
      {!hideAccountSelector && (
        <AppSelect
          label={`${platform.charAt(0).toUpperCase() + platform.slice(1)} Account`}
          value={socialAccountId}
          options={accounts}
          onChange={onChangeSocialAccount}
          placeholder="Select account"
        />
      )}
    </View>
  );
}
