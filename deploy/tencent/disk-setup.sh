#!/usr/bin/env bash
# =====================================================================
# ⚠️  SUPERSEDED 2026-07-26 — DO NOT EXECUTE AGAINST daoportal-prod-sg
# =====================================================================
# Ledger row `rm2-CORRECTION-z1Ze-is-a-real-separate-lighthouse-server`
# (main `eb89b13`) supersedes Option A. The earlier preflight queried only
# `cvm DescribeInstances`; Tencent **Lighthouse** is a separate product line
# invisible to CVM APIs. `Ubuntu-z1Ze` = `lhins-hok407rj` is a REAL,
# INDEPENDENT server (2 vCPU / 1.9 GiB, 40 GB CLOUD_SSD, Ubuntu 24.04,
# prepaid to 2027-07-13, 43.160.240.156) already running Docker 29.1.3 +
# Compose 2.40.3 and nginx, carrying only a lightweight loopback-bound
# monitor. Deploying there is strictly better than co-locating on DaoPortal
# production, so THIS FILE'S TARGET HOST IS WRONG.
#
# Retained for the reusable hardening it encodes, NOT as an instruction.
# Retargeting to z1Ze is a redesign, not an edit: 1.9 GiB total RAM makes the
# 2 GiB limit impossible, there is no CBS data disk or encrypted volume (an
# open ADR-RM-002 question on main), the proxy is nginx not Caddy, access is
# via TAT not SSH, and the firewall is Lighthouse's not `sg-8vvmtet2`.
# See docs/runbooks/research-backend-colocation-deploy.md for the full
# supersession note and what carries over.
# =====================================================================

# =====================================================================
# OsbornModel research-backend — one-time CBS data-disk setup
# =====================================================================
#
# RUNS ONCE ON THE HOST `daoportal-prod-sg` (ins-cyx2yhye, ap-singapore-2),
# AFTER the owner has created and attached a dedicated **ENCRYPTED** CBS data
# disk. IT IS NOT EXECUTED BY THE PR THAT INTRODUCED IT.
#
#   *** THIS SCRIPT CAN DESTROY DATA. READ THE SAFETY MODEL FIRST. ***
#
# The host runs DAOPORTAL PRODUCTION on a shared, UNENCRYPTED 80 GB system
# disk. Formatting the wrong block device would destroy DaoPortal. Therefore:
#
#   * There is NO default device. `--device /dev/vdX` is mandatory.
#   * Formatting NEVER happens without an explicit `--confirm-erase`.
#   * The script REFUSES a device that already carries a filesystem,
#     partition table, LVM/MD membership, or any mounted/held state — even
#     with `--confirm-erase` it will only proceed on a device whose existing
#     content the operator has separately, explicitly acknowledged.
#   * The script REFUSES the system disk, anything holding `/`, and anything
#     currently mounted anywhere.
#   * Without `--confirm-erase` the script is a pure INSPECTION: it reports
#     what it found and exits non-zero without touching the device.
#
# What it does when it proceeds:
#   ext4 directly on the whole device (no partition table — CBS data disks
#   are single-purpose and a bare filesystem makes a future online resize a
#   one-command operation), a UUID-based /etc/fstab entry so the mount
#   survives reboot, ownership set to the container's non-root uid, and a
#   marker file that deploy.sh requires as the disk attestation.
#
# Authority: ADR-RM-001 (req 2, encrypted persistent POSIX volume),
# ADR-RM-004 (co-location risk acceptance),
# docs/runbooks/research-backend-colocation-deploy.md
#
# Usage:
#   sudo ./disk-setup.sh --device /dev/vdb                   # inspect only
#   sudo ./disk-setup.sh --device /dev/vdb --confirm-erase   # format + mount
#
# Options:
#   --device PATH     REQUIRED. The attached CBS data disk (e.g. /dev/vdb).
#   --confirm-erase   REQUIRED to format. Without it, nothing is written.
#   --mountpoint PATH Default /var/lib/osbornmodel.
#   --uid UID         Owner uid for the data root (default 1000 = the image's
#                     non-root `node` user).
#   --gid GID         Owner gid (default 1000).
#   --label LABEL     ext4 label (default osbornmodel).
#   --help
#
# Exit codes: 0 success · 1 a safety gate refused · 2 bad invocation.
# ---------------------------------------------------------------------
set -euo pipefail
set +x

