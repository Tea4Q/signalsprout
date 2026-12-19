import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppSelect, SelectOption } from "@/components/ui/AppSelect";
import { AppTextarea } from "@/components/ui/AppTextarea";
import { radius, spacing, typography } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { createCampaign } from "@/services/workspace/campaignService";
import type { Database } from "@/types/database";
import React, { useState } from "react";
import { Alert, Modal, Text, TouchableWithoutFeedback, View } from "react-native";

type CampaignRow = Database["public"]["Tables"]["campaigns"]["Row"];

interface CampaignCreateModalProps {
  workspaceId: string;
  brands: SelectOption[];
  initialBrandId?: string;
  onClose: () => void;
  onCreated: (campaign: CampaignRow) => void;
}

export function CampaignCreateModal({
  workspaceId,
  brands,
  initialBrandId,
  onClose,
  onCreated,
}: CampaignCreateModalProps) {
  const { colors } = useTheme();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [brandId, setBrandId] = useState<string | null>(initialBrandId ?? null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  function closeIfIdle() {
    if (!creating) onClose();
  }

  async function handleCreate() {
    const newErrors: Record<string, string> = {};
    if (!name.trim()) newErrors.name = "Campaign name is required.";
    if (!brandId) newErrors.brandId = "Brand is required.";
    if (Object.keys(newErrors).length > 0 || !brandId) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setCreating(true);
    try {
      const campaign = await createCampaign({
        workspace_id: workspaceId,
        brand_id: brandId,
        name: name.trim(),
        goal: goal.trim() || null,
        start_date: startDate.trim() || null,
        end_date: endDate.trim() || null,
      });
      onCreated(campaign);
    } catch (err: unknown) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to create campaign.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={closeIfIdle}>
      <TouchableWithoutFeedback onPress={closeIfIdle}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>
          <TouchableWithoutFeedback>
            <View
              style={{
                backgroundColor: colors.surface,
                borderTopLeftRadius: radius.xl,
                borderTopRightRadius: radius.xl,
                padding: spacing.xl,
                paddingBottom: spacing["3xl"],
                gap: spacing.lg,
              }}
            >
              <Text style={{ ...typography.h3, color: colors.textPrimary }}>New Campaign</Text>
              <AppInput
                label="Campaign Name"
                value={name}
                onChangeText={setName}
                placeholder="Summer Launch"
                error={errors.name}
              />
              <AppSelect
                label="Brand"
                value={brandId}
                options={brands}
                onChange={setBrandId}
                placeholder="Select brand"
                error={errors.brandId}
                disabled={!!initialBrandId}
              />
              <AppTextarea
                label="Goal"
                value={goal}
                onChangeText={setGoal}
                placeholder="What do you want to achieve?"
                numberOfLines={3}
              />
              <View style={{ flexDirection: "row", gap: spacing.md }}>
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="Start Date"
                    value={startDate}
                    onChangeText={setStartDate}
                    placeholder="YYYY-MM-DD"
                    keyboardType="numbers-and-punctuation"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="End Date"
                    value={endDate}
                    onChangeText={setEndDate}
                    placeholder="YYYY-MM-DD"
                    keyboardType="numbers-and-punctuation"
                  />
                </View>
              </View>
              <View style={{ flexDirection: "row", gap: spacing.md }}>
                <View style={{ flex: 1 }}>
                  <AppButton label="Cancel" onPress={onClose} variant="secondary" disabled={creating} />
                </View>
                <View style={{ flex: 1 }}>
                  <AppButton label="Create" onPress={handleCreate} loading={creating} />
                </View>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}
