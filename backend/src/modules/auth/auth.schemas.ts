import { z } from 'zod';

const email = z.string().trim().toLowerCase().pipe(z.email().max(190));
const storeSlug = z
  .string()
  .trim()
  .regex(/^[a-z0-9-]{1,120}$/, 'storeSlug: lower-case letters, digits and "-"');

export const LoginBody = z.object({
  storeSlug,
  email,
  password: z.string().min(1).max(200),
});

export const AdminLoginBody = z.object({
  email,
  password: z.string().min(1).max(200),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

export const RegisterBody = z.object({
  storeSlug,
  email,
  password: z
    .string()
    .min(10)
    .max(200)
    .regex(/[A-Za-z]/, 'password needs at least one letter')
    .regex(/\d/, 'password needs at least one digit'),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  phone: optionalText(30),
  city: optionalText(80),
});

export type LoginInput = z.infer<typeof LoginBody>;
export type AdminLoginInput = z.infer<typeof AdminLoginBody>;
export type RegisterInput = z.infer<typeof RegisterBody>;
