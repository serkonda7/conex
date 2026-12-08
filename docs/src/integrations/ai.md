# KI

conex nutzt die **kostenlosen Modelle von OpenCode Zen** (über einen
[opencode](https://opencode.ai)-Server), um Gerätetypen und Hersteller mit Webrecherche zu
aktualisieren. Übernommen wird nie etwas ungeprüft: Jeder Vorschlag erscheint erst als
Vorschau.

## Einrichtung

Kostenlose Zen-Modelle lassen sich nur über OpenCode nutzen, nicht direkt per API. conex
spricht deshalb mit einem laufenden `opencode serve`:

1. Auf dem Server (oder einem erreichbaren Rechner) opencode installieren, bei OpenCode
   anmelden und `opencode serve --port 4096` als Dienst starten. Dasselbe Passwort als
   `OPENCODE_SERVER_PASSWORD` in die Umgebung von opencode und von conex setzen (ohne erzeugt
   opencode bei jedem Start ein neues).
2. In `data/config.toml` (ohne Abschnitt `[ai]` ist die KI abgeschaltet):

   ```toml
   [ai.opencode]
   url = "http://127.0.0.1:4096"
   # timeoutSeconds = 600     # längste Dauer einer Generierung

   [ai.rateLimit]              # Anfragen je Benutzer und Zeitfenster
   maxRequests = 30
   windowSeconds = 300
   ```

3. Unter **Administration → Globale Einstellungen** ein **Standardmodell** wählen. Angeboten
   werden nur die Modelle, die OpenCode gerade kostenlos anbietet. Ohne gewähltes Modell ist
   die KI aus. Optional ein **Aufwand** (die Varianten des Modells, z. B. „Hoch“) und weitere
   **wählbare Optionen** aus Modell und Aufwand, die Benutzer beim Generieren statt des
   Standards wählen können. Keine = nur der Standard; dann erscheint im Dialog keine Auswahl.

Ist die Modellliste nicht abrufbar, lässt sich die Modell-ID von Hand eintragen. Direkt nach
dem Start von opencode ist die Liste kurz leer; dann später erneut laden.

### Was opencode darf

Jede Generierung läuft in einer eigenen opencode-Sitzung, in der das Modell **nur im Web
suchen und Seiten abrufen** darf (`websearch`, `webfetch`); Dateien, Shell und alle übrigen
Werkzeuge sind gesperrt. Die Websuche ist die eingebaute „OpenCode Web Search“ und braucht
keinen eigenen Schlüssel. Nach der Antwort löscht conex die Sitzung wieder.

## Kostenlose Modelle: Grenzen

- **Wechselndes Angebot:** OpenCode bietet Modelle oft nur zeitweise kostenlos an. Vor jeder
  Generierung prüft conex, ob das gewählte Modell noch kostenlos ist; sonst wird sie mit `422`
  abgelehnt und das Modell ist in den globalen Einstellungen neu zu wählen. Dort ist es als
  „nicht mehr kostenlos“ markiert. So entstehen keine Kosten.
- **Nutzungslimits:** Kostenlose Modelle haben Limits je OpenCode-Konto. Ist eines erreicht,
  antwortet conex mit `429` und nennt die ungefähre Wartezeit; ein anderes Modell wählen oder
  später erneut versuchen.
- **Verfügbarkeit:** Alpha-Modelle sind zeitweise nicht erreichbar („Model is unavailable“);
  dann ein anderes Modell wählen.
- **Daten:** Einige kostenlose Modelle dürfen Prompts während der kostenlosen Phase zum
  Training nutzen. Die Bedingungen nennt OpenCode je Modell.

## Berechtigungen

| Aktion                          | Erfordert                                                        |
| ------------------------------- | ---------------------------------------------------------------- |
| Gerätetyp/Hersteller generieren | **KI verwenden** (`ai.use`) und Bearbeiten, global               |
| Standards und Auswahl festlegen | **Globale Einstellungen bearbeiten** (`settings.manage`), global |

„Global“ heißt: Konto ohne Mandantenbeschränkung. Rollen mit Benutzerverwaltung haben beide
Berechtigungen seit dem jeweiligen Update; alle anderen Rollen müssen sie ausdrücklich
erhalten.

## Gerätetypen aktualisieren

Auf der Seite eines Gerätetyps: **Mit KI aktualisieren → Generieren**. conex schickt den
Gerätetyp als YAML und die Namen der Geräterollen; das Modell prüft die Werte gegen
Herstellerseiten und Datenblätter und gibt die vollständige Definition zurück. Die Vorschau
zeigt die Änderungen mit den verwendeten Quellen.

- Lehnt die Vorschau das YAML ab (z. B. unbekannte Geräterolle), bleibt es im Textfeld und
  lässt sich korrigieren.
- Wird der Gerätetyp während des Generierens geändert, ist neu zu generieren.
- Ohne eingerichtete KI (oder zusätzlich) lässt sich der Prompt kopieren, in einem eigenen
  KI-Chat verwenden und das YAML einfügen.

## Hersteller aktualisieren

Auf der Seite eines Herstellers: **Mit KI aktualisieren → Generieren**. Geprüft werden
Beschreibung, Website und Support-Link; Name und Kommentare bleiben unberührt. Übernommen
werden nur die angehakten Felder.

- Ein Vorschlag, der die Feldregeln verletzt (z. B. Beschreibung über 500 Zeichen), wird
  ausgelassen und genannt; die übrigen bleiben nutzbar.
- Wurde der Hersteller inzwischen geändert, ist neu zu generieren.

## Mehrere auf einmal

In der Gerätetyp- und der Herstellerliste lassen sich bis zu 10 Einträge ankreuzen und mit
**Mit KI aktualisieren** nacheinander generieren. Jedes Ergebnis wird einzeln geprüft und
übernommen. Die Ergebnisse gibt es nur im offenen Dialog: Schließen oder Neuladen verwirft
sie und bricht die laufende Anfrage ab.

## Limits

- Alle KI-Anfragen zählen auf das Limit je Benutzer (`[ai.rateLimit]`, Standard 30 in
  5 Minuten).
- Ist das conex-Limit oder das Nutzungslimit des Modells erreicht, hält ein Sammellauf an und
  lässt sich später (oder mit einem anderen Modell) fortsetzen.
- Eine Generierung dauert höchstens `timeoutSeconds` (Standard 10 Minuten).

## Datenschutz und Integrationsmodus

Anfragen verlassen den Server und können Kundendaten enthalten, bei der Webrecherche auch
als Suchanfragen. Deshalb gilt der [Integrationsmodus](mode.md) auch hier: Im Modus
`offline` wird opencode nicht kontaktiert, im Modus `mock` antwortet ein eingebauter
Platzhalter. conex speichert weder Anfragen noch Antworten und löscht die opencode-Sitzung
nach jeder Generierung.

## Schnittstelle

| Anfrage                                      | Zweck                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `GET /ai/status`                             | Ob die KI verfügbar ist, mit Standards und Auswahl                    |
| `POST /device-types/:id/ai-update/generate`  | YAML mit Vorschau und Quellen für einen Gerätetyp; schreibt nichts    |
| `POST /manufacturers/:id/ai-update/generate` | Vorgeschlagene Änderungen eines Herstellers; schreibt nichts          |
| `POST /manufacturers/:id/ai-update/apply`    | Übernimmt `{ revision, fields }`; `409`, wenn inzwischen geändert     |
| `GET /global-settings/ai-models`             | Kostenlose OpenCode-Modelle mit Varianten; nur `settings.manage`      |

Die Generierungsanfragen nehmen optional `{ model, variant }` als JSON (`variant` fehlt oder
`null` = Standard des Modells); ohne `model` gilt der Standard. Ein Paar, das die globalen
Einstellungen nicht anbieten, wird mit `422` abgelehnt.

Fehlerantworten der Generierung: `503`, wenn die KI abgeschaltet oder offline ist oder kein
Standardmodell gewählt ist, `502` bei Fehlern von opencode, `422`, wenn das Modell nicht mehr
kostenlos ist, die Anfrage ablehnt oder die Antwort unbrauchbar ist, `429` beim Überschreiten
des conex-Limits oder des Nutzungslimits des Modells.
