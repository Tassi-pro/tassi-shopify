/**
 * Client de l'API Tassi pour le backend de l'app Shopify.
 *
 */
import { randomUUID } from "node:crypto";

import { TassiApiError, TassiError, TassiNetworkError, TassiValidationError } from "./errors";
import { normalizeAmount } from "./money";

export const SANDBOX_URL = "https://sandbox-api.tassi.pro";
const VERSION = "0.1.0";

/** Statuts qui justifient un nouvel essai automatique. */
const RETRYABLE_STATUSES = new Set([409, 429, 500, 502, 503, 504]);

// ─── Types (seuls les champs utilisés ; l'API peut en renvoyer d'autres) ─────

export type OptionType = "express" | "economy" | "standard";

export interface Rate {
  option_type: OptionType;
  total_price: string; // à afficher et à facturer : commission comprise
  carrier_cost?: string;
  commission?: string;
  estimated_days?: number | null;
  [key: string]: unknown;
}

export interface RatesResponse {
  rates: Rate[];
  international: boolean;
  [key: string]: unknown;
}

export interface RatesParams {
  pickup_point_id: number;
  destination: {
    latitude?: number;
    longitude?: number;
    plus_code?: string;
    address?: string;
    city?: string;
    postal_code?: string;
    country_code: string;
  };
  package: { weight: number; dimensions?: string };
}

export interface DeliveryOption {
  option_type: OptionType;
  cost: string; // ATTENTION : sans la commission Tassi
  route: { id: number; [key: string]: unknown };
  [key: string]: unknown;
}

export interface CreateShipmentResponse {
  shipment: { id: number; tracking_number: string; status: string; [key: string]: unknown };
  delivery_options: DeliveryOption[];
  [key: string]: unknown;
}

export interface ShipmentItem {
  description: string;
  quantity: number;
  unit_value: number;
  hs_code?: string;
  [key: string]: unknown;
}

export interface CreateShipmentParams {
  pickup_point_id?: number;
  customer_id?: number;
  customer?: {
    firstname: string;
    lastname: string;
    email: string;
    phone_prefix?: string;
    phone_number: string;
    address: string;
    city?: string;
    postal_code?: string;
    country_code?: string;
    latitude?: number;
    longitude?: number;
    [key: string]: unknown;
  };
  package: {
    weight: number;
    currency?: string;
    description?: string;
    dimensions?: string;
    order_reference?: string;
    items: ShipmentItem[];
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface TassiClientOptions {
  apiKey: string;
  /** Sandbox par défaut. La production s'active en passant son URL. */
  baseUrl?: string;
  /** Délai d'attente par requête, en millisecondes (10 s par défaut). */
  timeoutMs?: number;
  /** Nouveaux essais sur erreur réseau, 409, 429 et 5xx (2 par défaut). */
  maxRetries?: number;
  /** Pour les tests : remplace fetch. */
  fetch?: typeof fetch;
  /** Pour les tests : remplace l'attente entre deux essais. */
  sleep?: (ms: number) => Promise<void>;
  userAgentSuffix?: string;
}

interface RequestOptions {
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  idempotencyKey?: string;
  authenticated?: boolean;
  /** Par défaut : GET, ou écriture avec Idempotency-Key. */
  retryable?: boolean;
}

// ─── Clés d'idempotence ──────────────────────────────────────────────────────

/**
 * Clé stable pour une étape d'une commande : "order-1042-confirm".
 * Après une erreur 4xx corrigée, passer attempt = 2 : l'ancienne clé rejouerait l'erreur 24 h.
 */
export function idempotencyKeyForOrder(orderRef: string, step: string, attempt = 1): string {
  const safe = orderRef.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");

  return `order-${safe}-${step}${attempt > 1 ? `-${attempt}` : ""}`;
}

// ─── Client ──────────────────────────────────────────────────────────────────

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
    if (!apiKey.startsWith("tassi_sec_")) {
      throw new TassiError('Clé API invalide : seule une clé secrète "tassi_sec_…" est acceptée.');
    }
    const baseUrl = (options.baseUrl ?? SANDBOX_URL).replace(/\/+$/, "");
    if (!baseUrl.startsWith("https://")) {
      throw new TassiError("baseUrl doit être une URL https.");
    }

    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.fetchFn = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.userAgent =
      `tassi-shopify/${VERSION} Node/${process.versions.node}` +
      (options.userAgentSuffix ? ` ${options.userAgentSuffix}` : "");
  }

  // ── Frais de port ──

  /** Le total_price de chaque option est le montant exact bloqué à la confirmation. */
  async getRates(params: RatesParams): Promise<RatesResponse> {
    const problems: string[] = [];
    if (!params.pickup_point_id) problems.push("Le point de collecte est obligatoire.");
    if (!params.destination?.country_code) problems.push("Le pays de destination est obligatoire.");
    if (!(params.package?.weight > 0)) problems.push("Le poids du colis doit être supérieur à 0 kg.");
    if (problems.length > 0) throw new TassiValidationError(problems);

    // Ne crée rien : on peut réessayer sans clé.
    return this.request<RatesResponse>("POST", "/rates", { body: params, retryable: true });
  }

