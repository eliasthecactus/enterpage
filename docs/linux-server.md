# Betrieb auf einem Linux-Server ohne Docker

enterpage läuft als normaler systemd-Dienst mit Node.js. Jedes GitHub-Release enthält ein fertiges Paket (`enterpage-X.Y.Z.tar.gz`), auf dem Server muss nichts gebaut werden. Ein Timer holt neue Versionen automatisch, prüft sie und rollt bei Problemen zurück.

Geschrieben für Debian 12/13 und Ubuntu 24.04, andere Distributionen mit systemd funktionieren analog. Das Update-Skript ist mit Testpaketen geprüft (Installation, Rollback, falsche Prüfsumme, Aufräumen), die Anleitung als Ganzes noch nicht auf einem echten Server.

## Aufbau

| Pfad | Inhalt | gehört |
| --- | --- | --- |
| `/opt/enterpage/releases/X.Y.Z/` | entpackte Releases (Code, nur lesbar für den Dienst) | root |
| `/opt/enterpage/current` | Symlink auf das aktive Release | root |
| `/var/lib/enterpage/` | Daten: `config.json`, `status.json`, `access.json`, Logos | enterpage |
| `/etc/enterpage/enterpage.env` | Konfiguration der App (Admin-Passwort usw.) | root, lesbar für enterpage |
| `/etc/enterpage/update.env` | Einstellungen für die automatischen Updates | root |
| `/usr/local/sbin/enterpage-update` | Update-Skript | root |

## 1. Node.js 24 installieren

Über das offizielle Paketquellen-Repository von NodeSource, damit Node später über die normalen Systemupdates gepatcht wird:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh
less /tmp/nodesource_setup.sh          # vor dem Ausführen ansehen
sudo bash /tmp/nodesource_setup.sh
sudo apt-get install -y nodejs
node --version                          # v24.x
```

## 2. Benutzer und Verzeichnisse

```bash
sudo useradd --system --home-dir /var/lib/enterpage --shell /usr/sbin/nologin enterpage
sudo install -d -m 0755 /opt/enterpage /opt/enterpage/releases
sudo install -d -m 0750 -g enterpage /etc/enterpage
```

## 3. Erstes Release herunterladen und prüfen

```bash
REPO=eliasthecactus/enterpage
VERSION=0.1.0                           # aktuelle Version siehe GitHub > Releases
cd /tmp
curl -fLO https://github.com/$REPO/releases/download/v$VERSION/enterpage-$VERSION.tar.gz
curl -fLO https://github.com/$REPO/releases/download/v$VERSION/enterpage-$VERSION.tar.gz.sha256
sha256sum -c enterpage-$VERSION.tar.gz.sha256
tar -xzf enterpage-$VERSION.tar.gz
```

Optional lässt sich zusätzlich die Herkunft prüfen (GitHub CLI nötig): `gh attestation verify enterpage-$VERSION.tar.gz --repo $REPO`. Damit ist belegt, dass das Paket vom Release-Workflow dieses Repositorys gebaut wurde.

Bei einem privaten Repository die Dateien im Browser herunterladen oder `gh release download v$VERSION --repo $REPO` verwenden.

## 4. Dienst, Update-Skript und Konfiguration einrichten

```bash
sudo install -m 0755 /tmp/enterpage/deploy/linux/enterpage-update.sh /usr/local/sbin/enterpage-update
sudo install -m 0644 /tmp/enterpage/deploy/linux/enterpage.service \
  /tmp/enterpage/deploy/linux/enterpage-update.service \
  /tmp/enterpage/deploy/linux/enterpage-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
