/** Client-side validation. The backend validates again; these just give instant feedback. */
import { z } from "zod";

import { msg } from "@/lib/i18n/messages-in-schemas";

export const PASSWORD_MIN = 8;

export const loginSchema = z.object({
  email: z.email(msg("errors.emailInvalid")).trim(),
  password: z.string().min(1, msg("errors.passwordRequired")),
});

/** The same rules as the API, for signup, password reset and password change. */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN, msg("errors.passwordShort", { min: PASSWORD_MIN }))
  .max(128)
  .refine((v) => v.trim() === v, "Password must not start or end with spaces")
  .refine((v) => !/^\d+$/.test(v) && !/^[a-zA-Z]+$/.test(v), {
    message: msg("errors.passwordMix"),
  });

const fullNameSchema = z.string().trim().min(2, msg("errors.fullNameRequired")).max(120);

export const signupSchema = z.object({
  full_name: fullNameSchema,
  email: z.email(msg("errors.emailInvalid")).trim(),
  password: newPasswordSchema,
});

export const forgotPasswordSchema = z.object({
  email: z.email("Enter a valid email address").trim(),
});

export const resetPasswordSchema = z
  .object({ password: newPasswordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "The passwords don't match",
  });

export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password"),
    new_password: newPasswordSchema,
    confirm: z.string(),
  })
  .refine((v) => v.new_password === v.confirm, {
    path: ["confirm"],
    message: "The passwords don't match",
  })
  .refine((v) => v.new_password !== v.current_password, {
    path: ["new_password"],
    message: "Choose a password different from your current one",
  });

export const joinSchema = z.object({ full_name: fullNameSchema, password: newPasswordSchema });

export type LoginValues = z.infer<typeof loginSchema>;
export type SignupValues = z.infer<typeof signupSchema>;
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
export type JoinValues = z.infer<typeof joinSchema>;