  // ── Expéditions ──

  async createShipment(
    params: CreateShipmentParams,
    options: { idempotencyKey?: string; international?: boolean } = {},
  ): Promise<CreateShipmentResponse> {
    validateShipment(params, options.international ?? false);

    return this.request<CreateShipmentResponse>("POST", "/shipments", {
      body: params,
      idempotencyKey: options.idempotencyKey ?? randomUUID(),
    });
  }

  /** Choisit une option et bloque les fonds sur le wallet. */
  async confirmShipment(routeId: number, idempotencyKey?: string): Promise<Record<string, unknown>> {
    return this.request("POST", "/shipments/confirm", {
      body: { route_id: routeId },
      idempotencyKey: idempotencyKey ?? randomUUID(),
    });
  }

  /** Annule avant le départ du colis ; les fonds sont libérés. */
  async cancelShipment(
    id: number,
    options: { reason?: string; idempotencyKey?: string } = {},
  ): Promise<Record<string, unknown>> {
    return this.request("POST", `/shipments/${positiveId(id)}/cancel`, {
      body: options.reason !== undefined ? { reason: options.reason } : undefined,
      idempotencyKey: options.idempotencyKey ?? randomUUID(),
    });
  }

  async getPackage(id: number): Promise<{ package: Record<string, unknown> }> {
    return this.request("GET", `/packages/${positiveId(id)}`);
  }

  /** Étiquette la plus récente prête à imprimer, ou null. Le lien expire au bout de 2 h. */
  async latestLabel(packageId: number): Promise<Record<string, unknown> | null> {
    const data = await this.request<{ shipping_labels?: Array<Record<string, unknown>> }>(
      "GET",
      `/packages/${positiveId(packageId)}/shipping_labels`,
    );

    return data.shipping_labels?.find((l) => l.status === "generated" || l.status === "printed") ?? null;
  }

  /** Suivi public : aucune clé n'est envoyée. */
  async tracking(trackingNumber: string): Promise<Record<string, unknown>> {
    if (trackingNumber.trim() === "") throw new TassiError("Le numéro de suivi est vide.");

    return this.request("GET", `/tracking/${encodeURIComponent(trackingNumber.trim())}`, {
      authenticated: false,
    });
  }

  // ── Points de collecte ──

  async listPickupPoints(): Promise<{ pickup_points: Array<Record<string, unknown>> }> {
    return this.request("GET", "/marketplace_module/pickup_points");
  }

  async getPickupPoint(id: number): Promise<{ pickup_point: Record<string, unknown> }> {
    return this.request("GET", `/marketplace_module/pickup_points/${positiveId(id)}`);
  }

  // ── Webhooks ──

  /** Enregistre une URL de webhook. Seule cette réponse contient le secret complet. */
  async createWebhookEndpoint(
    input: WebhookEndpointInput,
    idempotencyKey: string = randomUUID(),
  ): Promise<{ webhook_endpoint: WebhookEndpoint & { secret: string } }> {
    return this.request("POST", "/webhook_endpoints", { body: input, idempotencyKey });
  }

  /** Change l'URL ou les événements ; status "enabled" réactive un endpoint désactivé. */
  async updateWebhookEndpoint(
    id: number,
    input: Partial<WebhookEndpointInput> & { status?: "enabled" | "disabled" },
  ): Promise<{ webhook_endpoint: WebhookEndpoint }> {
    return this.request("PATCH", `/webhook_endpoints/${positiveId(id)}`, { body: input });
  }

  async deleteWebhookEndpoint(id: number): Promise<void> {
    await this.request("DELETE", `/webhook_endpoints/${positiveId(id)}`);
  }

  /** Envoie un événement "ping" signé et renvoie la réponse de notre serveur. */
  async testWebhookEndpoint(id: number): Promise<{ webhook_delivery: Record<string, unknown> }> {
    return this.request("POST", `/webhook_endpoints/${positiveId(id)}/test`, { retryable: false });
  }

  // ── Wallet ──

  /** Les montants du wallet arrivent en nombres : on les convertit en chaînes ("988.65"). */
  async getWallet(): Promise<{ wallet: Record<string, unknown> }> {
    const data = await this.request<{ wallet?: Record<string, unknown> }>("GET", "/marketplace_module/wallet");
    const wallet = { ...(data.wallet ?? {}) };
    for (const field of ["balance", "held_amount", "available_balance"]) {
      if (field in wallet) wallet[field] = normalizeAmount(wallet[field]);
    }

    return { ...data, wallet };
  }

  // ── Requête brute ──

  async request<T = Record<string, unknown>>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const { query = {}, body, idempotencyKey, authenticated = true } = options;
    const retryable = options.retryable ?? (method === "GET" || idempotencyKey !== undefined);

