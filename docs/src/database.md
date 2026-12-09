# Datenmodell
## Datenbank-Rolle
Der Server führt die Migrationen beim Start mit der Rolle aus `CONEX_DATABASE_URL` aus.
Diese Rolle braucht das `CREATE`-Recht auf der Datenbank, z.B. als ihr Eigentümer:
der Migrator legt das Schema `drizzle` an, und die Suche nutzt Trigram-Indizes der
Erweiterung `pg_trgm`. `pg_trgm` ist ab Postgres 13 eine *trusted extension*,
die Rolle braucht dafür also keine Superuser-Rechte.

`pg_trgm` gehört zu den contrib-Modulen, die das offizielle `postgres`-Image und die
üblichen Distributionspakete mitbringen. Erlaubt eine verwaltete Datenbank nur
freigegebene Erweiterungen, muss `pg_trgm` dort freigegeben sein, oder ein
Administrator legt sie vor dem ersten Start an: `CREATE EXTENSION pg_trgm;`

## `tenants`
Allgemeine Kundendaten.

| Spalte            | Erforderlich | Zweck                                            |
| ----------------- | ------------ | ------------------------------------------------ |
| `id`              | ✔            | Primärschlüssel                                  |
| `tenant_group_id` |              | Teil einer Firmengruppe                          |
| `name`            | ✔            | Name                                             |
| `customer_number` |              | eindeutige Kundennummer (wie in TANSS)           |
| `website`         |              | primäre Webseite und Domäne                      |
| `emails`          | ✔            | Liste: allgemeine Mail-Adressen, z.B. `info@...` |
| `phones`          | ✔            | Liste: Hauptnummern, Zentrale, ...               |
| `comments`        |              | Hinweise zum Kunden o.ä.                                                 |

## `tenant_contacts`
Ansprechpartner einer Firma: Mitarbeiter der Firma, je mit optionaler Rolle, in
Anzeigereihenfolge. Ein Mitarbeiter kann mehrere Rollen haben. Solange er
Ansprechpartner ist, kann er weder gelöscht noch aus der Firma entfernt werden.

| Spalte            | Erforderlich | Zweck                                                |
| ----------------- | ------------ | ---------------------------------------------------- |
| `id`              | ✔            | Primärschlüssel                                      |
| `tenant_id`       | ✔            | Firma                                                |
| `employee_id`     | ✔            | Mitarbeiter, muss zur Firma gehören                  |
| `contact_role_id` |              | Rolle aus `contact_roles` (leer = allgemein)         |
| `position`        | ✔            | Reihenfolge, 0 = Hauptansprechpartner                |

## `contact_roles`
Rollen der Ansprechpartner (`IT-Ansprechpartner`, `Geschäftsführung`, …),
gepflegt unter Mitarbeiter → Ansprechpartnerrollen. Nur löschbar, solange
niemand die Rolle hat.

| Spalte        | Erforderlich | Zweck              |
| ------------- | ------------ | ------------------ |
| `id`          | ✔            | Primärschlüssel    |
| `name`        | ✔            | eindeutiger Name   |
| `description` |              | Beschreibung       |
