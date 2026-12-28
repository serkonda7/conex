# Netzwerk dokumentieren

Am Ende stecken eine Firewall und ein Switch im Rack der neuen Zweigstelle und
sind in CoNex miteinander verkabelt.

Voraussetzungen: das Rack `NORD-R01` aus [Standort einrichten](site-setup.md),
oben die Firma **Bright Smile Dental** gewählt.

## 1. Rack öffnen

**Racks** öffnen und **NORD-R01** anklicken. Mit der Maus über Höheneinheit 22
unter **Vorne** fahren und **+ Gerät** wählen.

![Leere Rackansicht mit der Schaltfläche + Gerät auf HE22](../img/tutorials/network-01-rack-geraet.png)

## 2. Firewall anlegen

**Platzierung** und **Position im Rack** sind schon ausgefüllt.

1. **Name** `NORD-FW-01`.
2. **Gerätetyp** `FortiGate 60F`, **Geräterolle** `Firewall`.
3. **Erstellen** wählen. Die Rackansicht zeigt das Gerät auf HE22.

![Geräteformular der Firewall mit Position 22 im Rack](../img/tutorials/network-02-firewall.png)

Der Gerätetyp bringt die Anschlüsse mit. Fehlt ein Modell, zuerst unter
**Gerätetypen** anlegen.

## 3. Switch einbauen

Genauso auf HE20: **+ Gerät**, **Name** `NORD-SW-01`, **Gerätetyp**
`USW-Pro-24`, **Geräterolle** `Network`, **Erstellen**.

Beide Geräte stehen nun unter **Vorne**. Unter **Hinten** sind ihre
Höheneinheiten schraffiert, weil die Geräte die volle Tiefe belegen.

![Rackansicht mit Firewall auf HE22 und Switch auf HE20](../img/tutorials/network-03-rack-bestueckt.png)

Mehr zu Bauformen und Ansicht: [Racks](../racks.md).

## 4. Kabel verbinden

1. In der Rackansicht **NORD-FW-01** anklicken.
2. Unter **Anschlüsse** mit der Maus über die Zeile `WAN1` fahren und das
   Verbinden-Symbol (**Kabel für WAN1 verbinden**) wählen.

![Anschlusstabelle der Firewall mit Verbinden-Symbol bei WAN1](../img/tutorials/network-04-port-verbinden.png)

3. Als Gerät `NORD-SW-01` wählen, dann `Port1`.
4. **Speichern** wählen.

![Dialog zur Wahl des Gegenanschlusses Port1 am Switch](../img/tutorials/network-05-gegenanschluss.png)

Welche Anschlussarten es gibt: [Porttypen](../port-types.md).

## 5. Ergebnis prüfen

In der Spalte **Verbindung** steht bei `WAN1` nun `NORD-SW-01 Port1`. Den Namen
anklicken: Am Switch zeigt `Port1` die Gegenrichtung.

![Anschlüsse des Switches mit der Verbindung zur Firewall](../img/tutorials/network-06-switch-ports.png)

## Weiter

- [Mit Listen arbeiten](lists.md)
- [Dokument erstellen](documents.md): den Stand als Dokument ausgeben.
