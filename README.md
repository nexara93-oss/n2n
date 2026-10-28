# N2N Chat

A fast, simple Arabic RTL web chat app with a WhatsApp-like interface that works on desktop and mobile browsers.

- **Frontend:** HTML, CSS, JavaScript
- **Backend:** Node.js, Express, Socket.IO
- **Database:** MySQL

> **Important security note:** Messages and files are encrypted at rest on the server using AES-256-GCM, but this is **not end-to-end encryption (E2EE)**. The server owns the encryption key and can decrypt content. There is currently no device key exchange and no multi-device key support. See [Security and Privacy](#security-and-privacy).

## Features

- Fully Arabic RTL responsive UI for desktop and mobile.
- Direct chats and groups, with group creation, member management, and roles.
- Real-time text messages via Socket.IO with delivered and read indicators.
- Typing indicator and connection status (online/last seen).
- Image upload and preview, PDF upload and download.
- Emoji reactions, message deletion, and quick replies via context menu.
- User search, starting new chats, and profile editing.
- Dark/light mode, browser notifications, and mobile-friendly design.
- Retry failed messages and prevent duplicates using `client_id`.
- Rate limiting, CSP, and secure file uploads.

## Quick Start

### Requirements

- Node.js **20 or newer** (developed and tested on Node.js 26).
- MySQL **8.0 or newer** (or compatible MariaDB).
- npm.

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and edit the values:

```bash
copy .env.example .env
```

On Linux/macOS:

```bash
cp .env.example .env
```

Generate a random 32-byte encryption key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Put the output in `MESSAGE_ENCRYPTION_KEY`, and create a long random value for `SESSION_SECRET`.

### 3. Create the database

Create the database and user first (or use an existing user):

```sql
CREATE DATABASE n2n_chat CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'n2n'@'localhost' IDENTIFIED BY 'strong-password';
GRANT ALL PRIVILEGES ON n2n_chat.* TO 'n2n'@'localhost';
FLUSH PRIVILEGES;
```

Then run:

```bash
npm run db:init
npm run db:seed
```

- `db:init` creates tables and applies required migrations.
- `db:seed` creates demo accounts and the N2N Team conversation; it will not duplicate existing data.

### 4. Start the server

```bash
npm start
```

Then open:

```text
http://localhost:3000
```

### Access from a phone or another device on the network

The server listens on all network interfaces by default (`HOST=0.0.0.0` or `::`). `0.0.0.0` is a bind address, not a browser URL. Use the machine’s real IPv4 address instead, for example:

```text
http://192.168.0.2:3000
```

- Find the device address with `ipconfig` on Windows or `ip addr` on Linux/macOS.
- The phone and computer must be on the same Wi-Fi/LAN.
- On Windows, allow port `3000` in the firewall if needed:

```powershell
New-NetFirewallRule -DisplayName "N2N Chat (TCP 3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Any -RemoteAddress LocalSubnet
```

> Do not use `http://0.0.0.0:3000` from another device; use the real network address. For internet access, use a real domain and HTTPS behind a trusted reverse proxy.

For development with auto-restart:

```bash
npm run dev
```

## Temporary Development Database

If MySQL is not installed on the machine, you can use a temporary MySQL instance via `mysql-memory-server`:

```bash
npm run dev:mysql
```

- Downloads the MySQL binary once (may take several minutes on first run).
- Starts a temporary database, creates the schema and seed data, then starts the server on port `3000`.
- The temporary database is deleted when the process stops; this is for development only, not production.

> The script uses pinned MySQL version `8.4.13`. If your system does not support it, change `version` in `scripts/dev-mysql.js` to a version available for your system.

## Demo Accounts

After `npm run db:seed`:

| Username | Display Name | Password |
| --- | --- | --- |
| `ahmad` | Ahmad | `12345678` |
| `sara` | Sara | `12345678` |
| `omar` | Omar | `12345678` |

There is also a demo group called **N2N Team** containing all three accounts.

> Change demo passwords or delete demo accounts before any real use.

## Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `NODE_ENV` | Runtime environment (`development` or `production`). | `development` |
| `PORT` | HTTP port. | `3000` |
| `HOST` | Server bind address. `0.0.0.0` for all IPv4 interfaces, or `127.0.0.1` for localhost only. | `::` (all interfaces) |
| `APP_ORIGIN` | Full app origin, used for request checks and Socket.IO. | `http://localhost:3000` |
| `COOKIE_SECURE` | Set `1` behind HTTPS, or `0` for HTTP on LAN. If empty, derived from `APP_ORIGIN`. | — |
| `SESSION_SECRET` | Session signing/derivation secret. Must be random and strong (at least 32 chars in production). | — |
| `DB_HOST` | MySQL host. | `127.0.0.1` |
| `DB_PORT` | MySQL port. | `3306` |
| `DB_USER` | Database user. | `n2n` |
| `DB_PASSWORD` | Database password. | — |
| `DB_NAME` | Database name. | `n2n_chat` |
| `MESSAGE_ENCRYPTION_KEY` | AES-256 key in hex (64 characters). | — |
| `MAX_UPLOAD_BYTES` | Maximum uploaded file size in bytes. | `10485760` (10MB) |
| `TRUST_PROXY` | Set to `1` only behind a trusted reverse proxy. | `0` |

## Project Structure

```text
.
├─ db/
│  └─ schema.sql              # MySQL schema
├─ public/
│  ├─ index.html              # App UI (RTL)
│  ├─ css/styles.css          # Responsive styles and dark mode
│  ├─ js/api.js               # HTTP client
│  ├─ js/app.js               # UI logic and Socket.IO
│  ├─ assets/                 # Icons and logo
│  └─ manifest.json           # PWA manifest
├─ scripts/
│  ├─ dev-mysql.js            # Temporary MySQL for development
│  ├─ init-db.js              # Create schema
│  ├─ seed.js                 # Seed data
│  └─ check-syntax.js         # JS syntax check
├─ src/
│  ├─ app.js                  # Express and security setup
│  ├─ auth.js                 # Sessions and passwords
│  ├─ crypto.js               # Text and file encryption
│  ├─ db.js                   # MySQL connection and migrations
│  ├─ realtime.js             # Socket.IO, presence, typing
│  ├─ routes/                 # API routes
│  └─ services/               # Conversation, message, and user logic
├─ tests/                     # Unit tests
├─ server.js                  # HTTP + Socket.IO entry point
└─ .env.example
```

## API Summary

All routes are under `/api` and require a valid session except register and login.

| Method | Path | Function |
| --- | --- | --- |
| `POST` | `/auth/register` | Create account |
| `POST` | `/auth/login` | Log in |
| `POST` | `/auth/logout` | Log out |
| `GET` | `/auth/me` | Current user |
| `GET` | `/users?q=` | Search users |
| `GET` | `/conversations` | List conversations |
| `POST` | `/conversations/direct` | Open/create a direct chat |
| `POST` | `/conversations/group` | Create a group |
| `GET` | `/conversations/:id` | Conversation details |
| `GET` | `/conversations/:id/messages` | Messages (paginated) |
| `POST` | `/conversations/:id/messages` | Send a message or file |
| `POST` | `/conversations/:id/read` | Mark as read |
| `POST` | `/conversations/:id/members` | Add member |
| `PATCH` | `/conversations/:id` | Edit group |
| `DELETE` | `/conversations/:id/members/me` | Leave group |
| `DELETE` | `/messages/:id` | Delete message |
| `POST` | `/messages/:id/reactions` | Toggle reaction |
| `GET` | `/messages/:id/attachment` | Download/view attachment |

Main Socket.IO events: `message:new`, `message:deleted`, `message:reaction`, `conversation:read`, `conversation:new`, `conversation:updated`, `conversation:removed`, `typing`, `presence:update`.

Sending messages uses `multipart/form-data` with `clientId`, `body`, and optional `file`.

## Tests and Checks

```bash
npm test
npm run check
npm run smoke
```

- `npm test` runs unit tests (encryption, input validation, etc.).
- `npm run check` checks the syntax of all JavaScript files.
- `npm run smoke` tests the API against a running server on `http://localhost:3000` (or `SMOKE_URL`): login, direct and group conversations, messages, safe retry, attachments, read, reactions, deletion, and logout. Requires `npm run db:seed` first.

For manual API testing, use `curl` or Postman after saving the login cookie.

## Security and Privacy

### Implemented

- Passwords stored using **bcrypt** with salt.
- Sessions via `HttpOnly` and `SameSite=Lax` cookies; `Secure` in production; SHA-256 token hash stored in the database.
- Message text and files encrypted at rest using **AES-256-GCM** (key from environment variable).
- Upload type validation and binary signature (magic bytes) checks for images and PDF.
- Basic XSS protection via CSP and UI text sanitization using `textContent`.
- Rate limiting for login and registration.
- Origin checks for unsafe requests, and request/file size limits.
- Passwords and session tokens are not sent to the frontend.

### Not Implemented

- **No end-to-end encryption (E2EE).** Messages are decrypted on the server so it can display and archive them. Anyone with server access or `MESSAGE_ENCRYPTION_KEY` can read messages.
- No device key exchange, no multi-device keys, and no peer key verification.
- No voice/video calls and no disappearing messages.
- No backup or whole-database encryption.
- No independent security audit or penetration test.

### Production Recommendations

1. Always use HTTPS (behind Nginx, Caddy, or a load balancer) and set `NODE_ENV=production` and `APP_ORIGIN` to the real domain.
2. Use a limited-privilege MySQL user; do not use `root`.
3. Keep `.env` outside source control and restrict read permissions.
4. Take encrypted backups of the database and `data/uploads`.
5. Monitor logs, update dependencies, and rotate session secrets periodically.
6. If true E2EE is required, it is a major architectural change: keys must be generated on devices, content must be encrypted before sending, the private key must never be sent to the server, and groups/multi-device support must be designed separately.

## Maintenance and Migrations

- `initDatabase()` applies the schema from `db/schema.sql` and then checks required migrations automatically.
- The current migration adds `messages.client_id` and the unique index `(conversation_id, client_id)` for older databases.
- Changing `MESSAGE_ENCRYPTION_KEY` makes old messages undecryptable. Keep the key safe and do not change it without a migration plan.
- To remove demo data, drop and recreate the database, or delete accounts manually.

## Troubleshooting

- **`ECONNREFUSED 127.0.0.1:3306`**: MySQL is not running or DB credentials are incorrect. Check `DB_*` or use `npm run dev:mysql`.
- **Temporary MySQL download failure**: Check internet connection and available space in `%TEMP%\mysqlmsn`. If the version is unavailable for your system, change `version` in `scripts/dev-mysql.js`.
- **`npm` does not work in PowerShell**: Use `npm.cmd` on Windows.
- **Cannot connect to Socket.IO**: Check `APP_ORIGIN`, make sure the server port is open in the firewall, and use the same host/port in the browser.
- **Uploaded file rejected**: Allowed types are JPEG, PNG, WebP, GIF, and PDF only; default limit is 10MB.
- **Old messages do not appear**: Use the “Load older messages” button at the top of the conversation.