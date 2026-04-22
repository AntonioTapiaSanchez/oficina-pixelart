# Remote Access Security Design

## Problem

Oficina Pixelart can be exposed remotely via Cloudflare Tunnel, but currently has no real authentication. JWT tokens are decoded without verification, most endpoints are unprotected, WebSocket has no auth, and the default role is controller. Any developer exposing their instance remotely is fully open to attack.

## Use Case

Each developer runs their own instance locally. They need to:
1. Access their own instance remotely (phone, home laptop, etc.)
2. Optionally let a coworker access their instance for emergencies (e.g., "push my local changes")

## Approach: Temporal Code + Session Tokens

Chosen over Cloudflare Access (overengineered) and URL-embedded tokens (insecure). Two independent security layers: random tunnel URL + cryptographic access code.

---

## 1. Authentication Flow

### Owner (local)

1. Starts tunnel from UI (existing feature)
2. Clicks "Generar codigo de acceso"
3. Sees: code `K7M-P2N` + tunnel URL + QR
4. Shares code + URL/QR via Slack/WhatsApp
5. Monitors active sessions panel with device info
6. Can revoke individual sessions or all at once

### Remote User

1. Opens tunnel URL in browser
2. Sees login screen: "Ingresa el codigo de acceso"
3. Enters code in OTP-style input (6 chars, XXX-XXX)
4. Server validates → assigns session token → registers device
5. Token stored in `localStorage` for persistence across reloads/restarts
6. Redirected to full app with controller access
7. Subtle banner: "Sesion remota — conectado al equipo de [owner]"

### Session Revocation

When revoked by owner, remote user sees immediately via WebSocket:
- "Tu sesion ha sido revocada. Contacta al dueno para un nuevo codigo."
- Redirect to login screen

---

## 2. Endpoint & WebSocket Protection

### HTTP Middleware

```
Request →
  ├─ localhost? → controller access, no token needed
  │  (detected via req.socket.remoteAddress === 127.0.0.1/::1
  │   AND no CF-Connecting-IP header present)
  └─ remote?   → check session token in:
       │  1. Cookie: session-token (httpOnly, Secure, SameSite=Strict)
       │
       ├─ valid + not expired? → controller access, update lastActivity
       ├─ /auth/* route?       → allow (login flow)
       └─ invalid/missing/expired? → 401, redirect to login
           (client must clear localStorage and redirect on 401)
```

### WebSocket

Token is NOT passed in query string (proxies log URLs). Instead, use auth handshake:

```
Upgrade to /ws →
  ├─ localhost? → connect directly
  └─ remote?   → accept connection in "unauthenticated" state
       │         → client MUST send {"type":"auth","token":"..."} as first message
       │         → server ignores all other messages until auth succeeds
       │         → 5-second timeout: if no valid auth → disconnect
       │
       ├─ auth valid?   → mark as authenticated, associate device
       └─ auth invalid? → disconnect with close code 4001
```

### Public Endpoints (no auth required)

Only these:
- `GET /auth/login` — login screen
- `POST /auth/verify` — validate code, get session token
- `GET /api/tunnel/qr` — QR code (only when tunnel active)

**Everything else requires valid session token when accessed remotely.**

### Static Files

`express.static` serves the client bundle before auth middleware. This is acceptable because:
- The app is open-source — no secrets in client code
- The login screen itself needs HTML/CSS/JS to render
- Real protection is on API endpoints (data and actions)

---

## 3. Session & Device Management

### Data Structures (in-memory, RAM only)

```typescript
interface AccessCode {
  code: string;          // "K7M-P2N"
  createdAt: number;     // timestamp
  tunnelId: string;
}

interface Session {
  id: string;            // crypto.randomUUID() — used in API/UI, never expose token
  token: string;         // 64-char hex — only used for validation, never returned in API
  deviceName: string;    // "iPhone 14 / Safari" — parsed via ua-parser-js
  ip: string;            // from CF-Connecting-IP header (real client IP behind Cloudflare)
  authenticatedAt: number;
  lastActivity: number;
  expiresAt: number;     // authenticatedAt + 12h (hard TTL)
  idleExpiresAt: number; // lastActivity + 1h (idle timeout, recalculated on each request)
}

// Server state
let activeCode: AccessCode | null;
const sessions: Map<string, Session>;  // tokenId → Session
const ipAttempts: Map<string, { count: number; blockedUntil: number }>;
let globalFailures: { count: number; since: number };  // global rate limit across all IPs
```

### API Endpoints

| Endpoint | Access | Description |
|----------|--------|-------------|
| `POST /auth/generate-code` | localhost only | Generate new code, invalidate previous + all sessions |
| `POST /auth/verify` | public | Validate code → return session token + register device |
| `GET /auth/sessions` | localhost only | List active devices |
| `DELETE /auth/sessions/:tokenId` | localhost only | Revoke individual session |
| `DELETE /auth/sessions` | localhost only | Revoke all sessions |
| `POST /auth/logout` | authenticated remote | Remote user voluntary logout (deletes own session) |

### Lifecycle Rules

- **Generate new code** = revoke previous code + all existing sessions
- **Tunnel stops** = everything dies (code + sessions)
- **Server restarts** = everything dies (RAM only, by design)
- **Max 3 simultaneous devices** per code
- **Session hard TTL: 12 hours** from authenticatedAt — auto-expires even if active
- **Session idle timeout: 1 hour** of no requests — auto-expires
- **Alert every 4 hours** from first session creation via WebSocket to owner: "Regenerate code?" Dismissing resets timer for another 4h.

---

## 4. Owner UI — Remote Access Panel

