# Tencent Lighthouse — OsbornModel Research API production runtime

These files define the production runtime on Lighthouse host `lhins-hok407rj`
(ap-singapore-3). The authoritative compose copy remains on the host's LUKS2
volume; the repository copy is the reviewable, secret-free deployment contract:

| Repo file | Host path |
|---|---|
| `docker-compose.yml` | `/var/lib/osbornmodel/compose/docker-compose.yml` |
| `nginx-osbornmodel-research-api.conf` | `/etc/nginx/sites-available/osbornmodel-research-api` (symlinked into `sites-enabled/`) |

## No secrets here — by construction

Neither file contains a credential, and neither *can*: the container's entrypoint
reads `/run/secrets/backend.env` itself (see `research-backend/docker-entrypoint.sh`).
That file is mounted read-only from `/var/lib/osbornmodel/secrets/backend.env` on the
encrypted volume and is **not** in this repository and never will be.

The point of that design is that `docker inspect` / `/var/lib/docker/containers/<id>/config.v2.json`
— which live on the **unencrypted** system disk — contain only the mount *path*, never a
value. The Supabase CA is public certificate material and is mounted separately,
read-only. Putting the same variables in compose `environment:` or using `docker run --env-file`
would write every secret into that file and make the LUKS volume decorative.

## Host preconditions the files assume

- `/var/lib/osbornmodel` is the LUKS2 volume (crypttab + fstab, both `nofail`).
- `/var/lib/osbornmodel/secrets` is `0700 root:root`; `secrets/backend.env` is
  `0640 root:1000`. Group 1000 on this host is `netdev`; the container runs as
  `node` = uid 1000 / gid 1000, so the group bit is what lets it read the file.
  The `0700` directory above it means no host user can traverse to it — only root
  and the container (through the bind mount, which the daemon opens as root).
- `secrets/prod-ca-2021.crt` is `0640 root:1000` and mounted read-only. Production
  refuses PostgreSQL startup if the CA path is absent.
- `secrets/postgres-migrator-password` is `0600 root:root`. It is used only for
  controlled migration/backup/restore work and is never mounted into the runtime container.
- `/var/lib/osbornmodel/data` is `0700` owned by uid/gid 1000 so the container can
  write `research.db` onto the encrypted volume.
- Docker's DNAT runs **before** ufw, so the `127.0.0.1:` prefix on the port mapping is
  load-bearing: `"8990:8990"` would publish the backend to the internet and the
  firewall would not stop it.

## TLS

The certificate was obtained with `certbot certonly --webroot -w /var/www/certbot`,
deliberately **not** `--nginx`: the host also serves `ostag-monitor`, `fove` and
`default`, and `certonly --webroot` makes certbot write zero nginx configuration, so
it cannot touch a neighbouring site. The `^~ /.well-known/acme-challenge/` location in
the `:80` server block is what makes renewal work; everything else on `:80` is a 308
to HTTPS.