```

App-Konfiguration `/etc/enterpage/enterpage.env` (Werte anpassen):

```bash
sudo tee /etc/enterpage/enterpage.env >/dev/null <<EOF
PUBLIC_URL=https://start.<firma>.ch
HOST=127.0.0.1
PORT=8080
ADMIN_USERNAME=admin
ADMIN_PASSWORD=$(openssl rand -base64 24)
SESSION_SECRET=$(openssl rand -base64 48)
# Hinter dem Reverse Proxy aus Schritt 6:
TRUST_PROXY=1
# Optional fest: ADMIN_ALLOWED_IPS=10.0.0.0/8
EOF
sudo chown root:enterpage /etc/enterpage/enterpage.env
sudo chmod 0640 /etc/enterpage/enterpage.env
sudo grep ADMIN_PASSWORD /etc/enterpage/enterpage.env    # Passwort sicher ablegen
```

Update-Einstellungen:

```bash
sudo install -m 0600 /tmp/enterpage/deploy/linux/update.env.example /etc/enterpage/update.env
sudo nano /etc/enterpage/update.env                       # ENTERPAGE_REPO setzen
```

## 5. Installieren und starten

Das Update-Skript installiert auch die erste Version. Es entpackt das Paket nach `/opt/enterpage/releases/`, setzt `current`, startet den Dienst und wartet, bis `/healthz` die neue Version meldet:

```bash
sudo systemctl enable enterpage
sudo enterpage-update --from-file /tmp/enterpage-$VERSION.tar.gz
sudo systemctl enable --now enterpage-update.timer
rm -rf /tmp/enterpage /tmp/enterpage-$VERSION.tar.gz*
```

Kontrolle:

```bash
systemctl status enterpage
curl -s http://127.0.0.1:8080/healthz          # {"ok":true,"version":"..."}
journalctl -u enterpage -f
```

## 6. Reverse Proxy mit HTTPS

enterpage lauscht nur auf `127.0.0.1:8080`. Davor gehört ein Reverse Proxy für HTTPS. `TRUST_PROXY=1` sorgt dafür, dass die App die echte Client-IP aus `X-Forwarded-For` liest (wichtig für die IP-Bereiche des Adminbereichs).

**Caddy** (holt Zertifikate selbst), `/etc/caddy/Caddyfile`:

```
start.<firma>.ch {
    reverse_proxy 127.0.0.1:8080
}
```

**nginx**:

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name start.<firma>.ch;
    ssl_certificate     /etc/ssl/certs/start.pem;
    ssl_certificate_key /etc/ssl/private/start.key;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Läuft kein Proxy davor (nicht empfohlen), `TRUST_PROXY=0` setzen und `HOST=0.0.0.0`.

## 7. Automatische Updates

Zwei Ebenen halten den Server aktuell:

1. **enterpage selbst:** `enterpage-update.timer` prüft täglich um 04.00 Uhr (mit bis zu 45 Minuten Zufallsverzögerung), ob es ein neues Release gibt. Das Skript
   - lädt Paket und Prüfsumme und vergleicht sie,
   - entpackt in ein neues Verzeichnis unter `releases/`,
   - schaltet `current` um und startet den Dienst neu,
   - wartet bis zu 60 Sekunden, bis `/healthz` die neue Version meldet,
   - schaltet sonst auf die vorherige Version zurück,
   - aktualisiert sich selbst aus dem neuen Release und behält die letzten drei Versionen.
2. **System und Node.js:** über `unattended-upgrades`, inklusive der NodeSource-Quelle. Den genauen Namen der Quelle zeigt `apt-cache policy nodejs` (Wert `o=` in der Zeile von `deb.nodesource.com`):

```bash
sudo apt-get install -y unattended-upgrades needrestart
apt-cache policy nodejs                          # o=<Name> der NodeSource-Quelle ablesen
sudo tee /etc/apt/apt.conf.d/51enterpage-upgrades >/dev/null <<'EOF'
Unattended-Upgrade::Origins-Pattern {
        "origin=<Name aus apt-cache policy>";
};
EOF
sudo dpkg-reconfigure -plow unattended-upgrades
sudo unattended-upgrade --dry-run --debug 2>&1 | grep -i node   # prüfen, ob nodejs erfasst ist
```

`needrestart` startet Dienste neu, deren Programme ersetzt wurden, also auch enterpage nach einem Node-Update.

Nützliche Befehle:

```bash
systemctl list-timers enterpage-update.timer    # nächster Lauf
sudo systemctl start enterpage-update           # jetzt prüfen
journalctl -u enterpage-update                  # Protokoll der Updates
sudo enterpage-update --force                   # neueste Version neu installieren
```

Manuell auf eine ältere Version zurück:

```bash
ls /opt/enterpage/releases
sudo ln -sfn releases/<version> /opt/enterpage/current && sudo systemctl restart enterpage
```

Der Timer installiert beim nächsten Lauf wieder die neueste Version. Um das zu verhindern, vorher `sudo systemctl disable --now enterpage-update.timer`.

## Backup

Alles Wichtige liegt in `/var/lib/enterpage` und `/etc/enterpage`. Diese beiden Ordner in die normale Serversicherung aufnehmen. Zusätzlich lohnt sich ab und zu ein Export im Adminbereich unter "Import und Export".
