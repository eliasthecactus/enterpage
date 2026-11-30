# Deployment in Azure Container Apps

Diese Anleitung richtet enterpage mit Azure CLI ein. Werte in `<...>` anpassen. Alle Befehle sind idempotent genug, um sie Schritt für Schritt auszuführen.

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
az storage account create -g $RG -n $ST -l $LOC --sku Standard_ZRS --kind StorageV2 \
  --min-tls-version TLS1_2 --allow-blob-public-access false
az storage container create --account-name $ST -n enterpage --auth-mode login
az containerapp env create -g $RG -n $ENV -l $LOC
```

## 3. Image bauen und in die Registry laden

Ohne lokales Docker direkt in Azure bauen:

```bash
az acr build -r $ACR -t enterpage:0.1.0 .
```

## 4. Entra ID App-Registrierung

1. Entra ID > App-Registrierungen > Neue Registrierung, Name `enterpage`, nur dieses Verzeichnis.
2. Umleitungs-URI (Web): `https://$HOST/auth/callback`. Für den ersten Test zusätzlich die FQDN der Container App (siehe Schritt 6).
3. Zertifikate und Geheimnisse > Neuer geheimer Clientschlüssel. Wert notieren.
4. App-Rollen > Rolle erstellen:
   - Anzeigename: `enterpage Admin`
   - Zulässige Mitgliedstypen: Benutzer/Gruppen
   - Wert: `Enterpage.Admin`
5. Optional: Tokenkonfiguration > Optionalen Anspruch `given_name` und `email` zum ID-Token hinzufügen (für die Begrüssung mit Vorname).
6. Unternehmensanwendungen > enterpage > Benutzer und Gruppen: die Admin-Gruppe der Rolle `enterpage Admin` zuweisen. Falls nur bestimmte Personen Zugriff haben sollen, unter Eigenschaften "Zuweisung erforderlich" aktivieren und die MA-Gruppe ohne Rolle zuweisen.

## 5. Container App erstellen

```bash
TENANT=<tenant-id>
CLIENT_ID=<application-client-id>
CLIENT_SECRET=<client-secret>
SESSION_SECRET=$(openssl rand -base64 48)

az containerapp create -g $RG -n $APP --environment $ENV \
  --image $ACR.azurecr.io/enterpage:0.1.0 \
  --registry-server $ACR.azurecr.io --registry-identity system \
  --system-assigned \
  --ingress external --target-port 8080 \
  --min-replicas 1 --max-replicas 3 --cpu 0.25 --memory 0.5Gi \
  --secrets session-secret="$SESSION_SECRET" oidc-secret="$CLIENT_SECRET" \
  --env-vars \
    NODE_ENV=production \
    PUBLIC_URL=https://$HOST \
    SESSION_SECRET=secretref:session-secret \
    OIDC_ISSUER=https://login.microsoftonline.com/$TENANT/v2.0 \
    OIDC_CLIENT_ID=$CLIENT_ID \
    OIDC_CLIENT_SECRET=secretref:oidc-secret \
    ADMIN_ROLE=Enterpage.Admin \
    STORAGE_DRIVER=azure-blob \
    AZURE_STORAGE_ACCOUNT_URL=https://$ST.blob.core.windows.net \
    AZURE_STORAGE_CONTAINER=enterpage
```

`--min-replicas 1` verhindert Kaltstarts beim Öffnen eines neuen Tabs.

## 6. Berechtigung auf den Storage

```bash
PRINCIPAL=$(az containerapp show -g $RG -n $APP --query identity.principalId -o tsv)
SCOPE=$(az storage account show -g $RG -n $ST --query id -o tsv)
az role assignment create --assignee $PRINCIPAL --role "Storage Blob Data Contributor" --scope $SCOPE
az containerapp show -g $RG -n $APP --query properties.configuration.ingress.fqdn -o tsv
```

Die Rollenzuweisung kann einige Minuten brauchen. Bis dahin meldet `/healthz` Status 503.

## 7. Health Probes

Im Portal unter Container App > Container > Integritätstests (oder per YAML) Liveness und Readiness auf `GET /healthz`, Port 8080.

## 8. Eigene Domain

```bash
az containerapp hostname add -g $RG -n $APP --hostname $HOST
az containerapp hostname bind -g $RG -n $APP --hostname $HOST --environment $ENV --validation-method CNAME
```

Danach `PUBLIC_URL` und die Redirect-URI in Entra ID auf `https://$HOST` setzen.

## 9. Update ausrollen

```bash
az acr build -r $ACR -t enterpage:0.1.1 .
az containerapp update -g $RG -n $APP --image $ACR.azurecr.io/enterpage:0.1.1
```

## Notzugang mit lokalem Admin

Falls Entra ID nicht erreichbar ist, kann temporär ein lokaler Admin gesetzt werden:

```bash
az containerapp secret set -g $RG -n $APP --secrets local-admin-pw="$(openssl rand -base64 24)"
az containerapp update -g $RG -n $APP --set-env-vars LOCAL_ADMIN_USERNAME=notfall LOCAL_ADMIN_PASSWORD=secretref:local-admin-pw
```

Die App loggt dann beim Start eine Warnung. Nach Gebrauch die Variablen wieder entfernen (`--remove-env-vars`).

## Backup

Der Blob-Container enthält alle Daten. Empfohlen: Soft Delete und Versionierung auf dem Storage Account aktivieren:

```bash
az storage account blob-service-properties update -g $RG -n $ST \
  --enable-delete-retention true --delete-retention-days 30 --enable-versioning true
```
