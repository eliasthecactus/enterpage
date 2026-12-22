# enterpage: Spezifikation

Version 1.0, Stand 30.11.2026

## 1. Ziel

enterpage ist die interne Startseite für Microsoft Edge (Startseite und neuer Tab) für alle Mitarbeitenden. Sie bündelt an einem Ort:

1. ein Suchfeld, das direkt eine Websuche auslöst (Standard Google),
2. die wichtigsten Links zu internen Systemen (ERP, DMS, HR, Ticketing usw.),
3. eine Statussektion mit wichtigen Meldungen (Ausfälle, Wartungen, Hinweise),
4. einen Adminbereich, in dem Titel, Logo, Links, Meldungen und Standards gepflegt werden.

Die Seite reagiert auf Hell- und Dunkelmodus, ist mehrsprachig, lässt den Mitarbeitenden Spielraum beim Layout und läuft als Container in Azure.

**Leitlinie: so einfach wie möglich, kleine Angriffsfläche.** Mitarbeitende brauchen kein Konto. Ihre Einstellungen bleiben in ihrem Browser. Auf dem Server gibt es genau ein Konto, den Admin aus der ENV, und der Adminbereich ist nur aus festgelegten Netzen erreichbar. Es gibt keine Datenbank, kein SSO und keine Anbindung an weitere Dienste.

## 2. Begriffe

| Begriff | Bedeutung |
| --- | --- |
| MA | Mitarbeitende, normale Benutzerinnen und Benutzer, ohne Anmeldung |
| Admin | das eine Konto aus `ADMIN_USERNAME`/`ADMIN_PASSWORD` |
| Kategorie | Gruppe von Links, z. B. "Business-Systeme" |
| Statusmeldung | Meldung mit Schweregrad, optional zeitgesteuert |
| Einstellungen | persönliche Einstellungen einer Person, nur im Browser gespeichert (localStorage) |
| Sicherung | Export der persönlichen Einstellungen als JSON-Datei |

## 3. Rollen und Berechtigungen

| Funktion | MA | Admin |
| --- | --- | --- |
| Startseite ansehen, suchen, Links öffnen | ja, ohne Anmeldung | ja |
| Persönliche Einstellungen (Name, Sprache, Suchmaschine, Layout, Favoriten, eigene Links) | ja, im eigenen Browser | ja |
| Adminbereich | nein | ja, nach Anmeldung und nur aus erlaubten IP-Bereichen |

Es gibt keine Benutzerverwaltung. Wer den Adminbereich nutzen darf, entscheidet allein die Kenntnis des Admin-Passworts zusammen mit der IP-Beschränkung.

## 4. Funktionale Anforderungen

### 4.1 Onboarding

Beim ersten Aufruf in einem Browser (keine gespeicherten Einstellungen) erscheint eine kurze Willkommensseite:

- **Sprache:** vorausgewählt ist "Automatisch" mit der erkannten Browsersprache. Eine Änderung wirkt sofort auf die Seite.
- **Name:** optional. Ohne Namen erscheint keine Begrüssung.
- **Suchmaschine:** Google, Bing, DuckDuckGo, dazu "Suche der Organisation", falls der Admin eine eigene URL-Vorlage hinterlegt hat. Vorausgewählt ist die Vorgabe des Admins.
- **"Los geht's"** speichert die Auswahl und zeigt die Startseite.
- **"Oder eine Sicherung importieren"** übernimmt eine zuvor exportierte Sicherung (z. B. auf einem neuen Gerät).

Alle Angaben lassen sich später in den Einstellungen ändern.

Der Admin kann das Onboarding abschalten (`features.onboarding`, Standard an). Dann erscheint beim ersten Besuch sofort die Startseite mit Standardwerten: Sprache automatisch, keine Begrüssung, Suchmaschine gemäss Vorgabe des Admins. Gespeichert wird erst, wenn die Person etwas ändert.

### 4.2 Startseite

