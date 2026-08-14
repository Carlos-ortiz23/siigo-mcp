import { siigoGet, siigoPost } from "./client";
import type { SiigoPaginatedResponse } from "../utils/pagination";
import type { SiigoQuotation } from "./types";

/** Confirmed at https://developers.siigo.com/docs/siigoapi/cotizaciones/5-get-quotations */
export interface ListQuotationsParams {
  page?: number;
  page_size?: number;
  name?: string;
  customer_identification?: string;
  customer_branch_office?: number;
  created_start?: string;
  created_end?: string;
}

export function listQuotations(
  env: Env,
  params: ListQuotationsParams = {},
): Promise<SiigoPaginatedResponse<SiigoQuotation>> {
  return siigoGet<SiigoPaginatedResponse<SiigoQuotation>>(env, "/v1/quotations", { ...params });
}

export function getQuotation(env: Env, id: string): Promise<SiigoQuotation> {
  return siigoGet<SiigoQuotation>(env, `/v1/quotations/${encodeURIComponent(id)}`);
}

/** Confirmed at https://developers.siigo.com/docs/siigoapi/cotizaciones/1-create-quotation */
export interface CreateQuotationItemPayload {
  code: string;
  description?: string;
  quantity: number;
  price: number;
  discount?: number;
  taxes?: { id: number }[];
}

export interface CreateQuotationPayload {
  document: { id: number };
  date: string;
  customer: { identification: string; branch_office?: number };
  items: CreateQuotationItemPayload[];
  cost_center?: number;
  currency?: { code: string; exchange_rate?: number };
  seller?: number;
}

export function createQuotation(env: Env, payload: CreateQuotationPayload): Promise<SiigoQuotation> {
  return siigoPost<SiigoQuotation>(env, "/v1/quotations", payload);
}
