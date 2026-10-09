import { api, v1 } from "@/services/api-client";
import type { ApiSuccess } from "@/types/api";
import type { ActivityEntry, Member, Organization, OrganizationInput, Role } from "@/types/auth";

/** All "current" endpoints act on the business in the user's server-side session. */
export const organizationService = {
  create: async (input: OrganizationInput) =>
    (await api.post<ApiSuccess<Organization>>(v1("/organizations"), input)).data,

  getCurrent: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Organization>>(v1("/organizations/current"), { signal })).data,

  updateCurrent: async (input: Partial<OrganizationInput>) =>
    (await api.patch<ApiSuccess<Organization>>(v1("/organizations/current"), input)).data,

  listMembers: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Member[]>>(v1("/organizations/current/members"), { signal })).data,

  changeRole: async (memberId: string, role: Role) =>
    (
      await api.patch<ApiSuccess<Member>>(v1(`/organizations/current/members/${memberId}`), {
        role,
      })
    ).data,

  removeMember: async (memberId: string) => {
    await api.delete<ApiSuccess<null>>(v1(`/organizations/current/members/${memberId}`));
  },

  activity: async (signal?: AbortSignal) =>
    (
      await api.get<ApiSuccess<ActivityEntry[]>>(v1("/organizations/current/activity"), {
        signal,
      })
    ).data,
};
