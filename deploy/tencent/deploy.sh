#!/usr/bin/env bash
# =====================================================================
# OsbornModel research-backend — Option A co-location deploy script
# =====================================================================
#
# RUNS ON THE HOST `daoportal-prod-sg` (ins-cyx2yhye, ap-singapore-2).
# IT IS NOT EXECUTED BY THE PR THAT INTRODUCED IT. Nothing here runs from a
# developer machine, from CI, or from an agent session without host access.
#
# The host runs DAOPORTAL PRODUCTION. Every action below is scoped to the
# `osbornmodel` Compose project. This script MUST NEVER stop, restart,
# recreate, reconfigure, or `down` a DaoPortal container, and it never edits
# the reverse-proxy configuration (that is an explicit, separately validated
# [OWNER] step in the runbook).
#
# Design rules:
#   * FAIL CLOSED. Every check is a hard gate; there is no `--force`, no
#     `--skip-checks`, and no `|| true` on a safety path.
#   * IDEMPOTENT. Re-running with the same digest converges to the same state
#     and makes no changes Compose considers unnecessary.
#   * NO SECRETS. This script never contains, echoes, logs, or passes a secret
#     value on a command line. It only redirects an operator-supplied read
#     command's stdout straight into a 0600 root-owned file on tmpfs.
#
# Authority: ADR-RM-001, ADR-RM-004, docs/runbooks/research-backend-colocation-deploy.md
#
# Usage:
#   sudo ./deploy.sh --image <TCR-ref@sha256:...> --env-command '<cmd>' [options]
#
# Required:
#   --image REF          Digest-pinned TCR image reference. Tags are REFUSED.
#                        May also be supplied as $OSBORNMODEL_IMAGE.
#   --env-command CMD    Shell command that WRITES DOTENV LINES TO STDOUT by
#                        reading Tencent Secrets Manager. Its stdout is
#                        redirected straight into the 0600 env file; it is
#                        never captured into a variable and never echoed.
#                        It must contain NO secret values — it is a *read*
#                        command (see the runbook's one-JSON-credential
#                        recipe). May also be supplied as
#                        $OSBORNMODEL_ENV_COMMAND.
#
# Options:
#   --dry-run            Print every intended action; execute no mutation.
#                        Read-only verification still runs, so a dry run is a
#                        genuine pre-flight, not a simulation.
#   --daoportal-probe URL  DaoPortal's own public endpoint. Probed BEFORE and
#                        AFTER the deploy to prove OsbornModel never broke it.
#                        Strongly recommended.
#   --expect-instance ID Expected CVM InstanceId (default: ins-cyx2yhye).
#   --expect-hostname H  Expected hostname; used ONLY when the instance
#                        metadata service is unreachable.
#   --data-root PATH     Data mount to verify (default: /var/lib/osbornmodel).
#   --uid UID            Expected owner uid of the data root (default: 1000,
#                        the image's non-root `node` user).
#   --shred-env          Shred the env file after a successful `up`. The
#                        container keeps its environment, but a later
#                        `docker compose up` will need this script re-run.
#   --help
#
# Exit codes: 0 success · 1 a gate failed · 2 bad invocation.
# ---------------------------------------------------------------------
set -euo pipefail

# Never enable tracing: `set -x` would print the env command and, on some
# shells, redirected content. Guard against an inherited SHELLOPTS too.
set +x

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR
readonly COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"
readonly PROJECT="osbornmodel"
readonly SERVICE="research-backend"
readonly CONTAINER="osbornmodel-research-backend"
readonly PORT=8990
readonly ENV_DIR="/run/osbornmodel"
readonly ENV_FILE="${ENV_DIR}/osbornmodel.env"
readonly DISK_MARKER_NAME=".osbornmodel-disk"
# Tencent CVM instance metadata service: link-local, unauthenticated, no
# credentials involved. The hostname and the link-local IP are equivalent
# entry points; both are tried so a resolver hiccup cannot defeat the check.
readonly METADATA_URL="http://metadata.tencentyun.com/latest/meta-data/instance-id"
readonly METADATA_URL_IP="http://169.254.0.23/latest/meta-data/instance-id"
# Limits asserted post-start; keep in step with docker-compose.yml.
readonly EXPECT_NANO_CPUS=1500000000     # 1.5 CPU
readonly EXPECT_MEMORY_BYTES=2147483648  # 2 GiB
readonly READY_TIMEOUT_S=120

