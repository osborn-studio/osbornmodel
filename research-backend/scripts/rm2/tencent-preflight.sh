#!/usr/bin/env bash
#
# RM-2 Tencent Cloud read-only preflight (OsbornModel research-backend).
#
# PURPOSE
#   Inventory what already exists in Tencent Cloud ap-singapore — especially the
#   owner-flagged reuse candidate `ubuntu-z1Ze` — and confirm ap-singapore has the
#   resources ADR-RM-001 needs, using READ-ONLY (Describe*) API calls ONLY.
#
# HARD SAFETY CONTRACT (see ADR-RM-001 pivot PR scope):
#   * READ-ONLY. Every API call is guarded: only actions beginning with `Describe`
#     are permitted, and any action embedding a mutating verb is refused. The script
#     CANNOT create, run, modify, attach, delete, start, stop, or otherwise change any
#     resource. Nothing here is billable.
#   * NO SECRETS ARE PRINTED. The script never echoes SecretId/SecretKey or the
#     environment. It refuses if a credential is passed as an argument.
#   * CREDENTIALS COME ONLY FROM the standard tccli profile (~/.tencentcloud/) or the
#     CloudShell environment — never from this script's arguments. The script does not
#     configure, write, or read credential *values*.
#   * If tccli is NOT installed locally, the script DOES NOT install it and DOES NOT
#     configure credentials. It degrades to printing the exact read-only commands the
#     owner can paste into Tencent CloudShell.
#
# USAGE
#   scripts/rm2/tencent-preflight.sh                 # run read-only inventory (needs tccli)
#   scripts/rm2/tencent-preflight.sh --print-commands  # just print the commands (CloudShell)
#   scripts/rm2/tencent-preflight.sh --selftest         # offline guard self-test (no network)
#   scripts/rm2/tencent-preflight.sh --help
#
# See docs/runbooks/tencent-preflight-cloudshell.md for CloudShell + minimal-CAM usage.

set -euo pipefail

REGION="ap-singapore"
TARGET_INSTANCE_NAME="ubuntu-z1Ze"
MODE="auto"   # auto | run | print | selftest

# -- notice -------------------------------------------------------------------
print_notice() {
  cat >&2 <<'EOF'
============================================================================
RM-2 TENCENT PREFLIGHT — READ-ONLY
  * Only Describe* API calls are issued. Create/Run/Modify/Delete are REFUSED.
  * No resource is created or changed. Nothing is billable.
  * No SecretId/SecretKey is printed. Credentials come only from the tccli
    profile / CloudShell env, never from arguments.
============================================================================
EOF
}

# -- read-only guard ----------------------------------------------------------
# Returns 0 only for unambiguously read-only Describe* actions; refuses anything
# that begins with a non-Describe verb OR embeds a mutating verb (defense in depth).
is_readonly_action() {
  local action="$1"
  case "$action" in
    Describe*)
      # Defense-in-depth denylist (the Describe* allowlist already excludes every
      # Tencent mutating action, which begin with Create/Run/Modify/Delete/etc.).
      # Substrings that collide with legitimate read nouns (e.g. "Add" in
      # "Addresses", "Set" in "...Sets") are intentionally NOT listed to avoid
      # false-refusing genuine Describe calls.
      case "$action" in
        *Create*|*Delete*|*Modify*|*Reset*|*Terminate*|*Attach*|*Detach*|\
        *Associate*|*Disassociate*|*Allocate*|*Release*|*Reboot*|*Import*|\
        *Purchase*|*Renew*|*Unbind*|*Enable*|*Disable*|*Adjust*|\
        *Resize*|*Rebuild*|RunInstances*|*Terminate*|*Uploads*)
          return 1 ;;
        *) return 0 ;;
      esac ;;
    *) return 1 ;;
  esac
}

# -- guarded tccli wrapper ----------------------------------------------------
# ro_tccli <service> <Action> [extra args...]
# Refuses non-read-only actions. In print mode, prints the command instead of
# running it. Region is always injected; credentials are never passed here.
ro_tccli() {
  local service="$1" action="$2"
  shift 2
  if ! is_readonly_action "$action"; then
    echo "REFUSED: '${service} ${action}' is not a read-only Describe* action." >&2
    echo "         This preflight issues READ-ONLY calls only. Aborting that call." >&2
    return 3
  fi
  if [ "$MODE" = "print" ]; then
    printf 'tccli %s %s --region %s' "$service" "$action" "$REGION"
    if [ "$#" -gt 0 ]; then printf ' %s' "$*"; fi
    printf '\n'
    return 0
  fi
  # Real call. tccli resolves credentials from its own profile / CloudShell env.
  tccli "$service" "$action" --region "$REGION" "$@"
}

# -- credential-in-args guard -------------------------------------------------
# The script must NEVER accept credentials as arguments.
refuse_credential_args() {
  local a
  for a in "$@"; do
    case "$a" in
      --secret-id*|--secret-key*|--secretId*|--secretKey*|--token*|\
      SecretId=*|SecretKey=*|*secretId=*|*secretKey=*|*SecretId=*|*SecretKey=*)
        echo "REFUSED: credentials must NOT be passed as arguments." >&2
        echo "         Use the tccli profile (~/.tencentcloud/) or CloudShell env." >&2
        exit 2 ;;
    esac
  done
}

