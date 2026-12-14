import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCampaigns } from "@/services/workspace/campaignService";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));

vi.mock("@/lib/supabase", () => ({
  supabase: { from: mocks.from },
}));

function campaignQuery(data: unknown, error: Error | null = null) {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    then: (resolve: (value: { data: unknown; error: Error | null }) => unknown) =>
      Promise.resolve({ data, error }).then(resolve),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockReturnValue(query);
  return query;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("campaign lookup", () => {
  it("requests active campaigns for the selected workspace and brand without filtering dates", async () => {
    const campaigns = [{ id: "campaign-1", start_date: "2099-01-01", status: "active" }];
    const query = campaignQuery(campaigns);
    mocks.from.mockReturnValue(query);

    await expect(getCampaigns("workspace-1", "brand-1", "active")).resolves.toEqual(campaigns);
    expect(mocks.from).toHaveBeenCalledWith("campaigns");
    expect(query.eq.mock.calls).toEqual([
      ["workspace_id", "workspace-1"],
      ["brand_id", "brand-1"],
      ["status", "active"],
    ]);
  });

  it("preserves the unfiltered campaign list used by workspace settings", async () => {
    const query = campaignQuery([]);
    mocks.from.mockReturnValue(query);

    await getCampaigns("workspace-1");
    expect(query.eq.mock.calls).toEqual([["workspace_id", "workspace-1"]]);
  });

  it("propagates database failures instead of reporting an empty list", async () => {
    const error = new Error("Campaign access denied");
    mocks.from.mockReturnValue(campaignQuery(null, error));

    await expect(getCampaigns("workspace-1", "brand-1", "active")).rejects.toThrow(error.message);
  });
});