IMAGE="${OSBORNMODEL_IMAGE:-}"
ENV_COMMAND="${OSBORNMODEL_ENV_COMMAND:-}"
DRY_RUN=0
DAOPORTAL_PROBE=""
EXPECT_INSTANCE="ins-cyx2yhye"
EXPECT_HOSTNAME=""
DATA_ROOT="/var/lib/osbornmodel"
EXPECT_UID=1000
SHRED_ENV=0
DAOPORTAL_BEFORE=""

log()  { printf '[deploy] %s\n' "$*"; }
step() { printf '\n[deploy] ===== %s =====\n' "$*"; }
warn() { printf '[deploy][WARN] %s\n' "$*" >&2; }
die()  { printf '[deploy][FAIL] %s\n' "$*" >&2; exit 1; }
usage_die() { printf '[deploy][USAGE] %s\n' "$*" >&2; exit 2; }

# Mutating actions funnel through here so --dry-run is total, not partial.
run() {
	if [[ $DRY_RUN -eq 1 ]]; then
		printf '[deploy][dry-run] would run: %s\n' "$*"
		return 0
	fi
	"$@"
}

require_cmd() {
	local c
	for c in "$@"; do
		command -v "$c" >/dev/null 2>&1 || die "required command not found: ${c}"
	done
}

