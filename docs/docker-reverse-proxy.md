# Docker hinter einem Reverse Proxy

Läuft enterpage als Container hinter nginx, Caddy oder Traefik, braucht die App **`TRUST_PROXY=1`**.

Ohne diese Einstellung sieht die App bei jedem Besuch nur die Adresse des Proxys (z. B. `172.18.0.2` oder `127.0.0.1`), nicht die des Geräts. Dann greifen die IP-Bereiche nicht:

- Kategorien und Links mit "Nur sichtbar für" bleiben für alle unsichtbar.
- "Ausgeblendet für" blendet nie etwas aus (oder für alle, wenn der Proxy selbst im Bereich liegt).
- Die IP-Beschränkung des Adminbereichs prüft die Adresse des Proxys.

Der Adminbereich zeigt unter "Links" und "Zugriff", welche Adresse der Server sieht, und warnt, wenn ein Proxy die echte Adresse mitschickt, `TRUST_PROXY` aber `0` ist. Zusätzlich steht beim ersten solchen Request eine Warnung im Log.

## Container

```yaml
services:
  enterpage:
    image: ghcr.io/eliasthecactus/enterpage:latest
    environment:
      PUBLIC_URL: https://start.<firma>.ch
      TRUST_PROXY: "1"
      ADMIN_USERNAME: admin
      ADMIN_PASSWORD: ${ADMIN_PASSWORD}
      SESSION_SECRET: ${SESSION_SECRET}
    ports:
      - "127.0.0.1:8080:8080"   # nur für den Proxy erreichbar
    volumes:
      - enterpage-data:/data

volumes:
  enterpage-data:
```

Den Port nur auf `127.0.0.1` (oder nur im Docker-Netz des Proxys) veröffentlichen. Wer die App direkt erreicht, könnte sonst mit einem eigenen `X-Forwarded-For`-Header eine beliebige Adresse vortäuschen.

## nginx

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

`$proxy_add_x_forwarded_for` hängt die Adresse des Geräts an. enterpage liest bei `TRUST_PROXY=1` genau diesen letzten Eintrag, ein vom Gerät selbst mitgeschickter Wert davor wird ignoriert.

Caddy (`reverse_proxy`) und Traefik setzen `X-Forwarded-For` von sich aus.

## Mehrere Proxies

Steht vor nginx noch ein weiterer Proxy oder Load Balancer, der ebenfalls `X-Forwarded-For` ergänzt, `TRUST_PROXY` auf die Anzahl Proxies setzen (z. B. `2`).

## Prüfen

Im Adminbereich unter "Links" steht "Der Server sieht dich als …". Dort muss die Adresse des eigenen Geräts stehen (z. B. `192.168.50.23`), nicht die des Proxys. Verbindet sich das Gerät per IPv6, steht dort eine IPv6-Adresse: Dann braucht es auch einen IPv6-Bereich.
