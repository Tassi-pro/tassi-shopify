/**
 * Tassi API client for the backend of the Shopify app.
 *
 * Handles authentication, timeouts, retries with backoff and error mapping.
 * Payload types live in ./types, pre-call checks in ./validation.
 */
import { randomUUID } from "node:crypto";

import { normalizeAmount } from "../../domain/money";
import { TassiApiError, TassiError, TassiNetworkError } from "./errors";
import type {
  CreateShipmentParams,
  CreateShipmentResponse,
  RatesParams,
  RatesResponse,
  ShippingLabel,
  TassiRecord,
  WebhookEndpoint,
  WebhookEndpointInput,
  WebhookEndpointStatus,
} from "./types";
import { assertPositiveId, validateRatesParams, validateShipmentParams } from "./validation";

export const SANDBOX_URL = "https://sandbox-api.tassi.pro";
export const PRODUCTION_URL = "https://api.tassi.pro";
export const SECRET_KEY_PREFIX = "tassi_sec_";

const CLIENT_VERSION = "0.1.0";
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RETRIES = 2;

/** Statuses that justify an automatic retry. */
const RETRYABLE_STATUSES = new Set([409, 429, 500, 502, 503, 504]);

const BACKOFF_BASE_MS = 500;
const BACKOFF_CAP_MS = 8_000;
const BACKOFF_JITTER = 0.2;
const MAX_WAIT_MS = 30_000;

const WALLET_AMOUNT_FIELDS = ["balance", "held_amount", "available_balance"];
const PRINTABLE_LABEL_STATUSES = ["generated", "printed"];

export interface TassiClientOptions {
  apiKey: string;
  /** Sandbox by default. Production is enabled by passing its URL. */
  baseUrl?: string;
  /** Timeout per request, in milliseconds (10 s by default). */
  timeoutMs?: number;
  /** Retries on network errors, 409, 429 and 5xx (2 by default). */
  maxRetries?: number;
  /** For tests: replaces fetch. */
  fetch?: typeof fetch;
  /** For tests: replaces the wait between two attempts. */
  sleep?: (ms: number) => Promise<void>;
  userAgentSuffix?: string;
}

/** Per-shop tuning of the client, e.g. a shorter timeout at checkout. */
export type TassiClientTuning = Pick<TassiClientOptions, "timeoutMs" | "maxRetries">;

type QueryValue = string | number | boolean | null | undefined;

interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  idempotencyKey?: string;
  authenticated?: boolean;
  /** Default: GET, or a write sent with an Idempotency-Key. */
  retryable?: boolean;
}

/** A secret key, with no inner space or line break (it would end up, in clear, in a header error). */
export function isSecretApiKey(apiKey: string): boolean {
  const key = apiKey.trim();

  return key.startsWith(SECRET_KEY_PREFIX) && /^[A-Za-z0-9_-]+$/.test(key);
}

