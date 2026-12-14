import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { radius, spacing, typography } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useToast } from "@/context/toast-context";
import { canEdit, useWorkspace } from "@/context/workspace-context";
import { AppTabs, TabItem } from "@/components/ui/AppTabs";
import { CalendarGrid, DayDots } from "@/components/calendar/CalendarGrid";
import { QueueList } from "@/components/calendar/QueueList";
import { WeekView } from "@/components/calendar/WeekView";
import { DayView } from "@/components/calendar/DayView";
import { ErrorState } from "@/components/ui/ErrorState";
import { PostDetailSheet } from "@/components/calendar/PostDetailSheet";
import { getPosts, deletePost, approvePost, rejectPost } from "@/services/scheduling/postService";
import {
  getQueue,
  retryFailedPost,
  QueueItem,
} from "@/services/scheduling/publishQueueService";
import { publishNow, schedulePost } from "@/services/scheduling/schedulerService";
import { deviceTimeZone, futureSchedule, wallTimeFromInstant, type WallTime } from "@/services/scheduling/timeZone";
import type { Database } from "@/types/database";

type PostRow = Database["public"]["Tables"]["posts"]["Row"];

const TABS: TabItem[] = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "queue", label: "Queue" },
  { key: "review", label: "Review" },
  { key: "failed", label: "Failed" },
];

const STATUS_FILTERS: { key: string; label: string; statuses?: string[] }[] = [
  { key: "all", label: "All" },
  { key: "scheduled", label: "Scheduled", statuses: ["scheduled", "approved", "publishing"] },
  { key: "published", label: "Published", statuses: ["published"] },
  { key: "failed", label: "Failed", statuses: ["failed"] },
];

