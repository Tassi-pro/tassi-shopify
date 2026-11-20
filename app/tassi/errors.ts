/** Parent de toutes les erreurs du client Tassi. */
export class TassiError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export type TassiErrorKind =
  | "invalid_request" // 400
  | "authentication" // 401
  | "permission" // 403
  | "not_found" // 404
  | "idempotency" // 409
  | "unprocessable" // 422 : règle métier (aucune route, fonds insuffisants…)
  | "rate_limit" // 429
  | "server" // 5xx
  | "other";

/** L'API a répondu avec un statut d'erreur. Format de l'API : {message, errors, model}. */
export class TassiApiError extends TassiError {
  constructor(
    message: string,
    readonly status: number,
    readonly messages: string[],
    readonly errors: Record<string, unknown>,
    readonly responseBody: string,
  ) {
    super(message);
  }

  get kind(): TassiErrorKind {
    switch (this.status) {
      case 400:
        return "invalid_request";
      case 401:
        return "authentication";
      case 403:
        return "permission";
      case 404:
        return "not_found";
      case 409:
        return "idempotency";
      case 422:
        return "unprocessable";
      case 429:
        return "rate_limit";
      default:
        return this.status >= 500 ? "server" : "other";
    }
  }

  static fromResponse(status: number, body: string): TassiApiError {
    let messages: string[] = [];
    let errors: Record<string, unknown> = {};

    try {
      const data: unknown = JSON.parse(body);
      if (data && typeof data === "object") {
        const raw = (data as Record<string, unknown>).message;
        if (typeof raw === "string") {
          messages = [raw];
        } else if (Array.isArray(raw)) {
          messages = raw.filter((m) => ["string", "number", "boolean"].includes(typeof m)).map(String);
        }
        const e = (data as Record<string, unknown>).errors;
        if (e && typeof e === "object" && !Array.isArray(e)) {
          errors = e as Record<string, unknown>;
        }
      }
    } catch {
      // Corps non JSON (page HTML d'erreur, par exemple) : on garde le message par défaut.
    }

    const message = messages.length > 0 ? messages.join(" ; ") : `Erreur HTTP ${status} renvoyée par l'API Tassi`;

    return new TassiApiError(message, status, messages, errors, body);
  }
}

/**
 * Pas de réponse : réseau coupé ou délai dépassé, après les nouveaux essais.
 * Pour une création, l'opération a pu réussir : réessayer avec la même clé d'idempotence.
 */
export class TassiNetworkError extends TassiError {}

/** Paramètres refusés avant l'appel. Les messages sont à montrer au marchand. */
export class TassiValidationError extends TassiError {
  constructor(readonly problems: string[]) {
    super(problems.join(" "));
  }
}

/** Signature de webhook absente, invalide ou trop ancienne. */
export class TassiSignatureError extends TassiError {}