- **Kopfbereich:** Logo (hell/dunkel getrennt möglich), Titel und Untertitel (beide optional), Begrüssung mit Namen ("Guten Morgen, Anna", nur wenn ein Name gesetzt ist), optional Datum und Uhrzeit. Rechts der Knopf "Einstellungen".
- **Suche:**
  - Grosses Suchfeld, beim Laden fokussiert.
  - Enter sucht mit der gewählten Suchmaschine. Die Suche läuft direkt im Browser, der Server sieht die Suchbegriffe nicht.
  - Während der Eingabe erscheinen passende interne Links (Titel, Beschreibung, Stichworte) als Vorschläge. Pfeiltasten wählen aus, Enter öffnet den Link.
  - **Startseite als Suchmaschine:** `/?q=<Begriff>` öffnet die Startseite mit dem Begriff im Suchfeld. Heisst ein Link genau so (Gross-/Kleinschreibung und Akzente egal), öffnet er sich direkt. Passt kein Link und ist die Suchmaschine erreichbar, geht die Suche dorthin weiter, sonst zeigt die Seite die passenden Links. Weitergeleitet wird ohne Verlaufseintrag, "Zurück" landet also nicht wieder auf der Suche. Das Onboarding erscheint dabei nicht. Browser finden die Suchmaschine über `/opensearch.xml` (OpenSearch, Adressen aus `PUBLIC_URL`), Vorschläge für die Adressleiste liefert `/api/public/suggest?q=` (Link-Titel, nach IP-Bereich gefiltert). Einrichtung in Edge: [docs/edge-policy.md](docs/edge-policy.md).
  - Ist die Suchmaschine nicht erreichbar, durchsucht das Feld nur die Links: Platzhalter "Links durchsuchen", Enter öffnet den ersten Treffer, ohne Treffer erscheint "Keine passenden Links". Geprüft wird im Browser mit einer Anfrage an den Suchserver (`/favicon.ico`, Zeitlimit 4 Sekunden), beim Laden, bei Netzwechsel und beim Zurückkehren ins Fenster (höchstens einmal pro Minute). Jede Antwort zählt, auch ein 404. Läuft die Startseite über `https` und die eigene Suchmaschine über `http`, verbietet der Browser die Prüfung, die Suche gilt dann als erreichbar.
- **Statussektion:**
  - Zeigt aktive Meldungen, sortiert nach Schweregrad (Störung > Warnung > Wartung > Info > Behoben), danach angeheftet, danach nach Datum.
  - Schweregrade: `outage` (Störung, rot), `warning` (gelb), `maintenance` (blau), `info` (neutral), `resolved` (grün).
  - Geplante Meldungen erscheinen erst ab ihrem Beginn, abgelaufene verschwinden automatisch.
  - Störungen sind nie wegklickbar. Andere Meldungen können MA ausblenden, wenn der Admin das erlaubt. Ausgeblendete Meldungen merkt sich der Browser.
  - Die Sektion aktualisiert sich alle 60 Sekunden ohne Neuladen.
  - Ohne aktive Meldungen erscheint ein dezenter Hinweis "Alle Systeme in Betrieb" (abschaltbar). Ist eine Warnung oder Wartung aktiv und nur ausgeblendet, erscheint er nicht.
- **Links:** Kategorien als Karten, Links als Liste oder Kacheln, jeweils mit Icon (eigenes Bild, Icon aus der eingebauten Bibliothek, Emoji oder Bild-URL, sonst Favicon der Zieldomain bzw. Initialen), Titel und optionaler Beschreibung. Kategorien haben optional ein eigenes Bild, ein Emoji oder ein Bibliotheks-Icon.
- **Sichtbarkeit nach IP:** Ein Link oder eine ganze Kategorie kann auf IP-Bereiche beschränkt werden (4.9). Links, die für die eigene IP nicht gelten, liefert der Server gar nicht erst aus. Kategorien, die dadurch leer würden, entfallen ebenfalls.
- **Favoriten:** Links lassen sich mit einem Stern markieren und erscheinen in der Sektion "Favoriten".
- **Eigene Links:** MA können eigene Links ergänzen (falls vom Admin erlaubt).

### 4.3 Einstellungen

Der Knopf "Einstellungen" öffnet ein Seitenpanel. Änderungen wirken sofort und werden im Browser gespeichert (localStorage, Schlüssel `enterpage.prefs`). Der Server erhält davon nichts.

- **Persönlich:** Name, Sprache, Suchmaschine.
- **Layout** (falls vom Admin erlaubt): Farbschema (System, Hell, Dunkel), Dichte, Liste oder Kacheln, Spalten (Auto, 2, 3, 4), Begrüssung und Uhr ein/aus, Reihenfolge und Sichtbarkeit der Sektionen und Kategorien. Die Statussektion lässt sich während einer Störung nicht ausblenden. "Layout auf Standard zurücksetzen" übernimmt das Standard-Layout des Admins.
- **Eigene Links** hinzufügen und entfernen.
- **Sicherung:**
  - "Sicherung herunterladen" speichert alle Einstellungen als JSON-Datei (`enterpage-einstellungen-JJJJ-MM-TT.json`).
  - "Sicherung importieren" liest eine solche Datei ein, prüft sie (Format, Version, Grössen) und ersetzt die aktuellen Einstellungen.
- **Alle Einstellungen löschen** setzt den Browser zurück, danach erscheint wieder das Onboarding.

Blockiert der Browser die lokale Speicherung, weist die Seite darauf hin. Die Einstellungen gelten dann nur bis zum Neuladen.

