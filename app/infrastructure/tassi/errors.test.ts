import { describe, expect, it } from "vitest";

import { TassiApiError } from "./errors";

describe("erreurs", () => {
  it("lit un message simple", () => {
    const e = TassiApiError.fromResponse(404, '{"message":"Shipment not found","errors":{}}');

    expect(e.kind).toBe("not_found");
    expect(e.messages).toEqual(["Shipment not found"]);
    expect(e.message).toBe("Shipment not found");
  });

  it("lit une liste de messages", () => {
    const e = TassiApiError.fromResponse(422, '{"message":["Nom manquant",null,42,["imbriqué"]]}');

    expect(e.kind).toBe("unprocessable");
    expect(e.messages).toEqual(["Nom manquant", "42"]);
    expect(e.message).toBe("Nom manquant ; 42");
  });

  it("ajoute le détail des erreurs, qui porte la vraie raison", () => {
    // Real sandbox answer for an international parcel without HS code.
    const e = TassiApiError.fromResponse(
      400,
      JSON.stringify({
        message: "Package invalid",
        errors: { base: ["chaque article doit porter un code SH à l'international"], weight: ["doit être positif"] },
        model: "Package",
      }),
    );

    expect(e.message).toBe(
      "Package invalid : chaque article doit porter un code SH à l'international ; weight : doit être positif",
    );
  });

  it("gère un corps qui n'est pas du JSON", () => {
    const e = TassiApiError.fromResponse(502, "<html>Bad gateway</html>");

    expect(e.kind).toBe("server");
    expect(e.message).toBe("Erreur HTTP 502 renvoyée par l'API Tassi");
    expect(e.responseBody).toBe("<html>Bad gateway</html>");
  });

  it("donne le bon nom à l'erreur", () => {
    expect(TassiApiError.fromResponse(401, "{}").name).toBe("TassiApiError");
  });
});
