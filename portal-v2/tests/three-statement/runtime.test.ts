import { expect, it, vi } from "vitest";
import { executeForecast, savedForecast, kernelDigest } from "@/lib/finance-kernels/three-statement/runtime";
import { sampleInput } from "@/lib/finance-kernels/three-statement";
import { memoryStore } from "./store-fixture";
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
it("saves immutable baseline, retries idempotently and replays identical retained output", async () => {
  const m = memoryStore(), args = { userId: A, input: sampleInput, mode: "sample" as const, idempotencyKey: "sample-key", store: m.store };
  const r = await executeForecast(args); expect((await executeForecast(args)).id).toBe(r.id);
  const original = m.details.get(r.id)!; const before = JSON.stringify(original);
  const replay = await executeForecast({ ...args, original, idempotencyKey: "replay-key" });
  expect(m.details.get(replay.id)!.replayResult).toBe("identical"); expect(JSON.stringify(original)).toBe(before);
  await expect(executeForecast({ ...args, mode: "upload" })).rejects.toMatchObject({ status: 409 });
  await expect(savedForecast(original, B)).rejects.toMatchObject({ status: 404 });
  expect((await savedForecast(original, A)).output.html).toContain("110");
});
it("failed persistence or unavailable DB version never returns an exportable result", async () => {
  const m = memoryStore(); m.store.record = vi.fn().mockRejectedValue(Error("database down"));
  const args = { userId: A, input: sampleInput, mode: "upload" as const, idempotencyKey: "failure-key", store: m.store };
  await expect(executeForecast(args)).rejects.toMatchObject({ status: 503 }); expect(m.details.size).toBe(0);
  m.store.probeActiveVersion = async () => "wrong";
  await expect(executeForecast(args)).rejects.toMatchObject({ status: 503 });
});
it("rejects artifact/version, input/output hash corruption on read and export", async () => {
  const m = memoryStore(); const r = await executeForecast({ userId: A, input: sampleInput, mode: "sample", idempotencyKey: "digest-key", store: m.store });
  const original = m.details.get(r.id)!;
  for (const patch of [{ engineArtifactDigest: kernelDigest + "x" }, { modelVersion: "2.0.0" }, { inputSchemaVersion: "2.0.0" }, { versionStatus: "blocked" }, { hashes: { ...original.hashes, input: "bad" } }, { hashes: { ...original.hashes, output: "bad" } }]) {
    await expect(savedForecast({ ...original, ...patch } as typeof original, A)).rejects.toMatchObject({ status: 409 });
  }
});

import { normalizeRequest, RequestSchema } from "@/lib/finance-kernels/three-statement/runtime";
import { canonicalDigest } from "@/lib/engine/digest";
it("sample provenance cannot label edited or uploaded data as the fixed fixture", async()=>{
 const input=structuredClone(sampleInput);input.forecasts[0].revenue_growth=0.2;
 expect(()=>normalizeRequest(RequestSchema.parse({action:"run",mode:"sample",input,idempotencyKey:"sample-spoof"}))).toThrow(/Sample/);
 const m=memoryStore();await expect(executeForecast({userId:A,input,mode:"sample",idempotencyKey:"sample-spoof",store:m.store})).rejects.toMatchObject({status:422});expect(m.records).toHaveLength(0);
 const run=await executeForecast({userId:A,input,mode:"upload",idempotencyKey:"upload-new",store:m.store});expect((await savedForecast(m.details.get(run.id)!,A)).trial.data.mode).toBe("user-provided");
});
it("rejects rehashed forged artifacts, corrupted metadata, or replay with changed inputs",async()=>{
 const m=memoryStore(),args={userId:A,input:sampleInput,mode:"sample" as const,idempotencyKey:"tamper-base",store:m.store};const r=await executeForecast(args);const original=m.details.get(r.id)!;
 const corrupt=structuredClone(original);(corrupt.result as unknown as {threeStatement:{html:string}}).threeStatement.html="forged";corrupt.hashes.output=await canonicalDigest(corrupt.result);
 await expect(savedForecast(corrupt,A)).rejects.toMatchObject({status:409});
 for(const patch of [{adapter:{version:"2.0.0",digest:kernelDigest}},{inputDigest:"sha256:"+"f".repeat(64)},{memberId:B},{mode:"live"}]){
 const tampered=structuredClone(original);Object.assign(tampered.runtimeManifest.financeTrial as object,patch);await expect(savedForecast(tampered,A)).rejects.toMatchObject({status:409});
 }
 await expect(executeForecast({...args,input:{...sampleInput,scenario:"bear"},original,idempotencyKey:"bad-replay"})).rejects.toMatchObject({status:409});
 const changedMode=structuredClone(original);const trial=changedMode.runtimeManifest.financeTrial as {mode:string;data:{mode:string}};trial.mode="upload";trial.data.mode="user-provided";await expect(savedForecast(changedMode,A)).rejects.toMatchObject({status:409});
});
it("same idempotency key is scoped separately to A and B",async()=>{
 const m=memoryStore(),args={input:sampleInput,mode:"sample" as const,idempotencyKey:"both-users-key",store:m.store};const a=await executeForecast({...args,userId:A}),b=await executeForecast({...args,userId:B});expect(a.id).not.toBe(b.id);expect(m.records).toHaveLength(2);
 await expect(savedForecast(m.details.get(b.id)!,A)).rejects.toMatchObject({status:404});
});
it("a changed deterministic display summary is rejected even with a recomputed output hash",async()=>{
 const m=memoryStore(),r=await executeForecast({userId:A,input:sampleInput,mode:"sample",idempotencyKey:"summary-tamper",store:m.store});const changed=structuredClone(m.details.get(r.id)!);changed.result!.outputs.closingCash=999;changed.hashes.output=await canonicalDigest(changed.result);await expect(savedForecast(changed,A)).rejects.toMatchObject({status:409});
});
it("a write acknowledged late is recovered through durable idempotency without a second artifact",async()=>{
 const m=memoryStore(),record=m.store.record;m.store.record=async input=>{await record(input);throw Error("connection lost after commit");};const args={userId:A,input:sampleInput,mode:"sample" as const,idempotencyKey:"late-ack-key",store:m.store};
 const r=await executeForecast(args);expect((await executeForecast(args)).id).toBe(r.id);expect(m.records).toHaveLength(1);
});
it("failed numerical checks cannot be persisted as a successful forecast",async()=>{
 const input=structuredClone(sampleInput);for(const key of Object.keys(input.actual))if(typeof input.actual[key as keyof typeof input.actual]==="number") (input.actual as unknown as Record<string,unknown>)[key]=Number(input.actual[key as keyof typeof input.actual])*1e6;
 const m=memoryStore();await expect(executeForecast({userId:A,input,mode:"upload",idempotencyKey:"numeric-error",store:m.store})).rejects.toMatchObject({status:422});expect(m.records).toHaveLength(0);
});
