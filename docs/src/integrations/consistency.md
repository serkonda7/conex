# Datenabgleich der Integrationen

conex vergleicht seine Daten mit denen der letzten Synchronisierung aus den
externen Systemen (**TANSS**, **Octoja**, **UniFi** und **Microsoft 365**) und listet jede
Abweichung als *Befund*. Die Seite **Integrationen** zeigt die Befunde aller Integrationen
für den ausgewählten Mandantenkontext und lädt sich neu, wenn der Kontext gewechselt wird.

## Seite „Integrationen“

- Die **Kacheln** oben zeigen je Integration die Zahl der Befunde und den Stand der Daten.
  Ein Klick filtert die Liste.
- **Befunde** listet jedes Objekt mit seinen Befunden aus allen Integrationen; behoben wird
  direkt in der Zeile. Ohne ausgewählten Mandanten steht hier die Zahl der Befunde je
  Mandant.
- **Verknüpfungen** zeigt zu jedem Objekt sein Gegenstück in jeder Integration, zunächst nur
  für unvollständig verknüpfte Objekte. Die Auswahl in der Zelle ändert die Verknüpfung.
- **Erledigte anzeigen** blendet fertig abgeglichene und ignorierte Objekte ein.
  Ignorierte lassen sich dort wiederherstellen.
- **Verbindungen** (Berechtigung `integrations.manage`) enthält Status, Fehler,
  Einrichtung und Einstellungen der Integrationen.

Änderungen werden sofort gespeichert. Verknüpfen, Ignorieren und Akzeptieren lassen sich
mit **Rückgängig** zurücknehmen, solange die Meldung sichtbar ist; Importe und Änderungen
im externen System nicht.

## Synchronisierung

Jede aktivierte Integration synchronisiert sich alle 30 Minuten automatisch vollständig
(alle verknüpften Mandanten), sobald der letzte vollständige Lauf 30 Minuten zurückliegt –
auch wenn dieser fehlgeschlagen ist. Im Modus `offline` entfällt das. Zusätzliche Läufe
starten auf der Seite **Integrationen**, für eine Integration über ihre Kachel, für alle
über **Alle synchronisieren**:

| Umfang                                              | Berechtigungen                                   |
| --------------------------------------------------- | ------------------------------------------------ |
| Ausgewählter Mandant                                | `edit` und `integrations.write`                  |
| Alle Mandanten, **Vollständige Synchronisierung erzwingen** (unter **Verbindungen**) | `edit` und `integrations.manage` |

- **Firmen:** bei der ersten oder einer erzwungenen vollständigen Synchronisierung alle,
  sonst nur die seit der letzten Synchronisierung geänderten. Octoja und UniFi liefern
  keine Änderungsliste; dort werden immer alle Kunden bzw. alle Konsolen (Hosts)
  abgerufen.
- **Geräte:** nur für Firmen, die mit einem Mandanten verknüpft sind (bei UniFi: Konsolen,
  die mit einem Standort verknüpft sind).
