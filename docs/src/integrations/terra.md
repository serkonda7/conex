# Terra Cloud Backup

Unter **Integrationen → Verbindungen → Terra Cloud Backup** können Benutzer mit globalen
Rechten zur Integrationsverwaltung und Bearbeitung eine CSV-Datei hochladen.
Der Import benötigt keine Zugangsdaten zu Terra.

1. Den vollständigen Bericht als kommagetrennte CSV-Datei (bis 5 MB) auswählen.
2. Firma, Gerät oder VM und die vorgeschlagene Sicherungsgröße prüfen.
   Ein eindeutiger Computername ist vorausgewählt. Bei abweichenden Namen
   das Ziel suchen und in der Auswahlliste wählen. Mit **Überspringen**
   bleibt das System unverändert.
3. **Auswahl importieren** speichert die Systeme einzeln. Bei einem Fehler
   bleiben bereits gespeicherte Systeme erhalten und sind für einen erneuten
   Versuch in derselben Vorschau gesperrt.

Der Import gruppiert Aufträge nach **Parent Name**, **Site Name** und
**Computer**. Er legt das Modul bei Bedarf an und ersetzt die Aufträge und
die abrechenbare Sicherungsgröße des ausgewählten Ziels. Alle Aufträge zählen
unabhängig vom Status. 1.000 MB entsprechen 1 GB, 1 TB entspricht 1.000 GB.
Fehlt bei einem Auftrag die Größe, wird das ganze System übersprungen.

Die Auftragsdetails zeigen Name, Typ und Größe je Auftrag.
Im Modul ist außerdem der Uploadzeitpunkt sichtbar.

## CSV-Spalten

```csv
Computer,Job Name,Job Type,Last Backup Date,Last Backup Status,Skipped,Last Completed Backup,Backup Size,Agent Status,Site Name,Parent Name
" b1"," SQL-Accenon",VSS SQL Server,yesterday at 23:30,Completed,,yesterday at 23:30," 392,75 MB",Online," xx"," yy"
```
