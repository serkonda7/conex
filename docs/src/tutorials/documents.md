# Dokument erstellen

Eine eigene Vorlage **IT-Übersicht** anlegen und als Dokument für Bright Smile
Dental drucken. Text und Gerätedaten füllt CoNex beim Export selbst ein.

**Dokumentvorlagen** enthält bereits fertige Vorlagen, z. B.
**Netzwerkdokumentation**. Oft reicht eine davon; dann weiter bei Schritt 4.

## 1. Vorlage anlegen

**Dokumentvorlagen** → **Hinzufügen** öffnen. **Name** `IT-Übersicht`, optional
eine **Beschreibung**. **Deckblatt**, **Inhaltsverzeichnis** und
**Nummerierte Kapitel** sind bereits angehakt.

## 2. Abschnitte aufbauen

Jeder Abschnitt hat eine **Überschrift**, einen **Text** und optional
**Datenblöcke**. Weitere Abschnitte über **Abschnitt hinzufügen**.

| Überschrift | **Text** | Inhalt | **Datenblöcke** |
|---|---|---|---|
| `Kunde` | **Für alle gleich** | `Diese Übersicht fasst die IT von **{{tenant.name}}** zusammen. Stand: {{today}}.` | **Kundendaten** |
| `Geräte` | **Keiner** | – | **Standort: Geräteinventar** |
| `Im Notfall` | **Je Kunde** | **Vorlagentext**: `Bei Ausfällen zuerst [[Name]] anrufen: [[Telefonnummer]].` | – |

- `{{…}}` sind Platzhalter, `[[…]]` Felder zum Ausfüllen je Kunde.
- **Ausfüllhilfe** beim dritten Abschnitt: `Wer entscheidet beim Kunden?`
  Sie wird nicht gedruckt.

![Abschnitt Im Notfall mit Textart Je Kunde, Vorlagentext und Ausfüllhilfe](../img/tutorials/documents-01-abschnitte.png)

## 3. Vorschau prüfen und speichern

Rechts **Live-Vorschau** wählen. Weil das Geräteinventar je Standort gilt,
stehen dort **Firma** und **Standort** (`Bright Smile Main Office`). Die Seiten
aktualisieren sich beim Tippen. Danach **Erstellen**.

![Live-Vorschau mit Deckblatt der IT-Übersicht](../img/tutorials/documents-02-vorschau.png)

## 4. Kundentext ausfüllen

1. Die Vorlage **IT-Übersicht** öffnen. Unter **Textbausteine** muss die
   **Firma** `Bright Smile Dental` gewählt sein.
2. Bei **Im Notfall** auf **Vorlagentext einfügen** klicken und `Dr. Anna Weber`
   eintippen.
3. **Nächstes offenes Feld** klicken und `0170 5550100` eintippen.
4. **Speichern**.

Danach steht dort **Alle Kundentexte vollständig**.

![Ausgefüllter Kundentext im Abschnitt Im Notfall](../img/tutorials/documents-03-textbaustein.png)

## 5. Dokument erzeugen

1. Die Firma **Bright Smile Dental** öffnen.
2. **Exportieren** → **IT-Übersicht**.
3. **Standort** wählen; unter **Abschnitte** lassen sich Kapitel abwählen.
4. **Öffnen**.

![Exportdialog mit Standort und Abschnitten](../img/tutorials/documents-04-export.png)

## 6. Drucken oder als PDF speichern

Das Dokument öffnet sich in einem neuen Tab. Auf **Drucken** klicken; im
Druckdialog des Browsers lässt es sich auch als PDF speichern. Zeigt die
Ansicht zusätzlich **PDF herunterladen**, erzeugt der Server die Datei.

![Dokumentseite mit Kundendaten und Geräteinventar](../img/tutorials/documents-05-dokument.png)

## Weiter

- [Mitarbeiter aufnehmen](employee-onboarding.md)
- [Standort einrichten](site-setup.md)
- [Netzwerk dokumentieren](network.md)