- **Tags:** alle, bei jeder Synchronisierung (nur TANSS).
- Eindeutige Gerätezuordnungen werden [automatisch verknüpft](#gerätezuordnung).

### TANSS-Zuordnung

| conex     | TANSS                     |
| --------- | ------------------------- |
| Mandant   | Firma                     |
| Gerät     | PC / Server               |
| Priorität | Tag (gleiche Bezeichnung) |

Name, Seriennummer und Aktivstatus werden einzeln miteinander verglichen;
Hersteller und Modell nicht. Die Geräte-ID vergibt conex selbst; sie wird nicht
mit TANSS abgeglichen.

Ein neues Ticket erhält den Tag, der zu seiner Priorität gehört: die Bezeichnung
`P<rank> - <name>`, z. B. `P1 - Critical` (Groß-/Kleinschreibung wird ignoriert).
Existiert dieser Tag nicht in TANSS, wird kein Ticket angelegt.

### Octoja-Zuordnung

| conex          | Octoja                          |
| -------------- | ------------------------------- |
| Mandant        | Kunde                           |
| Gerät          | Asset                           |
| Kundennummer   | externe Referenz des Kunden     |

Die Anmeldung erfolgt mit E-Mail-Adresse und Passwort eines Octoja-Benutzers ohne
Zwei-Faktor-Anmeldung. Octoja kennt in conex keine Mitarbeiter und keine Tickets; Geräte
werden nur verknüpft und verglichen, nicht in Octoja angelegt oder geändert.

### UniFi-Zuordnung

| conex    | UniFi             |
| -------- | ----------------- |
| Standort | Konsole (Host)    |
| Gerät    | Gerät der Konsole |

UniFi-Konsolen werden mit Standorten verknüpft, nicht mit Mandanten: jeder Standort mit
höchstens einer Konsole, ein Mandant also mit einer Konsole je Standort. Die Geräte
einer Konsole werden nur mit den conex-Geräten ihres Standorts abgeglichen. Die Objektart
**Standorte** ersetzt für UniFi die Mandantenebene.

Die Anmeldung erfolgt mit einem Site-Manager-API-Schlüssel aus unifi.ui.com. Ein
Organisationsschlüssel erreicht alle Konsolen der Organisation, ein persönlicher
Schlüssel nur die eigenen Konsolen. Die Basis-URL ist `https://api.ui.com`. UniFi
kennt in conex keine Mitarbeiter und keine Tickets; Geräte werden verknüpft und
verglichen, aber nicht in UniFi angelegt. Das UniFi-Modell wird mit der Artikelnummer
des conex-Gerätetyps verglichen; Groß-/Kleinschreibung, Leerzeichen und Bindestriche
werden dabei ignoriert. Fehlt die Artikelnummer, meldet der Bericht eine Abweichung,
sofern UniFi ein Modell liefert.

Bei verknüpften Geräten vergleicht der Bericht zusätzlich, welche Netzwerkports
aktiviert oder deaktiviert sind. Maßgeblich ist die Portnummer in der conex-Portliste,
auch bei umbenannten Ports. Ein Port ohne Verbindung kann aktiviert sein.
Der Vergleich berücksichtigt nur Ports, für die die Network-Anwendung über den
Cloud-Connector einen Aktivierungsstatus liefert. Die Synchronisierung ändert
keine Porteinstellungen. Eine Abweichung lässt sich mit **In conex übernehmen**
oder **In UniFi aktualisieren** beheben; in UniFi setzt conex dafür eine
Port-Überschreibung (deaktiviert) bzw. entfernt sie wieder. Würde der Port dabei
deaktiviert, zeigt die Schaltfläche ein Warnsymbol und fragt nach, wenn der Port
in conex verkabelt ist oder UniFi in den letzten 30 Tagen einen Link gesehen hat;
sonst ein Häkchen. In UniFi deaktiviert conex nie einen Port mit aktivem Link
oder den Uplink-Port des Switches; die Schaltfläche ist dann gesperrt, und conex
prüft den aktuellen Zustand vor dem Schreiben erneut bei der Konsole.

Außerdem vergleicht der Bericht die Verbindungen der Ports: Welches Gerät UniFi
an einem Port sieht (per LLDP, als Uplink eines anderen UniFi-Geräts oder als
kabelgebundener Client wie PC oder Drucker), wird
mit dem Gerät am anderen Ende des Kabels in conex verglichen, auch über
Patchfelder und PoE-Injektoren hinweg. conex erkennt einen Nachbarn als verknüpftes UniFi-Gerät
oder als Gerät mit dieser MAC-Adresse an einem Port. Kennt conex den Nachbarn
nicht, meldet der Bericht immer eine Abweichung mit dessen Namen und
MAC-Adresse. Drahtlos verbundene Geräte werden nicht verglichen. Clients zählen
nur, solange sie in UniFi aktiv sind. Sieht UniFi mehrere Clients an einem Port,
warnt der Bericht vor einem nicht verwalteten Switch dazwischen; endet das Kabel
in conex schon an einem Gerät mit mehreren Ports, entfällt die Warnung.
Nennt UniFi den Port des Nachbarn nicht, genügt das richtige Gerät. Eine
Verbindung zwischen zwei verknüpften Switches erscheint nur einmal.

**Verbindung in conex anlegen** öffnet einen Dialog mit dem Weg vom Switch-Port zum
Gerät, das UniFi sieht. **Verbinden** legt das Kabel direkt an; über **Patchfeld oder
PoE-Injektor hinzufügen** führt der Weg über weitere Geräte, und conex legt alle
fehlenden Kabel zusammen an. Vorhandene Kabel, die offen in einem Patchfeld oder
PoE-Injektor enden, gehören schon zum Weg. Nennt UniFi den Port des Nachbarn nicht und
hat das Gerät mehrere passende Ports, wählt man ihn im Dialog aus. Führt einer der
Ports in conex schon zu einem anderen Gerät, muss das Kabel zuerst von Hand entfernt
werden.

Kennt conex den Nachbarn nicht, legt **Importieren** ihn als Gerät am Mandanten und
Standort des Switches an, trägt seine MAC-Adresse am Port ein und verbindet ihn mit
dem Switch-Port. Name, Gerätetyp und Rolle werden im Dialog festgelegt. Lässt sich
der Gerätetyp nicht aus dem UniFi-Modell bestimmen, ist der eingebaute Typ
**Unbekanntes Netzwerkgerät** (Hersteller Generisch) vorausgewählt; er lässt sich
weder umbenennen noch löschen. Ein UniFi-Gerät derselben Konsole wird zugleich
verknüpft. Kein Kabel entsteht, wenn der Switch-Port schon verkabelt ist oder der
gewählte Typ mehrere Ports hat und UniFi den Port nicht nennt.

Als Seriennummer eines UniFi-Geräts gilt
seine MAC-Adresse (ohne Trennzeichen, in Großbuchstaben), wie sie Ubiquiti auf das
Gerät druckt. Fehlt sie in conex, meldet der Bericht eine Abweichung, die
**In conex übernehmen** behebt. Der Name eines Geräts kann in UniFi mit dem
conex-Wert überschrieben werden; das geschieht über den Cloud-Connector und die
Network-Anwendung der Konsole (Firmware ab 5.0.3), da die Site-Manager-API selbst nur
lesen kann. Bei zu vielen Anfragen
antwortet die API mit HTTP 429 (Rate Limit).

## Verknüpfungen

Mandanten (bei UniFi Standorte) und Geräte werden manuell oder durch die Synchronisierung mit ihrem externen
Gegenstück verknüpft. Ignorierte Objekte werden weder als fehlend noch als Vorschlag
gemeldet.

Unter **Abgeglichene Geräte** in den Einstellungen einer Integration lassen sich die
Geräterollen festlegen, deren Geräte das externe System kennt (z. B. Switch, Access Point
und Firewall für UniFi; PC und Server für Octoja). Unterrollen zählen mit. Geräte anderer
Rollen erscheinen dann weder im Abgleich noch im Bericht und werden nicht automatisch
verknüpft; bereits verknüpfte Geräte bleiben sichtbar. Ohne Auswahl werden nur
bereits verknüpfte Geräte abgeglichen.

Beim Importieren eines Geräts stehen nur diese Rollen zur Auswahl, dazu die Gerätetypen mit
einer dieser Rollen als Standardrolle, Gerätetypen ohne Standardrolle und der zum externen
Modell passende Typ. Sind keine Rollen festgelegt, stehen alle Rollen und Typen zur Verfügung.

## Befunde

Fehlt ein Objekt in conex oder extern, verknüpft **Zuordnen…** es mit einem vorhandenen, noch
nicht verknüpften Objekt der anderen Seite; fehlt es in conex, stehen auch ignorierte Objekte
und virtuelle Maschinen zur Auswahl.

Bei einer Abweichung stehen beide Werte in der Zeile, daneben die Schaltflächen, um einen
davon zu übernehmen. Abweichungen bei Name, Hersteller und Modell lassen sich stattdessen
**akzeptieren**: Sie bleiben ausgeblendet, bis sich einer der Werte ändert.

### Verknüpfte Objekte

#### Mandanten

| Befund                         | Bedeutung                                                                                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Firma existiert nicht mehr** | Die verknüpfte Firma wurde gelöscht. Ihre Geräte werden nicht geprüft.                                                                                                                                                                |
| **Firma inaktiv**              | Die verknüpfte Firma ist inaktiv.                                                                                                                                                                                                     |
| **Abweichende Kundennummer**   | Die Kundennummern von Mandant und Firma unterscheiden sich. Eine fehlende Nummer auf einer Seite zählt ebenfalls als Abweichung (nur wenn beide leer sind, sind sie gleich); beim Vergleich wird die Groß-/Kleinschreibung ignoriert. |
| **Mail-Domain nicht verifiziert** | Nur Microsoft 365: Die Domain der ersten Mail-Adresse des Mandanten ist keine verifizierte Domain des Entra-Mandanten. |

#### Geräte

| Befund                         | Bedeutung                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gerät existiert nicht mehr** | Das verknüpfte Gerät wurde bei der letzten Synchronisierung nicht gefunden.                                                                                                                                                                                                                                                                                                                             |
| **Abweichende Gerätedaten** | Ein Befund je abweichendem Merkmal: Name, Seriennummer, Inventarnummer, bei UniFi auch Hersteller oder Modell (leere Werte werden nicht verglichen; bei UniFi zählen eine in conex fehlende Seriennummer oder Artikelnummer als Abweichung, sofern der externe Wert vorhanden ist; die Seriennummer kann übernommen werden). Der Name kann in TANSS und UniFi mit dem conex-Wert überschrieben werden. Bei Octoja kann umgekehrt der Name in conex übernommen werden. |
| **Abweichende Gerätezuordnung** | Das Gerät gehört zu einer anderen Firma als sein Mandant (bei UniFi: zu einer anderen Konsole als sein Standort). |
| **Abweichender Gerätestatus** | In einem System aktiv, im anderen nicht. Ein in conex außer Betrieb genommenes Gerät zählt als inaktiv. |
| **Abweichender Portstatus** | Nur UniFi: Ein Port ist in einem System aktiviert, im anderen deaktiviert. |
| **Abweichende Verbindung** | Nur UniFi: UniFi sieht an einem Port ein anderes Gerät als das in conex verkabelte. |

#### Mitarbeiter

Name, Anrede, Funktion, E-Mail-Adresse und Telefonnummern erscheinen als
**Abweichende Mitarbeiterdaten**, ein Befund je Merkmal.

Ist ein verknüpfter Mitarbeiter in conex inaktiv, aber in TANSS aktiv
(**Abweichender Mitarbeiterstatus**), kann er im Bericht auch in TANSS inaktiv gesetzt werden. Dies betrifft alle Firmen, denen er in
TANSS zugeordnet ist.

Gehört ein verknüpfter Mitarbeiter in TANSS zu einer anderen Firma als sein Mandant
(**Abweichende Mitarbeiterzuordnung**), kann er mit **In TANSS zuordnen** zusätzlich der mit dem
Mandanten verknüpften Firma zugeordnet werden, sofern der Mandant mit genau einer Firma
verknüpft ist. Seine übrigen Firmenzuordnungen in TANSS bleiben erhalten.

Ist er umgekehrt extern inaktiv, in conex aber noch aktiv, meldet der Bericht
**Extern inaktiv, in conex noch aktiv** (bei Microsoft 365: Konto deaktiviert, also
ein Offboarding). **In conex inaktiv setzen** behebt den Befund.

### Nicht verknüpfte Objekte

#### Mandanten

| Befund                      | Bedeutung                                                            |
| --------------------------- | -------------------------------------------------------------------- |
| **Mandant nicht verknüpft** | Der Mandant hat keine Firma. Seine Geräte werden nicht geprüft.      |
| **Standort nicht verknüpft** | Nur UniFi: Der Standort hat keine Konsole. Seine Geräte werden nicht geprüft. Standorte ohne UniFi-Geräte werden ignoriert. |
| **Firma fehlt in conex**    | Aktive, nicht-private Firma ohne Mandanten (bei UniFi: Konsole ohne Standort). Nur ohne ausgewählten Mandanten. |

#### Geräte

| Befund                 | Bedeutung                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| **Mögliche Zuordnung** | Die Geräte teilen sich Seriennummer, Inventarnummer oder Namen.                                        |
| **Fehlt extern**       | Aktives conex-Gerät ohne Gegenstück. Kann im externen System angelegt werden, das es sofort verknüpft. |
| **Fehlt in conex**     | Aktives externes Gerät ohne Gegenstück. Kann in TANSS inaktiv gesetzt werden.                          |

#### Mitarbeiter

Aktive TANSS-Mitarbeiter ohne Gegenstück können in conex übernommen oder direkt in
TANSS inaktiv gesetzt werden. Das Inaktivsetzen betrifft alle zugeordneten Firmen.

Aktive conex-Mitarbeiter ohne Gegenstück können in TANSS angelegt werden, bei der Firma
ihres Mandanten, und werden sofort verknüpft. Übernommen werden Name, primäre
E-Mail-Adresse, Telefon- und Mobilnummer; Anrede und Funktion nicht.

### Prioritäten

| Befund                   | Bedeutung                                                                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Prioritäts-Tag fehlt** | Kein TANSS-Tag trägt die Bezeichnung der Priorität (`P<rank> - <name>`). Tickets mit dieser Priorität können nicht angelegt werden. Nur ohne ausgewählten Mandanten, nach einer Synchronisierung. |

## Gerätezuordnung

Innerhalb einer Zuordnung Mandant ↔ Firma zuerst nach **Seriennummer**, dann nach
**Inventarnummer**, dann nach **Namen**. Eine Seriennummer oder Inventarnummer, die auf
beiden Seiten eindeutig ist, wird automatisch verknüpft; andernfalls handelt es sich um
eine *mögliche Zuordnung*. Namen werden nur vorgeschlagen. Bestehende Verknüpfungen
werden nie geändert.

Bei Vergleichen werden Groß-/Kleinschreibung und umgebende Leerzeichen ignoriert. Bei
Seriennummern werden zusätzlich `-` `_` `.` `:` `/` und Leerzeichen ignoriert;
Platzhalter wie `0000`, `N/A` oder `To be filled by O.E.M.` stimmen nie überein.
