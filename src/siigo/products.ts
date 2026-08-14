import { siigoGet, siigoPost } from "./client";
import type { SiigoPaginatedResponse } from "../utils/pagination";
import type { SiigoProduct, SiigoProductAdditionalFields, SiigoPrice, SiigoUnit } from "./types";

export interface ListProductsParams {
  page?: number;
  page_size?: number;
  code?: string;
  account_group?: number;
  type?: string;
  stock_control?: boolean;
  active?: boolean;
  /** Up to 20 product GUIDs. */
  ids?: string[];
  created_start?: string;
  created_end?: string;
  updated_start?: string;
  updated_end?: string;
  date_start?: string;
  date_end?: string;
}

export function listProducts(
  env: Env,
  params: ListProductsParams = {},
): Promise<SiigoPaginatedResponse<SiigoProduct>> {
  const { ids, ...rest } = params;

  return siigoGet<SiigoPaginatedResponse<SiigoProduct>>(env, "/v1/products", {
    ...rest,
    ids: ids && ids.length > 0 ? ids.join(",") : undefined,
  });
}

export function getProduct(env: Env, id: string): Promise<SiigoProduct> {
  return siigoGet<SiigoProduct>(env, `/v1/products/${encodeURIComponent(id)}`);
}

/** Confirmed at https://developers.siigo.com/docs/siigoapi/productos/crear-producto */
export interface CreateProductPayload {
  code: string;
  name: string;
  account_group: number;
  type?: "Product" | "Service" | "Combo";
  stock_control?: boolean;
  active?: boolean;
  tax_classification?: "Taxed" | "Exempt" | "Excluded";
  tax_included?: boolean;
  tax_consumption_value?: number;
  taxes?: { id: number }[];
  prices?: SiigoPrice[];
  unit?: SiigoUnit;
  reference?: string;
  description?: string;
  additional_fields?: SiigoProductAdditionalFields;
}

export function createProduct(env: Env, payload: CreateProductPayload): Promise<SiigoProduct> {
  return siigoPost<SiigoProduct>(env, "/v1/products", payload);
}
