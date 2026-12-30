/**
 * Section-level SEO block of the Site/Portal Manifest. The `locales`, `og`, and
 * `jsonLd` members are additive and optional.
 */
import * as z from "zod";
import { SITE_OG_TYPES } from "./siteManifestSeoText";

const SeoTextSchema = z
  .object({
    title: z.string().min(1).optional(),
    description: z.string().optional(),
  })
  .strict();

export const SiteManifestSeoSchema = z
  .object({
    title: z.string().min(1).optional(),
    description: z.string().optional(),
    canonical: z.string().min(1).optional(),
    robots: z.string().min(1).optional(),
    locales: z.object({ id: SeoTextSchema.optional(), en: SeoTextSchema.optional() }).strict().optional(),
    og: z.object({ image: z.string().min(1).optional(), type: z.enum(SITE_OG_TYPES).optional() }).strict().optional(),
    jsonLd: z.array(z.record(z.string(), z.unknown())).max(10).optional(),
  })
  .strict();

export type SiteManifestSeo = z.infer<typeof SiteManifestSeoSchema>;
