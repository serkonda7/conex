# KI

conex nutzt **Claude** (Anthropic API), um Gerätetypen und Hersteller mit Webrecherche zu
aktualisieren. Übernommen wird nie etwas ungeprüft: Jeder Vorschlag erscheint erst als
Vorschau.

## Einrichtung

Ohne Abschnitt `[ai]` ist die KI abgeschaltet. In `data/config.toml`:

```toml
[ai.claude]
# maxTokens = 64000

[ai.rateLimit]              # Anfragen je Benutzer und Zeitfenster
maxRequests = 30
windowSeconds = 300
```

- **API-Schlüssel** in der Umgebung des Servers: `ANTHROPIC_API_KEY` (alternativ `apiKey` in
  `[ai.claude]`).
- **Websuche** muss für die Organisation in der Claude Console erlaubt sein.
- **Standardmodell und -aufwand:** Unter **Administration → Globale Einstellungen** lassen
  sich ein Modell aus der Liste der Models API und ein Aufwand (Reasoning Effort) wählen. Ohne
  Wahl gelten `claude-opus-5-5` und der Standardaufwand des Modells. Ist die Liste nicht
  abrufbar, lässt sich die Modell-ID von Hand eintragen.
- **Wählbare Optionen:** Ebendort lassen sich Paare aus Modell und Aufwand anlegen, die
  Benutzer beim Generieren statt des Standards wählen können (z. B. „Claude Opus 5.5 · Hoch“).
  Keine = nur der Standard; dann erscheint im Dialog keine Auswahl.

Unterstützt das Modell es, ist der serverseitige Fallback aktiv: Lehnt das Modell eine
Anfrage ab, beantwortet sie die API in derselben Anfrage mit einem Ausweichmodell.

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

## Kosten und Limits

- **Jede Generierung ist eine eigene, abgerechnete Anfrage**, auch jeder Eintrag eines
  Sammellaufs. Websuchen werden zusätzlich zu den Tokens abgerechnet.
- Je Anfrage höchstens 5 Websuchen und 5 Seitenabrufe.
- Alle KI-Anfragen zählen auf das Limit je Benutzer (`[ai.rateLimit]`, Standard 30 in
  5 Minuten). Ist es erreicht, hält ein Sammellauf an und lässt sich später fortsetzen.

## Datenschutz und Integrationsmodus

Anfragen verlassen den Server und können Kundendaten enthalten, bei der Webrecherche auch
als Suchanfragen. Deshalb gilt der [Integrationsmodus](mode.md) auch hier: Im Modus
`offline` wird Anthropic nicht kontaktiert, im Modus `mock` antwortet ein eingebauter
Platzhalter ohne Kosten. conex speichert weder Anfragen noch Antworten.

## Schnittstelle

| Anfrage                                      | Zweck                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `GET /ai/status`                             | Ob die KI verfügbar ist, mit Standards und Auswahl                    |
| `POST /device-types/:id/ai-update/generate`  | YAML mit Vorschau und Quellen für einen Gerätetyp; schreibt nichts    |
| `POST /manufacturers/:id/ai-update/generate` | Vorgeschlagene Änderungen eines Herstellers; schreibt nichts          |
| `POST /manufacturers/:id/ai-update/apply`    | Übernimmt `{ revision, fields }`; `409`, wenn inzwischen geändert     |
| `GET /global-settings/ai-models`             | Verfügbare Claude-Modelle; nur `settings.manage`                      |

Die Generierungsanfragen nehmen optional `{ model, effort }` als JSON (`effort` fehlt oder
`null` = Standard des Modells); ohne `model` gilt der Standard. Ein Paar, das die globalen
Einstellungen nicht anbieten, wird mit `422` abgelehnt.

Fehlerantworten der Generierung: `503`, wenn die KI abgeschaltet oder offline ist, `502`
bei Fehlern der Anthropic API, `422`, wenn das Modell die Anfrage ablehnt oder die Antwort
unbrauchbar ist, `429` beim Überschreiten des Limits.
