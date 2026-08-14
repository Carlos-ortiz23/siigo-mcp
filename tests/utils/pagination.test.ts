import { describe, expect, it } from "vitest";
import { collectAcrossPages, describePagination, type SiigoPaginatedResponse } from "../../src/utils/pagination";

describe("describePagination", () => {
  it("summarizes page, total pages and total results", () => {
    const text = describePagination({ page: 2, page_size: 10, total_results: 25 });
    expect(text).toBe("Página 2 de 3 (25 resultados en total, 10 por página).");
  });

  it("returns an empty string when there's no pagination info", () => {
    expect(describePagination(undefined)).toBe("");
  });
});

interface Item {
  id: number;
}

function pageOf(items: number[], page: number, pageSize: number, total: number): SiigoPaginatedResponse<Item> {
  return {
    pagination: { page, page_size: pageSize, total_results: total },
    results: items.map((id) => ({ id })),
  };
}

describe("collectAcrossPages", () => {
  it("walks every page until it runs out of results", async () => {
    const pages = [pageOf([1, 2], 1, 2, 5), pageOf([3, 4], 2, 2, 5), pageOf([5], 3, 2, 5)];
    const fetchPage = async (page: number) => pages[page - 1]!;

    const result = await collectAcrossPages(fetchPage, { maxPages: 10 });

    expect(result.items.map((item) => item.id)).toEqual([1, 2, 3, 4, 5]);
    expect(result.truncated).toBe(false);
    expect(result.pagesFetched).toBe(3);
  });

  it("stops early once shouldStop is satisfied", async () => {
    const pages = [pageOf([1, 2], 1, 2, 10), pageOf([3, 4], 2, 2, 10), pageOf([5, 6], 3, 2, 10)];
    const fetchPage = async (page: number) => pages[page - 1]!;

    const result = await collectAcrossPages(fetchPage, {
      shouldStop: (collected) => collected.length >= 3,
    });

    // shouldStop is only checked after a full page is collected, so it can
    // overshoot the threshold slightly rather than stop mid-page.
    expect(result.items.map((item) => item.id)).toEqual([1, 2, 3, 4]);
    expect(result.pagesFetched).toBe(2);
    expect(result.truncated).toBe(false);
  });

  it("marks the result as truncated when maxPages is reached before the last page", async () => {
    const fetchPage = async (page: number) => pageOf([page], page, 1, 100);

    const result = await collectAcrossPages(fetchPage, { maxPages: 3 });

    expect(result.pagesFetched).toBe(3);
    expect(result.truncated).toBe(true);
  });

  it("stops as soon as a page comes back empty, even if total_results suggested more", async () => {
    const fetchPage = async (page: number): Promise<SiigoPaginatedResponse<Item>> =>
      page === 1
        ? { pagination: { page: 1, page_size: 2, total_results: 99 }, results: [{ id: 1 }] }
        : { pagination: { page, page_size: 2, total_results: 99 }, results: [] };

    const result = await collectAcrossPages(fetchPage, { maxPages: 5 });

    expect(result.items).toEqual([{ id: 1 }]);
    expect(result.pagesFetched).toBe(2);
    expect(result.truncated).toBe(false);
  });

  it("stops after the first page when pagination metadata is entirely missing", async () => {
    const fetchPage = async (): Promise<SiigoPaginatedResponse<Item>> => ({ results: [{ id: 1 }] });

    const result = await collectAcrossPages(fetchPage, { maxPages: 5 });

    expect(result.items).toEqual([{ id: 1 }]);
    expect(result.pagesFetched).toBe(1);
    expect(result.truncated).toBe(false);
  });
});
