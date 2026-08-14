import { siigoGet, siigoPost } from "./client";
import type { SiigoPaginatedResponse } from "../utils/pagination";
import type { SiigoJournal, SiigoJournalDue } from "./types";

/** Confirmed at https://developers.siigo.com/docs/siigoapi/journal-entry/3-get-journals */
export interface ListJournalsParams {
  page?: number;
  page_size?: number;
  name?: string;
  created_start?: string;
  created_end?: string;
  date_start?: string;
  date_end?: string;
  updated_start?: string;
  updated_end?: string;
}

export function listJournals(
  env: Env,
  params: ListJournalsParams = {},
): Promise<SiigoPaginatedResponse<SiigoJournal>> {
  return siigoGet<SiigoPaginatedResponse<SiigoJournal>>(env, "/v1/journals", { ...params });
}

export function getJournal(env: Env, id: string): Promise<SiigoJournal> {
  return siigoGet<SiigoJournal>(env, `/v1/journals/${encodeURIComponent(id)}`);
}

/** Confirmed at https://developers.siigo.com/docs/siigoapi/journal-entry/1-create-journal */
export interface CreateJournalItemPayload {
  account: { code: string; movement: "Debit" | "Credit" };
  customer: { identification: string; branch_office?: number };
  value: number;
  description?: string;
  cost_center?: number;
  due?: SiigoJournalDue;
  tax?: { id: number };
  fixed_asset?: { id: number };
  product?: { code?: string; warehouse?: number; quantity?: number };
}

export interface CreateJournalPayload {
  document: { id: number };
  date: string;
  items: CreateJournalItemPayload[];
  number?: number;
  currency?: { code: string; exchange_rate?: number };
  observations?: string;
}

export function createJournal(env: Env, payload: CreateJournalPayload): Promise<SiigoJournal> {
  return siigoPost<SiigoJournal>(env, "/v1/journals", payload);
}
