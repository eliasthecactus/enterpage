# enterpage: Spezifikation

Version 1.0, Stand 30.11.2026

## 1. Ziel

enterpage ist die interne Startseite für Microsoft Edge (Startseite und neuer Tab) für alle Mitarbeitenden. Sie bündelt an einem Ort:

1. ein Suchfeld, das direkt eine Google-Suche auslöst,
2. die wichtigsten Links zu internen Systemen (ERP, DMS, HR, Ticketing usw.),
3. eine Statussektion mit wichtigen Meldungen (Ausfälle, Wartungen, Hinweise),
4. einen Adminbereich, in dem berechtigte Personen Titel, Logo, Links, Meldungen und Standards pflegen.

Die Seite reagiert auf Hell- und Dunkelmodus, lässt den Mitarbeitenden Spielraum beim Layout und läuft als Container in Azure. Die Anmeldung erfolgt per SSO (Microsoft Entra ID).

## 2. Begriffe

| Begriff | Bedeutung |
| --- | --- |
| MA | Mitarbeitende, normale Benutzerinnen und Benutzer |
| Admin | Person mit der App-Rolle `Enterpage.Admin` (oder lokaler Admin aus ENV) |
| Kategorie | Gruppe von Links, z. B. "Business-Systeme" |
| Statusmeldung | Meldung mit Schweregrad, optional zeitgesteuert |
| Präferenzen | Persönliche Layout-Einstellungen eines MA, serverseitig gespeichert |

## 3. Rollen und Berechtigungen

| Funktion | MA | Admin |
| --- | --- | --- |
| Startseite ansehen, suchen, Links öffnen | ja | ja |
| Eigenes Layout anpassen (Theme, Dichte, Reihenfolge, Favoriten, eigene Links) | ja | ja |
| Adminbereich sehen | nein | ja |
| Branding, Suche, Links, Meldungen, Standard-Layout, Import/Export | nein | ja |

Rollen werden nicht in der App gepflegt, sondern in Entra ID als **App-Rollen** auf der App-Registrierung definiert und Benutzern oder Gruppen zugewiesen. Die App liest den Claim `roles` aus dem ID-Token. Der Rollenname ist per ENV konfigurierbar (`ADMIN_ROLE`, Standard `Enterpage.Admin`). Alternativ können Gruppen-IDs über `ADMIN_GROUP_IDS` als Admin gelten.

## 4. Funktionale Anforderungen

### 4.1 Startseite

- **Kopfbereich:** Logo (hell/dunkel getrennt möglich), Titel, optionaler Untertitel, persönliche Begrüssung ("Guten Morgen, Anna"), optional Uhrzeit und Datum. Rechts: Menü mit "Layout anpassen", "Admin" (nur Admins), "Abmelden".
- **Suche:**
  - Grosses Suchfeld, beim Laden fokussiert.
  - Enter löst eine Suche über die konfigurierte URL-Vorlage aus, Standard `https://www.google.com/search?q={query}`.
  - Während der Eingabe werden passende interne Links (Titel, Beschreibung, Stichworte) als Vorschläge angezeigt. Pfeiltasten wählen aus, Enter öffnet den Link. Ohne Auswahl geht die Suche an Google.
  - Admin legt fest: Anbieter (Google, Bing, DuckDuckGo, eigene Vorlage), Platzhaltertext, Öffnen im selben oder neuen Tab.
- **Statussektion:**
  - Zeigt aktive Meldungen, sortiert nach Schweregrad (Störung > Warnung > Wartung > Info > Behoben), danach nach Datum.
  - Schweregrade: `outage` (Störung, rot), `warning` (gelb), `maintenance` (blau), `info` (neutral), `resolved` (grün).
  - Felder: Titel, Text, betroffener Dienst, Beginn, Ende, angeheftet, wegklickbar.
  - Meldungen mit `startsAt` in der Zukunft sind noch nicht sichtbar, Meldungen mit abgelaufenem `endsAt` verschwinden automatisch.
  - Störungen sind nie wegklickbar. Andere Meldungen können MA ausblenden, wenn der Admin das erlaubt.
  - Die Sektion aktualisiert sich alle 60 Sekunden ohne Neuladen.
  - Ohne aktive Meldungen erscheint ein dezenter Hinweis "Alle Systeme in Betrieb" (abschaltbar).
- **Links:**
  - Kategorien als Karten oder Kacheln, jeder Link mit Icon (Emoji oder Bild-URL, sonst Favicon der Zieldomain bzw. Initialen), Titel und optionaler Beschreibung.
  - Links öffnen gemäss Einstellung im selben oder neuen Tab.
