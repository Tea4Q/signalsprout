export type PostingPlatform = "instagram" | "facebook" | "pinterest" | "tiktok";

export type PlatformSettings = Record<PostingPlatform, {
  socialAccountId: string | null;
  scheduledFor: WallTime;
}>;

export const POSTING_PLATFORMS: { value: PostingPlatform; label: string }[] = [
  { value: "instagram", label: "Instagram" },
  { value: "facebook", label: "Facebook" },
  { value: "pinterest", label: "Pinterest" },
  { value: "tiktok", label: "TikTok" },
];
import type { WallTime } from "@/services/scheduling/timeZone";

