import { siigoGet, siigoPost } from "./client";
import type { SiigoPaginatedResponse } from "../utils/pagination";
import type { SiigoAddress, SiigoContact, SiigoCustomer, SiigoFiscalResponsibility, SiigoPhone, SiigoRelatedUsers } from "./types";

export interface ListCustomersParams {
  page?: number;
  page_size?: number;
  identification?: string;
  branch_office?: number;
  active?: boolean;
  type?: "Customer" | "Supplier" | "Other";
  person_type?: "Person" | "Company";
  created_start?: string;
  created_end?: string;
  updated_start?: string;
  updated_end?: string;
}

export function listCustomers(
  env: Env,
  params: ListCustomersParams = {},
): Promise<SiigoPaginatedResponse<SiigoCustomer>> {
  return siigoGet<SiigoPaginatedResponse<SiigoCustomer>>(env, "/v1/customers", { ...params });
}

export function getCustomer(env: Env, id: string): Promise<SiigoCustomer> {
  return siigoGet<SiigoCustomer>(env, `/v1/customers/${encodeURIComponent(id)}`);
}

/** Confirmed at https://developers.siigo.com/docs/siigoapi/customer/1-create-customer/ */
export interface CreateCustomerPayload {
  person_type: "Person" | "Company";
  id_type: string;
  identification: string;
  name: string[];
  fiscal_responsibilities: SiigoFiscalResponsibility[];
  address: SiigoAddress & { address: string; city: NonNullable<SiigoAddress["city"]> };
  contacts: (SiigoContact & { first_name: string })[];
  type?: "Customer" | "Supplier" | "Other";
  check_digit?: string;
  commercial_name?: string;
  branch_office?: number;
  active?: boolean;
  vat_responsible?: boolean;
  phones?: SiigoPhone[];
  comments?: string;
  related_users?: SiigoRelatedUsers;
}

export function createCustomer(env: Env, payload: CreateCustomerPayload): Promise<SiigoCustomer> {
  return siigoPost<SiigoCustomer>(env, "/v1/customers", payload);
}
