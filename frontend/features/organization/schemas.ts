import { z } from "zod";

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PHONE = /^\+?[0-9][0-9 -]{6,18}[0-9]$/;

/** Empty inputs are sent as "" and stored as null by the API. */
const optionalText = (max: number) => z.string().trim().max(max);

export const businessSchema = z.object({
  name: z.string().trim().min(2, "Please enter your business name").max(120),
  business_type: optionalText(60),
  phone: optionalText(20).refine((v) => v === "" || PHONE.test(v), "Enter a valid phone number"),
  email: z.union([z.literal(""), z.email("Enter a valid email address")]),
  address: optionalText(500),
  city: optionalText(80),
  state: optionalText(80),
  gstin: optionalText(15)
    .transform((v) => v.toUpperCase())
    .refine((v) => v === "" || GSTIN.test(v), "Enter a valid 15-character GSTIN"),
});

export type BusinessValues = z.input<typeof businessSchema>;
export type BusinessOutput = z.output<typeof businessSchema>;

export const emptyBusiness: BusinessValues = {
  name: "",
  business_type: "",
  phone: "",
  email: "",
  address: "",
  city: "",
  state: "",
  gstin: "",
};

export const inviteMemberSchema = z.object({
  email: z.email("Enter a valid email address").trim(),
  role: z.enum(["OWNER", "STAFF"]),
});

export type InviteMemberValues = z.infer<typeof inviteMemberSchema>;
