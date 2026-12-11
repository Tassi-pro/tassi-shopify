import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({ tassiWebhookEvent: { create: vi.fn(), findUnique: vi.fn() } }));
vi.mock("../../db.server", () => ({ default: prisma }));

const { markEventHandled } = await import("./webhook-event.repository.server");

beforeEach(() => vi.clearAllMocks());

describe("markEventHandled", () => {
  it("ignores the unique violation of a concurrent delivery", async () => {
    prisma.tassiWebhookEvent.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint", { code: "P2002", clientVersion: "6" }),
    );

    await expect(markEventHandled("shop.myshopify.com", 1, "package.updated")).resolves.toBeUndefined();
  });

  it("rethrows any other error", async () => {
    prisma.tassiWebhookEvent.create.mockRejectedValue(new Error("connection lost"));

    await expect(markEventHandled("shop.myshopify.com", 1, "package.updated")).rejects.toThrow("connection lost");
  });
});