Visible **only when tunnel is active**, in toolbar/settings area.

### With active code

```
┌─ Acceso Remoto ──────────────────────────────────┐
│                                                   │
│  Codigo: K7M-P2N          [Copiar] [Regenerar]   │
│  Tunnel: https://abc-xyz.trycloudflare.com        │
│  [QR]  [Copiar link]                              │
│                                                   │
│  ── Sesiones activas (2/3) ──────────────────     │
│                                                   │
│  * MacBook Pro / Chrome                           │
│    190.25.xx.xx — hace 2h — activo hace 5min      │
│    [Revocar]                                      │
│                                                   │
│  * iPhone 14 / Safari                             │
│    181.52.xx.xx — hace 30min — activo hace 2min   │
│    [Revocar]                                      │
│                                                   │
│  [Revocar todas]                                  │
└───────────────────────────────────────────────────┘
```

### Without tunnel

```
Inicia el tunnel para habilitar acceso remoto.
[Iniciar tunnel]
```

### Periodic Alert (every 4h)

Toast notification:
```
Llevas 4h con sesiones remotas activas.
Considera regenerar el codigo de acceso.
[Regenerar ahora]  [Descartar]
```

---

## 5. Remote User UI

### Login Screen

OTP-style input — 6 individual character boxes with auto-advance.
- Case-insensitive (auto-uppercase)
- Invalid code: "Codigo incorrecto. Verifica con el dueno."
- Session limit reached: "Limite de dispositivos alcanzado. Pide al dueno que libere una sesion."
- 3 failed attempts per IP → 5 min block

### After Authentication

Full app, identical to owner, with persistent banner:
```
Sesion remota — conectado al equipo de [owner name]
```

### Session Expired (TTL or idle)

Same as revocation — client receives WebSocket message or gets 401 on next request:
```
Tu sesion ha expirado.
Solicita un nuevo codigo de acceso.
[Volver al login]
```

### Session Revoked

Immediate via WebSocket:
```
Tu sesion ha sido revocada.
Contacta al dueno para un nuevo codigo de acceso.
[Volver al login]
```

### Logout (voluntary)

Button in remote user banner. Calls `POST /auth/logout`, clears localStorage, redirects to login.

### Client-Side 401 Handling

All API calls and WebSocket disconnects must handle auth failures:
- On HTTP 401 → clear `session-token` from localStorage → redirect to login
- On WebSocket close code 4001 → same behavior
- This handles edge cases: token revoked while tab is closed, server restarted, etc.

---

## 6. Security Technical Details

### Token Generation

```
Access code:    crypto.randomBytes(3) → base36 → "XXX-XXX" format
Session token:  crypto.randomBytes(32) → hex → 64 characters
Session ID:     crypto.randomUUID() → used in API/UI (never expose the token)
```

### CORS Policy

When tunnel is active, restrict `Access-Control-Allow-Origin` to:
- The active tunnel URL (e.g., `https://abc-xyz.trycloudflare.com`)
- `http://localhost:5173` and `http://127.0.0.1:5173`

When no tunnel, keep current behavior (localhost origins only).

### Storage

| Data | Where | Cleared when |
|------|-------|-------------|
| Active code | Server RAM | Tunnel closes, regenerated, or revoked |
| Sessions map | Server RAM | Tunnel closes, revoked, or code regenerated |
| Session token (client) | `localStorage` | Session revoked or manual logout |

**Nothing persisted to disk.** Server restart = full invalidation. This is a feature.

### Attack Mitigations

| Attack | Mitigation |
|--------|-----------|
| Brute force | 3 attempts per IP → 5 min block + global limit: 10 failures across all IPs in 15 min → code auto-locks (owner must regenerate) |
| Stolen token | Instant revocation from localhost |
| Replay attack | Tokens are 32-byte random, not predictable |
| MITM | Cloudflare tunnel provides HTTPS/TLS |
| Leaked code | Single active code, regenerate kills it |
| Zombie sessions | Hard TTL 12h + idle timeout 1h + 4h alert |
| Session fixation | Client handles 401 by clearing localStorage + redirect to login |
| Host header spoofing | Localhost detected via req.socket.remoteAddress, not Host header |
| Token leakage in URLs | WebSocket uses auth handshake message, not query params |
| Mass code sharing | Max 3 simultaneous devices |

### What We Don't Implement (and why)

- **Signed JWTs** — opaque tokens in RAM are simpler and equally secure when the same server issues and validates
- **Cloudflare Access** — unnecessary external dependency for team emergency use
- **Database** — RAM-only is perfect for temporary sessions; server restart = clean slate
- **Per-endpoint rate limiting** — global brute force protection on login + code auto-lock is sufficient; everything else is token-gated

---

## 7. File Changes

### Modified Files

| File | Change |
|------|--------|
| `server/src/role-auth.ts` | Replace broken JWT decode with session token validation |
| `server/src/index.ts` | Add auth middleware to ALL remote endpoints |
| `server/src/ws.ts` | Validate token on WebSocket upgrade |
| `server/src/tunnel-manager.ts` | Protect start/stop with localhost-only; clear sessions on tunnel stop |

### New Files

| File | Responsibility |
|------|---------------|
| `server/src/remote-auth.ts` | Code generation, session management, token validation |
| `server/src/auth-routes.ts` | `/auth/*` endpoint handlers |
| `server/src/auth-middleware.ts` | Middleware intercepting remote requests |
| `client/src/components/RemoteLoginScreen.tsx` | OTP login screen for remote users |
| `client/src/components/RemoteAccessPanel.tsx` | Session management panel for owner |
