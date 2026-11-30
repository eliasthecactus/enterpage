# Automatische Updates

enterpage hält sich selbst aktuell. Die Kette läuft ohne Zutun, nur Major-Updates von Abhängigkeiten brauchen einen Menschen.

```
Sonntag   Dependabot: PRs für npm, GitHub Actions, Basisimage
            │
            ▼
          CI (ci.yml): Typecheck, Tests, Build, npm audit, Docker-Build
            │ grün und Patch oder Minor
            ▼
          automatisch gemergt (Major bleibt als PR offen)
            │
Montag    Release (release.yml), 03.17 UTC
            │ neue Commits seit letztem Release?
            ├─ ja:   neue Patch-Version vX.Y.Z+1, Image + Linux-Paket + GitHub-Release
            └─ nein: gleiche Version neu gebaut auf frischem node:24-alpine (OS-Patches)
            │
            ▼
Server    holen die neue Version selbst (siehe unten)
```

## Einmalig im GitHub-Repository einrichten

1. **Actions-Berechtigungen:** Die Workflows fordern ihre Rechte selbst an (Tags setzen, Releases anlegen, nach GHCR schreiben). Schränkt die Organisation Actions ein, unter Settings > Actions > General erlauben, dass Workflows Schreibrechte anfordern.
2. **Dependabot:** Settings > Code security: "Dependabot security updates" und "Dependabot version updates" aktivieren. Die Konfiguration liegt in `.github/dependabot.yml`.
3. **Branch-Schutz für `main` (empfohlen):** Pull Requests verlangen, Status-Checks `build` und `docker` erforderlich. Der Auto-Merge in `ci.yml` wartet ohnehin auf diese Jobs.
4. **Image-Sichtbarkeit:** Nach dem ersten Release unter Packages > enterpage > Package settings entscheiden: öffentlich (einfacher Pull) oder privat (Pull nur mit Token).

Erstes Release auslösen: Actions > Release > "Run workflow", oder einen Tag pushen:

```bash
git tag v0.1.0 && git push origin v0.1.0
```

## Images und Pakete

| Was | Wo |
| --- | --- |
| Container-Image (amd64, arm64) | `ghcr.io/eliasthecactus/enterpage:X.Y.Z`, `:X.Y`, `:latest` |
| Paket für Linux ohne Docker | GitHub-Release, `enterpage-X.Y.Z.tar.gz` und `.sha256` |
| Herkunftsnachweis (Build Provenance, SBOM) | am Image bzw. Release, prüfbar mit `gh attestation verify` |

`/healthz` meldet die laufende Version, z. B. `{"ok":true,"version":"0.1.3"}`.

## Server aktualisieren sich selbst

### Linux ohne Docker

Ein systemd-Timer prüft täglich, installiert neue Releases und rollt bei Problemen zurück. Einrichtung: [linux-server.md](linux-server.md).

### Docker auf einem eigenen Server

`/opt/enterpage/compose.yml`:

```yaml
services:
  enterpage:
    image: ghcr.io/eliasthecactus/enterpage:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:8080"     # davor ein Reverse Proxy für HTTPS, TRUST_PROXY=1
    env_file: /etc/enterpage/enterpage.env
    volumes:
      - enterpage-data:/data
volumes:
  enterpage-data:
```

Täglich das neueste Image holen und den Container bei Bedarf ersetzen:

```bash
sudo tee /etc/systemd/system/enterpage-docker-update.service >/dev/null <<'EOF'
[Unit]
Description=enterpage: neues Image holen
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
WorkingDirectory=/opt/enterpage
ExecStart=/usr/bin/docker compose pull --quiet
ExecStart=/usr/bin/docker compose up -d --remove-orphans
ExecStartPost=/usr/bin/docker image prune -f
EOF

sudo tee /etc/systemd/system/enterpage-docker-update.timer >/dev/null <<'EOF'
[Unit]
Description=enterpage: tägliches Image-Update

[Timer]
OnCalendar=*-*-* 04:00
RandomizedDelaySec=45min
Persistent=true

[Install]
WantedBy=timers.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now enterpage-docker-update.timer
```

`docker compose up -d` ersetzt den Container nur, wenn das Image neu ist. Einen automatischen Rollback gibt es hier nicht. Wer das braucht, nimmt statt `latest` den Tag `X.Y` und wechselt die Minor-Version bewusst.

Ist das Image privat: einmal `docker login ghcr.io` mit einem Token mit Recht `read:packages`.

### Azure Container Apps

Container Apps holen neue Images nicht selbst. Der Release-Workflow kann das übernehmen: Job `deploy-azure` in `release.yml` aktualisiert die Container App nach jedem Release auf den neuen Image-Digest. Er ist aktiv, sobald die Repository-Variable `AZURE_CONTAINERAPP_NAME` gesetzt ist.

Einrichtung (Anmeldung per OIDC, ohne gespeichertes Passwort):

```bash
RG=rg-enterpage
APP=enterpage
REPO=eliasthecactus/enterpage

# Identität für GitHub Actions
CLIENT_ID=$(az ad app create --display-name enterpage-github-deploy --query appId -o tsv)
az ad sp create --id $CLIENT_ID
az ad app federated-credential create --id $CLIENT_ID --parameters "{
  \"name\": \"github-production\",
  \"issuer\": \"https://token.actions.githubusercontent.com\",
  \"subject\": \"repo:$REPO:environment:production\",
  \"audiences\": [\"api://AzureADTokenExchange\"]
}"

# Darf nur diese eine Container App ändern
az role assignment create --assignee $CLIENT_ID --role Contributor \
  --scope $(az containerapp show -g $RG -n $APP --query id -o tsv)

# Container App holt das Image von GHCR (bei privatem Image mit Token read:packages)
az containerapp registry set -g $RG -n $APP --server ghcr.io \
  --username <github-benutzer> --password <token-mit-read-packages>
```

Im GitHub-Repository:

- Settings > Environments: Umgebung `production` anlegen (optional mit Freigabe durch eine Person).
- Settings > Secrets and variables > Actions:
  - Secrets: `AZURE_CLIENT_ID` (aus `$CLIENT_ID`), `AZURE_TENANT_ID` (`az account show --query tenantId -o tsv`), `AZURE_SUBSCRIPTION_ID` (`az account show --query id -o tsv`)
  - Variablen: `AZURE_RESOURCE_GROUP` (`rg-enterpage`), `AZURE_CONTAINERAPP_NAME` (`enterpage`)

Ist die Readiness-Probe auf `/healthz` gesetzt ([azure-deployment.md](azure-deployment.md), Schritt 7), schaltet Container Apps erst auf die neue Revision um, wenn sie bereit ist. Bis dahin bedient die alte Revision die Anfragen.
