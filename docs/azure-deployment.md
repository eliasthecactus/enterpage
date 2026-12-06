# Deployment in Azure Container Apps

Diese Anleitung richtet enterpage mit Azure CLI ein. Werte in `<...>` anpassen und die Schritte der Reihe nach ausführen.

Benötigt werden nur drei Ressourcen: eine Container Registry, eine Container-Apps-Umgebung und ein Storage Account mit einer Azure-Files-Freigabe für den Datenordner. Es gibt keine Datenbank und keine App-Registrierung in Entra ID.

## 1. Variablen

```bash
RG=rg-enterpage
LOC=switzerlandnorth
ACR=acrenterpage$RANDOM          # global eindeutig, nur Kleinbuchstaben und Ziffern
ST=stenterpage$RANDOM            # global eindeutig
ENV=cae-enterpage
APP=enterpage
HOST=start.<firma>.ch            # spätere Adresse
```

## 2. Ressourcen

```bash
az group create -n $RG -l $LOC
az acr create -g $RG -n $ACR --sku Basic
az containerapp env create -g $RG -n $ENV -l $LOC

# Datenordner: Azure-Files-Freigabe, 1 GB reicht
az storage account create -g $RG -n $ST -l $LOC --sku Standard_ZRS --kind StorageV2 \
  --min-tls-version TLS1_2 --allow-blob-public-access false
az storage share-rm create -g $RG --storage-account $ST -n enterpage --quota 1

KEY=$(az storage account keys list -g $RG -n $ST --query "[0].value" -o tsv)
az containerapp env storage set -g $RG -n $ENV --storage-name enterpage-data \
  --azure-file-account-name $ST --azure-file-account-key "$KEY" \
  --azure-file-share-name enterpage --access-mode ReadWrite
```

## 3. Image bereitstellen

**Variante A, Image aus GHCR (empfohlen):** Der Release-Workflow veröffentlicht jede Version als `ghcr.io/eliasthecactus/enterpage`. Dann entfällt die eigene Registry (`az acr create` in Schritt 2 weglassen). In Schritt 4 `--image ghcr.io/eliasthecactus/enterpage:latest` verwenden und statt `--registry-server`/`--registry-identity` bei privatem Image `--registry-server ghcr.io --registry-username <github-benutzer> --registry-password <token-mit-read-packages>`. Automatische Updates nach jedem Release: Job `deploy-azure` in `.github/workflows/release.yml` (Voraussetzungen im Kommentar dort).

**Variante B, eigene Registry:** ohne lokales Docker direkt in Azure bauen:

```bash
az acr build -r $ACR -t enterpage:0.1.0 .
```

## 4. Container App erstellen

```bash
ADMIN_PASSWORD=$(openssl rand -base64 24)
SESSION_SECRET=$(openssl rand -base64 48)
echo "Admin-Passwort: $ADMIN_PASSWORD"   # sicher ablegen, z. B. im Passwort-Manager

az containerapp create -g $RG -n $APP --environment $ENV \
  --image $ACR.azurecr.io/enterpage:0.1.0 \
  --registry-server $ACR.azurecr.io --registry-identity system \
  --ingress external --target-port 8080 \
  --min-replicas 1 --max-replicas 1 --cpu 0.25 --memory 0.5Gi \
  --secrets admin-password="$ADMIN_PASSWORD" session-secret="$SESSION_SECRET" \
  --env-vars \
    NODE_ENV=production \
    PUBLIC_URL=https://$HOST \
    ADMIN_USERNAME=admin \
    ADMIN_PASSWORD=secretref:admin-password \
    SESSION_SECRET=secretref:session-secret \
    TRUST_PROXY=1 \
    DATA_DIR=/data
```

- `--min-replicas 1` verhindert Kaltstarts beim Öffnen eines neuen Tabs.
- Eine Replika genügt für eine Startseite. Mehr sind möglich, alle lesen dieselbe Freigabe. Änderungen aus dem Adminbereich erscheinen auf den anderen Replikas spätestens nach `CACHE_TTL_SECONDS` (10 Sekunden).
- `TRUST_PROXY=1`: Der Ingress von Container Apps ist genau ein Proxy. Nur so sieht die App die echte Client-IP für die IP-Bereiche des Adminbereichs.

## 5. Datenordner einbinden

Das CLI kann Volumes nur per YAML setzen:

```bash
az containerapp show -g $RG -n $APP -o yaml > app.yaml
```

