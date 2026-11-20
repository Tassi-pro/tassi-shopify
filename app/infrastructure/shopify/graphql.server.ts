/**
 * Shopify Admin GraphQL calls with readable errors.
 *
 * The Shopify library throws a Response (not an Error) when the HTTP call fails, and
 * GraphQL errors (unknown field, access denied…) carry their detail in error.body.
 * Both are turned into an Error whose message names the operation.
 */
import type { ShopifyAdmin } from "./types";

export interface UserError {
  field?: string[] | null;
  message: string;
}

/** Shopify answered, but refused the mutation (userErrors). */
export class ShopifyUserError extends Error {
  constructor(
    operation: string,
    readonly userErrors: UserError[],
  ) {
    super(`${operation} refusé par Shopify : ${joinMessages(userErrors)}`);
    this.name = "ShopifyUserError";
  }
}

const OPERATION_NAME_PATTERN = /(?:query|mutation)\s+(\w+)/;

export async function shopifyGraphql<T>(
  admin: ShopifyAdmin,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const operation = OPERATION_NAME_PATTERN.exec(query)?.[1] ?? "requête";

  let response: Response;
  try {
    response = await admin.graphql(query, { variables });
  } catch (error) {
    throw await describeFailure(operation, error);
  }

  const json = (await response.json()) as { data?: T; errors?: unknown };
  if (json.errors || !json.data) throw new Error(`${operation} : erreur GraphQL ${JSON.stringify(json.errors)}`);

  return json.data;
}

/** Throws a ShopifyUserError when the mutation returned userErrors. */
export function assertNoUserErrors(operation: string, userErrors: UserError[] | undefined): void {
  if (userErrors && userErrors.length > 0) throw new ShopifyUserError(operation, userErrors);
}

export function joinMessages(errors: Array<{ message: string }>): string {
  return errors.map((error) => error.message).join(" ; ");
}

async function describeFailure(operation: string, error: unknown): Promise<Error> {
  if (error instanceof Response) {
    const body = await error.text().catch(() => "");
    return new Error(`${operation} : Shopify a répondu ${error.status} ${body}`);
  }

  const detail = (error as { body?: unknown } | null)?.body;
  const message = error instanceof Error ? error.message : String(error);

  return new Error(`${operation} : ${message}${detail ? ` ${JSON.stringify(detail)}` : ""}`, { cause: error });
}