- **Favoriten:** MA können Links mit einem Stern markieren, sie erscheinen in einer eigenen Sektion "Favoriten".
- **Eigene Links:** MA können eigene Links ergänzen (falls vom Admin erlaubt), sichtbar nur für sie selbst.

### 4.2 Persönliches Layout

Über "Layout anpassen" öffnet sich ein Seitenpanel. Änderungen wirken sofort und werden serverseitig pro Benutzer gespeichert, damit sie auf allen Geräten gelten.

- Darstellung: System, Hell, Dunkel.
- Dichte: Komfortabel, Kompakt.
- Spalten der Linkansicht: Automatisch, 2, 3, 4.
- Linkdarstellung: Liste oder Kacheln.
- Sektionen: Reihenfolge ändern (Status, Suche, Favoriten, Links, Eigene Links) und einzelne ausblenden. Die Statussektion lässt sich nicht ausblenden, solange eine Störung aktiv ist.
- Kategorien: Reihenfolge ändern, einzelne einklappen oder ausblenden.
- Uhr anzeigen ja/nein, Begrüssung anzeigen ja/nein.
- "Auf Standard zurücksetzen" übernimmt das vom Admin definierte Standard-Layout.

Der Admin kann das Anpassen generell deaktivieren (`allowCustomLayout`), dann gilt für alle das Standard-Layout.

### 4.3 Adminbereich

Erreichbar unter `/admin`, nur für Admins. Bereiche:

1. **Branding:** Titel, Untertitel, Begrüssung an/aus, Uhr an/aus, Akzentfarbe, Logo hell, Logo dunkel (PNG, SVG, JPG, WebP, max. 512 KB), Fusszeilentext, Browser-Tab-Titel.
2. **Suche:** aktiv, Anbieter, eigene URL-Vorlage mit `{query}`, Platzhalter, neuer Tab, Linkvorschläge an/aus.
3. **Links:** Kategorien anlegen, umbenennen, sortieren, löschen. Links anlegen, bearbeiten, sortieren, zwischen Kategorien verschieben. Felder: Titel, URL (nur `http`/`https`), Beschreibung, Icon, Stichworte, neuer Tab.
4. **Statusmeldungen:** Liste aller Meldungen (aktiv, geplant, abgelaufen), anlegen, bearbeiten, beenden ("als behoben markieren"), löschen.
5. **Standards und Funktionen:** Standard-Layout für neue Benutzer, eigene Links erlauben, Layout-Anpassung erlauben, Hinweis "Alle Systeme in Betrieb" an/aus.
6. **Import/Export:** Gesamte Konfiguration und Meldungen als JSON exportieren und wieder importieren (Backup, Übertrag von Test nach Produktion).

Jede Änderung speichert `updatedAt` und `updatedBy`. Gleichzeitige Änderungen werden über eine Revisionsnummer erkannt: wer mit veralteter Revision speichert, erhält HTTP 409 und muss neu laden.

### 4.4 Anmeldung

- **SSO (Produktion):** OpenID Connect Authorization Code Flow mit PKCE gegen Microsoft Entra ID. Scopes `openid profile email`. Übernommen werden `oid`, `name`, `preferred_username`/`email`, `roles`, optional `groups`.
- **Automatische Weiterleitung:** Ist nur SSO aktiv, leitet ein nicht angemeldeter Aufruf direkt zu Entra ID weiter. In Edge mit Arbeitskonto (PRT) läuft das ohne Interaktion.
- **Lokale Konten aus ENV:** Für lokale Tests oder Notzugang können ein Admin und ein Benutzer per ENV gesetzt werden (`LOCAL_ADMIN_USERNAME`/`LOCAL_ADMIN_PASSWORD`, `LOCAL_USER_USERNAME`/`LOCAL_USER_PASSWORD`). Sind sie gesetzt, zeigt die Loginseite zusätzlich ein Formular mit Benutzername und Passwort.
  - Passwortvergleich in konstanter Zeit, Rate-Limit 10 Versuche pro 15 Minuten und IP.
  - Mindestlänge Passwort 12 Zeichen, sonst Start mit Fehler.
  - Läuft die App mit `NODE_ENV=production` und lokalen Konten, wird beim Start eine deutliche Warnung geloggt.