# ---------------------------------------------------------------------
# Argument parsing — EVERY unrecognised argument is rejected (exit 2).
# A positional argument is never meaningful here, and accepting one is how a
# credential ends up in a process listing.
# ---------------------------------------------------------------------
while [[ $# -gt 0 ]]; do
	case "$1" in
		--image)            [[ $# -ge 2 ]] || usage_die "--image needs a value";            IMAGE="$2"; shift 2 ;;
		--env-command)      [[ $# -ge 2 ]] || usage_die "--env-command needs a value";      ENV_COMMAND="$2"; shift 2 ;;
		--daoportal-probe)  [[ $# -ge 2 ]] || usage_die "--daoportal-probe needs a value";  DAOPORTAL_PROBE="$2"; shift 2 ;;
		--expect-instance)  [[ $# -ge 2 ]] || usage_die "--expect-instance needs a value";  EXPECT_INSTANCE="$2"; shift 2 ;;
		--expect-hostname)  [[ $# -ge 2 ]] || usage_die "--expect-hostname needs a value";  EXPECT_HOSTNAME="$2"; shift 2 ;;
		--data-root)        [[ $# -ge 2 ]] || usage_die "--data-root needs a value";        DATA_ROOT="$2"; shift 2 ;;
		--uid)              [[ $# -ge 2 ]] || usage_die "--uid needs a value";              EXPECT_UID="$2"; shift 2 ;;
		--dry-run)          DRY_RUN=1; shift ;;
		--shred-env)        SHRED_ENV=1; shift ;;
		--help|-h)          sed -n '2,60p' "${BASH_SOURCE[0]}"; exit 0 ;;
		*)                  usage_die "unrecognised argument: $1 (no positional arguments are accepted)" ;;
	esac
done

[[ -n "$IMAGE" ]]       || usage_die "--image (or \$OSBORNMODEL_IMAGE) is required"
[[ -n "$ENV_COMMAND" ]] || usage_die "--env-command (or \$OSBORNMODEL_ENV_COMMAND) is required"
[[ "$EXPECT_UID" =~ ^[0-9]+$ ]] || usage_die "--uid must be numeric"
[[ -f "$COMPOSE_FILE" ]] || die "compose file not found next to this script: ${COMPOSE_FILE}"

# ---------------------------------------------------------------------
# 1. Environment gates
# ---------------------------------------------------------------------
step "1/12 environment"
require_cmd docker curl findmnt lsblk stat id awk grep sed
docker compose version >/dev/null 2>&1 || die "\`docker compose\` (v2) is required"
[[ "$(id -u)" -eq 0 ]] || die "must run as root (sudo): the env file is written 0600 root-owned into ${ENV_DIR}"
log "docker: $(docker --version)"
log "compose: $(docker compose version --short 2>/dev/null || echo unknown)"
[[ $DRY_RUN -eq 1 ]] && log "MODE: --dry-run — no mutation will be performed"

# ---------------------------------------------------------------------
# 2. Host identity — refuse to deploy onto the wrong machine
# ---------------------------------------------------------------------
# Deploying OsbornModel onto an unintended host is the single most damaging
# mistake available here, so identity is proven from the instance metadata
# service (link-local, no credentials) before anything else happens.
step "2/12 host identity"
actual_instance="$(curl -fsS --max-time 3 --noproxy '*' "$METADATA_URL" 2>/dev/null || true)"
[[ -n "$actual_instance" ]] || actual_instance="$(curl -fsS --max-time 3 --noproxy '*' "$METADATA_URL_IP" 2>/dev/null || true)"
if [[ -n "$actual_instance" ]]; then
	log "metadata InstanceId: ${actual_instance}"
	[[ "$actual_instance" == "$EXPECT_INSTANCE" ]] \
		|| die "host mismatch: metadata reports '${actual_instance}', expected '${EXPECT_INSTANCE}'. REFUSING."
else
	warn "instance metadata service unreachable — falling back to hostname"
	[[ -n "$EXPECT_HOSTNAME" ]] \
		|| die "metadata unreachable and no --expect-hostname supplied; cannot prove host identity. REFUSING."
	actual_hostname="$(hostname)"
	log "hostname: ${actual_hostname}"
	[[ "$actual_hostname" == "$EXPECT_HOSTNAME" ]] \
		|| die "host mismatch: hostname '${actual_hostname}' != expected '${EXPECT_HOSTNAME}'. REFUSING."
fi

# ---------------------------------------------------------------------
# 3. Data root — must be the dedicated ENCRYPTED CBS disk, not the system disk
# ---------------------------------------------------------------------
# The encryption mitigation is only real if the data actually lands on the
# encrypted CBS volume. The host's 80 GB system disk is UNENCRYPTED, so a
# silently-unmounted data disk would put client-confidential research data
# (ADR-RM-002 D3) on unencrypted storage. This gate makes that impossible.
step "3/12 dedicated data disk"
[[ -d "$DATA_ROOT" ]] || die "${DATA_ROOT} does not exist — run disk-setup.sh first"
findmnt -rno TARGET "$DATA_ROOT" >/dev/null 2>&1 \
	|| die "${DATA_ROOT} is NOT a mount point — the dedicated CBS disk is not mounted. REFUSING (its contents would land on the shared UNENCRYPTED system disk)."

data_src="$(findmnt -rno SOURCE --target "$DATA_ROOT")"
root_src="$(findmnt -rno SOURCE --target /)"
data_fstype="$(findmnt -rno FSTYPE --target "$DATA_ROOT")"
log "data root source : ${data_src} (${data_fstype})"
log "system root src  : ${root_src}"

[[ "$data_src" != "$root_src" ]] \
	|| die "${DATA_ROOT} resolves to the SYSTEM DISK (${root_src}). REFUSING — the system disk is unencrypted and shared with DaoPortal."

data_disk="$(lsblk -no PKNAME "$data_src" 2>/dev/null | head -n1 || true)"
root_disk="$(lsblk -no PKNAME "$root_src" 2>/dev/null | head -n1 || true)"
if [[ -n "$data_disk" && -n "$root_disk" ]]; then
	log "data parent disk : /dev/${data_disk}   system parent disk: /dev/${root_disk}"
	[[ "$data_disk" != "$root_disk" ]] \
		|| die "${DATA_ROOT} lives on the SAME physical disk as / (/dev/${root_disk}). REFUSING — a dedicated CBS data disk is required."
fi

case "$data_fstype" in
	ext4) : ;;
	nfs|nfs4|cifs|fuse*|overlay|tmpfs)
		die "${DATA_ROOT} filesystem is '${data_fstype}'. REFUSING — better-sqlite3 WAL requires a real local POSIX filesystem (ADR-RM-001 req 2)." ;;
	*)
		die "${DATA_ROOT} filesystem is '${data_fstype}', expected ext4 (as created by disk-setup.sh). REFUSING." ;;
esac

# The marker is written by disk-setup.sh at format time and records the
# encrypted-CBS disk the owner confirmed in the control plane. NOTE (honest
# limitation): a guest CANNOT verify CBS encryption-at-rest from inside the
# VM — encryption is a control-plane property of the disk. This marker binds
# the mounted filesystem to the disk the owner created as ENCRYPTED and
# recorded in the ledger; it is an attestation, not a cryptographic proof.
marker="${DATA_ROOT}/${DISK_MARKER_NAME}"
[[ -f "$marker" ]] \
	|| die "missing ${marker} — this mount was not prepared by disk-setup.sh. REFUSING (cannot attest the dedicated encrypted CBS disk)."
marker_uuid="$(awk -F= '$1=="UUID"{print $2}' "$marker" | tr -d '[:space:]')"
mount_uuid="$(findmnt -rno UUID --target "$DATA_ROOT" || true)"
[[ -n "$marker_uuid" && -n "$mount_uuid" ]] \
	|| die "cannot read filesystem UUID from marker and/or mount. REFUSING."
[[ "$marker_uuid" == "$mount_uuid" ]] \
	|| die "marker UUID (${marker_uuid}) != mounted filesystem UUID (${mount_uuid}) — a DIFFERENT volume is mounted here. REFUSING."
log "disk attestation : UUID ${mount_uuid} matches disk-setup marker"

owner_uid="$(stat -c '%u' "$DATA_ROOT")"
[[ "$owner_uid" == "$EXPECT_UID" ]] \
	|| die "${DATA_ROOT} is owned by uid ${owner_uid}, expected ${EXPECT_UID} (container's non-root user). The container would fail to write. REFUSING."

avail_kb="$(df -Pk "$DATA_ROOT" | awk 'NR==2{print $4}')"
[[ "$avail_kb" -ge 1048576 ]] \
	|| die "only $((avail_kb/1024)) MiB free on ${DATA_ROOT}; require >= 1 GiB. REFUSING."
log "free space       : $((avail_kb/1024)) MiB"

# ---------------------------------------------------------------------
# 4. Image reference — digest-pinned only
# ---------------------------------------------------------------------
step "4/12 image reference"
[[ "$IMAGE" =~ @sha256:[0-9a-f]{64}$ ]] \
	|| die "image is not digest-pinned: '${IMAGE}'. REFUSING — a mutable tag cannot be rolled back or audited (ADR-RM-001 req 11)."
log "image: ${IMAGE}"

# ---------------------------------------------------------------------
# 5. Port 8990 must be free (or already ours) — never steal a DaoPortal port
# ---------------------------------------------------------------------
step "5/12 port availability"
if command -v ss >/dev/null 2>&1; then
	listeners="$(ss -ltnH "sport = :${PORT}" 2>/dev/null || true)"
	if [[ -n "$listeners" ]]; then
		if docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
			log "port ${PORT} is held by our existing ${CONTAINER} — re-deploy, fine"
		else
			printf '%s\n' "$listeners" >&2
			die "port ${PORT} is already in use by a process that is NOT ${CONTAINER}. REFUSING — it may belong to DaoPortal."
		fi
	else
		log "port ${PORT} is free"
	fi
else
	warn "\`ss\` not available — skipping the pre-bind port check (the post-start binding assertion in step 10 still runs)"
fi

# ---------------------------------------------------------------------
# 6. DaoPortal baseline — prove it was healthy BEFORE we touched anything
# ---------------------------------------------------------------------
step "6/12 DaoPortal baseline"
daoportal_probe() {
	curl -fsS -o /dev/null -w '%{http_code}' --max-time 10 "$DAOPORTAL_PROBE" 2>/dev/null || echo "000"
}
if [[ -n "$DAOPORTAL_PROBE" ]]; then
	DAOPORTAL_BEFORE="$(daoportal_probe)"
	log "DaoPortal ${DAOPORTAL_PROBE} -> HTTP ${DAOPORTAL_BEFORE} (before)"
	[[ "$DAOPORTAL_BEFORE" =~ ^[23] ]] \
		|| die "DaoPortal is NOT healthy before we start (HTTP ${DAOPORTAL_BEFORE}). REFUSING — never deploy on top of an existing incident."
else
	warn "no --daoportal-probe given: the before/after DaoPortal impact proof will be SKIPPED. Supply it."
fi
docker_baseline="$(docker ps --format '{{.Names}}' | grep -vx "$CONTAINER" | sort || true)"
log "other containers running: $(printf '%s' "$docker_baseline" | tr '\n' ' ')"

# ---------------------------------------------------------------------
# 7. Pull the image and verify the digest actually landed
# ---------------------------------------------------------------------
step "7/12 pull image from TCR"
run docker pull "$IMAGE"
if [[ $DRY_RUN -eq 0 ]]; then
	local_digests="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$IMAGE" 2>/dev/null || true)"
	printf '%s' "$local_digests" | grep -qF "${IMAGE##*@}" \
		|| die "pulled image does not carry the requested digest ${IMAGE##*@}. REFUSING."
	log "digest verified after pull"
fi

# ---------------------------------------------------------------------
# 8. Secrets — write the env file from SSM into tmpfs, 0600, root-only
# ---------------------------------------------------------------------
# The operator-supplied command's stdout goes STRAIGHT to a file. No secret
# value is ever assigned to a shell variable, echoed, or placed on a command
# line. The env command itself is never printed either — even in --dry-run —
# because printing it would expose whichever credential name/path it uses.
step "8/12 runtime secrets"
if [[ $DRY_RUN -eq 1 ]]; then
	log "[dry-run] would create ${ENV_DIR} (0700 root) on tmpfs"
	log "[dry-run] would execute the operator-supplied env command (NOT echoed) with stdout redirected to ${ENV_FILE} (0600 root)"
	log "[dry-run] would validate KEY NAMES only — never values"
else
	# /run is tmpfs on Ubuntu 24.04: secrets never touch the shared disk and
	# are gone after a reboot by construction.
	run_fstype="$(findmnt -rno FSTYPE --target /run || true)"
	[[ "$run_fstype" == "tmpfs" ]] \
		|| die "/run is '${run_fstype}', not tmpfs. REFUSING — secrets must not be written to persistent shared storage."
	install -d -m 0700 -o root -g root "$ENV_DIR"
	umask 077
	env_tmp="$(mktemp "${ENV_DIR}/.env.XXXXXX")"
	# shellcheck disable=SC2064  # expand env_tmp now: the trap must clean up THIS file
	trap "rm -f -- '${env_tmp}'" EXIT
	if ! bash -c "$ENV_COMMAND" >"$env_tmp" 2>/dev/null; then
		die "the env command failed (its output was discarded). Check the SSM credential name and the host's tccli/CAM identity. REFUSING."
	fi
	chmod 0600 "$env_tmp"; chown root:root "$env_tmp"

	[[ -s "$env_tmp" ]] || die "the env command produced no output. REFUSING."
	# Validate FORM ONLY. Every diagnostic below prints key names or counts —
	# never a value, never a whole line.
	if grep -qP '\r' "$env_tmp"; then
		die "env file contains CR characters (CRLF). REFUSING — Docker would embed them into the values."
	fi
	bad_count="$(grep -cvP '^[A-Z][A-Z0-9_]*=' "$env_tmp" || true)"
	[[ "$bad_count" -eq 0 ]] \
		|| die "${bad_count} line(s) in the env output are not KEY=VALUE with an uppercase key. REFUSING (lines not shown — they may contain secrets)."
	mapfile -t env_keys < <(sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p' "$env_tmp" | sort)
	# Keys the backend cannot start without (src/config.ts). Presence is
	# checked by NAME only; no value is ever read or compared.
	required_keys=(BACKEND_API_KEY)
	for required in "${required_keys[@]}"; do
		printf '%s\n' "${env_keys[@]}" | grep -qx "$required" \
			|| die "required key ${required} is missing from the SSM payload. REFUSING (the backend refuses to start without it)."
	done
	dupes="$(printf '%s\n' "${env_keys[@]}" | uniq -d || true)"
	[[ -z "$dupes" ]] || die "duplicate keys in the env payload: ${dupes}. REFUSING (last-wins is not an acceptable ambiguity for credentials)."
	log "env file written: ${#env_keys[@]} keys — $(printf '%s ' "${env_keys[@]}")"
	mv -f "$env_tmp" "$ENV_FILE"
	chmod 0600 "$ENV_FILE"; chown root:root "$ENV_FILE"
	trap - EXIT
	umask 022
fi

# ---------------------------------------------------------------------
# 9. Bring the stack up — scoped to the `osbornmodel` project ONLY
# ---------------------------------------------------------------------
# `-p osbornmodel -f <this file>` is what keeps DaoPortal out of scope.
# `up -d` is declarative: unchanged digest + unchanged config = no-op, which
# is what makes re-running this script safe and idempotent.
step "9/12 compose up"
compose() {
	OSBORNMODEL_IMAGE="$IMAGE" OSBORNMODEL_ENV_FILE="$ENV_FILE" \
		docker compose -p "$PROJECT" -f "$COMPOSE_FILE" "$@"
}
if [[ $DRY_RUN -eq 1 ]]; then
	log "[dry-run] would run: docker compose -p ${PROJECT} -f ${COMPOSE_FILE} up -d --remove-orphans ${SERVICE}"
	log "[dry-run] stopping here — remaining steps require a running container"
	step "DRY RUN COMPLETE — all read-only gates passed"
	exit 0
fi
compose up -d --remove-orphans "$SERVICE"

# ---------------------------------------------------------------------
# 10. Assert the isolation mitigations ACTUALLY landed
# ---------------------------------------------------------------------
# A limit that Compose silently ignored is worse than no limit, because the
# runbook would claim protection that does not exist. Read them back.
step "10/12 isolation assertions"
nano_cpus="$(docker inspect --format '{{.HostConfig.NanoCpus}}' "$CONTAINER")"
mem_bytes="$(docker inspect --format '{{.HostConfig.Memory}}' "$CONTAINER")"
pids_limit="$(docker inspect --format '{{.HostConfig.PidsLimit}}' "$CONTAINER")"
log "effective limits: NanoCpus=${nano_cpus} Memory=${mem_bytes} PidsLimit=${pids_limit}"
[[ "$nano_cpus" == "$EXPECT_NANO_CPUS" ]] \
	|| die "CPU limit not applied (NanoCpus=${nano_cpus}, expected ${EXPECT_NANO_CPUS}). REFUSING — OsbornModel would compete with DaoPortal unbounded."
[[ "$mem_bytes" == "$EXPECT_MEMORY_BYTES" ]] \
	|| die "memory limit not applied (Memory=${mem_bytes}, expected ${EXPECT_MEMORY_BYTES}). REFUSING — a leak could OOM the host and kill DaoPortal."
[[ "$pids_limit" -gt 0 ]] \
	|| die "PID limit not applied. REFUSING."

# Loopback-only publication, asserted twice: from Docker's own view of the
# binding, and from the kernel's listening sockets.
bind_ip="$(docker inspect --format '{{range $p, $conf := .HostConfig.PortBindings}}{{range $conf}}{{.HostIp}}{{end}}{{end}}' "$CONTAINER")"
log "published host IP: ${bind_ip:-<none>}"
[[ "$bind_ip" == "127.0.0.1" ]] \
	|| die "port ${PORT} is published on '${bind_ip}', not 127.0.0.1. REFUSING — Docker's DNAT rules bypass host firewalls, so this would be reachable from the internet."
if command -v ss >/dev/null 2>&1; then
	if ss -ltnH "sport = :${PORT}" | awk '{print $4}' | grep -Ev '^(127\.0\.0\.1|\[::1\]):' | grep -q .; then
		ss -ltnH "sport = :${PORT}" >&2
		die "a non-loopback listener exists on port ${PORT}. REFUSING."
	fi
	log "kernel listeners on ${PORT}: loopback only ✔"
fi

net_id="$(docker inspect --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$CONTAINER" | tr -d ' ')"
[[ "$net_id" == "osbornmodel_net" ]] \
	|| die "container is attached to network(s) '${net_id}', expected exactly 'osbornmodel_net'. REFUSING — network isolation from DaoPortal is a binding mitigation."
log "network: osbornmodel_net (dedicated) ✔"

mount_ok="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/osbornmodel"}}{{.Source}}{{end}}{{end}}' "$CONTAINER")"
[[ "$mount_ok" == "$DATA_ROOT" ]] \
	|| die "data mount is '${mount_ok}', expected '${DATA_ROOT}'. REFUSING."