### 4.4 Mehrsprachigkeit

- Sprachen: Deutsch (Schweiz), Französisch, Italienisch, Englisch.
- Standard ist die erste unterstützte Sprache aus den Browsereinstellungen, sonst Englisch. Die Person kann eine andere Sprache wählen.
- Übersetzt werden alle Texte der Oberfläche inkl. Adminbereich, Datums- und Zeitformate (z. B. "13.30 Uhr", "13h30", "13:30").
- Inhalte des Admins (Titel, Links, Meldungen, Fusszeile) erscheinen in allen Sprachen so, wie sie erfasst sind. Leere Felder für Platzhalter der Suche und Browser-Tab-Titel zeigen einen übersetzten Standardtext.
- Die Texte liegen in `web/src/i18n/`. Deutsch ist die Quelle, fehlende Übersetzungen erkennt der Typecheck.

### 4.5 Offline-Betrieb

Ist der Server nicht erreichbar (Netzwerkfehler oder Serverfehler), zeigt die Seite die zuletzt geladene Version weiter an:

- Ein Service Worker (`/sw.js`, nur im Produktions-Build) hält die App selbst vor: Seite, JavaScript, CSS und Logos. Damit öffnet sich die Startseite auch, wenn der Server beim Öffnen eines neuen Tabs nicht antwortet. API-Daten liefert der Service Worker nie aus dem Cache.
- Die Seite speichert nach jedem erfolgreichen Laden die Konfiguration im Browser (localStorage, Schlüssel `enterpage.offline`).
- Offline erscheint oben der Hinweis "Server nicht erreichbar" mit dem Zeitpunkt. Links, Favoriten, eigene Links, Suche und alle persönlichen Einstellungen funktionieren weiter.
- Die Statussektion ist offline ausgeblendet, auch der Hinweis "Alle Systeme in Betrieb", weil der aktuelle Stand unbekannt ist.
- Die Seite versucht es alle 20 Sekunden erneut (sofort, wenn das Gerät wieder online ist oder der Tab sichtbar wird) und wechselt ohne Neuladen zurück in den Normalbetrieb.
- Fällt der Server bei offener Seite aus, wird das beim nächsten Abruf der Meldungen erkannt (spätestens nach 60 Sekunden).
- Ohne gespeicherte Version (allererster Aufruf) erscheint nur die Meldung, dass die Startseite nicht geladen werden konnte.
- Der Adminbereich ist vom Offline-Betrieb ausgenommen.

### 4.6 Easter Eggs

Kleine Überraschungen, rein im Browser, ohne Netzwerkzugriff. Der Admin kann sie unter "Layout und Funktionen" abschalten (`features.easterEggs`, Standard an). Bei "reduzierter Bewegung" im Betriebssystem erscheinen nur die Texte, keine Animationen. Während einer Störung laufen keine automatischen Effekte.

| Auslöser | Wirkung |
| --- | --- |
| Konami-Code (↑ ↑ ↓ ↓ ← → ← → B A) | Konfetti und ein Spruch |
| Suche `do a barrel roll` | die Seite dreht sich einmal |
| Suche `let it snow` | Schneefall |
| Suche `follow the white rabbit` | grüner Zeichenregen, Klick oder Esc beendet ihn |
| Suche `konfetti`, `confetti`, `coriandoli` | Konfetti |
| Suche `sudo make me a sandwich`, `enterpage`, `42` | ein Spruch |
| Fünf schnelle Klicks auf die Uhr | Uhrzeit 30 Sekunden in römischen Zahlen |
| 13.37 Uhr | 😎 neben der Uhr |
| 1. August, 24. bis 26.12., 31.12., 1.1. | passende Begrüssung, einmal pro Tag Konfetti (am 1. August rot-weiss) bzw. Schnee |
| Freitag ab 15 Uhr | Begrüssung "Schönes Wochenende" |
| Entwicklertools | kurzer Gruss in der Konsole |

Suchauslöser greifen nur bei exakt diesem Text, damit normale Suchen nicht abgefangen werden.

### 4.7 Adminbereich

Erreichbar unter `/admin`, nur aus erlaubten IP-Bereichen (4.8). Dort meldet sich der Admin mit Benutzername und Passwort aus der ENV an. Bereiche:

