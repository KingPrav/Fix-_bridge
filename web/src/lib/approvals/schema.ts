// Request validation for the approvals API (zod). Shared by the route handlers.
import { z } from "zod";
import { DECISIONS, SUBJECT_TYPES } from "./types";

export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_SIGNATURE_CHARS = 50_000;

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const simParamsSchema = z.strictObject({
  quarterStart: iso,
  weatherYear: z.number().int().min(1950).max(2100),
  wRisk: z.number().min(0).max(5),
  wAgency: z.number().min(0).max(5),
  wUser: z.number().min(0).max(5),
  preservationShare: z.number().min(0).max(0.6),
  crossDistrict: z.boolean(),
  contractorOvertime: z.boolean(),
  enforceWinter: z.boolean(),
  maxRounds: z.number().int().min(1).max(5),
  seed: z.number().int().min(0).max(2 ** 32),
  events: z
    .array(
      z.strictObject({
        id: z.string().max(80),
        name: z.string().max(120),
        lat: z.number().min(-90).max(90),
        lon: z.number().min(-180).max(180),
        radiusM: z.number().min(0).max(50_000),
        start: iso,
        end: iso,
        route: z.array(z.tuple([z.number(), z.number()])).max(200).optional(),
      }),
    )
    .max(20),
});

/** Drawn signature: SVG path data only (move/line/curve commands and numbers), nothing that could carry markup. */
const pathData = z
  .string()
  .max(MAX_SIGNATURE_CHARS, "Signature is too large (over 50 KB)")
  .regex(/^[MLQCZmlqcz0-9 .,-]*$/, "Signature must be SVG path data");

const subjectId = z.string().trim().min(1).max(160);

export const decisionBodySchema = z
  .strictObject({
    subjectType: z.enum(SUBJECT_TYPES),
    subjectId,
    params: simParamsSchema.optional(),
    decision: z.enum(DECISIONS),
    refId: z.number().int().positive().optional(),
    signerName: z.string().trim().min(2).max(120),
    signerTitle: z.string().trim().min(2).max(120),
    peNumber: z.string().trim().max(40).optional(),
    signerEmail: z.union([z.literal(""), z.email().max(200)]).optional(),
    comment: z.string().trim().max(2000).optional(),
    signatureMethod: z.enum(["typed", "drawn"]),
    signatureSvg: pathData.optional(),
    consentGiven: z.literal(true, "Consent to sign electronically is required"),
  })
  .superRefine((b, ctx) => {
    if (b.decision !== "approved" && !b.comment) ctx.addIssue({ code: "custom", path: ["comment"], message: "A comment is required to reject or revoke" });
    if (b.decision === "revoked" && b.refId == null) ctx.addIssue({ code: "custom", path: ["refId"], message: "Say which approval is revoked" });
    if (b.signatureMethod === "drawn" && !b.signatureSvg) ctx.addIssue({ code: "custom", path: ["signatureSvg"], message: "Draw a signature or switch to typed" });
  });

export const statusBodySchema = z.strictObject({
  subjectType: z.enum(SUBJECT_TYPES),
  ids: z.array(subjectId).min(1).max(5000),
  params: simParamsSchema.optional(),
});
