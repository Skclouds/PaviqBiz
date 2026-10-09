/** Mirrors backend/app/schemas/customer.py. */

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  notes: string | null;
  archived_at: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export type CustomerInput = {
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  city?: string;
  state?: string;
  notes?: string;
};

export type CustomerStatus = "active" | "archived" | "all";
export type CustomerSort = "-created_at" | "created_at" | "name" | "-name";

export interface CustomerListParams {
  q?: string;
  city?: string;
  status?: CustomerStatus;
  sort?: CustomerSort;
  page?: number;
  page_size?: number;
}

export interface CustomerFacets {
  cities: string[];
  total_active: number;
  total_archived: number;
}