log "data mount: ${mount_ok} ✔"

# ---------------------------------------------------------------------
# 11. Readiness + smoke
# ---------------------------------------------------------------------
step "11/12 readiness and smoke"
deadline=$(( SECONDS + READY_TIMEOUT_S ))
ready_body=""
while (( SECONDS < deadline )); do
	ready_body="$(curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/ready" 2>/dev/null || true)"
	if printf '%s' "$ready_body" | grep -q '"ready":[[:space:]]*true'; then
		break
	fi
	sleep 3
done
printf '%s' "$ready_body" | grep -q '"ready":[[:space:]]*true' \
	|| { docker logs --tail 50 "$CONTAINER" >&2 || true; die "/ready did not report ready:true within ${READY_TIMEOUT_S}s. REFUSING."; }
log "/ready: ready ✔"

if printf '%s' "$ready_body" | grep -q '"bridgeExpired":[[:space:]]*true'; then
	warn "bridgeExpired=true — the ADR-RM-003 SQLite bridge has EXPIRED. This is a policy breach requiring owner action; the service still serves by design."
fi

health_code="$(curl -fsS -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${PORT}/health" || echo 000)"
[[ "$health_code" == "200" ]] || die "/health returned ${health_code}, expected 200. REFUSING."
log "/health: 200 ✔"

