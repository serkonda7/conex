# IP-Adressen

Unter **Netzwerk** stehen der Adressplan (**Subnetze**), **VLANs** und WLANs.
Die Adressen von Geräten und VMs werden an deren Anschlüssen gepflegt; Subnetze
lesen sie nur aus. Eine Adresse wird also nie doppelt eingetragen.

## VLANs

Ein VLAN gehört zu einer Firma und optional zu einem Standort. Dieselbe VLAN-ID darf
je Standort einmal vorkommen. Die Detailseite zeigt die Subnetze des VLANs und die
WLANs mit dieser VLAN-ID.

## Subnetze

Ein Subnetz (IPv4 oder IPv6) gehört zu einer Firma, optional zu einem Standort und
einem VLAN. Standorte dürfen denselben Adressraum nutzen.

- **Verschachtelung** ergibt sich allein aus dem Adressraum: `10.0.1.0/24` liegt
  automatisch in `10.0.0.0/16`.
- **Suche** nimmt auch eine IP-Adresse und findet die Subnetze, in denen sie liegt.

| Status     | Bedeutung                                                      |
| ---------- | -------------------------------------------------------------- |
| Aktiv      | in Betrieb                                                     |
| Container  | fasst kleinere Subnetze zusammen, vergibt selbst keine Adresse |
| Reserviert | geplant                                                        |
| Veraltet   | wird abgelöst                                                  |

Nur aktive Subnetze werden am Anschluss für die nächste freie IP angeboten.

### Belegung

Als belegt zählen Adressen von Anschlüssen, Reservierungen, das Gateway, DHCP- und
reservierte Bereiche sowie kleinere Subnetze. Netz- und Broadcast-Adresse zählen
nicht zu den nutzbaren Adressen.

### Bereiche

| Art        | Wirkung                                             |
| ---------- | --------------------------------------------------- |
| DHCP       | Pool des DHCP-Servers, wird nicht vergeben          |
| Statisch   | hier wird die nächste freie IP zuerst gesucht       |
| Reserviert | wird nicht vergeben                                 |

Bereiche eines Subnetzes überschneiden sich nicht.

### Reservierungen

Eine Reservierung hält eine Adresse ohne Anschluss frei. Mit MAC-Adresse ist sie eine
DHCP-Reservierung; hat ein Anschluss diese MAC-Adresse, wird sein Gerät angezeigt.

### Hinweise

| Hinweis                    | Bedeutung                                                      |
| -------------------------- | -------------------------------------------------------------- |
| Doppelt                    | mehrere Anschlüsse, oder für eine andere MAC-Adresse reserviert |
| Statisch im DHCP-Bereich   | statische Adresse ohne Reservierung im Pool                    |
| Netz- oder Broadcast-Adresse | keinem Gerät zuweisbar                                       |
| Andere Präfixlänge         | am Anschluss steht eine andere als im Subnetz                  |

## Nächste freie IP

Am Anschluss eines Geräts oder einer VM bei IP **Statisch** ein Subnetz unter
**Nächste freie IP** wählen: die Adresse wird mit Präfix eingetragen. Gespeichert
und damit belegt ist sie erst mit dem Anschluss.
