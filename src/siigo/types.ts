// Domain types mirroring Siigo Colombia API responses, confirmed against
// https://developers.siigo.com/docs/siigoapi/ . Fields not documented there
// are intentionally left out rather than guessed.

export interface SiigoFiscalResponsibility {
  code: string;
}

export interface SiigoCityInfo {
  country_code?: string;
  state_code?: string;
  city_code?: string;
}

export interface SiigoAddress {
  address?: string;
  city?: SiigoCityInfo;
  postal_code?: string;
}

export interface SiigoPhone {
  indicative?: string;
  number?: string;
  extension?: string;
}

export interface SiigoContact {
  first_name?: string;
  last_name?: string;
  email?: string;
}

export interface SiigoRelatedUsers {
  seller_id?: number;
  collector_id?: number;
}

export interface SiigoCustomer {
  id: string;
  type?: "Customer" | "Supplier" | "Other";
  person_type?: "Person" | "Company";
  id_type?: string;
  identification: string;
  check_digit?: string;
  name: string[];
  commercial_name?: string;
  branch_office?: number;
  active?: boolean;
  vat_responsible?: boolean;
  fiscal_responsibilities?: SiigoFiscalResponsibility[];
  address?: SiigoAddress;
  phones?: SiigoPhone[];
  contacts?: SiigoContact[];
  comments?: string;
  related_users?: SiigoRelatedUsers;
  metadata?: { created?: string };
}

export interface SiigoAccountGroupRef {
  id: number;
  name?: string;
}

export interface SiigoTax {
  id: number;
  name?: string;
  type?: string;
  percentage?: number;
}

export interface SiigoPriceListEntry {
  position?: number;
  name?: string;
  value: number;
}

export interface SiigoPrice {
  currency_code?: string;
  price_list: SiigoPriceListEntry[];
}

export interface SiigoUnit {
  code?: string;
  name?: string;
}

export interface SiigoProductAdditionalFields {
  barcode?: string;
  brand?: string;
  tariff?: string;
  model?: string;
}

export interface SiigoWarehouseStock {
  id: number;
  name?: string;
  quantity: number;
}

export interface SiigoProductComponent {
  id: string;
  code?: string;
  name?: string;
}

export interface SiigoProduct {
  id: string;
  code: string;
  name: string;
  account_group?: SiigoAccountGroupRef;
  type?: "Product" | "Service" | "Combo" | string;
  stock_control?: boolean;
  active?: boolean;
  tax_classification?: "Taxed" | "Exempt" | "Excluded";
  tax_included?: boolean;
  tax_consumption_value?: number;
  taxes?: SiigoTax[];
  prices?: SiigoPrice[];
  unit?: SiigoUnit;
  unit_label?: string;
  reference?: string;
  description?: string;
  additional_fields?: SiigoProductAdditionalFields;
  available_quantity?: number;
  warehouses?: SiigoWarehouseStock[];
  components?: SiigoProductComponent[];
  metadata?: { created?: string; last_updated?: string; stock_updated?: string };
}

export interface SiigoDocumentRef {
  id: number;
}

export interface SiigoCurrency {
  code?: string;
  exchange_rate?: number;
}

export interface SiigoTaxRef {
  id: number;
  name?: string;
  percentage?: number;
}

export interface SiigoPayment {
  id: number;
  name?: string;
  value: number;
  due_date?: string;
}

export interface SiigoCustomerRef {
  id?: string;
  identification: string;
  branch_office?: number;
}

export interface SiigoInvoiceItem {
  code?: string;
  description?: string;
  quantity?: number;
  price?: number;
  discount?: number;
  taxes?: SiigoTaxRef[];
  seller?: number;
  warehouse?: number;
}

export interface SiigoInvoice {
  id: string;
  document: SiigoDocumentRef;
  prefix?: string;
  number: number;
  name: string;
  date: string;
  customer: SiigoCustomerRef;
  cost_center?: number;
  currency?: SiigoCurrency;
  seller?: number;
  retentions?: unknown[];
  advance_payment?: number;
  total: number;
  balance?: number;
  observations?: string;
  items?: SiigoInvoiceItem[];
  global_charges?: unknown[];
  global_discounts?: unknown[];
  payments?: SiigoPayment[];
  additional_fields?: Record<string, unknown>;
  stamp?: Record<string, unknown>;
  mail?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  annulled?: boolean;
}

export interface SiigoSupplierRef {
  id?: string;
  identification: string;
  branch_office?: number;
}

export interface SiigoProviderInvoiceRef {
  prefix?: string;
  number?: string;
}

export interface SiigoPurchaseItem {
  type?: string;
  code?: string;
  description?: string;
  quantity?: number;
  price?: number;
  warehouse?: number;
}

export interface SiigoPurchase {
  id: string;
  document: SiigoDocumentRef;
  number?: number;
  name?: string;
  date: string;
  supplier: SiigoSupplierRef;
  cost_center?: number;
  currency?: SiigoCurrency;
  total: number;
  balance?: number;
  provider_invoice?: SiigoProviderInvoiceRef;
  items?: SiigoPurchaseItem[];
  payments?: SiigoPayment[];
  observations?: string;
  metadata?: Record<string, unknown>;
}

export interface SiigoQuotationItem {
  code?: string;
  description?: string;
  quantity?: number;
  price?: number;
  discount?: number;
  taxes?: SiigoTaxRef[];
}

export interface SiigoQuotation {
  id: string;
  document: SiigoDocumentRef;
  number?: number;
  name: string;
  date: string;
  customer: SiigoCustomerRef;
  cost_center?: number;
  currency?: SiigoCurrency;
  seller?: number;
  total?: number;
  items?: SiigoQuotationItem[];
  public_url?: string;
  metadata?: Record<string, unknown>;
}

export interface SiigoVoucherDue {
  prefix?: string;
  consecutive?: number;
  quote?: number;
}

export interface SiigoVoucherItem {
  due?: SiigoVoucherDue;
  value: number;
}

export interface SiigoVoucherPayment {
  id: number;
  value: number;
}

export interface SiigoVoucher {
  id: string;
  document: SiigoDocumentRef;
  number?: number;
  name?: string;
  date: string;
  type?: "DebtPayment" | "AdvancePayment" | string;
  customer: SiigoCustomerRef;
  items?: SiigoVoucherItem[];
  payment?: SiigoVoucherPayment;
  total?: number;
  metadata?: Record<string, unknown>;
}

export interface SiigoJournalAccountRef {
  code: string;
  movement: "Debit" | "Credit";
}

export interface SiigoJournalDue {
  prefix?: string;
  consecutive?: number;
  quote?: number;
  date?: string;
}

export interface SiigoJournalItem {
  account: SiigoJournalAccountRef;
  customer?: SiigoCustomerRef;
  description?: string;
  cost_center?: number;
  due?: SiigoJournalDue;
  tax?: { id: number };
  fixed_asset?: { id: number };
  product?: { code?: string; warehouse?: number; quantity?: number };
  value: number;
}

export interface SiigoJournal {
  id: string;
  document: SiigoDocumentRef;
  number?: number;
  name: string;
  date: string;
  currency?: SiigoCurrency;
  items?: SiigoJournalItem[];
  observations?: string;
  metadata?: Record<string, unknown>;
}