export class TassiClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly userAgent: string;

  constructor(options: TassiClientOptions) {
    const apiKey = options.apiKey.trim();
    if (!isSecretApiKey(apiKey)) {
      throw new TassiError('Clé API invalide : seule une clé secrète "tassi_sec_…" est acceptée.');
    }
    const baseUrl = (options.baseUrl ?? SANDBOX_URL).replace(/\/+$/, "");
    if (!baseUrl.startsWith("https://")) {
      throw new TassiError("baseUrl doit être une URL https.");
    }

    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.fetchFn = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.userAgent = [`tassi-shopify/${CLIENT_VERSION}`, `Node/${process.versions.node}`, options.userAgentSuffix]
      .filter(Boolean)
      .join(" ");
  }

  // ── Shipping rates ──

  /** The total_price of each option is the exact amount held at confirmation. */
  async getRates(params: RatesParams): Promise<RatesResponse> {
    validateRatesParams(params);

    // Creates nothing: safe to retry without an idempotency key.
    return this.request<RatesResponse>("POST", "/rates", { body: params, retryable: true });
  }

  // ── Shipments ──

  async createShipment(
    params: CreateShipmentParams,
    options: { idempotencyKey?: string; international?: boolean } = {},
  ): Promise<CreateShipmentResponse> {
    validateShipmentParams(params, options.international ?? false);

    return this.request<CreateShipmentResponse>("POST", "/shipments", {
      body: params,
      idempotencyKey: options.idempotencyKey ?? randomUUID(),
    });
  }

  /** Picks an option and holds the funds on the wallet. */
  async confirmShipment(routeId: number, idempotencyKey?: string): Promise<TassiRecord> {
    return this.request("POST", "/shipments/confirm", {
      body: { route_id: routeId },
      idempotencyKey: idempotencyKey ?? randomUUID(),
    });
  }

  /** Cancels before the parcel leaves; the funds are released. */
  async cancelShipment(id: number, options: { reason?: string; idempotencyKey?: string } = {}): Promise<TassiRecord> {
    return this.request("POST", `/shipments/${assertPositiveId(id)}/cancel`, {
      body: options.reason !== undefined ? { reason: options.reason } : undefined,
      idempotencyKey: options.idempotencyKey ?? randomUUID(),
    });
  }

  async getPackage(id: number): Promise<{ package: TassiRecord }> {
    return this.request("GET", `/packages/${assertPositiveId(id)}`);
  }

  /** Most recent label ready to print, or null. The link expires after 2 h. */
  async latestLabel(packageId: number): Promise<ShippingLabel | null> {
    const data = await this.request<{ shipping_labels?: ShippingLabel[] }>(
      "GET",
      `/packages/${assertPositiveId(packageId)}/shipping_labels`,
    );

    return data.shipping_labels?.find((label) => PRINTABLE_LABEL_STATUSES.includes(String(label.status))) ?? null;
  }

  /** Public tracking: no API key is sent. */
  async tracking(trackingNumber: string): Promise<TassiRecord> {
    const trimmed = trackingNumber.trim();
    if (trimmed === "") throw new TassiError("Le numéro de suivi est vide.");

    return this.request("GET", `/tracking/${encodeURIComponent(trimmed)}`, { authenticated: false });
  }

  // ── Pickup points ──

  async listPickupPoints(): Promise<{ pickup_points: TassiRecord[] }> {
    return this.request("GET", "/marketplace_module/pickup_points");
  }

  async getPickupPoint(id: number): Promise<{ pickup_point: TassiRecord }> {
    return this.request("GET", `/marketplace_module/pickup_points/${assertPositiveId(id)}`);
  }

  // ── Webhooks ──

  /** Registers a webhook URL. Only this response contains the full secret. */
  async createWebhookEndpoint(
    input: WebhookEndpointInput,
    idempotencyKey: string = randomUUID(),
  ): Promise<{ webhook_endpoint: WebhookEndpoint & { secret: string } }> {
    return this.request("POST", "/webhook_endpoints", { body: input, idempotencyKey });
  }

  /** Changes the URL or the events; status "enabled" re-enables a disabled endpoint. */
  async updateWebhookEndpoint(
    id: number,
    input: Partial<WebhookEndpointInput> & { status?: WebhookEndpointStatus },
  ): Promise<{ webhook_endpoint: WebhookEndpoint }> {
    return this.request("PATCH", `/webhook_endpoints/${assertPositiveId(id)}`, { body: input });
  }

  async deleteWebhookEndpoint(id: number): Promise<void> {
    await this.request("DELETE", `/webhook_endpoints/${assertPositiveId(id)}`);
  }

  /** Sends a signed "ping" event and returns our server's answer. */
  async testWebhookEndpoint(id: number): Promise<{ webhook_delivery: TassiRecord }> {
    return this.request("POST", `/webhook_endpoints/${assertPositiveId(id)}/test`, { retryable: false });
  }

  // ── Wallet ──

  /** Wallet amounts arrive as numbers: they are converted to strings ("988.65"). */
  async getWallet(): Promise<{ wallet: TassiRecord }> {
    const data = await this.request<{ wallet?: TassiRecord }>("GET", "/marketplace_module/wallet");
    const wallet = { ...(data.wallet ?? {}) };
    for (const field of WALLET_AMOUNT_FIELDS) {
      if (field in wallet) wallet[field] = normalizeAmount(wallet[field]);
    }

    return { ...data, wallet };
  }

  // ── Raw request ──

  async request<T = TassiRecord>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const retryable = options.retryable ?? (method === "GET" || options.idempotencyKey !== undefined);
    const url = this.buildUrl(path, options.query);
    const headers = this.buildHeaders(options);
    const body = options.body !== undefined ? JSON.stringify(options.body) : undefined;

    for (let attempt = 1; ; attempt++) {
      const canRetry = retryable && attempt <= this.maxRetries;

      let response: Response;
      try {
        response = await this.fetchFn(url, { method, headers, body, signal: AbortSignal.timeout(this.timeoutMs) });
      } catch (error) {
        if (!canRetry) throw networkError(error);
        await this.waitBeforeRetry(attempt, null);
        continue;
      }

      const text = await response.text();
      if (response.ok) return parseJsonBody<T>(text);

      if (!canRetry || !RETRYABLE_STATUSES.has(response.status)) {
        throw TassiApiError.fromResponse(response.status, text);
      }
      await this.waitBeforeRetry(attempt, response);
    }
  }

  private buildUrl(path: string, query: Record<string, QueryValue> = {}): URL {
    const url = new URL(this.baseUrl + path);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
    }

    return url;
  }

  private buildHeaders({ body, idempotencyKey, authenticated = true }: RequestOptions): Record<string, string> {
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": this.userAgent };
    if (authenticated) headers.Authorization = `Bearer ${this.apiKey}`;
    if (idempotencyKey !== undefined) headers["Idempotency-Key"] = idempotencyKey;
    if (body !== undefined) headers["Content-Type"] = "application/json";

    return headers;
  }

  /** 0.5 s, 1 s, 2 s… capped at 8 s, ±20 % jitter; or the Retry-After delay when given. */
  private async waitBeforeRetry(attempt: number, response: Response | null): Promise<void> {
    const retryAfter = response?.headers.get("Retry-After");
    const delay =
      retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : exponentialBackoffWithJitter(attempt);

    await this.sleep(Math.min(delay, MAX_WAIT_MS));
  }
}

function exponentialBackoffWithJitter(attempt: number): number {
  const backoff = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));
  const jitter = 1 - BACKOFF_JITTER + Math.random() * 2 * BACKOFF_JITTER;

  return backoff * jitter;
}

function parseJsonBody<T>(text: string): T {
  if (text.trim() === "") return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new TassiError("Réponse de l'API illisible (JSON invalide).", { cause: error });
  }
}

function networkError(error: unknown): TassiNetworkError {
  const reason = error instanceof Error ? error.message : String(error);

  return new TassiNetworkError(`Impossible de joindre l'API Tassi : ${reason}`, { cause: error });
}