readonly MARKER_NAME=".osbornmodel-disk"

DEVICE=""
CONFIRM_ERASE=0
MOUNTPOINT="/var/lib/osbornmodel"
OWNER_UID=1000
OWNER_GID=1000
FS_LABEL="osbornmodel"

log()  { printf '[disk-setup] %s\n' "$1"; }
step() { printf '\n[disk-setup] ===== %s =====\n' "$1"; }
warn() { printf '[disk-setup][WARN] %s\n' "$1" >&2; }
die()  { printf '[disk-setup][REFUSED] %s\n' "$1" >&2; exit 1; }
usage_die() { printf '[disk-setup][USAGE] %s\n' "$1" >&2; exit 2; }

require_cmd() {
	local c
	for c in "$@"; do
		command -v "$c" >/dev/null 2>&1 || die "required command not found: ${c}"
	done
}

# Every unrecognised argument is rejected; no positional arguments exist.
while [[ $# -gt 0 ]]; do
	case "$1" in
		--device)        [[ $# -ge 2 ]] || usage_die "--device needs a value";     DEVICE="$2"; shift 2 ;;
		--mountpoint)    [[ $# -ge 2 ]] || usage_die "--mountpoint needs a value"; MOUNTPOINT="$2"; shift 2 ;;
		--uid)           [[ $# -ge 2 ]] || usage_die "--uid needs a value";        OWNER_UID="$2"; shift 2 ;;
		--gid)           [[ $# -ge 2 ]] || usage_die "--gid needs a value";        OWNER_GID="$2"; shift 2 ;;
		--label)         [[ $# -ge 2 ]] || usage_die "--label needs a value";      FS_LABEL="$2"; shift 2 ;;
		--confirm-erase) CONFIRM_ERASE=1; shift ;;
		--help|-h)       sed -n '2,60p' "${BASH_SOURCE[0]}"; exit 0 ;;
		*)               usage_die "unrecognised argument: $1 (no positional arguments are accepted)" ;;
	esac
done

[[ -n "$DEVICE" ]] || usage_die "--device is REQUIRED — there is deliberately no default (this host runs DaoPortal production)"
[[ "$OWNER_UID" =~ ^[0-9]+$ ]] || usage_die "--uid must be numeric"
[[ "$OWNER_GID" =~ ^[0-9]+$ ]] || usage_die "--gid must be numeric"
[[ "$MOUNTPOINT" == /* ]] || usage_die "--mountpoint must be an absolute path"

step "1/8 environment"
require_cmd lsblk blkid findmnt mkfs.ext4 mount awk grep stat readlink
[[ "$(id -u)" -eq 0 ]] || die "must run as root (sudo)"
[[ -b "$DEVICE" ]] || die "${DEVICE} is not a block device"

# CANONICALISE FIRST. `/dev/disk/by-id/…`, `/dev/disk/by-path/…` and
# `/dev/mapper/…` are all valid block devices whose basename bears no
# relation to the kernel name. Comparing an uncanonicalised basename against
# the kernel's parent-disk name would let a symlink to the SYSTEM DISK slip
# past the exclusion below — and this host runs DaoPortal production.
# Everything after this point uses the canonical path only.
DEVICE_RAW="$DEVICE"
DEVICE="$(readlink -f -- "$DEVICE")" || die "could not canonicalise ${DEVICE_RAW}"
[[ -b "$DEVICE" ]] || die "${DEVICE_RAW} canonicalises to ${DEVICE}, which is not a block device"
[[ "$DEVICE" == /dev/* ]] || die "${DEVICE_RAW} canonicalises to ${DEVICE}, which is outside /dev. REFUSING."
if [[ "$DEVICE_RAW" == "$DEVICE" ]]; then
	log "device path is already canonical"
else
	log "canonicalised ${DEVICE_RAW} -> ${DEVICE}"
fi
log "target device: ${DEVICE}"
log "mountpoint   : ${MOUNTPOINT}"
log "owner        : ${OWNER_UID}:${OWNER_GID}"

# ---------------------------------------------------------------------
# 2. The device must not be the system disk, nor hold /
# ---------------------------------------------------------------------
step "2/8 system-disk exclusion"
root_src_raw="$(findmnt -rno SOURCE --target /)"
root_src="$(readlink -f -- "$root_src_raw" 2>/dev/null || printf '%s' "$root_src_raw")"
root_disk="$(lsblk -no PKNAME "$root_src" 2>/dev/null | head -n1 || true)"
[[ -n "$root_disk" ]] || root_disk="$(basename "$root_src")"
# Canonical kernel name of the target, e.g. "vdb" / "nvme1n1".
dev_name="$(lsblk -dno KNAME "$DEVICE" 2>/dev/null | head -n1 || true)"
[[ -n "$dev_name" ]] || dev_name="$(basename "$DEVICE")"
# If the target is itself a partition, its parent disk must also differ.
dev_parent="$(lsblk -no PKNAME "$DEVICE" 2>/dev/null | head -n1 || true)"
log "system root  : ${root_src} (parent disk /dev/${root_disk})"
log "target kname : ${dev_name}${dev_parent:+ (parent disk /dev/${dev_parent})}"

[[ "$dev_name" != "$root_disk" ]] \
	|| die "${DEVICE} IS THE SYSTEM DISK (/dev/${root_disk}). Formatting it would destroy DaoPortal production and this host."
[[ "$DEVICE" != "$root_src" ]] \
	|| die "${DEVICE} is the filesystem mounted at /. REFUSING."
[[ -z "$dev_parent" || "$dev_parent" != "$root_disk" ]] \
	|| die "${DEVICE} is a partition of the SYSTEM DISK (/dev/${root_disk}). REFUSING."
# Belt and braces: the system disk itself, addressed directly.
[[ "$DEVICE" != "/dev/${root_disk}" ]] \
	|| die "${DEVICE} IS the system disk device node. REFUSING."

# Anything the device contains as a child (partitions) that is mounted, or
# any holder (LVM PV, MD member, crypt), disqualifies it.
step "3/8 in-use / holder checks"
mounted_here="$(lsblk -nro NAME,MOUNTPOINTS "$DEVICE" | awk 'NF>1 && $2!="" {print $1" -> "$2}' || true)"
[[ -z "$mounted_here" ]] \
	|| die "${DEVICE} (or a partition of it) is MOUNTED:"$'\n'"${mounted_here}"$'\n'"REFUSING."

holders="$(lsblk -nro NAME,TYPE "$DEVICE" | awk '$2!="disk"{print $1" ("$2")"}' || true)"
if [[ -n "$holders" ]]; then
	warn "${DEVICE} has child/holder nodes:"
	printf '%s\n' "$holders" >&2
fi
for h in /sys/class/block/"${dev_name}"/holders/*; do
	[[ -e "$h" ]] || continue
	die "${DEVICE} is claimed by a device-mapper/RAID holder ($(basename "$h")). REFUSING."
done

if command -v swapon >/dev/null 2>&1 && swapon --show=NAME --noheadings 2>/dev/null | grep -qF "$DEVICE"; then
	die "${DEVICE} is in use as swap. REFUSING."
fi

# ---------------------------------------------------------------------
# 4. Existing-content check — no destructive default, ever
# ---------------------------------------------------------------------
step "4/8 existing content"
existing_type="$(blkid -p -s TYPE -o value "$DEVICE" 2>/dev/null || true)"
existing_pt="$(blkid -p -s PTTYPE -o value "$DEVICE" 2>/dev/null || true)"
existing_label="$(blkid -s LABEL -o value "$DEVICE" 2>/dev/null || true)"
existing_uuid="$(blkid -s UUID -o value "$DEVICE" 2>/dev/null || true)"
dev_size="$(lsblk -bndo SIZE "$DEVICE")"
log "size         : $((dev_size / 1024 / 1024 / 1024)) GiB"
log "filesystem   : ${existing_type:-<none>}"
log "partition tbl: ${existing_pt:-<none>}"
log "label / uuid : ${existing_label:-<none>} / ${existing_uuid:-<none>}"

has_content=0
[[ -n "$existing_type" || -n "$existing_pt" ]] && has_content=1

# Already ours and already set up? Then this is a re-run: converge, don't erase.
#
# A matching LABEL alone is NOT sufficient evidence — the label is a
# `--label` argument and anyone's ext4 volume could carry it. Adoption
# additionally requires that /etc/fstab already references THIS filesystem's
# UUID for THIS mountpoint, i.e. that a previous run of this very script
# installed it. Anything else falls through to the existing-content refusal.
already_ours=0
if [[ "$existing_type" == "ext4" && "$existing_label" == "$FS_LABEL" && -n "$existing_uuid" ]]; then
	if grep -qs "^UUID=${existing_uuid}[[:space:]]\+${MOUNTPOINT}[[:space:]]" /etc/fstab; then
		already_ours=1
		log "device carries our ext4 filesystem (label '${FS_LABEL}', UUID ${existing_uuid}) AND /etc/fstab already binds that UUID to ${MOUNTPOINT} — genuine RE-RUN, no format"
	else
		warn "device carries an ext4 filesystem labelled '${FS_LABEL}' (UUID ${existing_uuid}), but /etc/fstab does NOT bind that UUID to ${MOUNTPOINT}."
		warn "A matching label is not proof that this is our disk. Treating it as EXISTING CONTENT."
	fi
fi

if [[ $has_content -eq 1 && $already_ours -eq 0 ]]; then
	warn "${DEVICE} ALREADY CONTAINS DATA (type='${existing_type:-none}', pttype='${existing_pt:-none}', label='${existing_label:-none}')."
	warn "This script will NOT format a device with existing content."
	die "existing content on ${DEVICE}. If this device is genuinely the new, empty CBS data disk, verify that in the Tencent console, wipe it deliberately by hand (e.g. \`wipefs -a ${DEVICE}\`) with a witness, and re-run. This script does not wipe other people's data."
fi

if [[ $already_ours -eq 0 ]]; then
	if [[ $CONFIRM_ERASE -eq 0 ]]; then
		step "INSPECTION ONLY — nothing was written"
		log "${DEVICE} is empty and passes every safety gate."
		log "To format and mount it, re-run with:  --device ${DEVICE} --confirm-erase"
		exit 1
	fi
fi

# ---------------------------------------------------------------------
# 5. Format (only if not already ours)
# ---------------------------------------------------------------------
step "5/8 filesystem"
if [[ $already_ours -eq 1 ]]; then
	log "skipping mkfs — filesystem already present (idempotent re-run)"
else
	log "creating ext4 on ${DEVICE} (label ${FS_LABEL})"
	# -m 0: no root-reserved blocks — this volume holds application data only.
	mkfs.ext4 -q -m 0 -L "$FS_LABEL" "$DEVICE"
fi
fs_uuid="$(blkid -s UUID -o value "$DEVICE")"
[[ -n "$fs_uuid" ]] || die "could not read the filesystem UUID back from ${DEVICE}"
log "UUID: ${fs_uuid}"

# ---------------------------------------------------------------------
# 6. fstab — UUID-based, idempotent, nofail
# ---------------------------------------------------------------------
# `nofail` is a DaoPortal-safety choice: if this data disk ever fails to
# appear, the HOST STILL BOOTS and DaoPortal still serves. OsbornModel then
# refuses to start (deploy.sh's mountpoint gate + create_host_path:false),
# which is the correct asymmetry — OsbornModel's absence must never become
# DaoPortal's outage.
step "6/8 /etc/fstab"
fstab_line="UUID=${fs_uuid} ${MOUNTPOINT} ext4 defaults,noatime,nofail 0 2"
mkdir -p "$MOUNTPOINT"

if grep -qs "[[:space:]]${MOUNTPOINT}[[:space:]]" /etc/fstab; then
	existing_entry="$(grep "[[:space:]]${MOUNTPOINT}[[:space:]]" /etc/fstab)"
	if [[ "$existing_entry" == "$fstab_line" ]]; then
		log "fstab entry already correct — unchanged"
	else
		warn "an fstab entry for ${MOUNTPOINT} already exists and differs:"
		warn "  existing: ${existing_entry}"
		warn "  intended: ${fstab_line}"
		die "refusing to rewrite an existing /etc/fstab entry. Resolve it by hand (this file is shared with DaoPortal's host configuration)."
	fi
else
	cp -a /etc/fstab "/etc/fstab.bak.osbornmodel.$(date -u +%Y%m%dT%H%M%SZ)"
	printf '\n# OsbornModel research-backend dedicated CBS data disk (RM-2, ADR-RM-004)\n%s\n' "$fstab_line" >>/etc/fstab
	log "fstab entry appended (a timestamped backup of /etc/fstab was taken first)"
fi

# ---------------------------------------------------------------------
# 7. Mount and verify it is NOT the system disk
# ---------------------------------------------------------------------
step "7/8 mount"
if findmnt -rno TARGET "$MOUNTPOINT" >/dev/null 2>&1; then
	log "${MOUNTPOINT} already mounted"
else
	mount "$MOUNTPOINT"
	log "mounted ${MOUNTPOINT}"
fi

mounted_src="$(findmnt -rno SOURCE --target "$MOUNTPOINT")"
mounted_uuid="$(findmnt -rno UUID --target "$MOUNTPOINT")"
[[ "$mounted_uuid" == "$fs_uuid" ]] \
	|| die "post-mount check failed: ${MOUNTPOINT} carries UUID ${mounted_uuid}, expected ${fs_uuid}."
[[ "$mounted_src" != "$root_src" ]] \
	|| die "post-mount check failed: ${MOUNTPOINT} resolves to the SYSTEM DISK. REFUSING."
mounted_disk="$(lsblk -no PKNAME "$mounted_src" 2>/dev/null | head -n1 || true)"
if [[ -n "$mounted_disk" && -n "$root_disk" ]]; then
	[[ "$mounted_disk" != "$root_disk" ]] \
		|| die "post-mount check failed: ${MOUNTPOINT} is on the same physical disk as / (/dev/${root_disk}). REFUSING."
fi
log "verified: ${MOUNTPOINT} -> ${mounted_src} (UUID ${mounted_uuid}), NOT the system disk"

# ---------------------------------------------------------------------
# 8. Ownership + the attestation marker deploy.sh requires
# ---------------------------------------------------------------------
# 0750 with the container's uid as owner: the container writes, and no
# unprivileged host account other than that uid can read the data root.
# HONEST NOTE: on Ubuntu cloud images the default `ubuntu` account is also
# uid 1000, so with the default --uid it shares ownership. That account
# already has passwordless sudo on this host, so it could read the data
# regardless; the collision therefore adds no practical exposure. If the
# owner later removes that sudo grant, re-run with a distinct uid (e.g.
# `--uid 10990 --gid 10990`) and add a matching `user: "10990:10990"` to
# docker-compose.yml. Recorded as a residual risk in ADR-RM-004.
step "8/8 ownership and attestation"
chown "${OWNER_UID}:${OWNER_GID}" "$MOUNTPOINT"
chmod 0750 "$MOUNTPOINT"
log "ownership set to ${OWNER_UID}:${OWNER_GID}, mode 0750"

marker="${MOUNTPOINT}/${MARKER_NAME}"
cat >"$marker" <<MARKER
# OsbornModel dedicated CBS data-disk attestation (RM-2 / ADR-RM-004).
# Written by deploy/tencent/disk-setup.sh. deploy.sh REFUSES to start without
# a marker whose UUID matches the mounted filesystem.
#
# LIMITATION, stated plainly: a guest cannot verify CBS encryption-at-rest
# from inside the VM — encryption is a control-plane property of the disk.
# This marker binds the mounted filesystem to the disk the OWNER created as
# ENCRYPTED in the Tencent console and recorded in
# docs/evidence/rm2/EXECUTION_LEDGER.md. It is an attestation, not proof.
UUID=${fs_uuid}
DEVICE=${DEVICE}
LABEL=${FS_LABEL}
MOUNTPOINT=${MOUNTPOINT}
OWNER_UID=${OWNER_UID}
OWNER_GID=${OWNER_GID}
CREATED_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)
HOST_HINT=daoportal-prod-sg / ins-cyx2yhye / ap-singapore-2
MARKER
chown "${OWNER_UID}:${OWNER_GID}" "$marker"
chmod 0640 "$marker"
log "attestation marker written: ${marker}"

cat <<SUMMARY

[disk-setup] ===== SUMMARY =====
  device      : ${DEVICE} ($((dev_size / 1024 / 1024 / 1024)) GiB)
  filesystem  : ext4, label ${FS_LABEL}, UUID ${fs_uuid}
  mountpoint  : ${MOUNTPOINT} (fstab UUID entry, noatime, nofail)
  ownership   : ${OWNER_UID}:${OWNER_GID}, mode 0750
  system disk : /dev/${root_disk} — verified DISTINCT from this data disk
  marker      : ${marker}

  NEXT: record the encrypted-CBS disk id + this UUID in
        docs/evidence/rm2/EXECUTION_LEDGER.md, then run deploy.sh --dry-run.
SUMMARY
log "DONE"