- **Session:** Verschlüsseltes, signiertes Cookie (`HttpOnly`, `Secure` in Produktion, `SameSite=Lax`). Gültigkeit gleitend, Standard 12 Stunden (`SESSION_MAX_AGE_HOURS`). Kein serverseitiger Session-Store, damit mehrere Container-Replikas ohne Sticky Sessions funktionieren.
- **Abmelden:** Löscht das Cookie. Bei SSO optional zusätzlich Abmeldung bei Entra ID (`SSO_LOGOUT=true`).

## 5. Nicht-funktionale Anforderungen

| Thema | Anforderung |
| --- | --- |
| Performance | Erste Anzeige unter 1 s im internen Netz. Ein einziger Bootstrap-Request liefert Benutzer, Konfiguration, Meldungen und Präferenzen. |
| Verfügbarkeit | Zustandsloser Container, horizontal skalierbar. Health-Endpoint `/healthz`. |
| Barrierefreiheit | Tastaturbedienbar, sichtbarer Fokus, ARIA-Labels, Kontrast WCAG AA in beiden Themes. `prefers-reduced-motion` wird respektiert. |
| Responsiv | Funktioniert ab 360 px Breite bis zu breiten Monitoren. |
| Sprache | Oberfläche auf Deutsch (Schweiz). Texte zentral gesammelt, damit später weitere Sprachen möglich sind. |
| Browser | Primär Microsoft Edge (aktuelle Version), zusätzlich Chrome, Firefox, Safari. |
| Datenschutz | Gespeichert werden nur Anzeigename, E-Mail (für "updatedBy") und Layout-Präferenzen. Keine Tracking- oder Analysedienste. Die Google-Suche läuft direkt im Browser, der Server sieht die Suchbegriffe nicht. |

## 6. Sicherheit

