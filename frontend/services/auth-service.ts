import { api, v1 } from "@/services/api-client";
import type { ApiSuccess } from "@/types/api";
import type { SessionData } from "@/types/auth";

export interface SignupInput {
  full_name: string;
  email: string;
  password: string;
  /** The language chosen on the signup page. */
  locale?: "en" | "hi" | "mr";
}

export interface LoginInput {
  email: string;
  password: string;
}

// Login/signup failures are real answers, not expired sessions: never try to refresh on them.
const noRefresh = { skipAuthRefresh: true } as const;
// These hash a password on purpose (Argon2, deliberately slow). Give them time: giving up early
// would report a failure for a request that actually succeeds (e.g. an account that was created).
const slowAuth = { ...noRefresh, timeoutMs: 45_000 } as const;

export const authService = {
  signup: async (input: SignupInput) =>
    (await api.post<ApiSuccess<SessionData>>(v1("/auth/signup"), input, slowAuth)).data,

  login: async (input: LoginInput) =>
    (await api.post<ApiSuccess<SessionData>>(v1("/auth/login"), input, slowAuth)).data,

  logout: async () => {
    await api.post<ApiSuccess<null>>(v1("/auth/logout"), undefined, noRefresh);
  },

  me: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<SessionData>>(v1("/auth/me"), { signal })).data,

  /** Public: confirm the email from the emailed link (works signed out, on any device). */
  verifyEmail: async (token: string) =>
    (await api.post<ApiSuccess<null>>(v1("/auth/verify-email"), { token }, noRefresh)).message ??
    "Your email is confirmed.",

  resendVerification: async () =>
    (await api.post<ApiSuccess<null>>(v1("/auth/verify-email/resend"))).message ??
    "We've sent a new confirmation link.",

  /** Always answers the same, whether or not the email has an account. */
  forgotPassword: async (email: string) =>
    (await api.post<ApiSuccess<null>>(v1("/auth/password/forgot"), { email }, noRefresh)).message ??
    "If there's an account for that email, we've sent a link to reset the password.",

  resetPassword: async (token: string, password: string) =>
    (await api.post<ApiSuccess<null>>(v1("/auth/password/reset"), { token, password }, slowAuth))
      .message ?? "Your password has been changed. Log in with your new password.",

  changePassword: async (current_password: string, new_password: string) =>
    (
      await api.post<ApiSuccess<null>>(
        v1("/auth/password/change"),
        { current_password, new_password },
        { timeoutMs: 45_000 },
      )
    ).message ?? "Password changed.",

  /** Saves the signed-in person's app language. */
  updatePreferences: async (input: { locale: "en" | "hi" | "mr" }) =>
    (await api.patch<ApiSuccess<SessionData>>(v1("/auth/me/preferences"), input)).data,

  switchOrganization: async (organizationId: string) =>
    (
      await api.post<ApiSuccess<SessionData>>(v1("/auth/switch-organization"), {
        organization_id: organizationId,
      })
    ).data,
};