1. **Branding:** Titel (optional, z. B. wenn das Logo den Namen schon zeigt), Untertitel, Browser-Tab-Titel, Akzentfarbe, Begrüssung und Uhr erlauben, Logo hell, Logo dunkel (PNG, SVG, JPG, WebP, max. 512 KB), Fusszeile.
2. **Suche:** Suchfeld an/aus, vorgegebene Suchmaschine bzw. eigene URL-Vorlage mit `{query}`, Platzhalter, neuer Tab, Linkvorschläge an/aus.
3. **Links:** Kategorien und Links anlegen, bearbeiten, sortieren, löschen, zwischen Kategorien verschieben. Felder: Titel, URL (nur `http`/`https`), Beschreibung, Icon, Stichworte, neuer Tab, "Nur sichtbar für" und "Ausgeblendet für" (IP-Bereiche, 4.9). Links und Kategorien mit Bereichen sind in der Liste mit "IP" markiert. Kategorien bearbeitet man über einen eigenen Dialog (Titel, Icon, IP-Bereiche). Für Icons gibt es eine durchsuchbare Bibliothek (gut 200 Icons von Lucide, Suche mit englischen Begriffen), gespeichert als `lib:<name>`. Die Icons sind ins Frontend eingebaut, es gibt keine Anfrage an Dritte.
   - **Eigene Bilder:** Für Links und Kategorien lässt sich ein Bild hochladen, aus der Zwischenablage einfügen oder auf das Icon-Feld ziehen (alles, was der Browser anzeigen kann: PNG, JPG, GIF, WebP, SVG, ICO, AVIF). Der Browser des Admins verkleinert es auf höchstens 128 × 128 px (SVG wird auf 128 px gerendert, kleinere Rasterbilder bleiben gleich gross) und kodiert es als WebP oder PNG, je nachdem, was kleiner ist. Der Server nimmt nur PNG und WebP bis 256 KB und 512 × 512 px an, prüft den Inhalt und speichert unter dem SHA-256-Hash (`img:<id>`). Ausgeliefert wird mit `Cache-Control: immutable`, der Service Worker hält die Bilder auch offline bereit. So gibt es keine native Bildbibliothek auf dem Server.
   - **Favicon holen:** Bei Links holt der Server das Icon der eingegebenen Adresse: zuerst die `<link rel="icon">`/`apple-touch-icon`-Angaben der Seite (SVG und grösste Angabe zuerst), dann `/favicon.ico`. Zeigt die Adresse direkt auf ein Bild, wird dieses genommen. Das Ergebnis läuft durch denselben Ablauf wie ein Upload. Der Server holt nur `http`/`https`, mit Zeitlimit (6 Sekunden) und Grössenlimit, und nur für den angemeldeten Admin. Das klappt auch für interne Seiten, die der Browser der Mitarbeitenden wegen Cross-Origin-Regeln oft nicht als Favicon laden kann. Interne Zertifikate: CA über `NODE_EXTRA_CA_CERTS` einbinden.
   - **Aufräumen:** Nach jedem Speichern und Import löscht der Server Bilder, die keine Kategorie und kein Link mehr nutzt und die älter als 24 Stunden sind.
   - **Verschieben:** Links lassen sich per Drag & Drop innerhalb einer Kategorie und in andere Kategorien ziehen (auf einen Link: davor oder danach, auf den Rest der Kategorie: ans Ende), Kategorien über den Griff im Kopf. Ohne Maus: Pfeile für die Reihenfolge und das Menü "In Kategorie verschieben".
4. **Statusmeldungen:** alle Meldungen (aktiv, geplant, beendet), anlegen mit Vorschau, bearbeiten, "Behoben" (zeigt die Meldung 4 Stunden grün), "Beenden", löschen.
5. **Layout und Funktionen:** Standard-Layout, Layout-Anpassung erlauben, eigene Links erlauben, "Alle Systeme in Betrieb" an/aus, Onboarding an/aus, Easter Eggs an/aus.
6. **Zugriff:** erlaubte IP-Adressen und Bereiche für den Adminbereich (4.8).
7. **Import und Export:** Konfiguration und Meldungen als JSON (Backup, Übertrag von Test nach Produktion). Logos und die IP-Bereiche des Adminbereichs sind nicht enthalten, die IP-Bereiche der Links und die eigenen Icons (Base64 im Feld `icons`) schon.

Gleichzeitige Änderungen werden über eine Revisionsnummer erkannt: wer mit veralteter Revision speichert, erhält HTTP 409 und muss neu laden.

### 4.8 IP-Beschränkung für den Adminbereich

