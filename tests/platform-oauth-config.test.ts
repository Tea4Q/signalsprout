import { afterEach, describe, expect, it } from "vitest";
import { PLATFORMS } from "@/lib/platforms/config";

describe("Instagram OAuth configuration", () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_INSTAGRAM_CONFIG_ID;
  });

  describe("Pinterest OAuth configuration", () => {
    it("requests board write permission along with pin publishing permissions", () => {
      const url = new URL(
        PLATFORMS.pinterest.buildAuthUrl({
          clientId: "pinterest-app-id",
          redirectUri: "https://signalsprout.vercel.app/oauth/callback",
          state: "oauth-state",
        }),
      );

      expect(url.searchParams.get("scope")?.split(",")).toEqual([
        "boards:read",
        "boards:write",
        "pins:read",
        "pins:write",
        "user_accounts:read",
      ]);
    });
  });

  it("uses the Facebook Login for Business configuration instead of scopes", () => {
    process.env.EXPO_PUBLIC_INSTAGRAM_CONFIG_ID = "instagram-config";

    const url = new URL(
      PLATFORMS.instagram.buildAuthUrl({
        clientId: "meta-app-id",
        redirectUri: "https://signalsprout.vercel.app/oauth/callback",
        state: "oauth-state",
      }),
    );

    expect(url.searchParams.get("config_id")).toBe("instagram-config");
    expect(url.searchParams.get("client_id")).toBe("meta-app-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://signalsprout.vercel.app/oauth/callback",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("override_default_response_type")).toBe("true");
    expect(url.searchParams.get("state")).toBe("oauth-state");
    expect(url.searchParams.has("scope")).toBe(false);
  });

  it("fails clearly when the Instagram configuration ID is missing", () => {
    expect(() =>
      PLATFORMS.instagram.buildAuthUrl({
        clientId: "meta-app-id",
        redirectUri: "https://signalsprout.vercel.app/oauth/callback",
        state: "oauth-state",
      }),
    ).toThrow("Add EXPO_PUBLIC_INSTAGRAM_CONFIG_ID");
  });
});
