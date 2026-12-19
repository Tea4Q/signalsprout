import { beforeEach, describe, expect, it, vi } from "vitest";
import { applySharedSchedule, buildPlatformPostPlans, buildScheduledPlatformPostPlans, createPlatformPosts, createScheduledPlatformPosts, sharedCaptionText, validateMultiPlatformAction, type PlatformPostPlan } from "@/services/scheduling/multiPlatformPostService";
import type { PlatformSettings } from "@/types/posting";

const mocks = vi.hoisted(() => ({
  createPost: vi.fn(),
  linkPostAsset: vi.fn(),
  schedulePost: vi.fn(),
  publishNow: vi.fn(),
}));

vi.mock("@/services/scheduling/postService", () => ({
  createPost: mocks.createPost,
  linkPostAsset: mocks.linkPostAsset,
}));
vi.mock("@/services/scheduling/schedulerService", () => ({
  schedulePost: mocks.schedulePost,
  publishNow: mocks.publishNow,
}));

const plans: PlatformPostPlan[] = [
  {
    platform: "instagram",
    scheduledFor: "2099-01-01T10:00:00.000Z",
    timeZone: "UTC",
    post: {
      workspace_id: "workspace-1",
      brand_id: "brand-1",
      campaign_id: "campaign-1",
      publication_group_id: "group-1",
      platform: "instagram",
      caption: "Shared caption",
      social_account_id: "instagram-account",
    },
  },
  {
    platform: "pinterest",
    scheduledFor: "2099-01-02T10:00:00.000Z",
    timeZone: "UTC",
    post: {
      workspace_id: "workspace-1",
      brand_id: "brand-1",
      campaign_id: "campaign-1",
      publication_group_id: "group-1",
      platform: "pinterest",
      caption: "Shared caption",
      social_account_id: "pinterest-account",
    },
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createPost
    .mockResolvedValueOnce({ id: "instagram-post" })
    .mockResolvedValueOnce({ id: "pinterest-post" });
  mocks.linkPostAsset.mockResolvedValue(undefined);
  mocks.schedulePost.mockResolvedValue(undefined);
  mocks.publishNow.mockResolvedValue(undefined);
});