- Gilt für die Seite `/admin` und alle Pfade unter `/api/admin` inkl. Anmeldung. Aus anderen Netzen antwortet der Server mit 404, als gäbe es den Bereich nicht. Die Startseite bleibt überall erreichbar.
- Einträge: einzelne Adressen oder CIDR-Bereiche, IPv4 und IPv6, z. B. `10.0.0.0/8`, `192.168.1.20`, `2001:db8::/32`. Leere Liste: keine Beschränkung.
- Pflege im Adminbereich unter "Zugriff". Die eigene aktuelle IP-Adresse wird angezeigt und lässt sich mit einem Klick übernehmen.
- Schutz vor Aussperrung: Eine Liste, welche die eigene IP-Adresse nicht enthält, wird abgelehnt (HTTP 422).
- `ADMIN_ALLOWED_IPS` in der ENV hat Vorrang. Ist die Variable gesetzt, ist die Liste im Adminbereich nur lesbar. Das ist auch der Notzugang, falls sich jemand ausgesperrt hat.
- Die Client-IP stammt aus der TCP-Verbindung. Hinter einem Reverse Proxy (Azure Container Apps) wird `X-Forwarded-For` nur für die konfigurierte Anzahl Proxies ausgewertet (`TRUST_PROXY`). So können Clients ihre IP nicht über einen eigenen Header fälschen.
- Ist die Datei mit den Bereichen beschädigt, gilt nur `127.0.0.1` (sicherer Zustand, Notzugang über `ADMIN_ALLOWED_IPS`).

### 4.9 Sichtbarkeit von Kategorien und Links nach IP-Bereich

- Jede Kategorie und jeder Link hat zwei optionale Listen mit IP-Adressen oder CIDR-Bereichen (Format wie 4.8):
  - **Nur sichtbar für** (`includeRanges`): Ist die Liste gesetzt, sehen die Kategorie bzw. den Link nur Clients aus diesen Bereichen.
  - **Ausgeblendet für** (`excludeRanges`): Clients aus diesen Bereichen sehen sie nie, auch wenn sie in der ersten Liste liegen.
  - Ein Link ist nur sichtbar, wenn seine Kategorie und er selbst sichtbar sind.
  - Beide leer: für alle sichtbar.
- Gefiltert wird auf dem Server in `/api/public/home` anhand der Client-IP (gleiche Ermittlung wie 4.8, hinter einem Reverse Proxy also `TRUST_PROXY` setzen). Die Bereiche selbst erreichen die Startseite nicht. Die Antwort trägt `Cache-Control: private`.
- Ungültige Einträge lehnt der Server beim Speichern und beim Import mit HTTP 400 ab.
- Das ist eine Frage der Übersicht, keine Zugriffskontrolle: Wer die URL kennt, kann sie trotzdem öffnen. Der Offline-Stand im Browser zeigt die Links des Netzes, in dem die Seite zuletzt geladen wurde.

## 5. Nicht-funktionale Anforderungen

| Thema | Anforderung |
| --- | --- |
| Performance | Erste Anzeige unter 1 s im internen Netz. Ein einziger Request (`/api/public/home`) liefert Konfiguration und aktive Meldungen. |
| Verfügbarkeit | Health-Endpoint `/healthz`. Daten als Dateien, in Azure auf einem Azure-Files-Volume. |
| Barrierefreiheit | Tastaturbedienbar, sichtbarer Fokus, ARIA-Labels, Kontrast WCAG AA in beiden Themes, `lang`-Attribut passend zur Sprache. |
| Responsiv | Ab 360 px Breite bis zu breiten Monitoren. |
| Browser | Primär Microsoft Edge, zusätzlich Chrome, Firefox, Safari. |
| Datenschutz | Die Startseite setzt keine Cookies und speichert serverseitig nichts über Personen. Name, Favoriten und Layout bleiben im Browser. Keine Tracking- oder Analysedienste. |

## 6. Sicherheit

Angriffsfläche bewusst klein:

- **Öffentlich (ohne Anmeldung, nur lesend):** `/`, `/api/public/home`, `/api/public/status`, `/api/public/suggest`, `/api/public/assets/:name`, `/api/public/icons/:id`, `/opensearch.xml`, `/healthz`. Diese Endpunkte liefern keine Admin-Namen und keine geplanten oder beendeten Meldungen.
- **Admin:** alles unter `/api/admin`, zuerst IP-Prüfung, dann Session-Prüfung. Ohne gesetztes Admin-Konto gibt es diese Endpunkte gar nicht.
- **Admin-Anmeldung:** Vergleich in konstanter Zeit, Rate-Limit 10 Versuche pro 15 Minuten und IP, Passwort mind. 12 Zeichen, Fehlversuche werden mit IP geloggt.
- **Session:** verschlüsseltes Cookie `enterpage_admin`, nur für den Pfad `/api/admin`, `HttpOnly`, `SameSite=Strict`, `Secure` immer bei einer `https`-`PUBLIC_URL` (Adminbereich dann nur über HTTPS), sonst sobald der Request selbst über HTTPS kommt. Standard 8 Stunden. Kein serverseitiger Session-Store.
- **CSRF:** Schreibende Requests prüfen zusätzlich `Origin` bzw. `Sec-Fetch-Site`. Erlaubt sind die Origin aus `PUBLIC_URL` und die Adresse, unter der die Seite aufgerufen wurde (`Host`-Header). So funktioniert die Seite auch über IP-Adresse oder einen zweiten DNS-Namen.
- **Header:** Helmet mit Content-Security-Policy (keine Inline-Skripte, keine fremden Skripte), `frame-ancestors 'none'`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS bei HTTPS.
- **Eingaben:** Validierung mit Zod. URLs nur `http:`/`https:`. Meldungstexte als reiner Text, URLs werden verlinkt. Sicherungen der MA werden im Browser gegen das Schema geprüft.
- **Logos:** Typprüfung über Magic Bytes, SVGs mit restriktiver CSP ausgeliefert.
- **Abhängigkeiten:** zur Laufzeit nur Fastify mit vier offiziellen Plugins (Helmet, Rate-Limit, Secure-Session, Static) und Zod. `npm audit` (ab Schweregrad hoch) bricht die CI ab, Updates laufen automatisch (Kapitel 12).
- **Secrets** (`ADMIN_PASSWORD`, `SESSION_SECRET`) nur aus der ENV bzw. Container-App-Secrets, nie im Repository.
- Der Container läuft als Nicht-Root-Benutzer.

