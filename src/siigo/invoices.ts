import { siigoGet, siigoPost } from "./client";
import type { SiigoPaginatedResponse } from "../utils/pagination";
import type { SiigoInvoice } from "./types";

/** Query params confirmed at https://developers.siigo.com/docs/siigoapi/invoice/3-get-invoices */
export interface ListInvoicesParams {
  page?: number;
  page_size?: number;
  document_id?: number;
  customer_identification?: string;
  customer_branch_office?: number;
  /** Full document name/consecutive, e.g. "FV-003-457". */
  name?: string;
  created_start?: string;
  created_end?: string;
  date_start?: string;
  date_end?: string;
  updated_start?: string;
  updated_end?: string;
}

export function listInvoices(
  env: Env,
  params: ListInvoicesParams = {},
): Promise<SiigoPaginatedResponse<SiigoInvoice>> {
  return siigoGet<SiigoPaginatedResponse<SiigoInvoice>>(env, "/v1/invoices", { ...params });
}

export function getInvoice(env: Env, id: string): Promise<SiigoInvoice> {
  return siigoGet<SiigoInvoice>(env, `/v1/invoices/${encodeURIComponent(id)}`);
}

/** Confirmed at https://developers.siigo.com/docs/siigoapi/invoice/1-create-invoice/ */
export interface CreateInvoiceItemPayload {
  code: string;
  description?: string;
  quantity: number;
  price: number;
  discount?: number;
  taxes?: { id: number }[];
  seller?: number;
  warehouse?: number;
}

export interface CreateInvoicePaymentPayload {
  id: number;
  value: number;
  due_date?: string;
}

export interface CreateInvoicePayload {
  document: { id: number };
  date: string;
  customer: { identification: string; branch_office?: number };
  seller: number;
  items: CreateInvoiceItemPayload[];
  payments: CreateInvoicePaymentPayload[];
  number?: number;
  cost_center?: number;
  currency?: { code: string; exchange_rate?: number };
  observations?: string;
  advance_payment?: number;
  retentions?: { id: number }[];
  global_discounts?: unknown[];
  global_charges?: unknown[];
  stamp?: { send: boolean };
  mail?: { send: boolean };
}

export function createInvoice(env: Env, payload: CreateInvoicePayload): Promise<SiigoInvoice> {
  return siigoPost<SiigoInvoice>(env, "/v1/invoices", payload);
}
