import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { spacing, typography } from "../../constants/theme";
import { useTheme } from "../../hooks/use-theme";
import { canManageWorkspaceContent, useWorkspace } from "../../context/workspace-context";
import { getBrandProfile, getBrands } from "../../services/workspace/brandService";
import { getCampaigns } from "../../services/workspace/campaignService";
import { getContentTypes, getToneOptions } from "../../services/content/promptTemplateService";
import type { Database } from "../../types/database";
import { POSTING_PLATFORMS, type PostingPlatform } from "../../types/posting";
import { AppSelect, SelectOption } from "../ui/AppSelect";
import { AppInput } from "../ui/AppInput";
import { AppTextarea } from "../ui/AppTextarea";
import { CampaignCreateModal } from "../workspace/CampaignCreateModal";

export interface PromptBuilderValues {
  brand_id: string;
  campaign_id: string;
  platform: PostingPlatform;
  platforms: PostingPlatform[];
  content_type: string;
  tone: string;
  cta: string;
  source_material: string;
}

interface PromptBuilderProps {
  values: PromptBuilderValues;
  onChange: (values: PromptBuilderValues) => void;
}

export function PromptBuilder({ values, onChange }: PromptBuilderProps) {
  const { colors } = useTheme();
  const router = useRouter();
  const { workspaceId, role } = useWorkspace();
  const [brandOptions, setBrandOptions] = useState<SelectOption[]>([]);
  const [brands, setBrands] = useState<Database["public"]["Tables"]["brands"]["Row"][]>([]);
  const [brandProfile, setBrandProfile] = useState<Database["public"]["Tables"]["brand_profiles"]["Row"] | null>(null);
  const [brandProfileError, setBrandProfileError] = useState<string | null>(null);
  const [brandsLoading, setBrandsLoading] = useState(false);
  const [brandsError, setBrandsError] = useState<string | null>(null);
  const [campaignOptions, setCampaignOptions] = useState<SelectOption[]>([]);
  const [campaignsLoading, setCampaignsLoading] = useState(false);
  const [campaignsError, setCampaignsError] = useState<string | null>(null);
  const [campaignVersion, setCampaignVersion] = useState(0);
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const previousWorkspaceId = useRef(workspaceId);

  useEffect(() => {
    if (previousWorkspaceId.current !== workspaceId) {
      previousWorkspaceId.current = workspaceId;
      onChange({ ...values, brand_id: "", campaign_id: "" });
      setCreatingCampaign(false);
    }
  }, [workspaceId, onChange, values]);

  useEffect(() => {
    let cancelled = false;
    setBrandOptions([]);
    setBrands([]);
    if (!workspaceId) {
      setBrandsLoading(false);
      setBrandsError(null);
      return;
    }
    setBrandsLoading(true);
    setBrandsError(null);
    getBrands(workspaceId)
      .then((brands) => {
        if (!cancelled) {
          setBrands(brands);
          setBrandOptions(brands.map((b) => ({ label: b.name, value: b.id })));
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setBrandsError(e instanceof Error ? e.message : "Failed to load brands.");
      })
      .finally(() => {
        if (!cancelled) setBrandsLoading(false);
      });
    return () => { cancelled = true; };
  }, [workspaceId]);

  useEffect(() => {
    let cancelled = false;
    setBrandProfile(null);
    setBrandProfileError(null);
    if (!values.brand_id || !workspaceId) return;
    getBrandProfile(values.brand_id)
      .then((profile) => {
        if (!cancelled) setBrandProfile(profile);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setBrandProfileError(error instanceof Error ? error.message : "Failed to load brand profile.");
        }
      });
    return () => { cancelled = true; };
  }, [workspaceId, values.brand_id]);

  useEffect(() => {
    let cancelled = false;
    setCampaignOptions([]);
    setCampaignsError(null);
    if (!workspaceId || !values.brand_id) {
      setCampaignsLoading(false);
      return;
    }
    setCampaignsLoading(true);
    getCampaigns(workspaceId, values.brand_id, "active")
      .then((campaigns) => {
        if (!cancelled) {
          setCampaignOptions(campaigns.map((campaign) => ({ label: campaign.name, value: campaign.id })));
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setCampaignsError(e instanceof Error ? e.message : "Failed to load campaigns.");
        }
      })
      .finally(() => {
        if (!cancelled) setCampaignsLoading(false);
      });
    return () => { cancelled = true; };
  }, [workspaceId, values.brand_id, campaignVersion]);

  const set = <K extends keyof PromptBuilderValues>(
    key: K,
    value: PromptBuilderValues[K],
  ) => onChange({ ...values, [key]: value });

  function togglePlatform(platform: PostingPlatform) {
    const platforms = values.platforms.includes(platform)
      ? values.platforms.filter((item) => item !== platform)
      : [...values.platforms, platform];
    onChange({
      ...values,
      platforms,
      platform: platforms.includes(values.platform) ? values.platform : platforms[0] ?? values.platform,
    });
  }

  const contentTypeOptions: SelectOption[] = getContentTypes().map((t) => ({
    label: t.label,
    value: t.value,
  }));

  const toneOptions: SelectOption[] = getToneOptions().map((t) => ({
    label: t.label,
    value: t.value,
  }));

  return (
    <View style={{ gap: spacing.lg }}>
      <AppSelect
        label="Brand"
        value={values.brand_id}
        options={brandOptions}
        onChange={(v) => onChange({ ...values, brand_id: v, campaign_id: "" })}
        placeholder={brandsLoading ? "Loading brands…" : "Select a brand"}
        error={brandsError ?? undefined}
      />
      {!brandsLoading && !brandsError && brandOptions.length === 0 && (
        <View style={{ marginTop: -spacing.sm, paddingHorizontal: spacing.xs }}>
          <Text style={{ ...typography.caption, color: colors.textMuted }}>
            No brands found.{" "}
            <Pressable
              onPress={() => router.push(`/workspace/${workspaceId}/brands`)}
              accessibilityRole="link"
              style={{ display: "flex" }}
            >
              <Text style={{ ...typography.caption, color: colors.primary, textDecorationLine: "underline" }}>
                Create one in Workspace Settings.
              </Text>
            </Pressable>
          </Text>
        </View>
      )}
      {values.brand_id && !!brands.find((brand) => brand.id === values.brand_id)?.voice_summary && (
        <Text numberOfLines={3} style={{ ...typography.caption, color: colors.textSecondary }}>
          Brand voice: {brands.find((brand) => brand.id === values.brand_id)?.voice_summary}
        </Text>
      )}
      {brandProfile?.tone_keywords?.length ? (
        <Text style={{ ...typography.caption, color: colors.textSecondary }}>
          Brand tone keywords: {brandProfile.tone_keywords.join(", ")}
        </Text>
      ) : null}
      {brandProfileError && (
        <Text style={{ ...typography.caption, color: colors.danger }}>{brandProfileError}</Text>
      )}
      <AppSelect
        label="Campaign (optional)"
        value={values.campaign_id}
        options={campaignOptions}
        onChange={(v) => set("campaign_id", v)}
        placeholder={
          !values.brand_id ? "Select a brand first"
            : campaignsLoading ? "Loading campaigns..."
              : campaignsError ? "Unable to load campaigns"
                : campaignOptions.length ? "Select a campaign"
                  : "No active campaigns for this brand"
        }
        error={campaignsError ?? undefined}
        disabled={!workspaceId || !values.brand_id || campaignsLoading || !!campaignsError}
      />
      {campaignsError && (
        <Pressable onPress={() => setCampaignVersion((version) => version + 1)} accessibilityRole="button">
          <Text style={{ ...typography.caption, color: colors.primary }}>Retry loading campaigns</Text>
        </Pressable>
      )}
      {canManageWorkspaceContent(role) && (
        <Pressable
          onPress={() => setCreatingCampaign(true)}
          disabled={!workspaceId || !values.brand_id}
          accessibilityRole="button"
          accessibilityState={{ disabled: !workspaceId || !values.brand_id }}
        >
          <Text style={{ ...typography.caption, color: colors.primary, opacity: values.brand_id ? 1 : 0.5 }}>
            + Create Campaign
          </Text>
        </Pressable>
      )}
      {creatingCampaign && workspaceId && values.brand_id && (
        <CampaignCreateModal
          workspaceId={workspaceId}
          brands={brandOptions}
          initialBrandId={values.brand_id}
          onClose={() => setCreatingCampaign(false)}
          onCreated={(campaign) => {
            setCreatingCampaign(false);
            onChange({ ...values, campaign_id: campaign.id });
            setCampaignVersion((version) => version + 1);
          }}
        />
      )}
      <View style={{ gap: spacing.sm }}>
        <Text style={{ ...typography.caption, color: colors.textSecondary }}>Publish To</Text>
        {POSTING_PLATFORMS.map((platform) => {
          const selected = values.platforms.includes(platform.value);
          return (
            <Pressable
              key={platform.value}
              onPress={() => togglePlatform(platform.value)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xs }}
            >
              <Text style={{ ...typography.body, color: selected ? colors.primary : colors.textMuted }}>
                {selected ? "☑" : "☐"}
              </Text>
              <Text style={{ ...typography.body, color: colors.textPrimary }}>{platform.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {values.platforms.length > 1 && (
        <AppSelect
          label="Optimize shared content for"
          value={values.platform}
          options={POSTING_PLATFORMS.filter((platform) => values.platforms.includes(platform.value))}
          onChange={(value) => {
            const platform = POSTING_PLATFORMS.find((option) => option.value === value);
            if (platform) set("platform", platform.value);
          }}
        />
      )}
      <AppSelect
        label="Content Type"
        value={values.content_type}
        options={contentTypeOptions}
        onChange={(v) => set("content_type", v)}
        placeholder="Select content type"
      />
      <AppSelect
        label="Tone"
        value={values.tone}
        options={toneOptions}
        onChange={(v) => set("tone", v)}
        placeholder="Select tone"
      />
      <AppInput
        label="Call to Action (optional)"
        value={values.cta}
        onChangeText={(v) => set("cta", v)}
        placeholder="e.g. Shop now at our link in bio"
      />
      <AppTextarea
        label="Source Material (optional)"
        value={values.source_material}
        onChangeText={(v) => set("source_material", v)}
        placeholder="Paste product info, brief, or key points…"
        numberOfLines={4}
      />
    </View>
  );
}
