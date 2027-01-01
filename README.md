# Wolf Moderationsbot

Wolf ist ein Discord-Moderationsbot mit einem Astro-Dashboard. Für lokale Entwicklung werden der Bot und das Dashboard in getrennten Terminals gestartet.

## Voraussetzungen

- Node.js 22.23.4 oder neuer
- Eine Discord-Anwendung mit Bot
- `npm install` im Projektordner

## Discord und lokale Konfiguration

1. Erstelle oder öffne die Wolf-Anwendung im [Discord Developer Portal](https://discord.com/developers/applications).
2. Kopiere `.env.example` nach `.env` oder ergänze die vorhandene `.env`, ohne vorhandene Bot-Werte zu überschreiben.
3. Setze `DISCORD_CLIENT_ID` auf die Anwendungs-ID und `DISCORD_CLIENT_SECRET` auf das OAuth2-Client-Secret.
4. Trage unter **OAuth2 → Redirects** die lokale Callback-URL `http://localhost:4321/api/auth/callback` und für den Produktivbetrieb `https://<deine-vercel-domain>/api/auth/callback` ein. `DISCORD_REDIRECT_URI` muss jeweils exakt zur verwendeten Umgebung passen.
5. Setze `TOKEN` auf das Bot-Token. `BOT_API_KEY` muss als gemeinsamer, zufälliger geheimer Schlüssel sowohl dem Bot als auch dem Dashboard bekannt sein.
6. Aktiviere unter **Bot → Privileged Gateway Intents** den **Server Members Intent** für Welcome-/Leave- und Mitglieder-Logs sowie den **Message Content Intent** für Nachrichten-Logs.
7. Für YouTube/Twitch unter OAuth2 jeweils lokale und produktive Callback-URLs registrieren und die jeweiligen Client-ID/Secrets in der passenden Umgebung setzen. Zugriffstokens dieser Anbieter werden nicht dauerhaft gespeichert.

OAuth2-Client-Secret, Bot-Token und `BOT_API_KEY` gehören nur in `.env`; veröffentliche sie nicht und sende sie nicht im Chat.

## Starten

Terminal 1 – Dashboard:

```powershell
npm run site:dev
```

Terminal 2 – Discord-Bot:

```powershell
npm run dev
```

Terminal 3 – Statusmonitor:

1. Setze `STATUS_MONITOR_KEY` in `.env` auf einen zufälligen, geheimen Wert und trage denselben Schlüssel auch auf dem Monitor-Rechner ein.
2. Setze `STATUS_PUBLIC_URL` auf die öffentliche Adresse, unter der das Dashboard erreichbar ist.
3. Starte den Monitor mit:

```powershell
npm run status:monitor
```

Der lokale Monitor prüft Website, Dashboard und Discord-Bot standardmäßig jede Minute. Messungen werden lokal gepuffert, falls das Dashboard vorübergehend nicht erreichbar ist, und später übertragen. Für zuverlässige Messungen muss der Monitor dauerhaft auf einem **anderen, ständig erreichbaren Rechner bzw. Host** als Dashboard und Bot laufen. Wird der Monitor beendet oder schläft sein Rechner, werden die fehlenden Messungen nach drei Minuten als unbekannt und im Verlauf grau angezeigt. Die öffentliche Seite `/status` bindet den Upcore-Statusmonitor ein; von dort führen Links zurück zur Website, zum Dashboard und zum Discord-Support. Die Upcore-Seite ist zusätzlich direkt unter `https://wolf.upcore.app/status/wolf` erreichbar.

Slash-Commands registrierst du mit `npm run deploy`. Für eine schnelle Test-Registrierung setze `DEV_MODE=true` und `DEV_GUILD_ID` auf deine Testserver-ID; globale Commands registrierst du mit `DEV_MODE=false`.

Öffne anschließend `http://localhost:4321`. Über **Bot einladen** wird Wolf zu Discord hinzugefügt; über **Dashboard** meldest du dich mit Discord an. Das OAuth-Konto muss auf dem Server **Server verwalten** oder **Administrator** besitzen. Das Profilmenü enthält persönliche Einstellungen, Verbindungen und Abmelden; die Glocke öffnet den Benachrichtigungsbereich.

Der Bot übermittelt die Serverliste beim Start, bei Serverbeitritten/-austritten und danach alle 30 Sekunden; die Dashboard-Seite aktualisiert die Bot-Statusanzeigen automatisch. Zusätzlich lädt das Dashboard die vom angemeldeten Benutzer verwaltbaren Discord-Server im Minutentakt neu, auch wenn Wolf dort noch nicht eingeladen wurde. Dafür werden Discord-OAuth-Tokens verschlüsselt in der Datenbank gespeichert; die Verschlüsselung ist an `DISCORD_CLIENT_SECRET` gebunden. Nach dem Update müssen bestehende Dashboard-Sitzungen einmalig erneut mit Discord anmelden, damit die Token erteilt werden. Im Produktivbetrieb läuft das Dashboard auf Vercel, der Discord-Bot bleibt auf Infynix. Setze dort `API_URL` auf die Vercel-Projekt-Domain und verwende denselben `BOT_API_KEY` auf beiden Hosts.

Für einen lokalen Produktionsbuild:

```powershell
npm run site:build
```

## Produktivbetrieb mit Vercel und Infynix

Importiere das GitHub-Repository in Vercel und setze das Root Directory auf den Projektordner mit `package.json` und `astro.config.mjs`. Wähle Astro als Framework, verwende `npm run build` als Build Command und lasse das Output Directory automatisch erkennen. Der Astro-Vercel-Adapter erzeugt die Routing-Konfiguration und Serverfunktion für Dashboard, API und Startseite. Stelle in den Project Settings unter **Environment Variables** sicher, dass die Produktions- und Preview-Umgebungen die jeweils passenden Werte erhalten.

Vercel-Funktionen brauchen eine dauerhafte Datenbank. Die lokale SQLite-Datei ist nur für Entwicklung und Tests gedacht; sie ist in einer Serverless-Umgebung nicht persistent. Die Anwendung verwendet eine MySQL-/MariaDB-Datenbank bei Infynix. Trage die folgenden Werte in Vercel unter **Project Settings → Environment Variables** ein:

| Variable | Wert |
| --- | --- |
| `DB_HOST` | Hostname aus dem Infynix-Datenbank-Panel |
| `DB_PORT` | Port aus dem Infynix-Datenbank-Panel |
| `DB_NAME` | Datenbankname aus dem Infynix-Panel |
| `DB_USER` | Datenbankbenutzer aus dem Infynix-Panel |
| `DB_PASSWORD` | Datenbankpasswort aus dem Infynix-Panel |
| `DB_SSL` | Standard ist `true`; setze `false` nur, wenn Infynix kein TLS unterstützt |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | Discord-Anwendungsdaten |
| `DISCORD_REDIRECT_URI` | `https://<deine-vercel-domain>/api/auth/callback` |
| `TOKEN` | Discord-Bot-Token (wird vom Dashboard zum Abruf der Bot-Kanäle benötigt) |
| `BOT_API_KEY` | Gemeinsames, langes Geheimnis für Bot und Dashboard |
| `STATUS_MONITOR_KEY` | Gemeinsames Geheimnis für den optionalen Statusmonitor |
| `STATUS_PUBLIC_URL` | `https://<deine-vercel-domain>` |

YouTube-/Twitch-OAuth-Zugangsdaten sind optional. Falls diese Funktionen verwendet werden, registriere zusätzlich `https://<deine-vercel-domain>/api/connections/youtube/callback` und `https://<deine-vercel-domain>/api/connections/twitch/callback` bei den jeweiligen Anbietern und setze die zugehörigen Variablen in Vercel.

Vercel und Infynix müssen eine Verbindung zur Datenbank herstellen können; prüfe Firewall- und TLS-Einstellungen beim Datenbankanbieter. Der Datenbankbenutzer benötigt Rechte zum Anlegen der Tabellen. Die Zugangsdaten gehören ausschließlich in die geschützten Umgebungsvariablen von Vercel bzw. Infynix, niemals in Git oder den Chat. Die Tabellen werden beim ersten Start der Serverfunktion automatisch angelegt.

Auf Infynix läuft nur der Discord-Bot. Setze dort `API_URL=https://<deine-vercel-domain>`, `TOKEN` und denselben `BOT_API_KEY` wie in Vercel. Setze `STATUS_PUBLIC_URL` auf dem Rechner des Statusmonitors auf dieselbe Vercel-Adresse. Vercel und Infynix müssen dieselben Discord-Client- und Bot-Konfigurationen verwenden.

Bestehende Daten aus der lokalen SQLite-Datei werden nicht automatisch zu Infynix übertragen. Stoppe vor der Migration Dashboard und Bot, sichere `.data/wolf.sqlite` und trage die Infynix-Datenbankwerte vorübergehend in `.env` ein. Die Quelldatei ist standardmäßig `.data/wolf.sqlite`; für einen anderen Pfad setze `WOLF_DATABASE_PATH`. Starte dann:

```powershell
npm run db:migrate:mysql
```

Das Skript legt das MySQL-/MariaDB-Schema an und überträgt die vorhandenen Tabellen ohne Quelldaten zu löschen. Verwende dafür eine leere Zieldatenbank; vorhandene Datensätze mit denselben Schlüsseln werden durch die SQLite-Daten aktualisiert. Ein erneuter Lauf ist dadurch möglich. Prüfe die ausgegebenen Tabellenzahlen und melde dich nach dem Wechsel einmal neu am Dashboard an. Für lokale Entwicklung ohne `DB_*`-Variablen bleibt SQLite aktiv.

## Rechtliche Seiten

Die öffentlichen Seiten `/impressum`, `/datenschutz` und `/nutzungsbedingungen` sind Entwürfe auf Basis der aktuell implementierten Funktionen. Vor einer öffentlichen Nutzung müssen mindestens die markierte ladungsfähige Anschrift, die genaue Infynix-Gesellschaft, die Vertrags- und Regionsangaben von Vercel, Protokollaufbewahrung und gegebenenfalls Unterauftragnehmer geprüft und ergänzt werden. Prüfe außerdem, ob für den Einsatz durch Serverbetreiber ein Auftragsverarbeitungsvertrag benötigt wird. Die Rechtstexte sind keine anwaltliche Prüfung.

Die Datenschutzerklärung nennt die derzeitige Datenverarbeitung: Discord-OAuth, optionale YouTube-/Twitch-Profilverbindungen, Servereinstellungen, Verwarnungen, optionale Discord-Logging- und Meldungskanäle sowie den Statusmonitor. Es gibt keine Tracking-/Werbe-Cookies; verwendet werden technisch notwendige OAuth- und Sitzungscookies. Rechtstexte müssen bei Änderungen an Funktionen, Anbietern oder Speicherfristen angepasst werden.

## Dashboard-Module

Die Serverauswahl und Discord-OAuth-Anmeldung sind eingerichtet. Willkommen-/Abschied, Logging, Moderation (einschließlich `/report`) und Tickets lassen sich pro Server separat aktivieren oder pausieren; die Einstellungen dieser Module bleiben beim Pausieren erhalten. Im Moderations-Dashboard können Rollen für Mute, Warn, Kick, Ban und das Ansehen der Verwarnungshistorie festgelegt werden. Die Ban-Rollen gelten auch für `/banlist` und `/unban`; `/clear` verwendet weiterhin die Discord-Berechtigung. Mitglieder mit einer Rolle auf der Blacklist sind von Verwarnungen, Mutes, Kicks, Banns und automatischen Strafen ausgenommen. Die Warnungs-Automatik lässt Mindestanzahl, Zählzeitraum, automatische Strafe und Dauer zeitlich begrenzter Mutes oder Banns konfigurieren; temporäre Banns werden automatisch aufgehoben. Zugeordnete Rollen dürfen Aktionen unabhängig von den zugehörigen Discord-Mitgliederberechtigungen verwenden; ohne Rollenauswahl gilt die bisherige Discord-Berechtigung. Serverinhaber und Administratoren behalten immer Zugriff. Willkommen- und Abschiedsnachrichten, Logging- und Meldungskanäle lassen sich pro Server konfigurieren. Mitglieder können andere Nutzer mit `/report` an das Moderationsteam melden; Name und Discord-ID der meldenden Person erscheinen im ausgewählten Discord-Kanal, nicht in der Wolf-Datenbank. Der Kanal sollte daher auf das Moderationsteam beschränkt sein. Das Logging protokolliert bearbeitete und gelöschte Nachrichten sowie Mitgliederbeitritte und -austritte. Im Ticketmodul lassen sich mehrere Panels mit jeweils eigener Kategorie, Support-Rolle und Panel-Kanal erstellen und bearbeiten. Veröffentlichte Panels erstellen private Ticket-Kanäle. Für den Ticketabschluss muss ein Transcript-Archivkanal eingerichtet sein, der nur für das Support-Team sichtbar sein sollte. Beim Schließen wird das HTML-Transcript dort gespeichert, dem Ersteller per DM gesendet und anschließend der Ticketkanal gelöscht. Es umfasst höchstens die letzten 1.000 Nachrichten und kann bei sehr großen Dateien weiter gekürzt werden. Die öffentliche Seite `/status` bindet den Upcore-Statusmonitor ein und bietet Navigation zurück zu Website, Dashboard und Support.

### Teamverwaltung

„Teamverwaltung“ ist die Admin-Konfigurationsübersicht; das separate Team-Dashboard ist unter `/team-dashboard/{guildId}` erreichbar. Admins konfigurieren Teamleitungsrollen und sortierbare Rangrollen sowie aktivierbare Team-Module. Teammitglieder können ihre Verfügbarkeit mit einer optionalen Notiz melden; Teamleitungen sehen die Teamübersicht und können Ränge ändern. Admins können Stellen veröffentlichen; angemeldete Mitglieder des jeweiligen Discord-Servers bewerben sich unter `/bewerbung/{guildId}`. Teamleitungen und Admins prüfen Bewerbungen, weisen offene Tickets Teammitgliedern zu und sehen protokollierte Aktivitäten von `/warn`, `/ban`, `/kick`, `/mute`, `/unban` und `/clear`. Die Modul-Karten aus der Referenz sind sichtbar; eigene Domains/Links, Kalender, Abwesenheitsfreigaben, erweiterte Aktivitätsziele, Discord-Teamliste, interne Verwarnungen, Kummerkasten, Widersprüche, Dokumente und Probezeit sind als nächste Ausbaustufen markiert und noch nicht aktivierbar. Für Rangänderungen braucht der Bot die Discord-Berechtigung „Rollen verwalten“ sowie eine passende Rollenposition. Der Mitgliederabruf setzt den privilegierten Discord-Gateway-Intent „Servermitglieder“ für den Bot voraus.