# -- the read-only inventory plan ---------------------------------------------
# Every entry is a Describe* call. Grouped by what the reuse-vs-new decision needs.
run_inventory() {
  echo "## 1. Region / zone availability (ADR-RM-001 needs ap-singapore)"
  ro_tccli cvm DescribeRegions || true
  ro_tccli cvm DescribeZones || true

  echo "## 2. Reuse candidate: does ${TARGET_INSTANCE_NAME} exist here, and what is it?"
  ro_tccli cvm DescribeInstances \
    --Filters "[{\"Name\":\"instance-name\",\"Values\":[\"${TARGET_INSTANCE_NAME}\"]}]" || true

  echo "## 3. All CVM instances in ap-singapore (see co-located / conflicting workloads)"
  ro_tccli cvm DescribeInstances || true

  echo "## 4. Existing CBS disks (data-disk inventory; is one free / shared?)"
  ro_tccli cbs DescribeDisks || true

  echo "## 5. Instance-type availability (confirm S5/SA2 2C2G & 2C4G exist in-region)"
  ro_tccli cvm DescribeInstanceTypeConfigs || true

  echo "## 6. Ubuntu images available (for a new CVM, if provisioning new)"
  ro_tccli cvm DescribeImages || true

  echo "## 7. Existing EIPs (is one already available to reuse?)"
  ro_tccli vpc DescribeAddresses || true

  echo "## 8. Security groups (inventory the groups themselves)"
  ro_tccli vpc DescribeSecurityGroups || true

  echo "## 8b. Security-group RULES (the actual 443/22 ingress — needs a group id)"
  echo "   # DescribeSecurityGroups above lists SecurityGroupId values; for each one that"
  echo "   # applies to ${TARGET_INSTANCE_NAME}, read its inbound rules with (read-only):"
  echo "   #   tccli vpc DescribeSecurityGroupPolicies --region ${REGION} --SecurityGroupId <sg-id>"
  echo "   # Confirm: 443 open to 0.0.0.0/0, 22 restricted to the owner's fixed IP, no 8990 public."

  echo
  echo "NOTE: This was READ-ONLY. Record the NON-SECRET findings (does ${TARGET_INSTANCE_NAME}"
  echo "exist, its spec, co-located workloads, ap-singapore availability) against the"
  echo "ADR-RM-001 reuse-vs-new checklist, then STOP at Owner Gate B1. Create nothing."
}

# -- offline self-test of the guard (no network, no credentials) --------------
selftest() {
  local fails=0 a
  echo "[selftest] read-only guard — these MUST be allowed:"
  for a in DescribeInstances DescribeDisks DescribeRegions DescribeZones \
           DescribeImages DescribeAddresses DescribeSecurityGroups \
           DescribeInstanceTypeConfigs; do
    if is_readonly_action "$a"; then echo "  ALLOW  $a  (ok)"; else
      echo "  ERROR  $a was refused but should be allowed"; fails=$((fails+1)); fi
  done
  echo "[selftest] mutating / non-Describe actions — these MUST be refused:"
  for a in RunInstances CreateDisk ModifyInstanceAttribute TerminateInstances \
           DeleteSecurityGroup AttachDisks ResetInstance StartInstances \
           StopInstances CreatePmSecret AllocateAddresses ResizeInstanceDisks \
           DescribeInstancesModifyThenDelete RebuildInstance ImportImage; do
    if is_readonly_action "$a"; then
      echo "  ERROR  $a was ALLOWED but must be refused"; fails=$((fails+1));
    else echo "  REFUSE $a  (ok)"; fi
  done
  echo "[selftest] credential-in-args guard — this MUST exit non-zero:"
  if ( refuse_credential_args --secret-id AKID_fake 2>/dev/null ); then
    echo "  ERROR  credential arg was accepted"; fails=$((fails+1));
  else echo "  REFUSE --secret-id ...  (ok)"; fi
  if [ "$fails" -eq 0 ]; then
    echo "[selftest] PASS — guard is read-only and refuses credential args."; return 0
  else
    echo "[selftest] FAIL — $fails problem(s)."; return 1
  fi
}

usage() {
  sed -n '2,40p' "$0" | sed 's/^# \{0,1\}//'
}

# -- arg parse ----------------------------------------------------------------
while [ "$#" -gt 0 ]; do
  case "$1" in
    --print-commands|--dry-run) MODE="print" ;;
    --selftest) MODE="selftest" ;;
    -h|--help) usage; exit 0 ;;
    *)
      # The script takes NO positional arguments. Reject EVERY unrecognized token
      # (defense in depth: this also blocks any credential value passed positionally,
      # e.g. a raw SecretId, which would not match a --secret-* pattern).
      refuse_credential_args "$1"   # gives the credential-specific message when it matches
      echo "REFUSED: unrecognized argument '$1'. This script takes no positional args." >&2
      echo "         Valid flags: --print-commands | --dry-run | --selftest | --help" >&2
      exit 2 ;;
  esac
  shift
done

# -- dispatch -----------------------------------------------------------------
if [ "$MODE" = "selftest" ]; then
  selftest
  exit $?
fi

print_notice

if [ "$MODE" = "auto" ]; then
  if command -v tccli >/dev/null 2>&1; then
    MODE="run"
  else
    echo >&2
    echo "tccli is not installed locally. NOT installing it and NOT configuring" >&2
    echo "credentials. Printing the read-only commands to run in Tencent CloudShell" >&2
    echo "(preferred — CloudShell injects a scoped token, no local main-account key)." >&2
    echo >&2
    MODE="print"
  fi
fi

if [ "$MODE" = "print" ]; then
  echo "# Read-only commands — paste into Tencent CloudShell (region ${REGION}):"
fi

run_inventory
