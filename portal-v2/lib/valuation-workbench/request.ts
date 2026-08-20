import { z } from "zod";
import { PROFILE_CONFIGS } from "./config";

const requestSchema = z.object({
  profile: z.enum(["cxmt-double-band", "generic-dcf", "nike-china-sotp"]),
  inputs: z.record(z.string(), z.number().finite()).default({}),
}).strict();

export function parseValuationRequest(raw: unknown) {
  const request = requestSchema.parse(raw);
  const fields = new Map(PROFILE_CONFIGS[request.profile].fields.map((field) => [field.key, field]));

  for (const [key, value] of Object.entries(request.inputs)) {
    const field = fields.get(key);
    if (!field) {
      throw new Error(`未知参数：${key}`);
    }
    if (field.min !== undefined && value < field.min) {
      throw new Error(`${field.label} 不得低于 ${field.min}`);
    }
    if (field.max !== undefined && value > field.max) {
      throw new Error(`${field.label} 不得高于 ${field.max}`);
    }
  }

  return request;
}