# The Bearer guard must be live: an unauthenticated protected route must 401.
# If this ever returned 200, an authenticated research API would be sitting
# behind a public TLS hostname.
guard_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${PORT}/jobs" || echo 000)"
[[ "$guard_code" == "401" ]] \
	|| die "unauthenticated GET /jobs returned ${guard_code}, expected 401. REFUSING — the Bearer guard is not enforcing."
log "auth guard: unauthenticated /jobs -> 401 ✔"

if [[ $SHRED_ENV -eq 1 ]]; then
	if command -v shred >/dev/null 2>&1 && shred -u "$ENV_FILE" 2>/dev/null; then
		log "env file shredded (re-run this script before any future \`compose up\`)"
	elif rm -f "$ENV_FILE"; then
		log "env file removed (it lived on tmpfs, so no persistent remnant exists)"
	else
		warn "could not remove ${ENV_FILE} — remove it by hand"
	fi
fi

# ---------------------------------------------------------------------
# 12. DaoPortal impact proof — and automatic withdrawal if we broke it
# ---------------------------------------------------------------------
step "12/12 DaoPortal impact"
docker_after="$(docker ps --format '{{.Names}}' | grep -vx "$CONTAINER" | sort || true)"
if [[ "$docker_after" != "$docker_baseline" ]]; then
	warn "the set of OTHER running containers changed during this deploy:"
	diff <(printf '%s\n' "$docker_baseline") <(printf '%s\n' "$docker_after") >&2 || true
	die "DaoPortal's container set changed. REFUSING to report success — investigate immediately."