const RANGE_FILTERS: { key: string; label: string; days?: number }[] = [
  { key: "all", label: "All dates" },
  { key: "7d", label: "±7 days", days: 7 },
  { key: "30d", label: "±30 days", days: 30 },
  { key: "90d", label: "±90 days", days: 90 },
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function localDateKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// For published posts use actual publish date; for others use scheduled date.
function postDateKey(post: PostRow): string | null {
  const iso = post.status === "published"
    ? (post.published_at ?? post.scheduled_for)
    : (post.scheduled_for ?? post.published_at);
  return iso ? localDateKey(iso) : null;
}

export default function CalendarScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { workspaceId, loading: loadingWorkspace, role } = useWorkspace();
  const { showToast } = useToast();
  const canWrite = canEdit(role);

  const now = new Date();
  const [activeTab, setActiveTab] = useState("month");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState("all");
  const [rangeFilter, setRangeFilter] = useState("all");
  const [allPosts, setAllPosts] = useState<PostRow[]>([]);
  const [queueItems, setQueueItems] = useState<QueueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [daySheetPosts, setDaySheetPosts] = useState<PostRow[]>([]);
  const [sheetVisible, setSheetVisible] = useState(false);

  // Post detail sheet
  const [activePost, setActivePost] = useState<PostRow | null>(null);
  const [postSheetVisible, setPostSheetVisible] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const s = styles(colors);

  // ── Data loading ──────────────────────────────────────────────────────────────

  const loadAll = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [posts, queue] = await Promise.all([
        getPosts(workspaceId), // all posts with scheduled_for
        getQueue(workspaceId),
      ]);
      setAllPosts(posts);
      setQueueItems(queue);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Failed to load calendar data.");
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (!loadingWorkspace) loadAll();
  }, [loadingWorkspace, loadAll]);

  useFocusEffect(
    useCallback(() => {
      if (!loadingWorkspace) loadAll();
    }, [loadingWorkspace, loadAll]),
  );

  const CALENDAR_STATUSES = ["scheduled", "published", "approved", "publishing", "failed"];

  const scheduledPosts = useMemo(() => {
    const group = STATUS_FILTERS.find((f) => f.key === statusFilter)?.statuses;
    const days = RANGE_FILTERS.find((f) => f.key === rangeFilter)?.days;
    const nowMs = Date.now();
    return allPosts.filter((p) => {
      if (!CALENDAR_STATUSES.includes(p.status)) return false;
      const iso = p.status === "published"
        ? (p.published_at ?? p.scheduled_for)
        : (p.scheduled_for ?? p.published_at);
      if (!iso) return false;
      if (group && !group.includes(p.status)) return false;
      // Recent window: within N days before or after now
      if (days && Math.abs(new Date(iso).getTime() - nowMs) > days * 86_400_000) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allPosts, statusFilter, rangeFilter]);

  const reviewPosts = useMemo(
    () => allPosts.filter((p) => p.status === "ready_for_review"),
    [allPosts],
  );

  // ── Month calendar dots ────────────────────────────────────────────────────────

  const dots = useMemo<DayDots>(() => {
    const map: DayDots = {};
    for (const post of scheduledPosts) {
      const dateKey = postDateKey(post);
      if (!dateKey) continue;
      if (!map[dateKey]) map[dateKey] = [];
      map[dateKey].push(post.platform as "instagram" | "pinterest");
    }
    return map;
  }, [scheduledPosts]);

  // ── Month navigation ──────────────────────────────────────────────────────────

  const prevMonth = () => {
    if (month === 0) { setMonth(11); setYear((y) => y - 1); }
    else setMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (month === 11) { setMonth(0); setYear((y) => y + 1); }
    else setMonth((m) => m + 1);
  };

  const monthQueueItems = useMemo(
    () =>
      queueItems.filter((j) => {
        const d = new Date(j.run_at);
        return d.getFullYear() === year && d.getMonth() === month;
      }),
    [queueItems, year, month],
  );

  // ── Day sheet (month-view date tap) ───────────────────────────────────────────

  const handleSelectDate = useCallback(
    (date: string) => {
      setSelectedDate(date);
      const dayPosts = scheduledPosts.filter(
        (p) => postDateKey(p) === date,
      );
      setDaySheetPosts(dayPosts);
      setSheetVisible(true);
    },
    [scheduledPosts],
  );

  // ── Post detail sheet ─────────────────────────────────────────────────────────

  const openPostSheet = useCallback((post: PostRow) => {
    setSheetVisible(false);
    setActivePost(post);
    setPostSheetVisible(true);
  }, []);

  const closePostSheet = useCallback(() => {
    setPostSheetVisible(false);
    setActivePost(null);
  }, []);

  // ── Actions ───────────────────────────────────────────────────────────────────

  const handleEdit = useCallback(
    (postId: string) => {
      if (!canWrite) return;
      closePostSheet();
      router.push({ pathname: "/modals/edit-post", params: { postId } });
    },
    [canWrite, closePostSheet, router],
  );

  const handlePublishNow = useCallback(
    async (postId: string) => {
      if (!canWrite) return;
      try {
        await publishNow(postId);
        closePostSheet();
        await loadAll();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Failed to publish post.", "error");
      }
    },
    [canWrite, closePostSheet, loadAll, showToast],
  );

  const handleDelete = useCallback(
    async (postId: string) => {
      if (!canWrite) return;
      try {
        await deletePost(postId);
        closePostSheet();
        await loadAll();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Failed to delete post.", "error");
      }
    },
    [canWrite, closePostSheet, loadAll, showToast],
  );

  const handleReschedule = useCallback(
    async (postId: string, newDateKey: string) => {
      if (!canWrite) return;
      const post = allPosts.find((p) => p.id === postId);
      if (!post?.scheduled_for) return;
      try {
        const zone = deviceTimeZone();
        const local = wallTimeFromInstant(new Date(post.scheduled_for), zone);
        const instant = futureSchedule({ ...local, date: newDateKey }, zone);
        await schedulePost(postId, instant, post.scheduled_timezone ?? zone);
        await loadAll();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Failed to reschedule post.", "error");
      }
    },
    [allPosts, canWrite, loadAll, showToast],
  );

  const handleRescheduleTime = useCallback(
    async (postId: string, newScheduledFor: WallTime) => {
      if (!canWrite) return;
      try {
        const post = allPosts.find((p) => p.id === postId);
        if (!post?.scheduled_for) return;
        const zone = deviceTimeZone();
        const instant = futureSchedule(newScheduledFor, zone);
        await schedulePost(postId, instant, post.scheduled_timezone ?? zone);
        await loadAll();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Failed to reschedule post.", "error");
      }
    },
    [allPosts, canWrite, loadAll, showToast],
  );

  const handleRetry = useCallback(
    async (postId: string) => {
      if (!canWrite) return;
      try {
        await retryFailedPost(postId);
        await loadAll();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Failed to retry post.", "error");
      }
    },
    [canWrite, loadAll, showToast],
  );

  const handleApprove = useCallback(
    async (postId: string) => {
      if (!canWrite) return;
      try {
        await approvePost(postId);
        closePostSheet();
        await loadAll();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Failed to approve post.", "error");
      }
    },
    [canWrite, closePostSheet, loadAll, showToast],
  );

  const handleReject = useCallback(
    async (postId: string, feedback: string) => {
      if (!canWrite) return;
      try {
        await rejectPost(postId, feedback);
        closePostSheet();
        await loadAll();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Failed to reject post.", "error");
      }
    },
    [canWrite, closePostSheet, loadAll, showToast],
  );

  // ── Loading guard ─────────────────────────────────────────────────────────────

  if (loadingWorkspace) {
    return (
      <SafeAreaView style={s.safeArea}>
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing["3xl"] }} />
      </SafeAreaView>
    );
  }

  if (loadError && !loading) {
    return (
      <SafeAreaView style={s.safeArea}>
        <ErrorState message={loadError} onRetry={loadAll} />
      </SafeAreaView>
    );
  }

  const failedQueueItems = queueItems.filter((j) => j.post?.status === "failed");
  const referenceDate = new Date();

  return (
    <SafeAreaView style={s.safeArea}>
      <View style={s.header}>
        <Text style={{ ...typography.h2, color: colors.textPrimary }}>Calendar</Text>
      </View>

      <AppTabs tabs={TABS} activeKey={activeTab} onChange={setActiveTab} />

      {["day", "week", "month"].includes(activeTab) && (
        <View style={s.filterBar}>
          {[
            { options: STATUS_FILTERS, value: statusFilter, set: setStatusFilter },
            { options: RANGE_FILTERS, value: rangeFilter, set: setRangeFilter },
          ].map((row, i) => (
            <ScrollView key={i} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterRow}>
              {row.options.map((opt) => {
                const active = row.value === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => row.set(opt.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[
                      s.chip,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={{ ...typography.caption, color: active ? "#fff" : colors.textPrimary }}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ))}
        </View>
      )}

      <ScrollView style={{ flex: 1 }} contentContainerStyle={s.scrollContent}>
        {loading && (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.lg }} />
        )}

        {/* ── Day View ───────────────────────────────────────────────── */}
        {activeTab === "day" && (
          <DayView
            posts={scheduledPosts}
            referenceDate={referenceDate}
            onSelectPost={openPostSheet}
            onReschedule={handleRescheduleTime}
          />
        )}

        {/* ── Week View ──────────────────────────────────────────────── */}
        {activeTab === "week" && (
          <WeekView
            posts={scheduledPosts}
            referenceDate={referenceDate}
            onSelectPost={openPostSheet}
            onReschedule={handleReschedule}
          />
        )}

        {/* ── Month View ─────────────────────────────────────────────── */}
        {activeTab === "month" && (
          <View style={{ gap: spacing.lg }}>
            <View style={s.monthNav}>
              <Pressable onPress={prevMonth} style={s.navBtn} accessibilityLabel="Previous month">
                <Text style={{ ...typography.h2, color: colors.primary }}>‹</Text>
              </Pressable>
              <Text style={{ ...typography.h3, color: colors.textPrimary }}>
                {MONTH_NAMES[month]} {year}
              </Text>
              <Pressable onPress={nextMonth} style={s.navBtn} accessibilityLabel="Next month">
                <Text style={{ ...typography.h2, color: colors.primary }}>›</Text>
              </Pressable>
            </View>

            <CalendarGrid
              year={year}
              month={month}
              dots={dots}
              selectedDate={selectedDate}
              onSelectDate={handleSelectDate}
            />

            {monthQueueItems.length > 0 && (
              <View style={{ gap: spacing.sm }}>
                <Text style={{ ...typography.caption, color: colors.textSecondary, textTransform: "uppercase" }}>
                  Scheduled this month
                </Text>
                <QueueList
                  items={monthQueueItems}
                  onRetry={handleRetry}
                  onPress={(postId: string) => {
                    const post = allPosts.find((p) => p.id === postId);
                    if (post) openPostSheet(post);
                  }}
                />
              </View>
            )}
          </View>
        )}

        {/* ── Queue View ─────────────────────────────────────────────── */}
        {activeTab === "queue" && (
          <View style={{ gap: spacing.sm }}>
            <Text style={{ ...typography.caption, color: colors.textSecondary, textTransform: "uppercase" }}>
              Upcoming posts
            </Text>
            <QueueList
              items={queueItems.filter((j) => j.status !== "failed")}
              onRetry={handleRetry}
              onPress={(postId: string) => {
                const post = allPosts.find((p) => p.id === postId);
                if (post) openPostSheet(post);
              }}
              emptyLabel="No posts queued yet."
            />
          </View>
        )}

        {/* ── Review View ───────────────────────────────────────────── */}
        {activeTab === "review" && (
          <View style={{ gap: spacing.sm }}>
            <Text style={{ ...typography.caption, color: colors.textSecondary, textTransform: "uppercase" }}>
              Awaiting review
            </Text>
            {reviewPosts.length === 0 ? (
              <View style={{ padding: spacing.xl, alignItems: "center", gap: spacing.sm }}>
                <Text style={{ ...typography.body, color: colors.textMuted }}>All caught up — no posts need review.</Text>
              </View>
            ) : (
              reviewPosts.map((post) => (
                <Pressable
                  key={post.id}
                  onPress={() => openPostSheet(post)}
                  accessibilityRole="button"
                  accessibilityLabel="Review post"
                  style={({ pressed }) => [s.reviewCard, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                    <View style={{
                      width: 8, height: 8, borderRadius: 4,
                      backgroundColor: post.platform === "instagram" ? "#E1306C" : "#E60023",
                    }} />
                    <Text style={{ ...typography.micro, color: colors.textMuted, textTransform: "uppercase", fontWeight: "600" }}>
                      {post.platform}
                    </Text>
                    <Text style={{ ...typography.micro, color: colors.textMuted }}>
                      · {new Date(post.created_at ?? "").toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </Text>
                  </View>
                  <Text style={{ ...typography.body, color: colors.textPrimary }} numberOfLines={2}>
                    {post.caption ?? post.hook ?? "No content"}
                  </Text>
                  {post.title && (
                    <Text style={{ ...typography.caption, color: colors.textMuted }} numberOfLines={1}>
                      {post.title}
                    </Text>
                  )}
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end" }}>
                    <Text style={{ ...typography.micro, color: colors.secondary, fontWeight: "600" }}>Tap to review →</Text>
                  </View>
                </Pressable>
              ))
            )}
          </View>
        )}

        {/* ── Failed View ────────────────────────────────────────────── */}
        {activeTab === "failed" && (
          <View style={{ gap: spacing.sm }}>
            <Text style={{ ...typography.caption, color: colors.textSecondary, textTransform: "uppercase" }}>
              Failed posts
            </Text>
            {failedQueueItems.length === 0 ? (
              <View style={{ padding: spacing.xl, alignItems: "center" }}>
                <Text style={{ ...typography.body, color: colors.textMuted }}>No failed posts.</Text>
              </View>
            ) : (
              <QueueList
                items={failedQueueItems}
                onRetry={handleRetry}
                onPress={(postId: string) => {
                  const post = allPosts.find((p) => p.id === postId);
                  if (post) openPostSheet(post);
                }}
              />
            )}
          </View>
        )}
      </ScrollView>

      {/* ── Day Sheet (month date tap → post list) ──────────────────── */}
      <Modal
        visible={sheetVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSheetVisible(false)}
      >
        <Pressable
          style={s.sheetOverlay}
          onPress={() => setSheetVisible(false)}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <View style={s.sheet}>
          <View style={s.sheetHandle} />
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.lg }}>
            <Text style={{ ...typography.h3, color: colors.textPrimary }}>{selectedDate ?? ""}</Text>
            <Pressable onPress={() => setSheetVisible(false)} accessibilityRole="button" accessibilityLabel="Close sheet">
              <Text style={{ ...typography.body, color: colors.secondary }}>Done</Text>
            </Pressable>
          </View>

          {daySheetPosts.length === 0 ? (
            <Text style={{ ...typography.body, color: colors.textMuted }}>No posts on this day.</Text>
          ) : (
            <ScrollView>
              {daySheetPosts.map((post) => (
                <Pressable
                  key={post.id}
                  style={s.sheetPost}
                  onPress={() => openPostSheet(post)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open post`}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                    <View style={{
                      width: 8, height: 8, borderRadius: 4,
                      backgroundColor: post.platform === "instagram" ? "#E1306C" : "#E60023",
                    }} />
                    <Text style={{ ...typography.micro, color: colors.textMuted, textTransform: "uppercase" }}>
                      {post.platform} ·{" "}
                      {post.scheduled_for
                        ? new Date(post.scheduled_for).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
                        : "—"}
                    </Text>
                  </View>
                  <Text style={{ ...typography.body, color: colors.textPrimary }} numberOfLines={2}>
                    {post.caption ?? post.hook ?? "No caption"}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </Modal>

      {/* ── Post Detail Sheet ────────────────────────────────────────── */}
      <PostDetailSheet
        post={activePost}
        visible={postSheetVisible}
        onClose={closePostSheet}
        onEdit={handleEdit}
        onPublishNow={handlePublishNow}
        onDelete={handleDelete}
        onApprove={handleApprove}
        onReject={handleReject}
        onRetry={handleRetry}
        canEdit={canWrite}
        canPublish={canWrite}
        canDelete={canWrite}
      />
    </SafeAreaView>
  );
}

function styles(colors: any) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.background },
    header: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.lg,
      paddingBottom: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    filterBar: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
      gap: spacing.sm,
    },
    filterRow: { gap: spacing.sm },
    chip: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radius.xl,
      borderWidth: 1,
    },
    scrollContent: { padding: spacing.xl, paddingBottom: spacing["3xl"] },
    monthNav: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    navBtn: {
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
    },
    sheetOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      padding: spacing.xl,
      paddingBottom: spacing["3xl"],
      maxHeight: "60%",
    },
    sheetHandle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      alignSelf: "center",
      marginBottom: spacing.lg,
    },
    sheetPost: {
      gap: spacing.xs,
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderSoft,
    },
    reviewCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      padding: spacing.lg,
      gap: spacing.sm,
    },
  });
}