Hinweis: Die Startseite ist absichtlich ohne Anmeldung erreichbar. Wer die Linkliste nicht im Internet zeigen will, betreibt die App mit internem Ingress (VNet) oder schränkt den Ingress der Container App auf Firmen-IPs ein.

## 7. Architektur

```
Edge (MA) ──HTTPS──> Azure Container Apps (Ingress, TLS)
                         │
                         ▼
                 enterpage Container (Node.js 24)
                 ├─ öffentlich: Startseite, /api/public, /healthz
                 ├─ /admin, /api/admin (IP-Bereiche + Admin-Session)
                 └─ statisches Frontend (React, Vite-Build)
                         │
                         ▼
                 Azure Files (Volume /data)
                 config.json, status.json, access.json, assets/*

Persönliche Einstellungen und Offline-Kopie: nur im Browser (localStorage)
App-Dateien für den Offline-Betrieb: Service Worker (Cache Storage)
```

### 7.1 Technologie

| Schicht | Wahl | Begründung |
| --- | --- | --- |
| Server | Node.js 24, TypeScript, Fastify 5 | schlank, gute offizielle Plugins |
| Validierung | Zod | gemeinsame Schemas für Server und Browser |
| Frontend | React 19, Vite, CSS-Variablen | kein UI-Framework nötig, kleines Bundle |
| Speicher | JSON-Dateien in `DATA_DIR` | keine Datenbank, Backup durch Kopieren |
| Container | Multi-Stage Dockerfile, `node:24-alpine`, `apk upgrade` beim Build | kleines Image, Nicht-Root, OS-Patches |

### 7.2 Speicher

Dateien unter `DATA_DIR` (Standard `./data`, im Container `/data`). Schreiben erfolgt atomar (temporäre Datei, dann umbenennen).

| Datei | Inhalt | öffentlich |
| --- | --- | --- |
| `config.json` | Branding, Suche, Kategorien und Links, Funktionen, Standard-Layout, Revision | ja (ohne `updatedBy`) |
| `status.json` | Statusmeldungen | nur aktive, ohne Admin-Namen |
| `access.json` | erlaubte IP-Bereiche für den Adminbereich | nein |
| `assets/logo-light`, `assets/logo-dark` | Logos inkl. Content-Type | ja |
| `icons/<id>` | eigene Icons (PNG/WebP, Name = Hash des Inhalts) | ja |

Konfiguration, Meldungen und IP-Bereiche werden 10 Sekunden gecacht (`CACHE_TTL_SECONDS`).

### 7.3 Datenmodell (gekürzt)

```ts
SiteConfig {
  revision: number
  branding: { title, subtitle, pageTitle, accentColor, showGreeting, showClock, footerText, hasLogoLight, hasLogoDark }
  search: { enabled, provider: 'google'|'bing'|'duckduckgo'|'custom', urlTemplate, placeholder, openInNewTab, suggestLinks }
  categories: [{ id, title, icon?, includeRanges[], excludeRanges[], links: [{ id, title, url, description?, icon?, keywords[], openInNewTab, includeRanges[], excludeRanges[] }] }]
  // icon: Emoji, https-Bild-URL (nur Links), "lib:<name>" aus der Icon-Bibliothek oder "img:<id>" (eigenes Bild)
  features: { allowCustomLayout, allowPersonalLinks, showAllClear, onboarding, easterEggs }
  defaultLayout: UserLayout
  updatedAt, updatedBy
}

StatusMessage {
  id, severity: 'outage'|'warning'|'maintenance'|'info'|'resolved',
  title, body, service?, startsAt?, endsAt?, pinned, dismissible,
  createdAt, createdBy, updatedAt, updatedBy
}

AdminAccess { allowedRanges: string[] }

// nur im Browser
UserPrefs {
  name: string                       // leer: keine Begrüssung
  language: 'auto'|'de'|'fr'|'it'|'en'
  search: 'default'|'google'|'bing'|'duckduckgo'|'custom'
  layout?: UserLayout                // leer: Standard-Layout des Admins
  favorites: linkId[]
  personalLinks: [{ id, title, url }]
  dismissedStatus: statusId[]
}

UserBackup { app: 'enterpage', kind: 'user-settings', version: 1, exportedAt, prefs: UserPrefs }
```

