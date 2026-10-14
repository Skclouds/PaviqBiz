/** Mirrors backend/app/schemas/auth.py and organization.py. */
import type { PlatformPermission, PlatformRole } from "@/types/admin";
import type { SessionSubscription } from "@/types/billing";

export type Role = "OWNER" | "STAFF";

export type Permission =
  | "organization:view"
  | "organization:update"
  | "members:view"
  | "members:manage"
  | "activity:view"
  | "customers:view"
  | "customers:create"
  | "customers:update"
  | "customers:delete"
  | "products:view"
  | "products:manage"
  | "sales:view"
  | "sales:create"
  | "sales:update"
  | "sales:cancel"
  | "payments:view"
  | "payments:create"
  | "payments:void"
  | "expenses:create"
  | "expenses:view_all"
  | "expenses:manage"
  | "tasks:use"
  | "tasks:manage"
  | "inventory:view"
  | "inventory:receive"
  | "inventory:adjust"
  | "reports:view"
  | "suppliers:view"
  | "suppliers:manage"
  | "purchases:view"
  | "purchases:manage"
  | "collections:view"
  | "collections:manage"
  | "messaging:manage"
  | "messages:view"
  | "messages:send"
  | "billing:manage"
  | "assistant:use";

export interface User {
  id: string;
  email: string;
  full_name: string;
  /** Confirmed by clicking an emailed link (Phase 13). */
  email_verified: boolean;
  /** App language (Phase 18). */
  locale: "en" | "hi" | "mr";
  created_at: string;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  status: "PENDING" | "EXPIRED";
  invited_by_name: string | null;
  created_at: string;
  expires_at: string;
  last_sent_at: string | null;
  /** How the latest email went: SENT (accepted by the email provider) or FAILED. */
  email_status: "SENT" | "FAILED" | null;
}

export interface InvitationPreview {
  organization_name: string;
  invited_by_name: string | null;
  email: string;
  role: Role;
  account_exists: boolean;
  expires_at: string;
}

export interface Membership {
  organization_id: string;
  organization_name: string;
  role: Role;
}

export interface ActiveOrganization {
  id: string;
  name: string;
  role: Role;
  permissions: Permission[];
  /** PaviqBiz plan (Phase 19). The API enforces limits; this is for prompts and banners. */
  subscription: SessionSubscription | null;
  /** Suspended by PaviqBiz: nothing else works until it's lifted. */
  suspended: boolean;
  suspension_reason: string | null;
}

export interface SessionData {
  user: User;
  organization: ActiveOrganization | null;
  memberships: Membership[];
  /** PaviqLabs staff only (Phase 19); unrelated to the role in a business. */
  platform_role: PlatformRole | null;
  platform_permissions: PlatformPermission[];
}

export interface Organization {
  id: string;
  name: string;
  business_type: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  gstin: string | null;
  /** Invoice settings (Phase 12). */
  invoice_prefix: string;
  bank_details: string | null;
  invoice_terms: string | null;
  created_at: string;
}

export type OrganizationInput = Partial<Omit<Organization, "id" | "created_at">> & {
  name: string;
};

export interface Member {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  joined_at: string;
}

export interface ActivityEntry {
  id: string;
  action: string;
  user_id: string | null;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  actor_name: string | null;
  created_at: string;
}
