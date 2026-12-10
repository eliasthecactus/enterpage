# enterpage

> **Disclaimer:** AI was used heavily in this project.

Interne Startseite für Microsoft Edge: Websuche, Links zu ERP, DMS und weiteren Systemen, Statusmeldungen zu Ausfällen und ein Adminbereich. Bewusst einfach gehalten: Mitarbeitende brauchen kein Konto, es gibt genau einen Admin aus der Konfiguration, keine Datenbank und kein SSO. Betrieb als Container in Azure.

Die vollständige Spezifikation steht in [SPEC.md](SPEC.md).

## Funktionen

- Suchfeld mit Google, Bing oder DuckDuckGo (pro Person wählbar) und Vorschlägen aus den internen Links. Ist die Suchmaschine nicht erreichbar, sucht das Feld nur in den Links
- Die Startseite selbst als Suchmaschine im Browser (OpenSearch, Edge-Richtlinie): `/?q=erp` öffnet den passenden Link direkt, Vorschläge in der Adressleiste
- Links nach Kategorien, Favoriten per Stern, eigene Links
- Links und ganze Kategorien pro IP-Bereich ein- oder ausblenden (z. B. nur im Firmennetz oder nicht für einen Standort)
- Eingebaute Icon-Bibliothek (gut 200 Icons) für Kategorien und Links, daneben Emoji, Bild-URL oder Favicon
- Eigene Bilder als Icon (hochladen, einfügen oder hineinziehen) und Favicon-Import per Klick: Das Bild wird im Browser auf 128 px verkleinert, als WebP oder PNG gespeichert und mit Dauer-Cache ausgeliefert
- Links per Drag & Drop sortieren und zwischen Kategorien verschieben, Kategorien ebenso (alternativ über Pfeile und ein Menü "In Kategorie verschieben")
- Statusmeldungen (Störung, Warnung, Wartung, Info, Behoben) mit Zeitsteuerung, automatische Aktualisierung jede Minute
- Hell- und Dunkelmodus, Deutsch, Französisch, Italienisch, Englisch (Browsersprache oder frei wählbar)
- Kurzes Onboarding beim ersten Besuch: Sprache, Name (optional, für die Begrüssung), Suchmaschine
- Persönliche Einstellungen nur im Browser, mit Sicherung als Datei (Export und Import)
- Offline-Betrieb: Ist der Server nicht erreichbar, bleibt die zuletzt geladene Seite nutzbar (ohne Statusmeldungen, mit Hinweis)
- Ein paar Easter Eggs (abschaltbar), Details in der SPEC
- Adminbereich unter `/admin`: Branding mit Logo hell/dunkel, Suche, Links, Meldungen, Standard-Layout, Import/Export, erlaubte IP-Bereiche

## Sicherheit in Kürze

- Die Startseite ist nur lesend, setzt keine Cookies und speichert nichts über Personen.
- Ein Admin-Konto aus `ADMIN_USERNAME`/`ADMIN_PASSWORD`, Rate-Limit beim Login, verschlüsseltes Cookie nur für `/api/admin`.
- Adminbereich nur aus erlaubten IP-Bereichen (im Adminbereich oder per `ADMIN_ALLOWED_IPS`), sonst 404.
- Zur Laufzeit nur Fastify mit vier offiziellen Plugins und Zod.

## Schnellstart lokal

Voraussetzung: Node.js 24.

```bash
cp .env.example .env
npm install
npm run dev
```

Startseite: http://localhost:5173. Adminbereich: http://localhost:5173/admin mit `admin` / `admin-lokal-123` (Werte aus `.env`).

Daten landen im Ordner `data/` (in `.gitignore`).

## Releases

Jede Version erscheint als Container-Image `ghcr.io/eliasthecactus/enterpage` und als GitHub-Release mit fertigem Paket für Linux. Abhängigkeiten werden wöchentlich aktualisiert und automatisch veröffentlicht, Server holen neue Versionen selbst.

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
| `npm run typecheck` | TypeScript-Prüfung für Server und Frontend, inkl. Vollständigkeit der Übersetzungen |

## Projektstruktur

```
shared/          Zod-Schemas und Typen für Server und Frontend
server/src/      Fastify: öffentliche API, Admin-API, IP-Prüfung, Dateispeicher
server/test/     API-Tests
web/src/         React-Frontend (Vite)
web/src/i18n/    Texte in de, fr, it, en
scripts/         build-icons.mjs: erzeugt die Icon-Bibliothek aus lucide-static
deploy/linux/    systemd-Units und Update-Skript für Linux ohne Docker
docs/            Azure, Linux-Server, Updates, Edge-Richtlinien
.github/         CI, Release nach GHCR, Dependabot
```

## Konfiguration

Alle Einstellungen laufen über Umgebungsvariablen, siehe [.env.example](.env.example) und Abschnitt 8 in [SPEC.md](SPEC.md).

## Deployment

- Azure Container Apps: [docs/azure-deployment.md](docs/azure-deployment.md)
- Linux-Server ohne Docker (systemd, Reverse Proxy): [docs/linux-server.md](docs/linux-server.md)
- Docker hinter nginx, Caddy oder Traefik: [docs/docker-reverse-proxy.md](docs/docker-reverse-proxy.md)
- Edge-Startseite per Intune oder GPO: [docs/edge-policy.md](docs/edge-policy.md)

## Lizenz

MIT, siehe [LICENSE](LICENSE). Die Icons der Bibliothek stammen von [Lucide](https://lucide.dev) (ISC), siehe [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
