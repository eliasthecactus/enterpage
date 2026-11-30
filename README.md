# enterpage

> **Disclaimer:** AI was used heavily in this project.

Interne Startseite für Microsoft Edge: Google-Suche, Links zu ERP, DMS und weiteren Systemen, Statusmeldungen zu Ausfällen und ein Adminbereich. Anmeldung per SSO mit Microsoft Entra ID, Betrieb als Container in Azure.

Die vollständige Spezifikation steht in [SPEC.md](SPEC.md).

## Funktionen

- Suchfeld mit direkter Google-Suche (Anbieter konfigurierbar) und Vorschlägen aus den internen Links
- Links nach Kategorien, Favoriten per Stern, eigene Links pro Person
- Statusmeldungen (Störung, Warnung, Wartung, Info, Behoben) mit Zeitsteuerung, automatische Aktualisierung jede Minute
- Hell- und Dunkelmodus (folgt dem System oder fest gewählt)
- Persönliches Layout: Reihenfolge und Sichtbarkeit von Sektionen und Kategorien, Dichte, Spalten, Liste oder Kacheln
- Adminbereich für Admins (Entra-App-Rolle `Enterpage.Admin`): Branding mit Logo hell/dunkel, Suche, Links, Meldungen, Standard-Layout, Import/Export
- Lokale Konten (Admin und Benutzer) über ENV für lokale Tests oder als Notzugang

## Schnellstart lokal

Voraussetzung: Node.js 24.

```bash
cp .env.example .env
npm install
npm run dev
```

Danach http://localhost:5173 öffnen und mit `admin` / `admin-lokal-123` oder `user` / `user-lokal-1234` anmelden (Werte aus `.env`).

Daten landen im Ordner `data/` (in `.gitignore`).

## Produktions-Image lokal testen

```bash
docker compose up --build
```

Danach http://localhost:8080.

## Skripte

| Befehl | Zweck |
| --- | --- |
| `npm run dev` | API (Port 8080) und Vite (Port 5173) mit Hot Reload |
| `npm run build` | Frontend nach `dist/web`, Server nach `dist/server` |
| `npm start` | Gebaute App starten |
| `npm test` | API-Tests (Vitest) |
| `npm run typecheck` | TypeScript-Prüfung für Server und Frontend |

## Projektstruktur

```
shared/        Zod-Schemas und Typen für Server und Frontend
server/src/    Fastify-API, Auth (OIDC, lokal), Storage (Datei, Azure Blob)
server/test/   API-Tests
web/           React-Frontend (Vite)
docs/          Azure-Deployment, Edge-Richtlinien
```

## Konfiguration

Alle Einstellungen laufen über Umgebungsvariablen, siehe [.env.example](.env.example) und Abschnitt 8 in [SPEC.md](SPEC.md).

## Deployment

- Azure Container Apps: [docs/azure-deployment.md](docs/azure-deployment.md)
- Edge-Startseite per Intune oder GPO: [docs/edge-policy.md](docs/edge-policy.md)
