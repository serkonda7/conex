# Mitarbeiter

Mitarbeiter sind die Personen bei den Firmen: Ansprechpartner, Nutzer von Geräten
und Arbeitsplätzen, optional mit eigener CoNex-Anmeldung.

Schritt für Schritt: [Mitarbeiter aufnehmen](tutorials/employee-onboarding.md).

## Liste

Die Liste zeigt Name, Funktion, die erste E-Mail-Adresse, Telefon, Mobil, Firmen
und Status. Filter: Firma (`?tenant=<id>`) und Aktiv/Inaktiv (`?active=true`).

- **Telefon** zeigt eine Durchwahl als `-12`; gewählt wird sie über die Hauptnummer
  der Firma. Ohne Hauptnummer ist sie nicht anwählbar.
- E-Mail-Adressen und Nummern lassen sich per Klick wählen oder kopieren.
- Ist eine Firma gefiltert, ist sie beim Anlegen vorausgewählt.

## Detailseite

- **Kontakt**: Anrede, E-Mail-Adressen, Telefonnummern.
- **Arbeitsplatz**: die Arbeitsplätze des Mitarbeiters und seine persönlichen
  Geräte, jeweils mit Anzahl der Geräte (Link in die Geräteliste).
- **Organisation**: die Firmen; markiert, wo er Ansprechpartner ist.
- Darunter die Tabellen der persönlichen Geräte und der Geräte an jedem
  Arbeitsplatz.

Persönliche Geräte sind dem Mitarbeiter zugewiesen; Geräte am Arbeitsplatz stehen
dort (im Arbeitsplatz oder darunter) und werden nur genutzt.

Geräte lassen sich am Griff vor dem Namen zwischen den Tabellen ziehen; mögliche
Ziele sind dabei markiert. Auf einen Arbeitsplatz
gezogen, steht das Gerät dort und ist dem Mitarbeiter nicht mehr zugewiesen; auf
die persönlichen Geräte gezogen, ist es ihm zugewiesen und verlässt den
Arbeitsplatz. Zuweisungen an andere Mitarbeiter bleiben. Virtuelle Maschinen
lassen sich nicht ziehen. Ziele einer anderen Firma sind beim Ziehen grau: Das
Gerät muss erst dieser Firma zugeordnet werden.

## Anlegen und bearbeiten

| Abschnitt | Felder |
|-----------|--------|
| Person und Organisation | Status, Anrede, Vorname, Nachname (Pflicht), Funktion, Stammfirma, Firmengruppe, Arbeitsplätze, Ansprechpartner für |
| Kontakt | E-Mail-Adressen und Telefonnummern, je geschäftlich oder privat |
| Notizen | Beschreibung, Kommentare |

- Ein neuer Mitarbeiter gehört zur Firma, die oben in der Firmenauswahl gewählt ist.
- **Alle Firmen aus …**: Gehört die Firma zu einer Firmengruppe, kann der
  Mitarbeiter allen Firmen der Gruppe angehören. Unter **Ansprechpartner für**
  die Auswahl aufklappen, um die Firmen einzeln festzulegen.
- Firma und Gruppe ändern beim Bearbeiten nur Benutzer mit dem Recht dazu; die
  Firmen bestimmen auch, was eine zugehörige Anmeldung sieht.
- E-Mail-Adressen ohne Domain erhalten die Domain der Firma (ihre erste
  E-Mail-Adresse). Die erste Adresse gilt als Haupt-Adresse; Einträge lassen sich
  per Ziehen sortieren.
- Telefonnummern haben eine Art: Telefon, Mobil oder Durchwahl.
- Leere Zeilen werden beim Speichern verworfen.

## CoNex-Anmeldung

Benutzerverwalter sehen die Anmeldung als Plakette unter dem Namen (Rolle, Link
zum Benutzer). Ohne Anmeldung, aber mit E-Mail-Adresse, legt **Konto anlegen**
im ⋯-Menü eine an.

Die Anmeldeadresse ist im Formular gesperrt. Für eine andere Adresse diese nach
oben verschieben.

## Inaktive Mitarbeiter

Ausgeschiedene Mitarbeiter auf **Inaktiv** setzen statt löschen: Sie bleiben mit
ihren Geräten nachvollziehbar, erscheinen aber nicht mehr als Kontakt im
[AGFEO-Dashboard](integrations/agfeo.md).

## Integrationen

Mitarbeiter werden mit [Microsoft 365](integrations/m365.md) und TANSS abgeglichen;
siehe [Datenabgleich der Integrationen](integrations/consistency.md).