describe("multi-platform posts", () => {
  it("creates linked posts with the same campaign, concept, caption, and media", async () => {
    const results = await createPlatformPosts(plans, "draft", "asset-1");

    expect(mocks.createPost.mock.calls.map(([post]) => post)).toEqual(plans.map((plan) => plan.post));
    expect(mocks.linkPostAsset.mock.calls).toEqual([
      ["instagram-post", "asset-1"],
      ["pinterest-post", "asset-1"],
    ]);
    expect(results.map((result) => result.success)).toEqual([true, true]);
    expect(mocks.schedulePost).not.toHaveBeenCalled();
    expect(mocks.publishNow).not.toHaveBeenCalled();
  });

  describe("multi-platform publishing validation", () => {
    const settings: PlatformSettings = {
      instagram: { socialAccountId: "instagram-account", scheduledFor: { date: "2099-01-01", time: "10:00" } },
      facebook: { socialAccountId: "facebook-account", scheduledFor: { date: "2099-01-01", time: "10:00" } },
      pinterest: { socialAccountId: "pinterest-account", scheduledFor: { date: "2099-01-02", time: "10:00" } },
      tiktok: { socialAccountId: "tiktok-account", scheduledFor: { date: "2099-01-02", time: "10:00" } },
    };
    const input = {
      action: "schedule" as const,
      platforms: ["instagram", "pinterest"] as ("instagram" | "pinterest")[],
      settings,
      hasMedia: true,
      mediaType: "image" as const,
      caption: "Shared caption",
      hashtags: ["#example"],
      hook: "A hook",
      now: new Date("2098-12-01T00:00:00Z"),
      timeZone: "UTC",
    };

    it("accepts independent future times and rejects a missing account or past time", () => {
      expect(validateMultiPlatformAction(input)).toBeNull();
      expect(validateMultiPlatformAction({
        ...input,
        settings: { ...settings, pinterest: { ...settings.pinterest, socialAccountId: null } },
      })).toContain("account for pinterest");
      expect(validateMultiPlatformAction({
        ...input,
        settings: { ...settings, pinterest: { ...settings.pinterest, scheduledFor: { date: "2098-12-01", time: "00:00" } } },
      })).toContain("future");
      expect(validateMultiPlatformAction({
        ...input,
        settings: { ...settings, pinterest: { ...settings.pinterest, scheduledFor: { date: "invalid", time: "10:00" } } },
      })).toContain("valid date and time");
    });

    it("rejects incompatible media and captions exceeding the strictest platform limit", () => {
      expect(validateMultiPlatformAction({ ...input, hasMedia: false })).toContain("require media");
      expect(validateMultiPlatformAction({ ...input, mediaType: "video" })).toContain("shared video");
      expect(validateMultiPlatformAction({ ...input, caption: "a".repeat(500) })).toContain("500-character");
      expect(validateMultiPlatformAction({ ...input, action: "draft", hasMedia: false })).toBeNull();
    });

    it("counts the published Pinterest description including hashtags and separators", () => {
      expect(sharedCaptionText("", ["#one", "#two"])).toBe("#one #two");
      expect(sharedCaptionText("caption", [])).toBe("caption");
      const caption = "a".repeat(493);
      const hashtags = ["#one"];
      expect(sharedCaptionText(caption, hashtags).length).toBe(499);
      expect(validateMultiPlatformAction({ ...input, caption: `${caption}a`, hashtags })).toBeNull();
      expect(validateMultiPlatformAction({ ...input, caption: `${caption}aa`, hashtags }))
        .toContain("by 1 character.");
      expect(validateMultiPlatformAction({ ...input, caption: `${caption}aaa`, hashtags }))
        .toContain("by 2 characters.");
    });

    it("schedules valid platforms and saves a too-long Pinterest caption as a draft", async () => {
      const caption = "a".repeat(500);
      const scheduledPlans = buildScheduledPlatformPostPlans({
        sharedPost: { workspace_id: "workspace-1", brand_id: "brand-1", caption, hashtags: ["#example"] },
        groupId: "group-1",
        platforms: input.platforms,
        settings,
        pinTitle: "Pin title",
        timeZone: input.timeZone,
        hasMedia: true,
        mediaType: "image",
        now: input.now,
      });

      const results = await createScheduledPlatformPosts(scheduledPlans, "asset-1");

      expect(mocks.schedulePost.mock.calls).toEqual([["instagram-post", "2099-01-01T10:00:00.000Z", "UTC"]]);
      expect(mocks.createPost.mock.calls.map(([post]) => post)).toMatchObject([
        { platform: "instagram", caption, hashtags: ["#example"], publication_group_id: "group-1", status: "draft" },
        { platform: "pinterest", caption, hashtags: ["#example"], publication_group_id: "group-1", status: "draft", title: "Pin title" },
      ]);
      expect(mocks.linkPostAsset.mock.calls).toEqual([["instagram-post", "asset-1"], ["pinterest-post", "asset-1"]]);
      expect(results[0]).toMatchObject({ success: true, message: "Scheduled." });
      expect(results[1]).toMatchObject({ success: true, postId: "pinterest-post" });
      expect(results[1].message).toContain("Saved as draft instead of scheduling");
      expect(results[1].message).toContain("500-character limit");
    });

    it("saves only platforms with invalid settings as drafts and reports draft save failures", async () => {
      const scheduledPlans = buildScheduledPlatformPostPlans({
        sharedPost: { workspace_id: "workspace-1", brand_id: "brand-1", caption: input.caption, hashtags: input.hashtags },
        groupId: "group-1",
        platforms: input.platforms,
        settings: { ...settings, pinterest: { ...settings.pinterest, scheduledFor: { date: "invalid", time: "10:00" } } },
        pinTitle: "",
        timeZone: input.timeZone,
        hasMedia: true,
        mediaType: "image",
        now: input.now,
      });
      mocks.createPost.mockReset().mockResolvedValueOnce({ id: "instagram-post" }).mockRejectedValueOnce(new Error("database unavailable"));

      const results = await createScheduledPlatformPosts(scheduledPlans, "asset-1");

      expect(mocks.schedulePost).toHaveBeenCalledOnce();
      expect(results[1]).toMatchObject({ platform: "pinterest", success: false, postId: null });
      expect(results[1].message).toContain("database unavailable");
      expect(results[1].message).toContain("valid date and time");
      expect(results[1].message).not.toContain("Saved as draft");
    });

    it("does not offer an unsupported immediate TikTok publish", () => {
      expect(validateMultiPlatformAction({
        ...input,
        action: "publish",
        platforms: ["instagram", "tiktok"],
      })).toContain("TikTok does not support Publish Now");
    });

    it("builds separate platform records sharing the campaign and concept", () => {
      const records = buildPlatformPostPlans({
        sharedPost: {
          workspace_id: "workspace-1",
          brand_id: "brand-1",
          campaign_id: "campaign-1",
          caption: "Shared caption",
        },
        groupId: "group-1",
        platforms: ["instagram", "pinterest"],
        settings,
        action: "schedule",
        pinTitle: " Pin title ",
        timeZone: "UTC",
      });

      expect(records.map((record) => record.post)).toMatchObject([
        { platform: "instagram", campaign_id: "campaign-1", publication_group_id: "group-1", caption: "Shared caption", title: null, status: "draft", social_account_id: "instagram-account" },
        { platform: "pinterest", campaign_id: "campaign-1", publication_group_id: "group-1", caption: "Shared caption", title: "Pin title", status: "draft", social_account_id: "pinterest-account" },
      ]);
      expect(records.map((record) => record.scheduledFor)).toEqual([
        "2099-01-01T10:00:00.000Z",
        "2099-01-02T10:00:00.000Z",
      ]);
    });

    it("uses the shared time for selected platforms without changing accounts or custom settings", () => {
      const shared = { date: "2099-01-03", time: "09:00" };
      const result = applySharedSchedule(settings, ["instagram", "pinterest"], shared);
      expect(result.instagram.scheduledFor).toEqual(shared);
      expect(result.pinterest.scheduledFor).toEqual(shared);
      expect(result.pinterest.socialAccountId).toBe("pinterest-account");
      expect(result.facebook).toEqual(settings.facebook);
      expect(settings.pinterest.scheduledFor).toEqual({ date: "2099-01-02", time: "10:00" });
      const sharedPlans = buildPlatformPostPlans({
        sharedPost: { workspace_id: "workspace-1", brand_id: "brand-1" },
        groupId: "group-1",
        platforms: ["instagram", "pinterest"],
        settings: result,
        action: "schedule",
        pinTitle: "",
        timeZone: "America/New_York",
      });
      expect(sharedPlans.map((plan) => plan.scheduledFor)).toEqual([
        "2099-01-03T14:00:00.000Z",
        "2099-01-03T14:00:00.000Z",
      ]);
    });
  });

  it("schedules each platform at its own time", async () => {
    await createPlatformPosts(plans, "schedule", "asset-1");

    expect(mocks.schedulePost.mock.calls).toEqual([
      ["instagram-post", plans[0].scheduledFor, "UTC"],
      ["pinterest-post", plans[1].scheduledFor, "UTC"],
    ]);
  });

  it("reports a failed publish without repeating it and continues with the other platform", async () => {
    mocks.publishNow.mockRejectedValueOnce(new Error("network timeout")).mockResolvedValueOnce(undefined);

    const results = await createPlatformPosts(plans, "publish", "asset-1");

    expect(mocks.publishNow.mock.calls).toEqual([["instagram-post"], ["pinterest-post"]]);
    expect(results[0]).toMatchObject({ platform: "instagram", postId: "instagram-post", success: false });
    expect(results[0].message).toContain("outcome may be uncertain");
    expect(results[1]).toMatchObject({ platform: "pinterest", postId: "pinterest-post", success: true });
  });

  it("does not schedule a post when attaching its media fails", async () => {
    mocks.linkPostAsset.mockRejectedValueOnce(new Error("upload unavailable"));

    const results = await createPlatformPosts(plans, "schedule", "asset-1");

    expect(results[0]).toMatchObject({ postId: "instagram-post", success: false });
    expect(results[0].message).toContain("attach media");
    expect(mocks.schedulePost).toHaveBeenCalledOnce();
    expect(mocks.schedulePost).toHaveBeenCalledWith("pinterest-post", plans[1].scheduledFor, "UTC");
  });
});
