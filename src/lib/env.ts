import { z } from "zod";

const envSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_PORTAL_NAME: z
    .string()
    .default("NIRF Engineering Data Management Portal"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_BUCKET_TEMPLATES: z.string().default("original-templates"),
  SUPABASE_BUCKET_IMPORTS: z.string().default("department-imports"),
  SUPABASE_BUCKET_EVIDENCE: z.string().default("supporting-evidence"),
  SUPABASE_BUCKET_EXPORTS: z.string().default("generated-exports"),
});

export const env = envSchema.parse({
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_PORTAL_NAME: process.env.NEXT_PUBLIC_PORTAL_NAME,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_BUCKET_TEMPLATES: process.env.SUPABASE_BUCKET_TEMPLATES,
  SUPABASE_BUCKET_IMPORTS: process.env.SUPABASE_BUCKET_IMPORTS,
  SUPABASE_BUCKET_EVIDENCE: process.env.SUPABASE_BUCKET_EVIDENCE,
  SUPABASE_BUCKET_EXPORTS: process.env.SUPABASE_BUCKET_EXPORTS,
});
