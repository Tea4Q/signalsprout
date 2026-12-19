import { createPost, linkPostAsset } from "@/services/scheduling/postService";
import { publishNow, schedulePost } from "@/services/scheduling/schedulerService";
import type { Database } from "@/types/database";
import type { PlatformSettings, PostingPlatform } from "@/types/posting";
import { futureSchedule, wallTimeToUtc, type WallTime } from "@/services/scheduling/timeZone";

type PostInsert = Database["public"]["Tables"]["posts"]["Insert"];
type SharedPost = Pick<PostInsert,
  "workspace_id" | "brand_id" | "campaign_id" | "hook" | "caption" | "hashtags" | "destination_url" | "media_type"
>;
export type MultiPlatformAction = "draft" | "schedule" | "publish";
type Stage = "create" | "attach media" | "schedule" | "publish";

export interface PlatformPostPlan {
  platform: PostingPlatform;
  post: PostInsert;
  scheduledFor: string | null;
  timeZone: string | null;
}

export interface PlatformPostResult {
  platform: PostingPlatform;
  postId: string | null;
  success: boolean;
  message: string;
}

export interface ScheduledPlatformPostPlan {
  plan: PlatformPostPlan;
  action: "schedule" | "draft";
  validationError: string | null;
}

export function applySharedSchedule(settings: PlatformSettings, platforms: PostingPlatform[], scheduledFor: WallTime): PlatformSettings {
  const next = { ...settings };
  for (const platform of platforms) {
    next[platform] = { ...settings[platform], scheduledFor };
  }
  return next;
}

export function sharedCaptionText(caption: string, hashtags: string[]): string {
  return [caption, hashtags.join(" ")].filter(Boolean).join("\n\n");
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "Unknown error";
}

export function validateMultiPlatformAction(input: {
  action: MultiPlatformAction;
  platforms: PostingPlatform[];
  settings: PlatformSettings;
  hasMedia: boolean;
  mediaType: "image" | "video";
  caption: string;
  hashtags: string[];
  hook: string | null;
  now: Date;
  timeZone: string;
}): string | null {
  const { action, platforms, settings, hasMedia, mediaType, caption, hashtags, hook, now, timeZone } = input;
  if (action === "draft") return null;
  const missing = platforms.find((platform) => !settings[platform].socialAccountId);
  if (missing) return `Select an account for ${missing} before continuing.`;
  if (action === "publish" && platforms.includes("tiktok")) {
    return "TikTok does not support Publish Now. Schedule these posts instead.";
  }
  if (platforms.some((platform) => platform !== "facebook") && !hasMedia) {
    return "Instagram, Pinterest, and TikTok require media before publishing or scheduling.";
  }
  if (mediaType === "video" && platforms.some((platform) => platform === "facebook" || platform === "pinterest")) {
    return "Facebook and Pinterest cannot publish this shared video. Select an image instead.";
  }
  if (action === "publish" && mediaType === "video" && platforms.includes("instagram")) {
    return "Instagram Reels are only available through scheduled publishing.";
  }
  if (action === "schedule") {
    for (const platform of platforms) {
      try {
        futureSchedule(settings[platform].scheduledFor, timeZone, now);
      } catch (error) {
        return `${platform}: ${error instanceof Error ? error.message : "Invalid scheduled time."}`;
      }
    }
  }
  const captionText = sharedCaptionText(caption, hashtags);
  if (platforms.includes("pinterest") && captionText.length > 500) {
    const excess = captionText.length - 500;
    return `The shared caption and hashtags exceed Pinterest's 500-character limit by ${excess} character${excess === 1 ? "" : "s"}.`;
  }
  if (platforms.includes("instagram") && captionText.length > 2200) {
    return "The shared caption and hashtags must fit Instagram's 2,200-character limit.";
  }
  if (platforms.includes("tiktok") && [hook, caption, hashtags.join(" ")].filter(Boolean).join(" ").length > 2200) {
    return "The shared hook, caption, and hashtags must fit TikTok's 2,200-character limit.";
  }
  return null;
}

export function buildPlatformPostPlans(input: {
  sharedPost: SharedPost;
  groupId: string;
  platforms: PostingPlatform[];
  settings: PlatformSettings;
  action: MultiPlatformAction;
  pinTitle: string;
  timeZone: string;
}): PlatformPostPlan[] {
  return input.platforms.map((platform) => ({
    platform,
    scheduledFor: input.action === "schedule" ? wallTimeToUtc(input.settings[platform].scheduledFor, input.timeZone) : null,
    timeZone: input.action === "schedule" ? input.timeZone : null,
    post: {
      ...input.sharedPost,
      publication_group_id: input.groupId,
      platform,
      title: platform === "pinterest" ? (input.pinTitle.trim() || null) : null,
      status: input.action === "publish" ? "approved" : "draft",
      social_account_id: input.settings[platform].socialAccountId,
    },
  }));
}

export function buildScheduledPlatformPostPlans(input: Omit<Parameters<typeof buildPlatformPostPlans>[0], "action"> & {
  hasMedia: boolean;
  mediaType: "image" | "video";
  now: Date;
}): ScheduledPlatformPostPlan[] {
  return input.platforms.map((platform) => {
    const validationError = validateMultiPlatformAction({
      action: "schedule",
      platforms: [platform],
      settings: input.settings,
      hasMedia: input.hasMedia,
      mediaType: input.mediaType,
      caption: input.sharedPost.caption ?? "",
      hashtags: input.sharedPost.hashtags ?? [],
      hook: input.sharedPost.hook ?? null,
      now: input.now,
      timeZone: input.timeZone,
    });
    const action = validationError ? "draft" : "schedule";
    const [plan] = buildPlatformPostPlans({ ...input, platforms: [platform], action });
    return { plan, action, validationError };
  });
}

export async function createScheduledPlatformPosts(
  plans: ScheduledPlatformPostPlan[],
  assetId: string | null,
): Promise<PlatformPostResult[]> {
  const results: PlatformPostResult[] = [];
  for (const { plan, action, validationError } of plans) {
    const [result] = await createPlatformPosts([plan], action, assetId);
    if (validationError) {
      result.message = result.success
        ? `Saved as draft instead of scheduling: ${validationError}`
        : `${result.message} Scheduling validation: ${validationError}`;
    }
    results.push(result);
  }
  return results;
}

export async function createPlatformPosts(
  plans: PlatformPostPlan[],
  action: MultiPlatformAction,
  assetId: string | null,
): Promise<PlatformPostResult[]> {
  const results: PlatformPostResult[] = [];

  for (const plan of plans) {
    let postId: string | null = null;
    let stage: Stage = "create";
    try {
      const post = await createPost(plan.post);
      postId = post.id;
      if (assetId) {
        stage = "attach media";
        await linkPostAsset(post.id, assetId);
      }
      if (action === "schedule") {
        stage = "schedule";
        if (!plan.scheduledFor || !plan.timeZone) throw new Error("A scheduled time and timezone are required.");
        await schedulePost(post.id, plan.scheduledFor, plan.timeZone);
      } else if (action === "publish") {
        stage = "publish";
        await publishNow(post.id);
      }
      results.push({
        platform: plan.platform,
        postId,
        success: true,
        message: action === "draft" ? "Draft saved." : action === "schedule" ? "Scheduled." : "Published.",
      });
    } catch (error: unknown) {
      results.push({
        platform: plan.platform,
        postId,
        success: false,
        message: `Could not ${stage}: ${errorMessage(error)}. Check Content Studio and the platform before retrying; the outcome may be uncertain.`,
      });
    }
  }

  return results;
}