### 7.4 API

| Methode | Pfad | Zugriff | Zweck |
| --- | --- | --- | --- |
| GET | `/healthz` | öffentlich | Health-Check |
| GET | `/api/public/home` | öffentlich | Konfiguration und aktive Meldungen |
| GET | `/api/public/status` | öffentlich | aktive Meldungen (Polling) |
| GET | `/api/public/assets/:name` | öffentlich | Logo |
| GET | `/api/public/icons/:id` | öffentlich | eigenes Icon (unveränderlich, ein Jahr gecacht) |
| GET | `/api/public/suggest?q=` | öffentlich | Vorschläge für die Adressleiste (OpenSearch-Format) |
| GET | `/opensearch.xml` | öffentlich | Startseite als Suchmaschine für Browser |
| POST | `/api/admin/login` | IP, Rate-Limit | Admin-Anmeldung |
| POST | `/api/admin/logout` | IP | Abmelden |
| GET | `/api/admin/me` | IP, Admin | Session prüfen |
| GET/PUT | `/api/admin/config` | IP, Admin | Konfiguration |
| GET/POST | `/api/admin/status` | IP, Admin | alle Meldungen / neue Meldung |
| PUT/DELETE | `/api/admin/status/:id` | IP, Admin | Meldung ändern / löschen |
| PUT/DELETE | `/api/admin/assets/:name` | IP, Admin | Logo hochladen / entfernen |
| POST | `/api/admin/icons` | IP, Admin | eigenes Icon hochladen (PNG/WebP) |
| POST | `/api/admin/favicon` | IP, Admin, Rate-Limit | Icon einer Webseite holen (liefert das Rohbild) |
| GET/PUT | `/api/admin/access` | IP, Admin | IP-Bereiche lesen / speichern |
| GET | `/api/admin/export` | IP, Admin | Export als JSON |
| POST | `/api/admin/import` | IP, Admin | Import aus JSON |

## 8. Konfiguration (ENV)

| Variable | Pflicht | Standard | Beschreibung |
| --- | --- | --- | --- |
| `PORT` | nein | `8080` | HTTP-Port |
| `PUBLIC_URL` | ja (Prod) | `http://localhost:8080` | Haupt-Adresse. Die Seite funktioniert auch unter anderen Adressen. Mit `https` sendet der Server HSTS und das Admin-Cookie nur über HTTPS |
| `ADMIN_USERNAME` | für Admin | | Benutzername des Admins |
| `ADMIN_PASSWORD` | für Admin | | mind. 12 Zeichen |
| `SESSION_SECRET` | für Admin | | mind. 32 Zeichen, verschlüsselt das Admin-Cookie. Ändert sich dieser Wert, der Benutzername oder das Passwort, enden alle Sitzungen |
| `SESSION_MAX_AGE_HOURS` | nein | `8` | Dauer der Admin-Session |
| `ADMIN_ALLOWED_IPS` | nein | | kommagetrennte IPs/CIDRs, hat Vorrang vor der Liste im Adminbereich |
| `TRUST_PROXY` | nein | `0` | Anzahl vertrauenswürdiger Proxies für `X-Forwarded-For`. Hinter nginx, Caddy, Traefik oder Azure Container Apps `1`. Kommt `X-Forwarded-For` an, obwohl der Wert `0` ist, warnen Log und Adminbereich |
| `DATA_DIR` | nein | `./data` | Datenordner |
| `CACHE_TTL_SECONDS` | nein | `10` | Cache für Konfiguration, Meldungen, IP-Bereiche |
| `LOG_LEVEL` | nein | `info` | |

Ohne `ADMIN_USERNAME`/`ADMIN_PASSWORD` startet die App mit deaktiviertem Adminbereich und zeigt die vorhandene Konfiguration an.

## 9. Betrieb

