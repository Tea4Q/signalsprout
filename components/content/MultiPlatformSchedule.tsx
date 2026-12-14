import { ScheduleForm } from "@/components/calendar/ScheduleForm";
import { AppSelect, type SelectOption } from "@/components/ui/AppSelect";
import { AppInput } from "@/components/ui/AppInput";
import { spacing, typography } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { supabase } from "@/lib/supabase";
import { POSTING_PLATFORMS, type PlatformSettings, type PostingPlatform } from "@/types/posting";
import type { WallTime } from "@/services/scheduling/timeZone";
import React, { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Pressable, Text, View } from "react-native";

interface MultiPlatformScheduleProps {
  workspaceId: string;
  brandId: string;
  platforms: PostingPlatform[];
  settings: PlatformSettings;
  setSettings: Dispatch<SetStateAction<PlatformSettings>>;
  scheduled: boolean;
  mode: "same" | "custom";
  onChangeMode: (mode: "same" | "custom") => void;
  sharedSchedule: WallTime;
  onChangeSharedSchedule: (value: WallTime) => void;
  timeZone: string;
  onChangeTimeZone: (value: string) => void;
  onLoadingChange: (loading: boolean) => void;
  onErrorChange: (error: string | null) => void;
}

export function MultiPlatformSchedule({
  workspaceId,
  brandId,
  platforms,
  settings,
  setSettings,
  scheduled,
  mode,
  onChangeMode,
  sharedSchedule,
  onChangeSharedSchedule,
  timeZone,
  onChangeTimeZone,
  onLoadingChange,
  onErrorChange,
}: MultiPlatformScheduleProps) {
  const { colors } = useTheme();
  const [accounts, setAccounts] = useState<Partial<Record<PostingPlatform, SelectOption[]>>>({});
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const platformKey = platforms.join(",");

  useEffect(() => {
    let cancelled = false;
    const selected = platformKey.split(",") as PostingPlatform[];
    setAccounts({});
    setLoadError(false);
    onErrorChange(null);
    onLoadingChange(true);
    async function loadAccounts() {
      try {
        const { data, error } = await supabase
          .from("social_accounts")
          .select("id, account_name, platform, brand_id")
          .eq("workspace_id", workspaceId)
          .eq("status", "active")
          .in("platform", selected);
        if (cancelled) return;
        if (error) throw error;
        const options: Partial<Record<PostingPlatform, SelectOption[]>> = {};
        for (const platform of selected) {
          options[platform] = (data ?? [])
            .filter((account) => account.platform === platform && (!account.brand_id || account.brand_id === brandId))
            .map((account) => ({ label: account.account_name, value: account.id }));
        }
        setAccounts(options);
        setSettings((current) => {
          const next = { ...current };
          for (const platform of selected) {
            const choices = options[platform] ?? [];
            const existing = current[platform].socialAccountId;
            const selectedId = choices.some((choice) => choice.value === existing)
              ? existing
              : choices.length === 1 ? choices[0].value : null;
            next[platform] = { ...current[platform], socialAccountId: selectedId };
          }
          return next;
        });
        onLoadingChange(false);
      } catch (error: unknown) {
        if (!cancelled) {
          setLoadError(true);
          const message = error instanceof Error ? error.message
            : typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
              ? error.message : "Failed to load social accounts.";
          onErrorChange(message);
          onLoadingChange(false);
        }
      }
    }
    void loadAccounts();
    return () => { cancelled = true; };
  }, [workspaceId, brandId, platformKey, setSettings, onLoadingChange, onErrorChange, retry]);

  return (
    <View style={{ gap: spacing.xl }}>
      {scheduled && (
        <View style={{ gap: spacing.lg }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.lg }}>
            {([
              ["same", "Use same time for all platforms"],
              ["custom", "Customize by platform"],
            ] as const).map(([value, label]) => (
              <Pressable key={value} onPress={() => onChangeMode(value)} accessibilityRole="radio" accessibilityState={{ checked: mode === value }}>
                <Text style={{ ...typography.body, color: mode === value ? colors.primary : colors.textSecondary }}>
                  {mode === value ? "● " : "○ "}{label}
                </Text>
              </Pressable>
            ))}
          </View>
          <AppInput label="Timezone" value={timeZone} onChangeText={onChangeTimeZone} placeholder="America/New_York" autoCapitalize="none" autoCorrect={false} />
          {mode === "same" && (
            <ScheduleForm
              workspaceId={workspaceId}
              platform={platforms[0]}
              scheduledFor={sharedSchedule}
              timeZone={timeZone}
              onChangeTimeZone={onChangeTimeZone}
              socialAccountId={null}
              onChangeDate={onChangeSharedSchedule}
              onChangeSocialAccount={() => {}}
              hideAccountSelector
              hideTimeZone
            />
          )}
        </View>
      )}
      {loadError && (
        <Pressable onPress={() => setRetry((value) => value + 1)} accessibilityRole="button">
          <Text style={{ ...typography.caption, color: colors.primary }}>Retry loading accounts</Text>
        </Pressable>
      )}
      {platforms.map((platform) => {
        const label = POSTING_PLATFORMS.find((item) => item.value === platform)?.label ?? platform;
        const options = accounts[platform] ?? [];
        return (
          <View key={platform} style={{ gap: spacing.md }}>
            <Text style={{ ...typography.h3, color: colors.textPrimary }}>{label}</Text>
            <AppSelect
              label={`${label} Account`}
              value={settings[platform].socialAccountId}
              options={options}
              onChange={(id) => setSettings((current) => ({
                ...current,
                [platform]: { ...current[platform], socialAccountId: id },
              }))}
              placeholder={options.length ? "Select an account" : "No account connected for this brand"}
              disabled={!options.length}
            />
            {scheduled && mode === "custom" && (
              <ScheduleForm
                workspaceId={workspaceId}
                platform={platform}
                scheduledFor={settings[platform].scheduledFor}
                timeZone={timeZone}
                onChangeTimeZone={onChangeTimeZone}
                socialAccountId={settings[platform].socialAccountId}
                onChangeDate={(date) => setSettings((current) => ({
                  ...current,
                  [platform]: { ...current[platform], scheduledFor: date },
                }))}
                onChangeSocialAccount={() => {}}
                hideAccountSelector
                hideTimeZone
              />
            )}
          </View>
        );
      })}
    </View>
  );
}
