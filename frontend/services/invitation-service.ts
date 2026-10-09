import { api, v1 } from "@/services/api-client";
import type { ApiSuccess } from "@/types/api";
import type { Invitation, InvitationPreview, Role, SessionData } from "@/types/auth";

const noRefresh = { skipAuthRefresh: true } as const;

/** Owner side: invitations to the current business. */
export const invitationService = {
  list: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Invitation[]>>(v1("/organizations/current/invitations"), { signal }))
      .data,

  create: (email: string, role: Role) =>
    api.post<ApiSuccess<Invitation>>(v1("/organizations/current/invitations"), { email, role }),

  resend: (id: string) =>
    api.post<ApiSuccess<Invitation>>(v1(`/organizations/current/invitations/${id}/resend`)),

  revoke: async (id: string) =>
    (await api.delete<ApiSuccess<null>>(v1(`/organizations/current/invitations/${id}`))).message ??
    "Invitation cancelled.",

  /** Invitee side (public; the token comes from the emailed link). */
  preview: async (token: string) =>
    (
      await api.post<ApiSuccess<InvitationPreview>>(
        v1("/invitations/preview"),
        { token },
        noRefresh,
      )
    ).data,

  accept: (token: string, account?: { full_name: string; password: string }) =>
    api.post<ApiSuccess<SessionData>>(
      v1("/invitations/accept"),
      { token, ...account },
      // Creating an account hashes the password (slow on purpose): don't give up early.
      { ...noRefresh, timeoutMs: 45_000 },
    ),
};
