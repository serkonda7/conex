# Mitarbeiter aufnehmen

Lena Hoffmann fängt bei Bright Smile Dental an. Am Ende ist sie mit
Arbeitsplatz, Notebook und CoNex-Anmeldung erfasst.

Zuerst oben in der Firmenauswahl **Bright Smile Dental** wählen: Neue Objekte
gehören zu dieser Firma.

## 1. Arbeitsplatz anlegen

**Bereiche** → **Hinzufügen** öffnen und ausfüllen, dann **Erstellen**:

- **Name**: `Empfang Platz 1`
- **Typ**: **Arbeitsplatz**
- **Standort**: `Bright Smile Main Office`
- **Übergeordneter Bereich**: `Empfang`

![Formular für einen neuen Bereich vom Typ Arbeitsplatz unter dem Raum Empfang](../img/tutorials/employee-onboarding-01-arbeitsplatz.png)

## 2. Mitarbeiter anlegen

**Mitarbeiter** → **Hinzufügen** öffnen:

- **Name**: Anrede **Frau**, `Lena`, `Hoffmann`
- **Funktion**: `Zahnmedizinische Fachangestellte`
- **E-Mail-Adressen**: `lena.hoffmann@example.com`
- **Telefonnummern**: `0170 5550147`, Art **Mobil**
- **Arbeitsplätze**: `Empfang Platz 1`

Nach **Erstellen** steht Lena in der Mitarbeiterliste. Alle Felder:
[Mitarbeiter](../employees.md#anlegen-und-bearbeiten).

![Ausgefülltes Formular für Lena Hoffmann mit Kontaktdaten und Arbeitsplatz](../img/tutorials/employee-onboarding-02-mitarbeiter.png)

## 3. Notebook anlegen

Fehlt der Gerätetyp, zuerst **Gerätetypen** → **Hinzufügen** öffnen, unter
**Daten** einfügen und **Importieren**:

```yaml
manufacturer: Dell
model: Latitude 5450
u_height: 0
default_device_role: PC
```

Dann **Geräte** → **Hinzufügen**: **Name** `DENT-NB-HOFFMANN`, **Gerätetyp**
`Latitude 5450`. Die **Geräterolle** **PC** ist vorausgewählt. **Erstellen**.

![Gerätformular für das Notebook DENT-NB-HOFFMANN](../img/tutorials/employee-onboarding-03-notebook.png)

## 4. Notebook zuweisen

1. **Mitarbeiter** → **Lena Hoffmann** öffnen.
2. Unter **Persönliche Geräte** auf **Gerät zuweisen** klicken.
3. `DENT-NB-HOFFMANN` wählen.

![Dialog Gerät zuweisen mit dem neuen Notebook](../img/tutorials/employee-onboarding-04-zuweisen.png)

Feste Geräte am Platz (PC, Telefon) stattdessen unter **Geräte am Arbeitsplatz**
zuweisen.

## 5. CoNex-Anmeldung anlegen (optional)

Nur nötig, wenn Lena selbst in CoNex arbeiten soll. Setzt das Recht zur
Benutzerverwaltung voraus.

1. Auf Lenas Seite im ⋯-Menü **Konto anlegen** wählen.
2. **Mitarbeiter** und **Benutzername** (die E-Mail-Adresse) sind vorausgefüllt.
3. Temporäres **Passwort** eingeben, **Rolle** `Viewer` wählen (nur ansehen).
4. **Erstellen**.

![Benutzerformular mit vorausgewählter Mitarbeiterin und Rolle Viewer](../img/tutorials/employee-onboarding-05-konto.png)

## 6. Prüfen

Die Detailseite zeigt die Rolle als Plakette, die E-Mail-Adresse als
**Anmeldung**, unter **Arbeitsplatz** `Empfang Platz 1` und `1 Gerät`
persönlich.

![Detailseite von Lena Hoffmann mit Anmeldung, Arbeitsplatz und Notebook](../img/tutorials/employee-onboarding-06-detail.png)

## 7. Beim Ausscheiden: auf Inaktiv setzen

Nicht löschen. Auf der Detailseite **Bearbeiten**, **Status** auf **Inaktiv**
schalten und **Speichern**. Die Anmeldung ist damit gesperrt, Geräte und
Arbeitsplatz bleiben nachvollziehbar. Siehe
[Inaktive Mitarbeiter](../employees.md#inaktive-mitarbeiter).

![Statusschalter im Mitarbeiterformular auf Inaktiv](../img/tutorials/employee-onboarding-07-inaktiv.png)

## Weiter

- [Dokument erstellen](documents.md)
- [Standort einrichten](site-setup.md)
- [Mit Listen arbeiten](lists.md)
