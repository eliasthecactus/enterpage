# enterpage als Edge-Startseite verteilen

## Intune (Settings Catalog)

Konfigurationsprofil > Windows 10 und höher > Einstellungskatalog > Kategorie "Microsoft Edge" > "Startup, home page and new tab page":

| Einstellung | Wert |
| --- | --- |
| Configure the new tab page URL (`NewTabPageLocation`) | `https://start.<firma>.ch/` |
| Configure the home page URL (`HomepageLocation`) | `https://start.<firma>.ch/` |
| Set the new tab page as the home page (`HomepageIsNewTabPage`) | Deaktiviert |
| Show Home button on toolbar (`ShowHomeButton`) | Aktiviert |
| Action to take on startup (`RestoreOnStartup`) | Open a list of URLs (4) |
| Sites to open when the browser starts (`RestoreOnStartupURLs`) | `https://start.<firma>.ch/` |

Als "empfohlen" statt "verpflichtend" konfigurieren, wenn MA die Startseite selbst ändern dürfen sollen.

## Gruppenrichtlinie (GPO)

ADMX-Vorlagen von Microsoft Edge importieren, dann unter
`Computerkonfiguration > Administrative Vorlagen > Microsoft Edge > Start-, Home- und neue Registerkarte`
dieselben Werte setzen.

## Registry (Test auf einem einzelnen Gerät)

```reg
Windows Registry Editor Version 5.00

[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge]
"NewTabPageLocation"="https://start.<firma>.ch/"
"HomepageLocation"="https://start.<firma>.ch/"
"HomepageIsNewTabPage"=dword:00000000
"ShowHomeButton"=dword:00000001
"RestoreOnStartup"=dword:00000004

[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge\RestoreOnStartupURLs]
"1"="https://start.<firma>.ch/"
```

Kontrolle in Edge unter `edge://policy`.

## enterpage als Suchmaschine in der Adressleiste

Die Startseite kann als Suchmaschine von Edge dienen, z. B. in Netzen ohne Internet. Eine Suche in der Adressleiste öffnet dann `https://start.<firma>.ch/?q=<Begriff>`:

- Heisst ein Link genau wie der Begriff (z. B. "ERP"), öffnet er sich direkt.
- Passen andere Links, zeigt die Startseite sie mit dem Begriff im Suchfeld.
- Passt kein Link und ist die Suchmaschine erreichbar, geht die Suche dorthin weiter. Ohne Internet erscheint "Keine passenden Links".

Während der Eingabe schlägt Edge passende Link-Titel vor (`/api/public/suggest`, nach IP-Bereich gefiltert wie die Startseite).

### Als Standard-Suchmaschine (Intune oder GPO)

Kategorie "Microsoft Edge" > "Default search provider":

| Einstellung | Wert |
| --- | --- |
| Enable the default search provider (`DefaultSearchProviderEnabled`) | Aktiviert |
| Default search provider name (`DefaultSearchProviderName`) | `Startseite` |
| Default search provider search URL (`DefaultSearchProviderSearchURL`) | `https://start.<firma>.ch/?q={searchTerms}` |
| Default search provider URL for suggestions (`DefaultSearchProviderSuggestURL`) | `https://start.<firma>.ch/api/public/suggest?q={searchTerms}` |

Edge wendet diese Richtlinien nur auf verwalteten Geräten an (Domäne, Entra ID oder Intune).

```reg
[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge]
"DefaultSearchProviderEnabled"=dword:00000001
"DefaultSearchProviderName"="Startseite"
"DefaultSearchProviderSearchURL"="https://start.<firma>.ch/?q={searchTerms}"
"DefaultSearchProviderSuggestURL"="https://start.<firma>.ch/api/public/suggest?q={searchTerms}"
```

### Als zusätzliche Suchmaschine mit Kürzel

Soll Bing oder Google Standard bleiben, die Startseite mit `ManagedSearchEngines` als weitere Suchmaschine eintragen. Mit dem Kürzel `start` sucht dann `start erp` in der Adressleiste über die Startseite:

```json
[
  {
    "name": "Startseite",
    "keyword": "start",
    "search_url": "https://start.<firma>.ch/?q={searchTerms}",
    "suggest_url": "https://start.<firma>.ch/api/public/suggest?q={searchTerms}"
  }
]
```

### Von Hand

Edge findet die Startseite beim Besuch selbst (über `/opensearch.xml`). Sie erscheint dann unter `edge://settings/searchEngines` und lässt sich dort als Standard festlegen oder mit einem Kürzel versehen.

## Hinweise zu den persönlichen Einstellungen

- Die Startseite braucht keine Anmeldung. Name, Sprache, Suchmaschine, Layout, Favoriten und eigene Links speichert jeder Browser selbst (localStorage der Seite).
- Edge synchronisiert diese Daten nicht zwischen Geräten. Wer das Gerät wechselt, nimmt die Einstellungen über "Einstellungen > Sicherung" mit.
- Löscht Edge beim Beenden Cookies und Websitedaten (Richtlinie `ClearBrowsingDataOnExit` oder Einstellung der Person), gehen die Einstellungen verloren. Dann die Startseite als Ausnahme eintragen und vorher auf einem Testgerät prüfen:

| Policy | Wert |
| --- | --- |
| `SaveCookiesOnExit` | `https://<host>` |