- **Hosting:** Azure Container Apps, 1 Replika (bei Bedarf mehr, siehe Anleitung), HTTPS über den Ingress.
- **Image:** `ghcr.io/eliasthecactus/enterpage` aus dem Release-Workflow (alternativ eigene Azure Container Registry).
- **Speicher:** Azure-Files-Freigabe als Volume unter `/data`.
- **Secrets:** `ADMIN_PASSWORD` und `SESSION_SECRET` als Container-App-Secrets.
- **Netz:** `TRUST_PROXY=1`. Admin-Netze per "Zugriff" oder `ADMIN_ALLOWED_IPS`. Optional zusätzlich Ingress-IP-Beschränkung oder interner Ingress für die ganze App.
- **Probes:** Liveness und Readiness auf `/healthz`.
- **Logs:** JSON-Logs auf stdout, Auswertung über Log Analytics.

Schritt-für-Schritt-Anleitung: [docs/azure-deployment.md](docs/azure-deployment.md).

**Linux-Server ohne Docker:** systemd-Dienst mit gehärteter Unit (eigener Benutzer, Code nur lesbar, Daten in `/var/lib/enterpage`), davor Caddy oder nginx für HTTPS. Installation aus dem fertigen Release-Paket, ohne Build auf dem Server. Anleitung: [docs/linux-server.md](docs/linux-server.md).

**Docker auf eigenem Server:** `docker compose` mit `ghcr.io/eliasthecactus/enterpage:latest`, aktualisiert z. B. per täglichem Timer mit `docker compose pull && docker compose up -d`.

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
cp .env.example .env
npm install
npm run dev             # Vite (5173) + API (8080)
```

Startseite unter `http://localhost:5173`, Adminbereich unter `http://localhost:5173/admin` mit `admin` / `admin-lokal-123`.

Alternativ per Docker: `docker compose up --build`, danach `http://localhost:8080`.

## 12. Qualitätssicherung

- API-Tests mit Vitest (Fastify `inject`): öffentliche Endpunkte ohne Cookie, Admin-Login und Rate-Limit, CSRF, Validierung, Revisionskonflikt, Logos, eigene Icons (Upload, Favicon-Import gegen einen lokalen Testserver, Aufräumen), Verschieben von Links, Import/Export, IP-Bereiche (IPv4, IPv6, Aussperr-Schutz, ENV-Vorrang, `X-Forwarded-For` nur über `TRUST_PROXY`), Sichtbarkeit von Kategorien und Links nach IP-Bereich, Aufruf unter anderer Adresse als `PUBLIC_URL`, OpenSearch und Vorschläge, Zeitsteuerung der Meldungen.
- CI (`.github/workflows/ci.yml`) bei jedem Push und Pull Request: Typecheck (inkl. Vollständigkeit der Übersetzungen), Tests, Build, `npm audit`, Docker-Build ohne Push.

### 12.1 Releases und automatische Updates

- **Release** (`.github/workflows/release.yml`): bei einem Tag `vX.Y.Z`, jeden Montag automatisch und von Hand. Veröffentlicht das Image nach GHCR (`X.Y.Z`, `X.Y`, `latest`, amd64 und arm64, mit SBOM und Herkunftsnachweis) und ein GitHub-Release mit Linux-Paket und SHA-256.
- **Wöchentlicher Lauf:** Gibt es seit dem letzten Release neue Commits, entsteht nach grünen Tests eine neue Patch-Version. Fehlt zu einem Tag das Release, weil ein Lauf abgebrochen ist, wird es nachgeholt. Sonst wird die bestehende Version auf frischem Basisimage neu gebaut, damit OS-Patches trotzdem ankommen.
- **Dependabot** (`.github/dependabot.yml`): wöchentlich npm, GitHub Actions und Basisimage. Patch- und Minor-Updates werden nach grüner CI automatisch gemergt, Major-Updates bleiben als Pull Request offen.
- **Server:**
  - Linux ohne Docker: täglicher systemd-Timer mit Prüfsumme, Health-Check auf die neue Version und automatischem Rollback.
  - Docker: täglicher Timer mit `docker compose pull`.
  - Azure Container Apps: optionaler Job im Release-Workflow (OIDC, ohne gespeichertes Passwort).
- `/healthz` meldet die laufende Version.

## 13. Abgrenzung (nicht in Version 1)

- Synchronisation persönlicher Einstellungen zwischen Geräten (bewusst nicht: dafür gibt es die Sicherung).
- Mehrsprachige Inhalte des Admins (Links und Meldungen pro Sprache).
- Automatische Statusabfrage externer Dienste (z. B. Microsoft 365 Service Health).
- Mehrere Admin-Konten oder Rollen.
- Benachrichtigungen per Push oder E-Mail.
- Versionsverlauf der Konfiguration (heute nur Export als Backup).
