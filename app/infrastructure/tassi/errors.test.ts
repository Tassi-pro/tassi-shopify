import { describe, expect, it } from "vitest";

import { TassiApiError } from "./errors";

describe("errors", () => {
  it("reads a simple message", () => {
    const e = TassiApiError.fromResponse(404, '{"message":"Shipment not found","errors":{}}');

    expect(e.kind).toBe("not_found");
    expect(e.messages).toEqual(["Shipment not found"]);
    expect(e.message).toBe("Shipment not found");
  });

  it("reads a list of messages", () => {
    const e = TassiApiError.fromResponse(422, '{"message":["Name missing",null,42,["nested"]]}');

    expect(e.kind).toBe("unprocessable");
    expect(e.messages).toEqual(["Name missing", "42"]);
    expect(e.message).toBe("Name missing; 42");
  });

  it("adds the error details, which carry the real reason", () => {
    // Real sandbox answer for an international parcel without HS code.
    const e = TassiApiError.fromResponse(
      400,
      JSON.stringify({
        message: "Package invalid",
        errors: {
          base: ["every item must carry an HS code for international shipments"],
          weight: ["must be positive"],
        },
        model: "Package",
      }),
    );

    expect(e.message).toBe(
      "Package invalid: every item must carry an HS code for international shipments; weight: must be positive",
    );
  });

  it("handles a body that is not JSON", () => {
    const e = TassiApiError.fromResponse(502, "<html>Bad gateway</html>");

    expect(e.kind).toBe("server");
    expect(e.message).toBe("HTTP error 502 returned by the Tassi API");
    expect(e.responseBody).toBe("<html>Bad gateway</html>");
  });

  it("gives the error the right name", () => {
    expect(TassiApiError.fromResponse(401, "{}").name).toBe("TassiApiError");
  });
});
