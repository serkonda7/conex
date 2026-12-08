# KI-Assistent

conex kann Fragen an ein Sprachmodell weiterreichen. Der Server spricht dazu direkt mit
**Claude** (Anthropic API).

Der Assistent ist vorbereitet, aber noch nicht an die Inventardaten angebunden: Er
beantwortet allgemeine Fragen und verweist für konkrete Objekte auf die passende Seite.
Eine Chat-Oberfläche im Client folgt.

## Gerätetypen und Hersteller aktualisieren

### Gerätetypen

Auf der Seite eines Gerätetyps erzeugt **Mit KI aktualisieren → Generieren** eine neue
Definition. conex schickt dazu den Gerätetyp als YAML und die Namen der Geräterollen an den
Anbieter. Gespeichert wird nichts: Erst die geprüfte Vorschau lässt sich übernehmen. Lehnt
die Vorschau das erzeugte YAML ab (z. B. unbekannte Geräterolle), bleibt es im Textfeld und
lässt sich korrigieren.

Ohne Assistent (oder zusätzlich) lässt sich der Prompt kopieren und das YAML einfügen.

### Hersteller

Auf der Seite eines Herstellers prüft **Mit KI aktualisieren → Generieren** Beschreibung,
Website und Support-Link; Name und Kommentare bleiben unberührt. conex schickt den Namen und
diese drei Werte an den Anbieter und zeigt die vorgeschlagenen Änderungen. Übernommen werden
nur die angehakten Felder. Ein Vorschlag, der die Feldregeln verletzt (z. B. Beschreibung
über 500 Zeichen), wird ausgelassen und genannt; die übrigen bleiben nutzbar. Wurde der
Hersteller inzwischen geändert, ist neu zu generieren.

### Mehrere auf einmal

In der Gerätetyp- und der Herstellerliste lassen sich bis zu 10 Einträge ankreuzen und mit
**Mit KI aktualisieren** gemeinsam generieren. Der Browser fragt sie nacheinander ab.
Übernommen wird nichts von selbst: Jedes Ergebnis wird einzeln geprüft und übernommen.

- Die Ergebnisse gibt es nur im offenen Dialog. Schließen oder Neuladen verwirft sie;
  Schließen bricht auch die laufende Anfrage ab.
- **Jeder Eintrag ist eine eigene, abgerechnete Anfrage** und zählt auf das Limit je
  Benutzer (`[ai.rateLimit]`, Standard 30 in 5 Minuten). Ist es erreicht, hält der Lauf an
  und lässt sich später fortsetzen.

### Recherche und Rechte

Das Generieren braucht `ai.use` und das Bearbeitungsrecht eines globalen Kontos; jede
Anfrage zählt auf dasselbe Limit wie der Assistent.

Das Modell recherchiert dabei im Web (Anthropics Websuche und Webabruf) und nennt die
verwendeten Seiten, mit höchstens 5 Suchen und 5 Seitenabrufen je Anfrage. Die Websuche muss
für die Organisation in der Claude Console erlaubt sein und wird zusätzlich zu den Tokens
abgerechnet.

## Berechtigung

Die Berechtigung **KI-Assistent verwenden** (`ai.use`) schaltet den Assistenten für eine
Rolle frei. Bestehende Rollen mit Benutzerverwaltung erhalten sie beim Update automatisch,
alle anderen Rollen müssen sie ausdrücklich bekommen.

## Konfiguration

Ohne Abschnitt `[ai]` ist der Assistent abgeschaltet. In `data/config.toml`:

```toml
[ai]
provider = "claude"

[ai.claude]
model = "claude-opus-5-5"   # Standard
# effort = "medium"         # low | medium | high | xhigh | max

[ai.rateLimit]        # Anfragen je Benutzer und Zeitfenster
maxRequests = 30
windowSeconds = 300
```

Der API-Schlüssel gehört in die Umgebung des Servers (`ANTHROPIC_API_KEY`), nicht in die
Datei; alternativ `apiKey` in `[ai.claude]`.

### Standardmodell in den globalen Einstellungen

Unter **Administration → Globale Einstellungen** (`/global-settings`) wählen Administratoren
das Standardmodell aus der Modellliste, die die Models API meldet. Eine Auswahl dort hat
Vorrang vor `model` in `[ai.claude]`; ohne Auswahl gilt weiter die Datei. Ist die Liste nicht
abrufbar (Anbieter nicht erreichbar, keine Zugangsdaten), lässt sich die Modell-ID von Hand
eintragen.

Die Seite erfordert die Berechtigung **Globale Einstellungen bearbeiten**
(`settings.manage`) und ein globales Konto (ohne Mandantenbeschränkung). Bestehende Rollen
mit Benutzerverwaltung erhalten sie beim Update automatisch.

Bei Claude-Modellen, die es unterstützen, ist der serverseitige Fallback aktiv: Lehnt das
Modell eine Anfrage ab, beantwortet sie die API in derselben Anfrage mit einem
Ausweichmodell.

## Datenschutz und Integrationsmodus

Anfragen an den Assistenten verlassen den Server und können Kundendaten enthalten (bei der
Webrecherche auch als Suchanfragen). Deshalb
gilt der [Integrationsmodus](mode.md) auch hier: Im Modus `offline` wird kein Anbieter
kontaktiert, im Modus `mock` antwortet ein eingebauter Platzhalter. conex speichert weder
Fragen noch Antworten.

## Schnittstelle

| Anfrage                                      | Zweck                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `GET /ai/status`                             | Ob der Assistent verfügbar ist, mit Anbieter und Modell               |
| `POST /ai/chat`                              | Nächste Antwort; der Client sendet jedes Mal den gesamten Verlauf mit |
| `POST /device-types/:id/ai-update/generate`  | YAML mit Vorschau und Quellen für einen Gerätetyp; schreibt nichts    |
| `POST /manufacturers/:id/ai-update/generate` | Vorgeschlagene Änderungen eines Herstellers; schreibt nichts          |
| `POST /manufacturers/:id/ai-update/apply`    | Übernimmt `{ revision, fields }`; `409`, wenn inzwischen geändert     |
| `GET /global-settings/ai-models?provider=…`  | Modelle eines Anbieters (`claude`); nur `settings.manage`             |

`POST /ai/chat` erwartet `{ "messages": [{ "role": "user", "text": "…" }] }`; der Verlauf
beginnt und endet mit einer Benutzernachricht. Antworten: `503`, wenn der Assistent
abgeschaltet oder offline ist, `502` bei Fehlern des Anbieters, `422`, wenn das Modell die
Anfrage ablehnt, `429` beim Überschreiten des Limits.