    const url = new URL(this.baseUrl + path);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    if (authenticated) headers.Authorization = `Bearer ${this.apiKey}`;
    if (idempotencyKey !== undefined) headers["Idempotency-Key"] = idempotencyKey;

    let payload: string | undefined;
    if (body !== undefined) {
      payload = JSON.stringify(body);
      headers["Content-Type"] = "application/json";
    }

    for (let attempt = 1; ; attempt++) {
      const canRetry = retryable && attempt <= this.maxRetries;

      let response: Response;
      try {
        response = await this.fetchFn(url, {
          method,
          headers,
          body: payload,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        if (canRetry) {
          await this.wait(attempt, null);
          continue;
        }
        const reason = error instanceof Error ? error.message : String(error);
        throw new TassiNetworkError(`Impossible de joindre l'API Tassi : ${reason}`, { cause: error });
      }

      const text = await response.text();

      if (response.ok) {
        if (text.trim() === "") return {} as T;
        try {
          return JSON.parse(text) as T;
        } catch (error) {
          throw new TassiError("Réponse de l'API illisible (JSON invalide).", { cause: error });
        }
      }

      if (canRetry && RETRYABLE_STATUSES.has(response.status)) {
        await this.wait(attempt, response);
        continue;
      }

      throw TassiApiError.fromResponse(response.status, text);
    }
  }

  /** 0,5 s, 1 s, 2 s… plafonné à 8 s, ±20 % d'aléa ; ou le délai Retry-After. */
  private async wait(attempt: number, response: Response | null): Promise<void> {
    const retryAfter = response?.headers.get("Retry-After");
    const delay =
      retryAfter && /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1000
        : Math.min(8000, 500 * 2 ** (attempt - 1)) * (0.8 + Math.random() * 0.4);

    await this.sleep(Math.min(delay, 30_000));
  }
}

// ─── Aides ───────────────────────────────────────────────────────────────────

export function findRate(response: RatesResponse, optionType: OptionType): Rate | undefined {
  return response.rates?.find((r) => r.option_type === optionType);
}

export function findOption(response: CreateShipmentResponse, optionType: OptionType): DeliveryOption | undefined {
  return response.delivery_options?.find((o) => o.option_type === optionType);
}

function positiveId(id: number): number {
  if (!Number.isInteger(id) || id <= 0) throw new TassiError("Un identifiant doit être un entier positif.");

  return id;
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || String(value).trim() === "";
}

function validateShipment(params: CreateShipmentParams, international: boolean): void {
  const problems: string[] = [];

  if (params.pickup_point_id === undefined && params.pickup_point === undefined) {
    problems.push("Le point de collecte est obligatoire.");
  }

  if (params.customer_id === undefined) {
    const c = params.customer;
    if (!c) {
      problems.push("Le destinataire est obligatoire.");
    } else {
      const required: Array<[keyof typeof c, string]> = [
        ["firstname", "le prénom"],
        ["lastname", "le nom"],
        ["email", "l'e-mail"],
        ["phone_number", "le téléphone"],
        ["address", "l'adresse"],
      ];
      for (const [field, label] of required) {
        if (isBlank(c[field])) {
          const suffix = field === "address" ? ", même avec des coordonnées GPS" : "";
          problems.push(`Destinataire : ${label} est obligatoire${suffix}.`);
        }
      }
    }
  }

  const p = params.package;
  if (!p) {
    problems.push("Le colis est obligatoire.");
  } else {
    if (!(p.weight > 0)) problems.push("Le poids du colis doit être supérieur à 0 kg.");
    if (p.currency !== undefined && p.currency.toUpperCase() !== "EUR") {
      problems.push("Seul l'euro (EUR) est accepté.");
    }
    if (!Array.isArray(p.items) || p.items.length === 0) {
      problems.push("Le colis doit contenir au moins un article.");
    } else {
      p.items.forEach((item, i) => {
        const n = i + 1;
        if (isBlank(item.description)) problems.push(`Article ${n} : la description est obligatoire.`);
        if (!Number.isInteger(item.quantity) || item.quantity < 1) {
          problems.push(`Article ${n} : la quantité doit être un entier d'au moins 1.`);
        }
        if (typeof item.unit_value !== "number" || item.unit_value < 0) {
          problems.push(`Article ${n} : la valeur unitaire est obligatoire.`);
        }
        if (international && isBlank(item.hs_code)) {
          problems.push(`Article ${n} : le code SH est obligatoire pour un envoi international.`);
        }
      });
    }
  }

  if (problems.length > 0) throw new TassiValidationError(problems);
}

export interface WebhookEndpointInput {
  url: string;
  description?: string;
  /** Types d'événements, ou ["*"] pour tous. */
  enabled_events: string[];
}

export interface WebhookEndpoint {
  id: number;
  url: string;
  description: string | null;
  enabled_events: string[];
  status: "enabled" | "disabled";
  disabled_reason: string | null;
  secret_hint: string;
}
