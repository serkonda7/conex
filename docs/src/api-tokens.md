# API-Tokens

API-Tokens sind Zugangsdaten für externe Systeme (z. B. ein RMM oder ein
Skript), die über die externe API mit CoNex sprechen. Ein Token handelt für
keinen Benutzer. Verwalten darf sie, wer Benutzer und Rollen verwalten darf.

## Anlegen

- **Name**: sagt, welches System den Token nutzt; erscheint als Quelle in den
  Benachrichtigungen.
- **Firma**: optional. Ein auf eine Firma beschränkter Token erreicht nur deren
  Objekte; alle anderen antworten mit `404`.
- **Gültigkeit**: in Tagen, höchstens ein Jahr.

Der Token (beginnt mit `cnx_`) wird **nur einmal** angezeigt. Gespeichert wird
nur ein Hash. Ein verlorener, abgelaufener oder kompromittierter Token wird
gelöscht und durch einen neuen ersetzt; Anfragen mit einem gelöschten Token
schlagen sofort fehl.

Die Liste zeigt die ersten Zeichen jedes Tokens und, wann er zuletzt benutzt
wurde (auf die Minute genau).

## Authentifizierung

Jede Anfrage schickt den Token im Header:

```http
Authorization: Bearer cnx_…
```

Fehlt er, ist er unbekannt oder abgelaufen, antwortet CoNex mit `401`.
Pro IP-Adresse sind 120 Anfragen pro Minute erlaubt.

## Änderung vorschlagen

`POST /api/external/proposals`

Schlägt Änderungen an einem Gerät oder Mitarbeiter vor. **Nichts wird
übernommen**: Der Vorschlag wird zu einer Benachrichtigung für die Benutzer mit
Bearbeitungsrecht auf die Firma des Objekts, die ihn prüfen und von Hand
umsetzen.

```json
{
  "subject": { "type": "device", "id": 123 },
  "title": "Seriennummer weicht vom RMM ab",
  "comment": "Gemeldet von octoja",
  "changes": [
    { "field": "serial", "from": "ABC123", "to": "ABC124" }
  ]
}
```

| Feld | Pflicht | Beschreibung |
|------|---------|--------------|
| `subject.type` | ja | `device` oder `employee` |
| `subject.id` | ja | ID des Geräts bzw. Mitarbeiters |
| `title` | ja | eine Zeile: was und warum, höchstens 200 Zeichen |
| `comment` | nein | höchstens 2000 Zeichen |
| `changes` | ja | 1–50 Einträge |
| `changes[].field` | ja | Name des Felds, frei wählbar, höchstens 100 Zeichen |
| `changes[].from` | nein | bisheriger Wert oder `null`, höchstens 1000 Zeichen |
| `changes[].to` | ja | vorgeschlagener Wert oder `null`, höchstens 1000 Zeichen |

Unbekannte Felder werden abgelehnt.

### Antworten

| Status | Bedeutung |
|--------|-----------|
| `201` | angenommen: `{ "notification_id": 42 }` |
| `400` | ungültiger Inhalt; `error` sagt, was |
| `401` | Token fehlt, unbekannt oder abgelaufen |
| `404` | Objekt existiert nicht oder liegt außerhalb der Firma des Tokens |
| `429` | zu viele Anfragen |

### Beispiel

```sh
curl -X POST https://conex.example.com/api/external/proposals \
  -H "Authorization: Bearer $CONEX_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"subject":{"type":"employee","id":7},"title":"Neue Mobilnummer",
       "changes":[{"field":"mobile","to":"+49 170 1234567"}]}'
```
