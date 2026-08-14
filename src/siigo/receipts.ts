import { siigoGet, siigoPost } from "./client";
import type { SiigoPaginatedResponse } from "../utils/pagination";
import type { SiigoVoucher, SiigoVoucherDue } from "./types";

/**
 * Recibos de caja: POST /v1/vouchers (creación) está confirmado en
 * https://developers.siigo.com/docs/siigoapi/voucher/1-create-voucher, pero
 * ni el listado ni la consulta por ID de este recurso aparecen confirmados
 * en la documentación pública. Se implementan siguiendo el mismo patrón REST
 * del resto de recursos (que sí está confirmado de forma consistente); si
 * Siigo responde con error para estas rutas en una cuenta dada, la tool lo
 * reporta tal cual en vez de simular datos.
 */
export interface ListReceiptsParams {
  page?: number;
  page_size?: number;
  customer_identification?: string;
  created_start?: string;
  created_end?: string;
  date_start?: string;
  date_end?: string;
}

export function listReceipts(
  env: Env,
  params: ListReceiptsParams = {},
): Promise<SiigoPaginatedResponse<SiigoVoucher>> {
  return siigoGet<SiigoPaginatedResponse<SiigoVoucher>>(env, "/v1/vouchers", { ...params });
}

export function getReceipt(env: Env, id: string): Promise<SiigoVoucher> {
  return siigoGet<SiigoVoucher>(env, `/v1/vouchers/${encodeURIComponent(id)}`);
}

/** Confirmed at https://developers.siigo.com/docs/siigoapi/voucher/1-create-voucher */
export interface CreateReceiptItemPayload {
  due: SiigoVoucherDue;
  value: number;
}

export interface CreateReceiptPayload {
  document: { id: number };
  date: string;
  /** "DebtPayment" = abono a una deuda existente; "AdvancePayment" = anticipo del cliente. */
  type: "DebtPayment" | "AdvancePayment";
  customer: { identification: string; branch_office?: number };
  payment: { id: number; value: number };
  /** Requerido cuando type = "DebtPayment" (identifica la(s) factura(s) que se están abonando). */
  items?: CreateReceiptItemPayload[];
}

export function createReceipt(env: Env, payload: CreateReceiptPayload): Promise<SiigoVoucher> {
  return siigoPost<SiigoVoucher>(env, "/v1/vouchers", payload);
}