In `app.yaml` unter `properties.template` ergänzen:

```yaml
    volumes:
      - name: data
        storageType: AzureFile
        storageName: enterpage-data
        # Der Container läuft als Benutzer "node" (UID 1000).
        mountOptions: uid=1000,gid=1000,dir_mode=0750,file_mode=0640
    containers:
      - name: enterpage
        # ... bestehende Einträge bleiben
        volumeMounts:
          - volumeName: data
            mountPath: /data
```

```bash
az containerapp update -g $RG -n $APP --yaml app.yaml
rm app.yaml
```

Danach `https://<fqdn>/healthz` prüfen (FQDN: `az containerapp show -g $RG -n $APP --query properties.configuration.ingress.fqdn -o tsv`).

## 6. Adminbereich auf Firmennetze beschränken

Variante A, im Adminbereich: `https://$HOST/admin` öffnen, anmelden, unter "Zugriff" die Firmennetze eintragen (z. B. die öffentlichen IPs der Standorte und des VPN). Die eigene IP wird angezeigt. Eine Liste, die einen selbst aussperren würde, lässt sich nicht speichern.

Variante B, fest in der Konfiguration (hat Vorrang, im Adminbereich dann nur lesbar):

```bash
az containerapp update -g $RG -n $APP --set-env-vars ADMIN_ALLOWED_IPS=203.0.113.0/24,198.51.100.10
```

Optional lässt sich die ganze App auf Firmennetze beschränken (dann ist auch die Startseite nur intern erreichbar):

```bash
az containerapp ingress access-restriction set -g $RG -n $APP \
  --rule-name firma --ip-address 203.0.113.0/24 --action Allow
```

## 7. Health Probes

Im Portal unter Container App > Container > Integritätstests (oder per YAML) Liveness und Readiness auf `GET /healthz`, Port 8080.

## 8. Eigene Domain

```bash
az containerapp hostname add -g $RG -n $APP --hostname $HOST
az containerapp hostname bind -g $RG -n $APP --hostname $HOST --environment $ENV --validation-method CNAME
```

`PUBLIC_URL` ist die Haupt-Adresse der Seite. Andere Adressen (z. B. der Standard-Hostname der Container App) funktionieren ebenfalls. Bei einer `https`-Adresse ist die Anmeldung im Adminbereich nur über HTTPS möglich.

## 9. Update ausrollen

Mit Variante A übernimmt das der Release-Workflow (Job `deploy-azure` in `.github/workflows/release.yml`). Von Hand:

```bash
az acr build -r $ACR -t enterpage:0.1.1 .
az containerapp update -g $RG -n $APP --image $ACR.azurecr.io/enterpage:0.1.1
```

## Notzugang bei Aussperrung

Falls niemand mehr in den Adminbereich kommt (z. B. neue öffentliche IP des Standorts), gibt es zwei Wege:

- **Datei anpassen:** Im Portal unter Storage Account > Dateifreigaben > `enterpage` die Datei `access.json` bearbeiten oder löschen. Ohne Datei gilt keine Beschränkung, danach im Adminbereich unter "Zugriff" die richtigen Bereiche setzen. Die Änderung wirkt nach spätestens 10 Sekunden.
- **Über die Konfiguration:** `ADMIN_ALLOWED_IPS` setzen. Solange die Variable gesetzt ist, gilt nur sie und die Liste im Adminbereich ist schreibgeschützt.

```bash
az containerapp update -g $RG -n $APP --set-env-vars ADMIN_ALLOWED_IPS=<eigene-ip>
# später wieder zurück zur Pflege im Adminbereich:
az containerapp update -g $RG -n $APP --remove-env-vars ADMIN_ALLOWED_IPS
```

Passwort ändern:

```bash
az containerapp secret set -g $RG -n $APP --secrets admin-password="$(openssl rand -base64 24)"
az containerapp revision restart -g $RG -n $APP --revision $(az containerapp show -g $RG -n $APP --query properties.latestRevisionName -o tsv)
```

## Backup

Alle Daten liegen in der Azure-Files-Freigabe (`config.json`, `status.json`, `access.json`, `assets/`). Empfohlen:

- Freigabe-Snapshots oder Azure Backup für Azure Files aktivieren.
- Zusätzlich im Adminbereich unter "Import und Export" regelmässig einen Export ablegen.

Persönliche Einstellungen der Mitarbeitenden liegen nur in deren Browser. Sie sichern sie selbst über "Einstellungen > Sicherung".
