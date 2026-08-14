import { siigoGet } from "./client";
import type { SiigoPaginatedResponse } from "../utils/pagination";
import type { SiigoPurchase } from "./types";

/**
 * GET /v1/purchases/{id} is confirmed at
 * https://developers.siigo.com/docs/siigoapi/purchase/4-get-purchase — the
 * listing endpoint below (GET /v1/purchases) could not be fetched directly
 * from the docs portal (its page returned 404 on every slug tried), so its
 * filters are inferred by analogy with the confirmed invoices/quotations
 * listing pattern rather than confirmed byte-for-byte. Siigo tends to ignore
 * unrecognized query params rather than reject the request, so this is a
 * reasonably safe best-effort rather than a hard guess about a payload shape.
 */
export interface ListPurchasesParams {
  page?: number;
  page_size?: number;
  document_id?: number;
  supplier_identification?: string;
  created_start?: string;
  created_end?: string;
  date_start?: string;
  date_end?: string;
  updated_start?: string;
  updated_end?: string;
}

export function listPurchases(
  env: Env,
  params: ListPurchasesParams = {},
): Promise<SiigoPaginatedResponse<SiigoPurchase>> {
  return siigoGet<SiigoPaginatedResponse<SiigoPurchase>>(env, "/v1/purchases", { ...params });
}

export function getPurchase(env: Env, id: string): Promise<SiigoPurchase> {
  return siigoGet<SiigoPurchase>(env, `/v1/purchases/${encodeURIComponent(id)}`);
}
