/**
 * Additive multi-page schemas for Site/Portal Manifest documents:
 * localized labels, route view contexts, and navigation groups/items.
 */
import * as z from "zod";
import { SITE_SURFACES } from "./siteManifestConstants";

export const SiteManifestAudienceSchema = z
  .object({
    actorKinds: z.array(z.string().min(1)),
    tiers: z.array(z.string().min(1)),
    roles: z.array(z.string().min(1)),
    permissions: z.array(z.string().min(1)),
  })
  .strict();

export const SiteManifestLocalizedLabelSchema = z
  .object({
    id: z.string().min(1),
    en: z.string().min(1),
  })
  .strict();

export const SiteManifestViewContextSchema = z
  .object({
    layout: z.string().min(1),
    surface: z.enum(SITE_SURFACES),
  })
  .strict();

export const SiteManifestNavItemSchema = z
  .object({
    id: z.string().min(1),
    label: SiteManifestLocalizedLabelSchema,
    path: z.string().min(1),
    audience: SiteManifestAudienceSchema.optional(),
  })
  .strict();

export const SiteManifestNavGroupSchema = z
  .object({
    id: z.string().min(1),
    label: SiteManifestLocalizedLabelSchema,
    audience: SiteManifestAudienceSchema.optional(),
    items: z.array(SiteManifestNavItemSchema),
  })
  .strict();

export type SiteManifestAudience = z.infer<typeof SiteManifestAudienceSchema>;
export type SiteManifestLocalizedLabel = z.infer<typeof SiteManifestLocalizedLabelSchema>;
export type SiteManifestViewContext = z.infer<typeof SiteManifestViewContextSchema>;
export type SiteManifestNavItem = z.infer<typeof SiteManifestNavItemSchema>;
export type SiteManifestNavGroup = z.infer<typeof SiteManifestNavGroupSchema>;
