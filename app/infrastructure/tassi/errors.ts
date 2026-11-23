/** Parent of every error raised by the Tassi client. */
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
  | "unprocessable" // 422: business rule (no route, insufficient funds…)
  | "rate_limit" // 429
  | "server" // 5xx
  | "other";

const KIND_BY_STATUS: Record<number, TassiErrorKind> = {
  400: "invalid_request",
  401: "authentication",
  403: "permission",
  404: "not_found",
  409: "idempotency",
  422: "unprocessable",
  429: "rate_limit",
};

/** Kinds worth retrying later: the same request may succeed once Tassi recovers. */
const TEMPORARY_KINDS: ReadonlySet<TassiErrorKind> = new Set(["server", "rate_limit", "idempotency"]);

/** The API answered with an error status. API format: {message, errors, model}. */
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
    return KIND_BY_STATUS[this.status] ?? (this.status >= 500 ? "server" : "other");
  }

  get isTemporary(): boolean {
    return TEMPORARY_KINDS.has(this.kind);
  }

  static fromResponse(status: number, body: string): TassiApiError {
    const { messages, errors } = parseErrorBody(body);
    const summary = messages.length > 0 ? messages.join(" ; ") : `Erreur HTTP ${status} renvoyée par l'API Tassi`;
    // The details carry the real reason ("Package invalid" alone tells the merchant nothing).
    const details = errorDetails(errors);
    const message = details.length > 0 ? `${summary} : ${details.join(" ; ")}` : summary;

    return new TassiApiError(message, status, messages, errors, body);
  }
}

/**
 * No response: network down or timeout, after the retries.
 * For a creation the operation may have succeeded: retry with the same idempotency key.
 */
export class TassiNetworkError extends TassiError {}

/** Parameters rejected before the call. The messages are meant to be shown to the merchant. */
export class TassiValidationError extends TassiError {
  constructor(readonly problems: string[]) {
    super(problems.join(" "));
  }
}

/** Webhook signature missing, invalid or too old. */
export class TassiSignatureError extends TassiError {}

/** True when the failure is transient and the operation should be retried later. */
export function isTemporaryTassiFailure(error: unknown): boolean {
  return error instanceof TassiNetworkError || (error instanceof TassiApiError && error.isTemporary);
}

/** True when Tassi answered 404: the resource no longer exists on its side. */
export function isTassiNotFound(error: unknown): boolean {
  return error instanceof TassiApiError && error.kind === "not_found";
}

function parseErrorBody(body: string): { messages: string[]; errors: Record<string, unknown> } {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    // Non-JSON body (an HTML error page, for instance): the default message is used.
    return { messages: [], errors: {} };
  }
  if (!isRecord(data)) return { messages: [], errors: {} };

  return { messages: readMessages(data.message), errors: isRecord(data.errors) ? data.errors : {} };
}

/** {base: ["…"], weight: ["…"]} → ["…", "weight : …"]. */
function errorDetails(errors: Record<string, unknown>): string[] {
  return Object.entries(errors).flatMap(([field, raw]) =>
    readMessages(raw).map((detail) => (field === "base" ? detail : `${field} : ${detail}`)),
  );
}

function readMessages(raw: unknown): string[] {
  if (typeof raw === "string") return [raw];
  if (!Array.isArray(raw)) return [];

  return raw.filter((message) => ["string", "number", "boolean"].includes(typeof message)).map(String);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