- Alle `/api/*`-Endpunkte ausser `/api/public/*` verlangen eine gültige Session, `/api/admin/*` zusätzlich die Admin-Rolle. Die Prüfung erfolgt serverseitig, das Ausblenden im UI ist nur Komfort.
- Schreibende Requests prüfen `Origin` bzw. `Sec-Fetch-Site` gegen die eigene Origin (CSRF-Schutz zusätzlich zu `SameSite=Lax`).
- Sicherheitsheader über Helmet: Content-Security-Policy (keine Inline-Skripte), `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, `frame-ancestors 'none'`.
- Eingaben werden mit Zod validiert. URLs nur mit `http:` oder `https:`, damit kein `javascript:` eingeschleust werden kann. Meldungstexte werden als reiner Text gerendert (Zeilenumbrüche erlaubt, URLs werden automatisch verlinkt).
- Logos: Typprüfung über Magic Bytes, SVGs werden mit `Content-Security-Policy: script-src 'none'` und `Content-Disposition: inline` ausgeliefert.
- Secrets (Client Secret, Session-Schlüssel, lokale Passwörter) kommen nur aus ENV bzw. Azure Key Vault Referenzen der Container App, nie aus dem Repository.
- Der Container läuft als Nicht-Root-Benutzer.

## 7. Architektur

```
Edge (MA) ──HTTPS──> Azure Container Apps (Ingress, TLS)
                         │
                         ▼
                 enterpage Container (Node.js 24)
                 ├─ Fastify API (/api, /auth, /healthz)
                 └─ statisches Frontend (React, Vite-Build)
                         │
          ┌──────────────┴──────────────┐
          ▼                             ▼
  Azure Blob Storage             Microsoft Entra ID
  (config.json, status.json,     (OIDC, App-Rollen)
   prefs/*.json, assets/*)
```

### 7.1 Technologie

| Schicht | Wahl | Begründung |
| --- | --- | --- |
| Server | Node.js 24 (LTS), TypeScript, Fastify 5 | schlank, schnell, gute Plugins (Helmet, Rate-Limit, Secure-Session) |
| OIDC | `openid-client` v6 | zertifizierte OIDC-Bibliothek, PKCE, Discovery |
| Validierung | Zod | gemeinsame Schemas für Server und Client |
| Frontend | React 19, Vite, CSS-Variablen | kein UI-Framework nötig, kleines Bundle |
| Speicher | Treiber `file` (lokal, Volume) oder `azure-blob` | ohne Datenbank betreibbar, günstig, Backup einfach |
| Container | Multi-Stage Dockerfile, `node:24-alpine` | kleines Image, Nicht-Root |

### 7.2 Speicher

Eine Storage-Abstraktion mit zwei Treibern:

- `file`: JSON-Dateien und Assets unter `DATA_DIR` (Standard `./data`). Für lokale Entwicklung und Einzelinstanz.
- `azure-blob`: ein Blob-Container (Standard `enterpage`). Authentifizierung über Managed Identity (`DefaultAzureCredential`) oder Connection String. Optimistisches Locking über ETags.

Schlüssel:

| Schlüssel | Inhalt |
| --- | --- |
| `config.json` | Branding, Suche, Kategorien und Links, Standards, Funktionen, Revision |
| `status.json` | Liste der Statusmeldungen, Revision |
| `prefs/<sha256(userId)>.json` | Präferenzen eines Benutzers |
| `assets/logo-light`, `assets/logo-dark` | Logos inkl. Content-Type als Metadaten |

Konfiguration und Meldungen werden pro Instanz 10 Sekunden gecacht (`CACHE_TTL_SECONDS`), damit mehrere Replikas konsistent bleiben, ohne den Speicher bei jedem Request zu lesen.

### 7.3 Datenmodell (gekürzt)

```ts
SiteConfig {
  revision: number
  branding: { title, subtitle, pageTitle, accentColor, showGreeting, showClock, footerText, hasLogoLight, hasLogoDark }
  search: { enabled, provider: 'google'|'bing'|'duckduckgo'|'custom', urlTemplate, placeholder, openInNewTab, suggestLinks }
  categories: [{ id, title, icon?, links: [{ id, title, url, description?, icon?, keywords[], openInNewTab }] }]
  features: { allowCustomLayout, allowPersonalLinks, showAllClear }
  defaultLayout: UserLayout
  updatedAt, updatedBy
}

StatusMessage {
  id, severity: 'outage'|'warning'|'maintenance'|'info'|'resolved',
  title, body, service?, startsAt?, endsAt?, pinned, dismissible,
  createdAt, createdBy, updatedAt, updatedBy
}

UserPrefs {
  layout: UserLayout
  favorites: linkId[]
  personalLinks: [{ id, title, url }]
  dismissedStatus: statusId[]
}

UserLayout {
  theme: 'system'|'light'|'dark', density: 'comfortable'|'compact',
  columns: 'auto'|2|3|4, linkStyle: 'cards'|'list',
  sections: [{ id: 'status'|'search'|'favorites'|'links'|'personal', visible }],
  categoryOrder: categoryId[], hiddenCategories: categoryId[], collapsedCategories: categoryId[],
  showClock, showGreeting
}
```

### 7.4 API

| Methode | Pfad | Zugriff | Zweck |
| --- | --- | --- | --- |
| GET | `/healthz` | öffentlich | Health-Check |
| GET | `/api/public/login-info` | öffentlich | Titel, Logo-Flags, verfügbare Login-Methoden |
| GET | `/api/public/assets/:name` | öffentlich | Logo ausliefern |
| GET | `/auth/login` | öffentlich | SSO starten (`?returnTo=`) |
| GET | `/auth/callback` | öffentlich | SSO-Rückkehr |
| POST | `/auth/local` | öffentlich, Rate-Limit | Login mit lokalem Konto |
| POST | `/auth/logout` | angemeldet | Abmelden |
| GET | `/api/bootstrap` | angemeldet | Benutzer, Konfiguration, aktive Meldungen, Präferenzen |
| GET | `/api/status` | angemeldet | aktive Meldungen (Polling) |
| PUT | `/api/prefs` | angemeldet | Präferenzen speichern |
| GET/PUT | `/api/admin/config` | Admin | Konfiguration lesen/speichern |
| GET/POST | `/api/admin/status` | Admin | alle Meldungen / neue Meldung |
| PUT/DELETE | `/api/admin/status/:id` | Admin | Meldung ändern / löschen |
| PUT/DELETE | `/api/admin/assets/:name` | Admin | Logo hochladen / entfernen |
| GET | `/api/admin/export` | Admin | Export als JSON |
| POST | `/api/admin/import` | Admin | Import aus JSON |

## 8. Konfiguration (ENV)

| Variable | Pflicht | Standard | Beschreibung |
| --- | --- | --- | --- |
| `PORT` | nein | `8080` | HTTP-Port |
| `PUBLIC_URL` | ja (Prod) | `http://localhost:8080` | Öffentliche Basis-URL, für Redirect-URI und Origin-Prüfung |
| `SESSION_SECRET` | ja | | mind. 32 Zeichen |
| `SESSION_MAX_AGE_HOURS` | nein | `12` | Session-Dauer |
| `OIDC_ISSUER` | für SSO | | `https://login.microsoftonline.com/<tenant-id>/v2.0` |
| `OIDC_CLIENT_ID` | für SSO | | App-Registrierung |
| `OIDC_CLIENT_SECRET` | für SSO | | Client Secret |
| `OIDC_SCOPES` | nein | `openid profile email` | |
| `ADMIN_ROLE` | nein | `Enterpage.Admin` | App-Rolle für Admins |
| `ADMIN_GROUP_IDS` | nein | | kommagetrennte Gruppen-Object-IDs, die ebenfalls Admin sind |
| `SSO_LOGOUT` | nein | `false` | beim Abmelden auch bei Entra ID abmelden |
| `LOCAL_ADMIN_USERNAME` / `LOCAL_ADMIN_PASSWORD` | nein | | lokaler Admin |
| `LOCAL_USER_USERNAME` / `LOCAL_USER_PASSWORD` | nein | | lokaler Benutzer |
| `STORAGE_DRIVER` | nein | `file` | `file` oder `azure-blob` |
| `DATA_DIR` | nein | `./data` | für `file` |
| `AZURE_STORAGE_ACCOUNT_URL` | für Blob | | z. B. `https://stenterpage.blob.core.windows.net` (Managed Identity) |
| `AZURE_STORAGE_CONNECTION_STRING` | alternativ | | statt Managed Identity |
| `AZURE_STORAGE_CONTAINER` | nein | `enterpage` | Blob-Container |
| `CACHE_TTL_SECONDS` | nein | `10` | Cache für Konfiguration und Meldungen |
| `LOG_LEVEL` | nein | `info` | |

Mindestens eine Login-Methode (SSO oder ein lokales Konto) muss konfiguriert sein, sonst startet die App nicht.

## 9. Betrieb in Azure

- **Hosting:** Azure Container Apps (Consumption), 1 bis 3 Replikas, Ingress extern oder intern (VNet), HTTPS.
- **Image:** Azure Container Registry, Pull über Managed Identity.
- **Speicher:** Storage Account mit Blob-Container `enterpage`, Rolle "Storage Blob Data Contributor" für die Managed Identity der Container App.
- **Secrets:** `SESSION_SECRET`, `OIDC_CLIENT_SECRET` als Container-App-Secrets, idealerweise als Key-Vault-Referenzen.
- **Entra ID:** App-Registrierung (Web), Redirect-URI `https://<host>/auth/callback`, App-Rolle `Enterpage.Admin` (Wert `Enterpage.Admin`, Typ Benutzer/Gruppen), Enterprise App mit "Zuweisung erforderlich" je nach Bedarf.
- **Probes:** Liveness und Readiness auf `/healthz`.
- **Logs:** JSON-Logs auf stdout, Auswertung über Log Analytics.

Schritt-für-Schritt-Anleitung: [docs/azure-deployment.md](docs/azure-deployment.md).

## 10. Edge als Startseite verteilen

Über Intune oder GPO (Microsoft Edge Policies):

| Policy | Wert |
| --- | --- |
| `NewTabPageLocation` | `https://<host>/` |
| `HomepageLocation` | `https://<host>/` |
| `HomepageIsNewTabPage` | `false` |
| `ShowHomeButton` | `true` |
| `RestoreOnStartup` | `4` (Liste von URLs öffnen) |
| `RestoreOnStartupURLs` | `https://<host>/` |

Details: [docs/edge-policy.md](docs/edge-policy.md).

## 11. Lokale Entwicklung

```bash
cp .env.example .env    # lokale Konten setzen
npm install
npm run dev             # Vite (5173) + API (8080)
```

Alternativ per Docker: `docker compose up --build`, danach `http://localhost:8080`.

## 12. Qualitätssicherung

- Unit- und API-Tests mit Vitest (Fastify `inject`): Login lokal, Rollenprüfung, Validierung, Revisionskonflikt, Zeitsteuerung der Meldungen.
- `npm run typecheck` und `npm run build` in der CI (GitHub Actions), zusätzlich Docker-Build ohne Push.

## 13. Abgrenzung (nicht in Version 1)

- Automatische Statusabfrage externer Dienste (z. B. Microsoft 365 Service Health). Vorgesehen als Erweiterung über einen periodischen Job, der Meldungen erzeugt.
- Zielgruppen pro Link oder Meldung (z. B. nur für Abteilung X über Entra-Gruppen).
- Mehrsprachigkeit.
- Benachrichtigungen per Push oder E-Mail.
- Versionsverlauf der Konfiguration (heute nur Export als Backup).
