import { z } from "zod";

/** Hard ceiling Siigo enforces isn't publicly documented; this is our own sane cap. */
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;

/** Safety cap on how many pages a "search"/"summary" tool will walk client-side. */
export const MAX_SEARCH_PAGES = 10;

/** Higher cap for analytics tools that intentionally aggregate across a whole date range. */
export const MAX_ANALYTICS_PAGES = 50;

export const paginationSchema = {
  page: z.number().int().min(1).optional().describe("Número de página (1-indexado). Por defecto 1."),
  page_size: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .optional()
    .describe(`Resultados por página (máximo ${MAX_PAGE_SIZE}). Por defecto ${DEFAULT_PAGE_SIZE}.`),
};

export interface SiigoPagination {
  page: number;
  page_size: number;
  total_results: number;
}

export interface SiigoPaginatedResponse<T> {
  pagination?: SiigoPagination;
  results: T[];
}

export function describePagination(pagination?: SiigoPagination): string {
  if (!pagination) return "";

  const totalPages =
    pagination.page_size > 0 ? Math.ceil(pagination.total_results / pagination.page_size) : 1;

  return `Página ${pagination.page} de ${totalPages} (${pagination.total_results} resultados en total, ${pagination.page_size} por página).`;
}

export interface CollectAcrossPagesResult<T> {
  items: T[];
  truncated: boolean;
  pagesFetched: number;
}

/**
 * Walks a paginated Siigo listing client-side, up to `maxPages`, for tools
 * that need to search/aggregate across pages (Siigo doesn't expose every
 * filter we'd want, e.g. searching customers/products by name).
 */
export async function collectAcrossPages<T>(
  fetchPage: (page: number) => Promise<SiigoPaginatedResponse<T>>,
  options: { maxPages?: number; shouldStop?: (collected: T[]) => boolean } = {},
): Promise<CollectAcrossPagesResult<T>> {
  const maxPages = options.maxPages ?? MAX_SEARCH_PAGES;
  const items: T[] = [];
  let pagesFetched = 0;
  let truncated = false;

  for (let page = 1; page <= maxPages; page += 1) {
    const response = await fetchPage(page);
    pagesFetched = page;
    items.push(...response.results);

    if (options.shouldStop?.(items)) {
      return { items, truncated: false, pagesFetched };
    }

    const pagination = response.pagination;
    if (!pagination || pagination.page_size <= 0 || response.results.length === 0) break;

    const totalPages = Math.ceil(pagination.total_results / pagination.page_size);
    if (page >= totalPages) break;
    if (page === maxPages) truncated = true;
  }

  return { items, truncated, pagesFetched };
}