fi
log "other containers unchanged ✔"

if [[ -n "$DAOPORTAL_PROBE" ]]; then
	daoportal_after="$(daoportal_probe)"
	log "DaoPortal ${DAOPORTAL_PROBE} -> HTTP ${daoportal_after} (after)"
	if [[ ! "$daoportal_after" =~ ^[23] ]]; then
		warn "DAOPORTAL DEGRADED (${DAOPORTAL_BEFORE} -> ${daoportal_after}). Withdrawing OsbornModel automatically."
		compose down --remove-orphans || warn "compose down failed — stop ${CONTAINER} by hand"
		recheck="$(daoportal_probe)"
		warn "DaoPortal after withdrawal: HTTP ${recheck}"
		die "deploy withdrawn because DaoPortal degraded. If DaoPortal is still unhealthy, this deploy is NOT the cause — escalate to the DaoPortal owner."
	fi
	log "DaoPortal unaffected ✔"
fi

free_mem="$(awk '/MemAvailable/{printf "%d", $2/1024}' /proc/meminfo)"
root_free="$(df -Pm / | awk 'NR==2{print $4}')"
log "host headroom: ${free_mem} MiB RAM available, ${root_free} MiB free on /"
[[ "$free_mem" -ge 1024 ]] || warn "less than 1 GiB RAM available on the host — review DaoPortal's headroom"
[[ "$root_free" -ge 5120 ]] || warn "less than 5 GiB free on the shared system disk — review log/image growth"

