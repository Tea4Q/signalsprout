import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { randomUUID } from "expo-crypto";
import { radius, spacing, typography } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { canEdit, useWorkspace } from "@/context/workspace-context";
import { PromptBuilder, PromptBuilderValues } from "@/components/content/PromptBuilder";
import { MultiPlatformSchedule } from "@/components/content/MultiPlatformSchedule";
import { CaptionEditor } from "@/components/content/CaptionEditor";
import { HashtagList } from "@/components/content/HashtagList";
import { CreativePreview } from "@/components/content/CreativePreview";
import { generateContent, GeneratedContent } from "@/services/content/contentGenerationService";
import { generateImage, GeneratedImage } from "@/services/content/imageGenerationService";
import { createPost, linkPostAsset } from "@/services/scheduling/postService";
import { publishNow, schedulePost } from "@/services/scheduling/schedulerService";
import { applySharedSchedule, buildPlatformPostPlans, buildScheduledPlatformPostPlans, createPlatformPosts, createScheduledPlatformPosts, sharedCaptionText, validateMultiPlatformAction, type PlatformPostResult } from "@/services/scheduling/multiPlatformPostService";
import { uploadExternalImage,
  uploadVideo,
  setAsCharacterReference,
  getCharacterReference,
  getProductShot,
  getAssetPublicUrl,
} from "@/services/content/assetService";
import { AppTextarea } from "@/components/ui/AppTextarea";
import { AssetPickerSheet } from "@/components/assets/AssetPickerSheet";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppSelect, SelectOption } from "@/components/ui/AppSelect";
import { ScheduleForm } from "@/components/calendar/ScheduleForm";
import { supabase } from "@/lib/supabase";
import { POSTING_PLATFORMS, type PlatformSettings } from "@/types/posting";
import { defaultWallTime, deviceTimeZone, futureSchedule, type WallTime } from "@/services/scheduling/timeZone";

const TOTAL_STEPS = 4;

const DEFAULT_FORM: PromptBuilderValues = {
  brand_id: "",
  campaign_id: "",
  platform: "instagram",
  platforms: ["instagram"],
  content_type: "",
  tone: "",
  cta: "",
  source_material: "",
};

function defaultPlatformSettings(): PlatformSettings {
  return {
    instagram: { socialAccountId: null, scheduledFor: defaultWallTime() },
    facebook: { socialAccountId: null, scheduledFor: defaultWallTime() },
    pinterest: { socialAccountId: null, scheduledFor: defaultWallTime() },
    tiktok: { socialAccountId: null, scheduledFor: defaultWallTime() },
  };
}

