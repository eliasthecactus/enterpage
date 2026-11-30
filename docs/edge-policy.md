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

## Hinweise zur Anmeldung

- Auf Entra-joined oder hybrid-joined Geräten mit Edge-Arbeitsprofil läuft die SSO-Anmeldung ohne Klick (Primary Refresh Token).
- Ist ausschliesslich SSO konfiguriert, leitet enterpage nicht angemeldete Aufrufe direkt zu Entra ID weiter. Es erscheint keine eigene Loginseite.
- Die Session gilt standardmässig 12 Stunden (`SESSION_MAX_AGE_HOURS`) und verlängert sich bei jedem Seitenaufruf.
