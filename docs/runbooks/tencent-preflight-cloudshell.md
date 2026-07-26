# Runbook: Tencent Cloud read-only preflight — CloudShell & minimal-CAM usage

- Companion to `research-backend/scripts/rm2/tencent-preflight.sh` and **ADR-RM-001**
  (Tencent Cloud CVM ap-singapore pivot).
- Purpose: inventory what already exists in Tencent Cloud ap-singapore — especially the
  reuse candidate **`ubuntu-z1Ze`** — and confirm ap-singapore availability, using
  **read-only** `Describe*` calls, **before** Owner Gate B1. This creates nothing and
  is not billable.

> **Scope reminder:** this preflight is READ-ONLY. It never creates, modifies, or
> deletes a resource, never prints SecretId/SecretKey, and never accepts credentials as
> arguments. If it cannot authenticate, it prints the commands for you to run yourself.

## Option 1 — Tencent CloudShell (PREFERRED)

CloudShell injects a **scoped, temporary token** for the logged-in identity, so there
is **no local main-account key** to manage or leak.

1. **[OWNER]** Log in to the Tencent Cloud **international** console
   (`intl.cloud.tencent.com`) and open **CloudShell** (terminal icon in the top bar).
2. **[OWNER]** `tccli` is pre-installed in CloudShell and pre-authenticated with your
   session token. Confirm the region tooling works with a read-only call:

   ```sh
   tccli cvm DescribeRegions --region ap-singapore
   ```

3. **[OWNER]** Get the exact read-only command list from the script (either paste the
   script into CloudShell and run `bash tencent-preflight.sh --print-commands`, or copy
   the commands printed in this repo's PR / the script's `--print-commands` output) and
   run them one by one. The key ones:

   ```sh
   tccli cvm DescribeInstances --region ap-singapore \
     --Filters '[{"Name":"instance-name","Values":["ubuntu-z1Ze"]}]'   # reuse candidate
   tccli cvm DescribeInstances          --region ap-singapore          # all instances / conflicts
   tccli cbs DescribeDisks              --region ap-singapore           # data disks
   tccli cvm DescribeInstanceTypeConfigs --region ap-singapore          # S5/SA2 2C2G & 2C4G avail
   tccli cvm DescribeImages             --region ap-singapore           # Ubuntu images
   tccli vpc DescribeAddresses          --region ap-singapore           # EIPs
   tccli vpc DescribeSecurityGroups     --region ap-singapore           # SG posture
   ```

4. **[OWNER]** Record the **non-secret** findings against the ADR-RM-001 reuse-vs-new
   checklist (does `ubuntu-z1Ze` exist; its spec; co-located workloads; ap-singapore
   availability of S5/SA2 and Balanced SSD). Then STOP at Gate B1.

## Option 2 — Local run with a minimal-privilege CAM identity

Only if you prefer running locally. Do **not** use main-account keys.

1. **[OWNER]** In CAM, create a **sub-user** (or role) and grant **`ReadOnlyAccess`**
   (or a tighter policy limited to `cvm:Describe*`, `cbs:Describe*`, `vpc:Describe*`).
   This identity **cannot** create, modify, or delete anything by policy — a second
   layer under the script's own guard.
2. **[OWNER]** Configure the tccli profile for that identity **yourself**
   (`tccli configure`), entering the SecretId/SecretKey at tccli's own prompt. **The
   preflight script does not do this and must never be given the keys as arguments.**
3. Run the script (it auto-detects tccli and issues only read-only calls):

   ```sh
   research-backend/scripts/rm2/tencent-preflight.sh
   ```

   Or preview without executing:

   ```sh
   research-backend/scripts/rm2/tencent-preflight.sh --print-commands
   ```

4. Verify the guard yourself any time (offline, no network, no credentials):

   ```sh
   research-backend/scripts/rm2/tencent-preflight.sh --selftest
   ```

## If tccli is not installed locally

The script **does not install tccli** and **does not configure credentials**. It falls
back to `--print-commands` and prints the exact read-only commands to paste into
CloudShell (Option 1). Do not install or configure anything to force a local run —
CloudShell is the intended path.

## What the preflight feeds

The read-only inventory answers the ADR-RM-001 **reuse-vs-new** checklist and the
ap-singapore availability question for the pricing appendix. It is the evidence Owner
Gate B1 needs to decide **reuse `ubuntu-z1Ze`** (≈US$8/mo incremental) vs **new CVM**
(≈US$21-25/mo for 2C2G), and to confirm the chosen configuration is under the US$30/mo
ceiling. **The preflight itself makes no decision and creates no resource.**
