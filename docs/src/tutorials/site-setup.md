# Standort einrichten

Bright Smile Dental eröffnet eine Zweigstelle. Am Ende sind der Standort, seine
Bereiche, ein Rack und ein Grundriss in CoNex angelegt.

## 1. Firma wählen

Oben in der Firmenauswahl **Bright Smile Dental** wählen. Neue Objekte gehören
zu dieser Firma; ohne Auswahl lässt sich kein Standort anlegen.

![Geöffnete Firmenauswahl mit Bright Smile Dental](../img/tutorials/site-setup-01-firma.png)

## 2. Standort anlegen

1. **Standorte** öffnen und **Hinzufügen** wählen.
2. Als **Name** `Bright Smile Nord` eintragen, unter **Standortadresse**
   `Nordring 4`, `12347`, `Musterstadt`.
3. **Erstellen** wählen. Der Standort erscheint in der Liste.

![Formular für den neuen Standort mit Name und Standortadresse](../img/tutorials/site-setup-02-standort.png)

## 3. Etage und Raum anlegen

1. **Bereiche** öffnen und **Hinzufügen** wählen.
2. **Name** `Erdgeschoss`, **Typ** **Etage**, **Standort** `Bright Smile Nord`.
   **Erstellen** wählen.
3. Erneut **Hinzufügen**: **Name** `Technikraum`, **Typ** **Raum**, gleicher
   Standort, **Übergeordneter Bereich** `Erdgeschoss`. **Erstellen** wählen.

Die Liste zeigt den Technikraum eingerückt unter dem Erdgeschoss.

![Formular für den Technikraum unter dem Erdgeschoss](../img/tutorials/site-setup-03-raum.png)

## 4. Rack anlegen

1. **Racks** öffnen und **Hinzufügen** wählen.
2. **Standort** `Bright Smile Nord`, **Bereich** `Technikraum`, **Name**
   `NORD-R01`, **Racktyp** `NetShelter SX 24U`.
3. **Erstellen** wählen.

![Formular für das Rack NORD-R01 im Technikraum](../img/tutorials/site-setup-04-rack.png)

## 5. Grundriss zeichnen

1. **Bereiche** öffnen, **Erdgeschoss** anklicken und unter
   **Bereiche & Grundrisse** neben Erdgeschoss das **+** (**Grundriss zeichnen**)
   wählen. Der Editor öffnet sich.
2. Im Katalog **Wand** wählen und vier Ecken auf den Plan klicken. Der letzte
   Klick auf die erste Ecke schließt den Raum.
3. **Raum** wählen und zwischen die Wände klicken.
4. Im Feld **Kein Raum** den `Technikraum` wählen. Damit ist die Fläche mit dem
   Bereich verknüpft.

![Grundriss-Editor mit vier Wänden und dem verknüpften Technikraum](../img/tutorials/site-setup-05-grundriss-raum.png)

Gibt es schon einen Bauplan: unter **Plan & Ebenen** als **Referenzbild**
hochladen, mit **Maßstab setzen** zwei Punkte anklicken, ihren Abstand in cm
eingeben und die Wände nachzeichnen.

## 6. Tür und Rack platzieren

1. **Tür** wählen, auf eine Wand klicken, dann **Esc** drücken, bis kein
   Werkzeug mehr aktiv ist.
2. Den Reiter **Netzwerk** öffnen und **NORD-R01** anklicken. Das Rack erscheint
   in der Planmitte.
3. Die Markierung an ihren Platz im Raum ziehen.
4. **Speichern & schließen** wählen.

![Editor mit Tür und platziertem Rack im Technikraum](../img/tutorials/site-setup-06-rack-platzieren.png)

Der fertige Plan zeigt Raum und Rack.

![Gespeicherter Grundriss des Erdgeschosses](../img/tutorials/site-setup-07-grundriss.png)

Ein größeres Beispiel: der Grundriss **Ground Floor** am Standort
`Bright Smile Main Office`.

## Weiter

- [Netzwerk dokumentieren](network.md): das Rack bestücken und verkabeln.
- [Mitarbeiter aufnehmen](employee-onboarding.md)