cat <<SUMMARY

[deploy] ===== SUMMARY =====
  host          : ${EXPECT_INSTANCE} (daoportal-prod-sg, ap-singapore-2) — SHARED with DaoPortal PRODUCTION
  image         : ${IMAGE}
  container     : ${CONTAINER} (project ${PROJECT})
  data root     : ${DATA_ROOT} on ${data_src} (${data_fstype}, UUID ${mount_uuid}) — dedicated CBS
  published on  : 127.0.0.1:${PORT} (loopback only; SG sg-8vvmtet2 has no ${PORT} rule)
  limits        : cpus 1.5 / memory 2 GiB / pids ${pids_limit}  (host is 4C8G)
  network       : osbornmodel_net (dedicated bridge)
  readiness     : /ready ready:true · /health 200 · unauthenticated /jobs 401
  DaoPortal     : ${DAOPORTAL_PROBE:-<not probed>} ${DAOPORTAL_BEFORE:+(before HTTP ${DAOPORTAL_BEFORE} -> after HTTP ${daoportal_after:-n/a})}
  secrets       : ${ENV_FILE} (tmpfs, 0600 root) — no value printed, logged, or committed

  NEXT: run the shadow verification from the runbook
        (research-backend/scripts/rm2/shadow-smoke.ts) and append the
        non-secret evidence to docs/evidence/rm2/EXECUTION_LEDGER.md.
SUMMARY
log "DONE"
