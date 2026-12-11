import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultTassiEnvironment } from "./env.server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("defaultTassiEnvironment", () => {
  it("is sandbox unless production is asked for", () => {
    expect(defaultTassiEnvironment()).toBe("sandbox");
  });

  it("is production when asked for and allowed", () => {
    vi.stubEnv("TASSI_DEFAULT_ENVIRONMENT", "production");
    vi.stubEnv("TASSI_ALLOW_PRODUCTION", "true");

    expect(defaultTassiEnvironment()).toBe("production");
  });

  it("falls back to sandbox, with a warning, when production is not allowed", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("TASSI_DEFAULT_ENVIRONMENT", "production");
    vi.stubEnv("TASSI_ALLOW_PRODUCTION", "false");

    expect(defaultTassiEnvironment()).toBe("sandbox");
    expect(defaultTassiEnvironment()).toBe("sandbox");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("TASSI_ALLOW_PRODUCTION");
  });
});
