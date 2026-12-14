import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { AppCard } from "@/components/ui/AppCard";
import { SelectOption } from "@/components/ui/AppSelect";
import { EmptyState } from "@/components/ui/EmptyState";
import { CampaignCreateModal } from "@/components/workspace/CampaignCreateModal";
import { spacing, typography } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { canManageWorkspaceContent, useWorkspace } from "@/context/workspace-context";
import { getBrands } from "@/services/workspace/brandService";
import { getCampaigns } from "@/services/workspace/campaignService";
import type { Database } from "@/types/database";
import { useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type CampaignRow = Database["public"]["Tables"]["campaigns"]["Row"];
type BrandRow = Database["public"]["Tables"]["brands"]["Row"];

function statusVariant(status: string): "success" | "warning" | "neutral" | "info" {
  if (status === "active") return "success";
  if (status === "draft") return "neutral";
  if (status === "paused") return "warning";
  if (status === "completed") return "info";
  return "neutral";
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function CampaignsScreen() {
  const { colors } = useTheme();
  const { workspaceId } = useLocalSearchParams<{ workspaceId: string }>();
  const { role } = useWorkspace();
  const canWrite = canManageWorkspaceContent(role);

  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [brands, setBrands] = useState<BrandRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalVisible, setModalVisible] = useState(false);

  const brandOptions: SelectOption[] = brands.map((b) => ({ label: b.name, value: b.id }));

  const fetchData = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const [campaignData, brandsData] = await Promise.all([
        getCampaigns(workspaceId),
        getBrands(workspaceId),
      ]);
      setCampaigns(campaignData);
      setBrands(brandsData);
    } catch (err: unknown) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to load campaigns.");
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  function brandName(id: string) {
    return brands.find((b) => b.id === id)?.name ?? "—";
  }

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ flex: 1 }}>
        {campaigns.length === 0 ? (
          <EmptyState
            icon="campaign"
            title="No campaigns yet"
            subtitle="Create your first campaign to plan and track your marketing efforts."
            ctaLabel={canWrite ? "Create Campaign" : undefined}
            onCta={canWrite ? () => setModalVisible(true) : undefined}
          />
        ) : (
          <FlatList
            data={campaigns}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}
            renderItem={({ item }) => (
              <AppCard>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    marginBottom: spacing.sm,
                  }}
                >
                  <Text
                    style={{ ...typography.h3, color: colors.textPrimary, flex: 1, marginRight: spacing.sm }}
                  >
                    {item.name}
                  </Text>
                  <AppBadge label={item.status} variant={statusVariant(item.status)} />
                </View>
                <Text style={{ ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs }}>
                  {brandName(item.brand_id)}
                </Text>
                {!!item.goal && (
                  <Text
                    style={{ ...typography.body, color: colors.textSecondary, marginBottom: spacing.sm }}
                    numberOfLines={2}
                  >
                    {item.goal}
                  </Text>
                )}
                <Text style={{ ...typography.caption, color: colors.textMuted }}>
                  {formatDate(item.start_date)} — {formatDate(item.end_date)}
                </Text>
              </AppCard>
            )}
            ListFooterComponent={
              <AppButton label="New Campaign" onPress={() => setModalVisible(true)} variant="secondary" />
            }
          />
        )}
      </View>

      {modalVisible && workspaceId && (
        <CampaignCreateModal
          workspaceId={workspaceId}
          brands={brandOptions}
          onClose={() => setModalVisible(false)}
          onCreated={() => {
            setModalVisible(false);
            void fetchData();
          }}
        />
      )}
    </SafeAreaView>
  );
}
