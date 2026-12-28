# Outlook-Kalendersynchronisation
Ein-Wege Synchronisation von TANSS-Terminen und Abwesenheiten (Einsatzplanung) in die persönlichen M365 Kalender.

**Voraussetzung:**
- [TANSS-Integration](consistency.md)
- der API-Benutzer sieht die Planung aller Techniker


## Verhalten
- Zeitraum: letzte 7, nächste 60 Tage
- Termine landen im Hauptkalender (Status *Beschäftigt*, ohne Erinnerung, Kategorie
  `TANSS`).
- Betreff `<Firma>: <Tickettitel> [#<Ticketnummer>]` (ohne Ticket: erste Zeile des
  Termintexts), Ort ist die Adresse der Firma, Inhalt Ticket-Link und Termintext.
- Anfahrt und Abfahrt eines Termins werden als eigene Termine direkt davor bzw.
  danach eingetragen (Betreff `Anfahrt` / `Abfahrt`).
- Abwesenheiten werden mit Status *Abwesend* eingetragen, Betreff ist die erste Zeile
  des Texts (sonst `Absence`).
- In TANSS gelöschte Termine werden in Outlook gelöscht. Ist TANSS nicht erreichbar,
  wird nichts gelöscht.
- Zuordnung entfernen löscht die synchronisierten Termine des Technikers; deaktivieren pausiert nur.


## 1. Entra-App registrieren
1. [Entra Admin Center](https://entra.microsoft.com) → **Anwendungen →
   App-Registrierungen → Neue Registrierung**: Name `conex calendar sync`,
   **Einzelner Mandant**, keine Umleitungs-URI.
2. **Anwendungs-ID (Client-ID)** und **Verzeichnis-ID (Mandanten-ID)** notieren.
3. **Zertifikate & Geheimnisse → Neuer geheimer Clientschlüssel**: den *Wert* sofort
   kopieren. Ablaufdatum in den Kalender eintragen, danach stoppt die Synchronisation.

Keine API-Berechtigung in Entra hinzufügen: die Kalenderrechte vergibt Schritt 2,
beschränkt auf die Techniker (Ausnahme: [ohne RBAC](#alternative-ohne-rbac-nicht-empfohlen)).


## 2. Zugriff auf Techniker-Postfächer erlauben
Der Zugriff auf die Postfächer ist geregelt durch die Sicherheitsgruppe `$Group`.
Es kann auch eine einer vorhandenen Gruppe genutzt werden.

In Exchange Online PowerShell; die Werte in den ersten beiden Zeilen anpassen:
```powershell
$ClientId = "<client-id>"              # siehe oben
$Group = "<calendar-sync@contoso.com>" # frei wählen

Connect-ExchangeOnline

# Sicherheitsgruppe mit den Technikern
New-DistributionGroup -Name "conex-calendar-sync" -Type Security `
  -PrimarySmtpAddress $Group -Members techniker1@contoso.com, techniker2@contoso.com

# Objekt-ID: Entra → Unternehmensanwendungen → conex calendar sync → Objekt-ID
New-ServicePrincipal -AppId $ClientId -ObjectId "<objekt-id>" -DisplayName "conex calendar sync"

$Dn = (Get-DistributionGroup $Group).DistinguishedName
New-ManagementScope -Name "conex calendar sync" `
  -RecipientRestrictionFilter "MemberOfGroup -eq '$Dn'"
New-ManagementRoleAssignment -App $ClientId -Role "Application Calendars.ReadWrite" `
  -CustomResourceScope "conex calendar sync"
```

Prüfen (bis zu 2 Stunden Verzögerung):
```powershell
Test-ServicePrincipalAuthorization -Identity $ClientId -Resource techniker1@contoso.com
```

Weitere Techniker später hinzufügen:
```powershell
Add-DistributionGroupMember -Identity $Group -Member <upn>
```

### Alternative: ohne RBAC (nicht empfohlen)
Statt der PowerShell-Befehle in Entra unter der App-Registrierung:

1. **API-Berechtigungen → Berechtigung hinzufügen → Microsoft Graph →
   Anwendungsberechtigungen → `Calendars.ReadWrite`**
2. **Administratorzustimmung für &lt;Mandant&gt; erteilen**

Die App kann dann **alle Kalender des Mandanten** lesen und schreiben. Auch ein
Testpostfach außerhalb der Techniker ist dann erfolgreich.


## 3. conex einrichten
**Integrationen → Verbindungen → Outlook-Kalendersynchronisation** (Berechtigung
`integrations.manage`):

1. **Einrichten** klicken (später die Karte öffnen, Reiter **Einstellungen**),
   dann **Mandanten-ID**, **Anwendungs-ID (Client-ID)** und
   **Geheimer Clientschlüssel** eintragen.
2. **Testpostfach** eines Technikers eintragen → **Verbindung testen** muss
   erfolgreich sein. Ein Postfach außerhalb der Gruppe muss fehlschlagen.
3. **Intervall (Minuten)** setzen, **Speichern und aktivieren**.
4. Im Reiter **Techniker** das Postfach prüfen und **Zuordnen** klicken.
5. **Synchronisieren**

Der Schalter **Aktiviert** im Kopf der Seite hält die Synchronisierung an.
**Entfernen** (Reiter **Einstellungen**, ganz unten) löscht Einstellungen,
Zuordnungen und Verlauf; bereits angelegte Outlook-Termine bleiben bestehen.


## Fehlerbehebung
| Fehler                                 | Ursache                                                     |
| -------------------------------------- | ----------------------------------------------------------- |
| `AADSTS7000215: Invalid client secret` | Geheimnis falsch kopiert oder abgelaufen: neues anlegen.    |
| `ErrorAccessDenied` / 403              | Postfach nicht in der Gruppe, oder Rechte noch nicht aktiv. |
| `MailboxNotEnabledForRESTAPI` / 404    | UPN falsch oder kein Exchange-Online-Postfach.              |