export default function CreatePostModal() {
  const { colors } = useTheme();
  const router = useRouter();
  const { workspaceId, role } = useWorkspace();
  const canWrite = canEdit(role);

  const [step, setStep] = useState(1);
  const [form, setForm] = useState<PromptBuilderValues>(DEFAULT_FORM);
  const [content, setContent] = useState<GeneratedContent | null>(null);
  const [image, setImage] = useState<GeneratedImage | null>(null);
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [destinationUrl, setDestinationUrl] = useState("");
  const [isCharacterRef, setIsCharacterRef] = useState(false);
  const [existingCharRef, setExistingCharRef] = useState(false);
  const [imagePrompt, setImagePrompt] = useState("");
  const [charRefUrl, setCharRefUrl] = useState<string | null>(null);

  // Brand details for the creative preview
  const [brandName, setBrandName] = useState<string | undefined>(undefined);
  const [brandAvatarUrl, setBrandAvatarUrl] = useState<string | null>(null);
  const [productShotUrl, setProductShotUrl] = useState<string | null>(null);

  // "image" | "video" — only exposed for instagram/tiktok platforms
  const [mediaType, setMediaType] = useState<"image" | "video">("image");
  const [uploadingVideo, setUploadingVideo] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState<WallTime>(defaultWallTime);
  const [timeZone, setTimeZone] = useState(deviceTimeZone);
  const [scheduleMode, setScheduleMode] = useState<"same" | "custom">("same");
  const [socialAccountId, setSocialAccountId] = useState<string | null>(null);
  const [socialAccounts, setSocialAccounts] = useState<SelectOption[]>([]);
  const [pinTitle, setPinTitle] = useState("");
  const [newHashtag, setNewHashtag] = useState("");
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(defaultPlatformSettings);
  const [multiAccountsLoading, setMultiAccountsLoading] = useState(false);
  const [multiAccountsError, setMultiAccountsError] = useState<string | null>(null);
  const [batchResults, setBatchResults] = useState<PlatformPostResult[] | null>(null);
  const batchRunning = useRef(false);

  const s = styles(colors);

  useEffect(() => {
    if (!canWrite) router.back();
  }, [canWrite, router]);

  useEffect(() => {
    setPlatformSettings(defaultPlatformSettings());
  }, [workspaceId, form.brand_id]);

  // ── Fetch brand details (name, website, social avatar) for preview ────────
  useEffect(() => {
    if (!form.brand_id || !workspaceId) {
      setBrandName(undefined);
      setBrandAvatarUrl(null);
      setProductShotUrl(null);
      return;
    }
    // Fetch brand name + website_url, social account avatar, and product shot in parallel
    Promise.all([
      supabase
        .from("brands")
        .select("name, website_url")
        .eq("id", form.brand_id)
        .single(),
      supabase
        .from("social_accounts")
        .select("avatar_url, account_name")
        .eq("workspace_id", workspaceId)
        .eq("brand_id", form.brand_id)
        .eq("platform", form.platform)
        .eq("status", "active")
        .maybeSingle(),
      getProductShot(form.brand_id),
    ]).then(([{ data: brand }, { data: social }, productShot]) => {
      if (brand) {
        setBrandName(social?.account_name ?? brand.name);
        // Pre-populate destination URL with brand website only if user hasn't typed one yet
        setDestinationUrl((prev) => (prev === "" && brand.website_url ? brand.website_url : prev));
      }
      setBrandAvatarUrl(social?.avatar_url ?? null);
      setProductShotUrl(productShot ? getAssetPublicUrl(productShot.file_path) : null);
    });
  }, [form.brand_id, form.platform, workspaceId]);

  // ── Step 4: load social accounts for the selected platform ───────────────
  useEffect(() => {
    if (step !== 4 || !workspaceId || form.platforms.length !== 1) return;
    supabase
      .from("social_accounts")
      .select("id, account_name, platform")
      .eq("workspace_id", workspaceId)
      .eq("platform", form.platform)
      .eq("status", "active")
      .then(({ data }) => {
        const opts = (data ?? []).map((a) => ({ label: a.account_name, value: a.id }));
        setSocialAccounts(opts);
        if (opts.length === 1) {
          setSocialAccountId(opts[0].value);
          return;
        }
        if (opts.every((option) => option.value !== socialAccountId)) {
          setSocialAccountId(null);
        }
      });
  }, [step, workspaceId, form.platform, form.platforms.length, socialAccountId]);

  // ── Reset mediaType when platform changes to one that doesn't support video ──
  useEffect(() => {
    if (mediaType === "video" && form.platforms.length > 1 &&
      form.platforms.some((platform) => platform === "pinterest" || platform === "facebook")) {
      setImage(null);
      setMediaType("image");
    } else if (form.platforms.length === 1 && form.platform !== "instagram" && form.platform !== "tiktok") {
      setMediaType("image");
    }
  }, [form.platform, form.platforms, mediaType]);

  // ── Step 1 → Step 2: generate content ──────────────────────────────────────
  const handleGenerate = useCallback(async () => {
    if (!workspaceId) return;
    if (!form.brand_id || !form.platforms.length || !form.content_type || !form.tone) {
      setError("Please select a brand, at least one platform, a content type, and a tone.");
      return;
    }
    setError(null);
    setGenerating(true);
    try {
      const result = await generateContent({
        brand_id: form.brand_id,
        workspace_id: workspaceId,
        platform: form.platform,
        content_type: form.content_type,
        tone: form.tone,
        cta: form.cta || undefined,
        source_material: form.source_material || undefined,
      });
      setContent(result);
      setCaption(result.caption);
      setHashtags(result.hashtags);
      setImagePrompt(result.image_prompt);
      setStep(2);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Generation failed.");
    } finally {
      setGenerating(false);
    }
  }, [form, workspaceId]);

  // ── Step 2 → Step 3: go to image step ────────────────────────────────────
  const handleToImageStep = useCallback(() => {
    setStep(3);
  }, []);

  // ── Step 3: check for existing character reference ────────────────────────
  React.useEffect(() => {
    if (step === 3 && form.brand_id) {
      getCharacterReference(form.brand_id).then((ref) => {
        setExistingCharRef(ref !== null);
        setCharRefUrl(ref ? getAssetPublicUrl(ref.file_path) : null);
      });
    }
  }, [step, form.brand_id]);

  // ── Step 3: generate image ────────────────────────────────────────────────
  const handleGenerateImage = useCallback(async () => {
    if (!workspaceId || !content) return;
    setError(null);
    setGeneratingImage(true);
    try {
      const result = await generateImage(
        imagePrompt || content.image_prompt,
        form.platform,
        form.brand_id,
        workspaceId,
        charRefUrl ?? undefined,
        productShotUrl ?? undefined,
      );
      setImage(result);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Image generation failed.");
    } finally {
      setGeneratingImage(false);
    }
  }, [imagePrompt, charRefUrl, productShotUrl, content, form.platform, form.brand_id, workspaceId]);

  const handleRegenerateImage = useCallback(async () => {
    if (!workspaceId || !content) return;
    setError(null);
    setGeneratingImage(true);
    try {
      const result = await generateImage(
        imagePrompt || content.image_prompt,
        form.platform,
        form.brand_id,
        workspaceId,
        charRefUrl ?? undefined,
        productShotUrl ?? undefined,
      );
      setImage(result);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Image regeneration failed.");
    } finally {
      setGeneratingImage(false);
    }
  }, [imagePrompt, charRefUrl, productShotUrl, content, form.platform, form.brand_id, workspaceId]);

  // ── Step 3: upload video from device ─────────────────────────────────────
  const handleUploadVideo = useCallback(async () => {
    if (!workspaceId || !form.brand_id) return;
    setError(null);
    setUploadingVideo(true);
    try {
      const result = await uploadVideo(workspaceId, form.brand_id);
      setImage(result);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Upload failed.";
      if (msg !== "No video selected.") setError(msg);
    } finally {
      setUploadingVideo(false);
    }
  }, [workspaceId, form.brand_id]);

  // ── Step 3: upload image from device ────────────────────────────────────
  const handleUploadImage = useCallback(async () => {
    if (!workspaceId || !form.brand_id) return;
    setError(null);
    setUploadingImage(true);
    try {
      const result = await uploadExternalImage(workspaceId, form.brand_id);
      setImage(result);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Upload failed.";
      if (msg !== "No image selected.") setError(msg);
    } finally {
      setUploadingImage(false);
    }
  }, [workspaceId, form.brand_id]);

  // ── Step 3 → Step 4: review ───────────────────────────────────────────────
  const handleToReview = useCallback(() => {
    setPinTitle(content?.pin_title ?? "");
    setStep(4);
  }, [content]);

  // ── Step 4: save (draft or scheduled) ────────────────────────────────────
  const handleSave = useCallback(async (schedule: boolean) => {
    if (!workspaceId) return;

    let scheduledAt: string | null = null;
    if (schedule) {
      if (!socialAccountId) {
        setError("Please select a social account before scheduling.");
        return;
      }
      if (form.platform === "facebook" && mediaType === "video") {
        setError("Facebook video publishing is not available yet. Use an image or text post for now.");
        return;
      }
      try {
        scheduledAt = futureSchedule(scheduledFor, timeZone);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Invalid scheduled time.");
        return;
      }
    }

    setError(null);
    setSaving(true);
    try {
      const post = await createPost({
        brand_id: form.brand_id,
        campaign_id: form.campaign_id || null,
        workspace_id: workspaceId,
        platform: form.platform,
        hook: content?.hook ?? null,
        caption,
        hashtags,
        title: form.platform === "pinterest" ? (pinTitle.trim() || null) : null,
        destination_url: destinationUrl.trim() || null,
        media_type: mediaType,
        status: "draft",
        social_account_id: socialAccountId ?? null,
      });
      if (image) {
        await linkPostAsset(post.id, image.asset_id);
        if (isCharacterRef && mediaType === "image") {
          await setAsCharacterReference(image.asset_id, form.brand_id);
        }
      }
      if (scheduledAt) {
        await schedulePost(post.id, scheduledAt, timeZone);
      }
      router.back();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }, [form, workspaceId, content, caption, hashtags, pinTitle, destinationUrl, mediaType, image, isCharacterRef, scheduledFor, timeZone, socialAccountId, router]);

  // ── Step 4: publish immediately ───────────────────────────────────────────
  const handlePublishNow = useCallback(async () => {
    if (!workspaceId) return;
    if (!socialAccountId) {
      setError("Please select a social account before publishing.");
      return;
    }
    if (form.platform === "facebook" && mediaType === "video") {
      setError("Facebook video publishing is not available yet. Use an image or text post for now.");
      return;
    }
    if (form.platform === "instagram" && mediaType === "video") {
      setError("Instagram Reels are only available through scheduled publishing right now.");
      return;
    }
    setError(null);
    setPublishing(true);
    try {
      const post = await createPost({
        brand_id: form.brand_id,
        campaign_id: form.campaign_id || null,
        workspace_id: workspaceId,
        platform: form.platform,
        hook: content?.hook ?? null,
        caption,
        hashtags,
        title: form.platform === "pinterest" ? (pinTitle.trim() || null) : null,
        destination_url: destinationUrl.trim() || null,
        media_type: mediaType,
        status: "approved",
        scheduled_for: null,
        social_account_id: socialAccountId,
      });
      if (image) {
        await linkPostAsset(post.id, image.asset_id);
        if (isCharacterRef && mediaType === "image") {
          await setAsCharacterReference(image.asset_id, form.brand_id);
        }
      }
      await publishNow(post.id);
      router.back();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Publish failed.");
    } finally {
      setPublishing(false);
    }
  }, [form, workspaceId, content, caption, hashtags, pinTitle, destinationUrl, mediaType, image, isCharacterRef, socialAccountId, router]);

  const handleMultiPlatformAction = useCallback(async (action: "draft" | "schedule" | "publish") => {
    if (!workspaceId || form.platforms.length < 2 || batchResults || saving || publishing || batchRunning.current) return;
    if (multiAccountsLoading || multiAccountsError) {
      setError(multiAccountsError ?? "Wait for social accounts to finish loading.");
      return;
    }
    const effectiveSettings = scheduleMode === "same"
      ? applySharedSchedule(platformSettings, form.platforms, scheduledFor)
      : platformSettings;
    const validationError = action === "schedule" ? null : validateMultiPlatformAction({
      action,
      platforms: form.platforms,
      settings: effectiveSettings,
      timeZone,
      hasMedia: !!image,
      mediaType,
      caption,
      hashtags,
      hook: content?.hook ?? null,
      now: new Date(),
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    batchRunning.current = true;
    setError(null);
    if (action === "publish") setPublishing(true);
    else setSaving(true);
    let dispatchStarted = false;
    try {
      if (image && isCharacterRef && mediaType === "image") {
        await setAsCharacterReference(image.asset_id, form.brand_id);
      }
      const planInput = {
        groupId: randomUUID(),
        platforms: form.platforms,
        settings: effectiveSettings,
        timeZone,
        pinTitle,
        sharedPost: {
          workspace_id: workspaceId,
          brand_id: form.brand_id,
          campaign_id: form.campaign_id || null,
          hook: content?.hook ?? null,
          caption,
          hashtags,
          destination_url: destinationUrl.trim() || null,
          media_type: mediaType,
        },
      };
      if (action === "schedule") {
        const plans = buildScheduledPlatformPostPlans({ ...planInput, hasMedia: !!image, mediaType, now: new Date() });
        dispatchStarted = true;
        setBatchResults(await createScheduledPlatformPosts(plans, image?.asset_id ?? null));
      } else {
        const plans = buildPlatformPostPlans({ ...planInput, action });
        dispatchStarted = true;
        setBatchResults(await createPlatformPosts(plans, action, image?.asset_id ?? null));
      }
    } catch (e: unknown) {
      if (dispatchStarted) {
        setBatchResults(form.platforms.map((platform) => ({
          platform,
          postId: null,
          success: false,
          message: "The result is uncertain. Check Content Studio and the platform before retrying.",
        })));
      } else {
        batchRunning.current = false;
        setError(e instanceof Error ? e.message : "Could not prepare the posts.");
      }
    } finally {
      setSaving(false);
      setPublishing(false);
    }
  }, [workspaceId, form, batchResults, saving, publishing, multiAccountsLoading, multiAccountsError, platformSettings, scheduleMode, scheduledFor, timeZone, image, mediaType, caption, hashtags, content, isCharacterRef, pinTitle, destinationUrl]);

  const handleBack = () => {
    if (saving || publishing) return;
    if (batchResults) router.back();
    else if (step > 1) setStep((s) => s - 1);
    else router.back();
  };

  const removeHashtag = (tag: string) =>
    setHashtags((prev) => prev.filter((t) => t !== tag));

  const handleAddHashtag = useCallback(() => {
    const tag = newHashtag.trim().replace(/^#+/, "");
    if (!tag) return;
    const formatted = `#${tag}`;
    setHashtags((prev) => (prev.includes(formatted) ? prev : [...prev, formatted]));
    setNewHashtag("");
  }, [newHashtag]);

  return (
    <SafeAreaView style={s.safeArea}>
      {/* Header */}
      <View style={s.header}>
        <Pressable onPress={handleBack} disabled={saving || publishing} accessibilityRole="button" accessibilityLabel="Back">
          <Text style={{ ...typography.body, color: colors.secondary }}>
            {batchResults ? "Close" : step === 1 ? "Cancel" : "Back"}
          </Text>
        </Pressable>
        <Text style={{ ...typography.h3, color: colors.textPrimary }}>
          {step === 1
            ? "New Post"
            : step === 2
            ? "Review Content"
            : step === 3
            ? "Add Creative"
            : "Review & Save"}
        </Text>
        <Text style={{ ...typography.caption, color: colors.textMuted }}>
          {step}/{TOTAL_STEPS}
        </Text>
      </View>

      {/* Step indicator */}
      <View style={s.stepIndicator}>
        {Array.from({ length: TOTAL_STEPS }, (_, i) => (
          <View
            key={i}
            style={[
              s.stepDot,
              { backgroundColor: i + 1 <= step ? colors.primary : colors.border },
            ]}
          />
        ))}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={s.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Error banner */}
        {!!error && (
          <View style={s.errorBanner}>
            <Text style={{ ...typography.caption, color: colors.danger }}>{error}</Text>
          </View>
        )}

        {/* ── Step 1: Build Prompt ── */}
        {step === 1 && (
          <View style={{ gap: spacing.xl }}>
            <PromptBuilder values={form} onChange={setForm} />
            <AppButton
              label={generating ? "Generating…" : "Generate Content"}
              onPress={handleGenerate}
              disabled={generating}
              loading={generating}
            />
          </View>
        )}

        {/* ── Step 2: Review Caption & Hashtags ── */}
        {step === 2 && content && (
          <View style={{ gap: spacing.xl }}>
            {/* Hook */}
            <View style={{ gap: spacing.xs }}>
              <Text style={{ ...typography.caption, color: colors.textSecondary }}>
                Hook
              </Text>
              <View style={s.infoBox}>
                <Text style={{ ...typography.body, color: colors.textPrimary }}>
                  {content.hook}
                </Text>
              </View>
            </View>

            <CaptionEditor
              value={caption}
              onChange={setCaption}
              platform={form.platforms.includes("pinterest") ? "pinterest" : form.platform}
              label={form.platforms.length > 1 ? "Shared Caption" : "Caption"}
              characterCount={form.platforms.length > 1 && form.platforms.includes("pinterest") ? sharedCaptionText(caption, hashtags).length : undefined}
              countLabel={form.platforms.length > 1 && form.platforms.includes("pinterest") ? "Caption and hashtags" : undefined}
            />

            <HashtagList
              hashtags={hashtags}
              onRemove={removeHashtag}
            />

            {/* Pinterest extras */}
            {form.platforms.includes("pinterest") && (
              <>
                <View style={{ gap: spacing.xs }}>
                  <Text style={{ ...typography.caption, color: colors.textSecondary }}>
                    Pin Title
                  </Text>
                  <View style={s.infoBox}>
                    <Text style={{ ...typography.body, color: colors.textPrimary }}>
                      {content.pin_title}
                    </Text>
                  </View>
                </View>
                <View style={{ gap: spacing.xs }}>
                  <Text style={{ ...typography.caption, color: colors.textSecondary }}>
                    Pin Description
                  </Text>
                  <View style={s.infoBox}>
                    <Text style={{ ...typography.body, color: colors.textPrimary }}>
                      {content.pin_description}
                    </Text>
                  </View>
                </View>
              </>
            )}

            {/* Destination URL */}
            <AppInput
              label={
                form.platform === "pinterest"
                  ? "Destination URL (optional)"
                  : "Link in Bio URL (optional)"
              }
              value={destinationUrl}
              onChangeText={setDestinationUrl}
              placeholder="https://"
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
            />

            {/* Image prompt — editable before generating */}
            <AppTextarea
              label="Image Prompt"
              value={imagePrompt}
              onChangeText={setImagePrompt}
              placeholder="Describe the image you want to generate…"
              numberOfLines={4}
            />

            <AppButton label="Continue to Image" onPress={handleToImageStep} />
          </View>
        )}

        {/* ── Step 3: Generate Image / Upload Video ── */}
        {step === 3 && content && (
          <View style={{ gap: spacing.xl }}>
            {/* Media type toggle — Instagram, TikTok & Facebook */}
            {(form.platform === "instagram" || form.platform === "tiktok" || form.platform === "facebook") &&
              (form.platforms.length === 1 || form.platforms.every((platform) => platform === "instagram" || platform === "tiktok")) && (
              <View style={[s.mediaTypeTabs, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                {(["image", "video"] as const).map((type) => (
                  <Pressable
                    key={type}
                    style={[
                      s.mediaTypeTab,
                      mediaType === type && { backgroundColor: colors.primary },
                    ]}
                    onPress={() => {
                      if (mediaType !== type) {
                        setMediaType(type);
                        setImage(null); // clear previous selection when switching tabs
                      }
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: mediaType === type }}
                  >
                    <Text
                      style={{
                        ...typography.caption,
                        fontWeight: "600",
                        color: mediaType === type ? "#fff" : colors.textSecondary,
                      }}
                    >
                      {type === "image" ? "Image" : form.platform === "facebook" ? "Video" : "Video / Reel"}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            {/* ── Image tab ── */}
            {mediaType === "image" && (
              <>
                {/* Character reference banner */}
                {charRefUrl && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.md,
                      padding: spacing.md,
                      backgroundColor: colors.surfaceAlt,
                      borderRadius: radius.md,
                      borderWidth: 1,
                      borderColor: colors.primary,
                    }}
                  >
                    <Image
                      source={{ uri: charRefUrl }}
                      style={{ width: 48, height: 48, borderRadius: radius.sm }}
                      resizeMode="cover"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ ...typography.caption, fontWeight: "600", color: colors.primary }}>
                        Character reference active
                      </Text>
                      <Text style={{ ...typography.caption, color: colors.textMuted }}>
                        Your brand character will be included in the generated image
                      </Text>
                    </View>
                  </View>
                )}

                {/* Product shot banner */}
                {productShotUrl && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.md,
                      padding: spacing.md,
                      backgroundColor: colors.surfaceAlt,
                      borderRadius: radius.md,
                      borderWidth: 1,
                      borderColor: colors.secondary,
                    }}
                  >
                    <Image
                      source={{ uri: productShotUrl }}
                      style={{ width: 48, height: 48, borderRadius: radius.sm }}
                      resizeMode="cover"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ ...typography.caption, fontWeight: "600", color: colors.secondary }}>
                        Product shot active
                      </Text>
                      <Text style={{ ...typography.caption, color: colors.textMuted }}>
                        Your brand&apos;s product will be used as a visual reference
                      </Text>
                    </View>
                  </View>
                )}

                <CreativePreview
                  publicUrl={image?.public_url ?? null}
                  platform={form.platform}
                  loading={generatingImage}
                  brandName={brandName}
                  avatarUrl={brandAvatarUrl}
                />

                {!image ? (
                  <View style={{ gap: spacing.md }}>
                    <AppButton
                      label={generatingImage ? "Generating Image…" : "Generate Image"}
                      onPress={handleGenerateImage}
                      disabled={generatingImage || uploadingImage}
                      loading={generatingImage}
                    />
                    <AppButton
                      label={uploadingImage ? "Uploading…" : "Upload from Device"}
                      onPress={handleUploadImage}
                      disabled={uploadingImage || generatingImage}
                      loading={uploadingImage}
                      variant="secondary"
                    />
                    <AppButton
                      label="Use from Library"
                      onPress={() => setShowLibraryPicker(true)}
                      disabled={generatingImage || uploadingImage}
                      variant="secondary"
                    />
                  </View>
                ) : (
                  <View style={{ gap: spacing.md }}>
                    <AppButton
                      label="Continue to Review"
                      onPress={handleToReview}
                    />
                    <AppButton
                      label={generatingImage ? "Regenerating…" : "Regenerate"}
                      onPress={handleRegenerateImage}
                      disabled={generatingImage || uploadingImage}
                      loading={generatingImage}
                      variant="secondary"
                    />
                    <AppButton
                      label={uploadingImage ? "Uploading…" : "Upload Different Image"}
                      onPress={handleUploadImage}
                      disabled={uploadingImage || generatingImage}
                      loading={uploadingImage}
                      variant="secondary"
                    />
                    <AppButton
                      label="Use from Library"
                      onPress={() => setShowLibraryPicker(true)}
                      disabled={generatingImage || uploadingImage}
                      variant="secondary"
                    />
                  </View>
                )}

                {image && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.sm,
                      paddingVertical: spacing.xs,
                    }}
                  >
                    <Switch
                      value={isCharacterRef}
                      onValueChange={setIsCharacterRef}
                      trackColor={{ false: colors.border, true: colors.primary }}
                      thumbColor={colors.background}
                      accessibilityLabel="Set as brand character"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ ...typography.body, color: colors.textPrimary }}>
                        Set as brand character
                      </Text>
                      <Text style={{ ...typography.caption, color: colors.textMuted }}>
                        {existingCharRef
                          ? "Replaces existing character for this brand"
                          : "This image will be used in future AI generations"}
                      </Text>
                    </View>
                  </View>
                )}

                {!image && (
                  <Pressable onPress={handleToReview} accessibilityRole="button">
                    <Text style={{ ...typography.caption, color: colors.textMuted, textAlign: "center" }}>
                      Skip — save without image
                    </Text>
                  </Pressable>
                )}
              </>
            )}

            {/* ── Video tab ── */}
            {mediaType === "video" && (
              <>
                {/* Video placeholder / selected indicator */}
                <View
                  style={[
                    s.videoPlaceholder,
                    { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                  ]}
                >
                  {image ? (
                    <View style={{ alignItems: "center", gap: spacing.sm }}>
                      <Text style={{ fontSize: 40 }}>🎬</Text>
                      <Text
                        style={{ ...typography.body, color: colors.textPrimary, fontWeight: "600" }}
                        numberOfLines={1}
                      >
                        {(image as GeneratedImage & { fileName?: string }).fileName ?? "Video selected"}
                      </Text>
                      {(image as GeneratedImage & { durationMs?: number | null }).durationMs != null && (
                        <Text style={{ ...typography.caption, color: colors.textMuted }}>
                          {Math.round(
                            ((image as GeneratedImage & { durationMs?: number | null }).durationMs ?? 0) / 1000,
                          )}s
                        </Text>
                      )}
                    </View>
                  ) : (
                    <View style={{ alignItems: "center", gap: spacing.sm }}>
                      <Text style={{ fontSize: 40 }}>📹</Text>
                      <Text style={{ ...typography.caption, color: colors.textMuted, textAlign: "center" }}>
                        {form.platform === "tiktok"
                          ? "Select a video file to post on TikTok"
                          : form.platform === "facebook"
                          ? "Select a video file to post on Facebook"
                          : "Select a video file to post as an Instagram Reel"}
                      </Text>
                    </View>
                  )}
                </View>

                {!image ? (
                  <AppButton
                    label={uploadingVideo ? "Uploading…" : "Select Video"}
                    onPress={handleUploadVideo}
                    disabled={uploadingVideo}
                    loading={uploadingVideo}
                  />
                ) : (
                  <View style={{ gap: spacing.md }}>
                    <AppButton
                      label="Continue to Review"
                      onPress={handleToReview}
                    />
                    <AppButton
                      label={uploadingVideo ? "Uploading…" : "Choose Different Video"}
                      onPress={handleUploadVideo}
                      disabled={uploadingVideo}
                      loading={uploadingVideo}
                      variant="secondary"
                    />
                  </View>
                )}
              </>
            )}
          </View>
        )}

        {/* ── Step 4: Review & Edit ── */}
        {step === 4 && batchResults && (
          <View style={{ gap: spacing.lg }}>
            <Text style={{ ...typography.h3, color: colors.textPrimary }}>Platform results</Text>
            {batchResults.map((result) => (
              <View key={result.platform} style={s.infoBox}>
                <Text style={{ ...typography.body, color: result.success ? colors.textPrimary : colors.danger }}>
                  {POSTING_PLATFORMS.find((platform) => platform.value === result.platform)?.label}: {result.message}
                </Text>
                {result.postId && (
                  <Text style={{ ...typography.caption, color: colors.textMuted }}>Post ID: {result.postId}</Text>
                )}
              </View>
            ))}
            <AppButton label="Done" onPress={() => router.back()} />
          </View>
        )}
        {step === 4 && !batchResults && (
          <View style={{ gap: spacing.xl }}>
            {form.platforms.length > 1 && (
              <Text style={{ ...typography.caption, color: colors.textSecondary }}>
                One shared caption and creative will be used for {form.platforms.map((platform) =>
                  POSTING_PLATFORMS.find((item) => item.value === platform)?.label ?? platform
                ).join(", ")}. The preview is optimized for {form.platform}.
              </Text>
            )}
            {/* Platform card preview with inline editing */}
            <View style={s.pinCard}>
              {/* Card header */}
              <View style={s.pinCardHeader}>
                <View style={[s.platformDot, {
                  backgroundColor: form.platform === "pinterest" ? "#E60023"
                    : form.platform === "instagram" ? "#C13584"
                    : colors.primary,
                }]} />
                <Text style={{ ...typography.micro, color: colors.textMuted, textTransform: "uppercase", fontWeight: "600", letterSpacing: 0.8 }}>
                  {form.platform === "pinterest" ? "Pinterest Pin Preview"
                    : form.platform === "instagram" ? "Instagram Post Preview"
                    : `${form.platform.charAt(0).toUpperCase()}${form.platform.slice(1)} Post Preview`}
                </Text>
                {(generatingImage || uploadingImage) && (
                  <ActivityIndicator size="small" color={colors.primary} style={{ marginLeft: "auto" }} />
                )}
              </View>

              {/* Image / Video area */}
              <View style={[s.pinImageArea, {
                aspectRatio: form.platform === "pinterest" ? 2 / 3 : 4 / 5,
              }]}>
                {mediaType === "video" ? (
                  <View style={[s.pinImagePlaceholder, { flex: 1 }]}>
                    <Text style={{ fontSize: 48 }}>🎬</Text>
                    <Text
                      style={{ ...typography.caption, color: colors.textPrimary, fontWeight: "600", marginTop: spacing.xs }}
                      numberOfLines={2}
                    >
                      {(image as (GeneratedImage & { fileName?: string }) | null)?.fileName ?? "Video"}
                    </Text>
                    <Text style={{ ...typography.micro, color: colors.textMuted }}>
                      {form.platform === "tiktok" ? "TikTok Video" : "Instagram Reel"}
                    </Text>
                  </View>
                ) : image?.public_url ? (
                  <Image
                    source={{ uri: image.public_url }}
                    style={{ width: "100%", height: "100%" }}
                    resizeMode="cover"
                    accessibilityLabel="Post image preview"
                  />
                ) : (
                  <View style={s.pinImagePlaceholder}>
                    <Text style={{ fontSize: 36 }}>🖼️</Text>
                    <Text style={{ ...typography.caption, color: colors.textMuted, marginTop: spacing.xs }}>
                      No image
                    </Text>
                  </View>
                )}
                <View style={s.imageOverlay}>
                  {mediaType === "video" ? (
                    <Pressable
                      style={s.imageOverlayBtn}
                      onPress={handleUploadVideo}
                      disabled={uploadingVideo}
                      accessibilityLabel="Change video"
                    >
                      <Text style={{ ...typography.micro, color: "#fff", fontWeight: "600" }}>
                        {uploadingVideo ? "…" : "↑ Change"}
                      </Text>
                    </Pressable>
                  ) : (
                    <>
                      <Pressable
                        style={s.imageOverlayBtn}
                        onPress={handleRegenerateImage}
                        disabled={generatingImage || uploadingImage}
                        accessibilityLabel="Regenerate image"
                      >
                        <Text style={{ ...typography.micro, color: "#fff", fontWeight: "600" }}>
                          {generatingImage ? "…" : "↺ Regen"}
                        </Text>
                      </Pressable>
                      <Pressable
                        style={s.imageOverlayBtn}
                        onPress={handleUploadImage}
                        disabled={generatingImage || uploadingImage}
                        accessibilityLabel="Upload different image"
                      >
                        <Text style={{ ...typography.micro, color: "#fff", fontWeight: "600" }}>↑ Upload</Text>
                      </Pressable>
                    </>
                  )}
                </View>
              </View>

              {/* Editable content area */}
              <View style={s.pinContent}>
                {/* Pin Title — Pinterest only */}
                {form.platforms.includes("pinterest") && (
                  <View style={s.pinFieldGroup}>
                    <Text style={{ ...typography.micro, color: colors.textMuted, textTransform: "uppercase", fontWeight: "600", letterSpacing: 0.6, marginBottom: spacing.xs }}>
                      Pin Title
                    </Text>
                    <TextInput
                      style={[s.pinTitleInput, { color: colors.textPrimary, borderColor: colors.border }]}
                      value={pinTitle}
                      onChangeText={setPinTitle}
                      placeholder="Enter pin title…"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                )}

                {/* Caption */}
                <View style={s.pinFieldGroup}>
                  <Text style={{ ...typography.micro, color: colors.textMuted, textTransform: "uppercase", fontWeight: "600", letterSpacing: 0.6, marginBottom: spacing.xs }}>
                    Caption
                  </Text>
                  <TextInput
                    style={[s.pinCaptionInput, { color: colors.textPrimary, borderColor: colors.border }]}
                    value={caption}
                    onChangeText={setCaption}
                    multiline
                    placeholder="Write a caption…"
                    placeholderTextColor={colors.textMuted}
                    textAlignVertical="top"
                  />
                </View>

                {/* Hashtags */}
                <View style={s.pinFieldGroup}>
                  <Text style={{ ...typography.micro, color: colors.textMuted, textTransform: "uppercase", fontWeight: "600", letterSpacing: 0.6, marginBottom: spacing.xs }}>
                    Hashtags
                  </Text>
                  {hashtags.length > 0 && (
                    <View style={s.hashtagRow}>
                      {hashtags.map((tag) => (
                        <Pressable key={tag} onPress={() => removeHashtag(tag)} style={[s.hashtagPill, { backgroundColor: colors.secondarySoft }]} accessibilityLabel={`Remove ${tag}`}>
                          <Text style={{ ...typography.micro, color: colors.secondary }}>{tag} ×</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                  <View style={s.addHashtagRow}>
                    <View style={{ flex: 1 }}>
                      <AppInput
                        label=""
                        value={newHashtag}
                        onChangeText={setNewHashtag}
                        placeholder="Add hashtag…"
                        autoCapitalize="none"
                        returnKeyType="done"
                        onSubmitEditing={handleAddHashtag}
                      />
                    </View>
                    <Pressable
                      style={[s.addHashtagBtn, { backgroundColor: colors.primarySoft }]}
                      onPress={handleAddHashtag}
                      accessibilityLabel="Add hashtag"
                    >
                      <Text style={{ ...typography.h3, color: colors.primary, lineHeight: 24 }}>+</Text>
                    </Pressable>
                  </View>
                </View>

                {/* Destination URL */}
                <AppInput
                  label={form.platform === "pinterest" ? "Destination URL (optional)" : "Link in Bio URL (optional)"}
                  value={destinationUrl}
                  onChangeText={setDestinationUrl}
                  placeholder="https://"
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
            </View>

            {/* Social account picker */}
            {form.platforms.length === 1 && (socialAccounts.length > 0 ? (
              <AppSelect
                label={`${form.platform.charAt(0).toUpperCase()}${form.platform.slice(1)} Account`}
                value={socialAccountId}
                options={socialAccounts}
                onChange={setSocialAccountId}
                placeholder="Select account to publish to"
              />
            ) : (
              <View style={[s.infoBox, { borderColor: colors.warning + "66", backgroundColor: colors.accentSoft }]}>
                <Text style={{ ...typography.caption, color: colors.warning }}>
                  No {form.platform} account connected. Go to Social Accounts to connect one.
                </Text>
              </View>
            ))}

            {/* Schedule toggle */}
            <View style={s.scheduleRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ ...typography.body, color: colors.textPrimary }}>Schedule for later</Text>
                <Text style={{ ...typography.caption, color: colors.textMuted }}>
                  Pick a future date and time to publish
                </Text>
              </View>
              <Switch
                value={isScheduled}
                onValueChange={setIsScheduled}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.background}
                accessibilityLabel="Schedule post"
              />
            </View>

            {form.platforms.length > 1 && workspaceId && (
              <>
                {!!multiAccountsError && (
                  <Text style={{ ...typography.caption, color: colors.danger }}>
                    Could not load social accounts: {multiAccountsError}
                  </Text>
                )}
                <MultiPlatformSchedule
                  workspaceId={workspaceId}
                  brandId={form.brand_id}
                  platforms={form.platforms}
                  settings={platformSettings}
                  setSettings={setPlatformSettings}
                  scheduled={isScheduled}
                  mode={scheduleMode}
                  onChangeMode={(mode) => {
                    if (mode === "custom" && scheduleMode === "same") {
                      setPlatformSettings((current) => applySharedSchedule(current, form.platforms, scheduledFor));
                    }
                    setScheduleMode(mode);
                  }}
                  sharedSchedule={scheduledFor}
                  onChangeSharedSchedule={setScheduledFor}
                  timeZone={timeZone}
                  onChangeTimeZone={setTimeZone}
                  onLoadingChange={setMultiAccountsLoading}
                  onErrorChange={setMultiAccountsError}
                />
              </>
            )}
            {form.platforms.length === 1 && isScheduled && workspaceId && (
              <ScheduleForm
                workspaceId={workspaceId}
                platform={form.platform}
                scheduledFor={scheduledFor}
                timeZone={timeZone}
                onChangeTimeZone={setTimeZone}
                socialAccountId={socialAccountId}
                onChangeDate={setScheduledFor}
                onChangeSocialAccount={setSocialAccountId}
                hideAccountSelector
              />
            )}

            <View style={{ gap: spacing.md }}>
              <AppButton
                label={publishing ? "Publishing…" : "Publish Now"}
                onPress={() => form.platforms.length > 1 ? handleMultiPlatformAction("publish") : handlePublishNow()}
                disabled={publishing || saving || (form.platforms.length === 1 && !socialAccountId)}
                loading={publishing}
              />
              {isScheduled ? (
                <AppButton
                  label={saving ? "Scheduling…" : "Schedule Post"}
                  onPress={() => form.platforms.length > 1 ? handleMultiPlatformAction("schedule") : handleSave(true)}
                  disabled={saving || publishing}
                  loading={saving}
                  variant="secondary"
                />
              ) : (
                <AppButton
                  label={saving ? "Saving…" : "Save as Draft"}
                  onPress={() => form.platforms.length > 1 ? handleMultiPlatformAction("draft") : handleSave(false)}
                  disabled={saving || publishing}
                  loading={saving}
                  variant="secondary"
                />
              )}
            </View>
          </View>
        )}
      </ScrollView>
      {workspaceId && (
        <AssetPickerSheet
          visible={showLibraryPicker}
          workspaceId={workspaceId}
          onClose={() => setShowLibraryPicker(false)}
          onSelect={(picked) => {
            setImage(picked);
            setShowLibraryPicker(false);
          }}
        />
      )}
    </SafeAreaView>
  );
}

function styles(colors: any) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.lg,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    stepIndicator: {
      flexDirection: "row",
      gap: spacing.sm,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.md,
    },
    stepDot: {
      flex: 1,
      height: 3,
      borderRadius: 2,
    },
    scrollContent: {
      padding: spacing.xl,
      paddingBottom: spacing["3xl"],
    },
    errorBanner: {
      backgroundColor: colors.accentSoft,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.lg,
    },
    infoBox: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.md,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
    },
    summaryCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
      gap: spacing.xs,
    },
    scheduleRow: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
      gap: spacing.md,
    },
    // ── Pin card styles ──────────────────────────────────────────────────────
    pinCard: {
      backgroundColor: colors.surface,
      borderRadius: radius["2xl"],
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    },
    pinCardHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
    },
    platformDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    pinImageArea: {
      width: "100%",
      backgroundColor: colors.surfaceAlt,
      position: "relative",
    },
    pinImagePlaceholder: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: spacing["3xl"],
    },
    imageOverlay: {
      position: "absolute",
      bottom: spacing.sm,
      right: spacing.sm,
      flexDirection: "row",
      gap: spacing.xs,
    },
    imageOverlayBtn: {
      backgroundColor: "rgba(0,0,0,0.55)",
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    pinContent: {
      padding: spacing.lg,
      gap: spacing.lg,
    },
    pinFieldGroup: {
      gap: spacing.xs,
    },
    pinTitleInput: {
      fontSize: 20,
      fontWeight: "700" as const,
      borderBottomWidth: 1,
      paddingVertical: spacing.xs,
      paddingHorizontal: 0,
    },
    pinCaptionInput: {
      fontSize: 14,
      lineHeight: 20,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.sm,
      minHeight: 80,
    },
    hashtagRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.xs,
      marginBottom: spacing.xs,
    },
    hashtagPill: {
      borderRadius: 100,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
    },
    addHashtagRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
    },
    addHashtagBtn: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 2,
    },
    // Media type tabs (Image / Video toggle in step 3)
    mediaTypeTabs: {
      flexDirection: "row",
      borderRadius: radius.lg,
      borderWidth: 1,
      overflow: "hidden",
    },
    mediaTypeTab: {
      flex: 1,
      paddingVertical: spacing.sm,
      alignItems: "center",
      justifyContent: "center",
    },
    // Video placeholder in step 3 video tab
    videoPlaceholder: {
      borderRadius: radius.xl,
      borderWidth: 1,
      borderStyle: "dashed",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: spacing["3xl"],
      paddingHorizontal: spacing.xl,
    },
  });
}
