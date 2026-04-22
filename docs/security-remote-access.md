# Oficina Pixelart — Documento de Seguridad: Acceso Remoto

**Version:** 1.0
**Fecha:** 2026-03-22
**Estado:** Implementado
**Clasificacion:** Interno — Equipo de Ciberseguridad

---

## 1. Resumen Ejecutivo

Oficina Pixelart es una herramienta de desarrollo local que visualiza agentes de Claude Code. Cada desarrollador ejecuta su propia instancia en su maquina. El acceso remoto permite al desarrollador conectarse desde otros dispositivos o, en emergencias, permitir que un companero acceda a su instancia.

La seguridad se basa en **dos capas independientes**: URL aleatoria del tunnel + codigo de acceso temporal. Si una capa se compromete, la otra protege.

---

## 2. Arquitectura de Red

| Componente | Puerto | Binding | Acceso |
|-----------|--------|---------|--------|
| API Server (Express) | 4800 | 127.0.0.1 | Solo localhost por defecto |
| WebSocket | 4800 | 127.0.0.1 | Solo localhost por defecto |
| Client (Vite dev) | 5173 | localhost | Solo desarrollo local |

### Exposicion Remota (opt-in)

El acceso remoto solo se activa cuando el desarrollador inicia manualmente un Cloudflare Tunnel desde la UI. El tunnel genera una URL aleatoria HTTPS (ej: `https://random-words.trycloudflare.com`).

**Sin tunnel activo = sin superficie de ataque remota.**

---

## 3. Modelo de Autenticacion

### 3.1 Acceso Local (localhost)

| Aspecto | Detalle |
|---------|---------|
| Autenticacion | Ninguna requerida |
| Deteccion | `req.socket.remoteAddress` === 127.0.0.1/::1/::ffff:127.0.0.1 Y ausencia de header `CF-Connecting-IP` |
| Justificacion | El binding a 127.0.0.1 garantiza que solo procesos locales pueden conectar. No se usa el header `Host` (spoofeable) |

### 3.2 Acceso Remoto (tunnel)

| Aspecto | Detalle |
|---------|---------|
| Capa 1 | URL aleatoria del tunnel (oscuridad) |
| Capa 2 | Codigo de acceso temporal de 6 caracteres |
| Sesion | Token opaco de 64 caracteres hex en cookie httpOnly |
| Transporte | HTTPS/TLS proporcionado por Cloudflare |

### 3.3 Flujo de Autenticacion

```
Desarrollador (local)                    Companero (remoto)
        |                                       |
   1. Inicia tunnel                              |
   2. Genera codigo "K7M-P2N"                    |
   3. Comparte codigo por Slack           4. Abre URL del tunnel
        |                                 5. Ve pantalla de login
        |                                 6. Ingresa codigo
        |                                 7. Servidor valida
        |                                 8. Recibe cookie httpOnly
        |                                 9. Acceso concedido
        |                                       |
  10. Ve sesion activa en panel                  |
  11. Puede revocar en cualquier momento         |
```

---

## 4. Controles de Seguridad

### 4.1 Generacion de Codigo de Acceso

| Control | Implementacion |
|---------|---------------|
| Generacion | `crypto.randomBytes(3)` — CSPRNG del sistema operativo |
| Formato | 6 caracteres alfanumericos hex (XXX-XXX) |
| Unicidad | Solo un codigo activo a la vez |
| Invalidacion | Generar nuevo codigo invalida el anterior + todas las sesiones |
| Vida util | Muere con el tunnel o cuando el dueno lo revoca |

### 4.2 Session Tokens

| Control | Implementacion |
|---------|---------------|
| Generacion | `crypto.randomBytes(32)` — 256 bits de entropia |
| Formato | 64 caracteres hexadecimales |
| Almacenamiento servidor | RAM solamente (Map en memoria) — no persiste a disco |
| Almacenamiento cliente | Cookie con flags de seguridad |
| Identificador publico | UUID v4 separado (`crypto.randomUUID()`) — el token nunca se expone en APIs |

### 4.3 Cookie de Sesion

| Flag | Valor | Justificacion |
|------|-------|---------------|
| `httpOnly` | `true` | No accesible via JavaScript — protege contra XSS |
| `secure` | `true` | Solo se envia sobre HTTPS (tunnel siempre es HTTPS) |
| `sameSite` | `strict` | No se envia en requests cross-site — protege contra CSRF |
| `maxAge` | 12 horas | Expiracion automatica en el browser |

### 4.4 Expiracion de Sesiones

| Tipo | Duracion | Comportamiento |
|------|----------|---------------|
| TTL absoluto | 12 horas | Sesion expira sin importar actividad |
| Idle timeout | 1 hora | Sesion expira tras 1h de inactividad |
| Revocacion manual | Inmediata | El dueno puede revocar cualquier sesion al instante |
| Cierre de tunnel | Inmediata | Todas las sesiones mueren con el tunnel |
| Reinicio del servidor | Inmediata | Todo en RAM — reinicio limpia todo |

### 4.5 Proteccion contra Fuerza Bruta

| Control | Parametro | Comportamiento |
|---------|-----------|---------------|
| Rate limit por IP | 3 intentos fallidos | Bloqueo de 5 minutos para esa IP |
| Rate limit global | 10 fallos en 15 minutos (cualquier IP) | Codigo se bloquea — el dueno debe regenerar |
| Ventana deslizante | 15 minutos | Los fallos antiguos expiran automaticamente |

**Analisis de resistencia:**

Un atacante con 1,000 IPs rotativas obtiene 3,000 intentos cada 5 minutos. Pero el rate limit global detiene el ataque a los 10 intentos totales, bloqueando el codigo completamente. Solo el dueno (localhost) puede desbloquearlo generando un nuevo codigo.

### 4.6 Limite de Dispositivos

| Control | Valor |
|---------|-------|
| Maximo sesiones simultaneas | 3 dispositivos |
| Exceso | Rechazado con mensaje al usuario |
| Tracking | User-Agent + IP real (via `CF-Connecting-IP`) |

---

## 5. Proteccion de Endpoints

### 5.1 Middleware de Autenticacion

```
Request HTTP entrante
  |
  +-- Es localhost? (socket address, no Host header)
  |     SI --> Acceso completo, sin restricciones
  |
  +-- Es ruta publica? (/auth/verify, /auth/status, archivos estaticos)
  |     SI --> Permitir (necesario para pantalla de login)
  |
  +-- Tiene cookie session-token valida?
  |     SI --> Acceso completo, actualizar lastActivity
  |     NO --> HTTP 401, redirigir a login
```

### 5.2 Clasificacion de Endpoints

| Categoria | Proteccion | Ejemplos |
|-----------|-----------|----------|
| Archivos estaticos (SPA) | Ninguna | HTML, CSS, JS — necesarios para mostrar login |
| Rutas de auth publicas | Ninguna | `/auth/verify`, `/auth/status` |
| Gestion de sesiones | Solo localhost | `/auth/generate-code`, `/auth/sessions` |
| Control de tunnel | Solo localhost | `/api/tunnel/start`, `/api/tunnel/stop` |
| APIs de datos | Token requerido (remoto) | `/api/agents`, `/api/connect`, etc. |
| Terminal/ejecucion | Token requerido (remoto) | `/api/terminal/exec` |
| WebSocket | Token requerido (remoto) | `/ws` |

### 5.3 WebSocket

| Control | Implementacion |
|---------|---------------|
| Auth primaria | Cookie de sesion en upgrade request (automatico, same-origin) |
| Auth fallback | Mensaje `{"type":"auth","token":"..."}` como primer frame |
| Timeout | 5 segundos para autenticarse o se cierra la conexion (code 4001) |
| Revocacion push | Si el dueno revoca una sesion, el servidor cierra la conexion WebSocket inmediatamente |
| Limpieza periodica | Cada 60 segundos, verifica sesiones expiradas y cierra conexiones invalidas |
| Broadcast | Solo a clientes autenticados |

---

## 6. CORS (Cross-Origin Resource Sharing)

| Escenario | Origenes permitidos |
|-----------|-------------------|
| Sin tunnel | `localhost:5173`, `127.0.0.1:5173`, `localhost:4800`, `127.0.0.1:4800` |
| Con tunnel | Los anteriores + URL exacta del tunnel (ej: `https://abc-xyz.trycloudflare.com`) |

| Header | Valor |
|--------|-------|
| `Access-Control-Allow-Credentials` | `true` (necesario para cookies cross-origin) |
| `Access-Control-Allow-Origin` | Whitelist dinamica (NO wildcard) |
| `Access-Control-Allow-Methods` | GET, POST, PUT, DELETE, OPTIONS |
| `Access-Control-Allow-Headers` | Content-Type |

---

## 7. Deteccion de Localhost (anti-spoofing)

La deteccion de acceso local NO usa el header `Host` (manipulable por un atacante). En su lugar:

```
Verificacion de localhost:
  1. req.socket.remoteAddress es 127.0.0.1, ::1, o ::ffff:127.0.0.1
  Y
  2. NO existe el header CF-Connecting-IP

Ambas condiciones deben cumplirse.
```

**Por que la condicion 2:** Cloudflare inyecta `CF-Connecting-IP` en todas las requests que pasan por el tunnel. Si una request tiene este header, vino del tunnel (remota), incluso si `remoteAddress` es 127.0.0.1 (porque cloudflared corre localmente).

---

## 8. Almacenamiento y Persistencia

| Dato | Ubicacion | Cifrado | Persistencia |
|------|-----------|---------|-------------|
| Codigo de acceso | RAM del servidor | N/A (en memoria) | Muere con el proceso |
| Session tokens | RAM del servidor (Map) | N/A (en memoria) | Muere con el proceso |
| IP attempts (rate limit) | RAM del servidor | N/A (en memoria) | Muere con el proceso |
| Cookie de sesion | Browser del cliente | TLS en transito | maxAge: 12h, httpOnly |
| GitHub tokens (existente) | Disco local | AES-256-GCM | Archivo con permisos 0600 |

**Nada de la autenticacion remota se persiste a disco.** Un reinicio del servidor invalida todos los codigos y sesiones automaticamente.

---

## 9. Mitigaciones por Tipo de Ataque

| Vector de Ataque | Mitigacion | Resultado |
|-----------------|-----------|-----------|
| **Fuerza bruta del codigo** | Rate limit por IP (3) + global (10) + bloqueo del codigo | Atacante bloqueado en <10 intentos |
| **Token robado** | Revocacion instantanea desde localhost + TTL 12h + idle 1h | Ventana de exposicion limitada |
| **Man-in-the-Middle** | HTTPS/TLS via Cloudflare Tunnel (certificado automatico) | Trafico cifrado punto a punto |
| **XSS** | Cookie httpOnly (JS no puede leer el token) | Token inaccesible a scripts maliciosos |
| **CSRF** | Cookie SameSite=Strict + CORS whitelist | Requests cross-site rechazadas |
| **Host header spoofing** | Deteccion por socket address, no header Host | No bypasseable |
| **URL del tunnel filtrada** | Codigo de acceso como segunda capa | URL sola no da acceso |
| **Codigo filtrado** | Un solo codigo activo, regenerar lo invalida | Revocacion inmediata |
| **Sharing masivo del codigo** | Maximo 3 dispositivos simultaneos | Uso limitado |
| **Sesion zombie** | TTL 12h + idle 1h + alerta cada 4h + limpieza periodica | Sesiones se auto-limpian |
| **Replay attack** | Tokens de 256 bits aleatorios (CSPRNG) | Probabilidad negligible de collision |
| **Session fixation** | Cliente limpia localStorage en HTTP 401 y redirige a login | Sesiones invalidas detectadas |
| **WebSocket hijacking** | Auth en upgrade + timeout 5s + broadcast solo autenticados | Conexiones no autorizadas rechazadas |

---

## 10. Monitoreo y Visibilidad

| Capacidad | Implementacion |
|-----------|---------------|
| Sesiones activas | Panel visible para el dueno con dispositivo, IP y timestamps |
| Revocacion individual | Boton por sesion con efecto inmediato (HTTP + WebSocket) |
| Revocacion masiva | Boton "Revocar todas" |
| Alerta de sesion prolongada | Notificacion cada 4 horas sugiriendo regenerar codigo |
| Informacion del dispositivo | User-Agent parseado (ua-parser-js) + IP real via CF-Connecting-IP |

---

## 11. Decisiones de Diseno y Justificacion

### Por que NO usamos JWT firmados

Los tokens son opacos y viven en un Map en RAM del mismo servidor que los emite y valida. No hay necesidad de verificacion criptografica de firma — el servidor es la unica fuente de verdad. JWTs agregarian complejidad sin beneficio de seguridad adicional.

### Por que NO usamos Cloudflare Access

Cloudflare Access requiere configuracion externa (cuenta, policies, identity providers). Para el caso de uso (emergencias entre companeros de equipo), el codigo temporal + HTTPS del tunnel es suficiente y no depende de servicios externos.

### Por que RAM y no base de datos

Las sesiones son efimeras por naturaleza — no necesitan sobrevivir un reinicio del servidor. Almacenar en RAM simplifica la arquitectura y garantiza que un reinicio limpia todo automaticamente (fail-safe).

### Por que archivos estaticos se sirven sin auth

La aplicacion es open-source — no hay secretos en el codigo del cliente. La pantalla de login necesita HTML/CSS/JS para renderizar. La proteccion real esta en los endpoints de API y WebSocket.

---

## 12. Limitaciones Conocidas

| Limitacion | Riesgo | Mitigacion |
|-----------|--------|-----------|
| Codigo de 6 caracteres (3 bytes) | Espacio reducido vs fuerza bruta | Rate limit global bloquea a 10 intentos |
| Sin audit logging | No hay registro formal de eventos de seguridad | Panel de sesiones activas proporciona visibilidad en tiempo real |
| Sin MFA | Factor unico (codigo temporal) | Compensado por vida util corta + URL aleatoria como segunda capa |
| Sin rotacion automatica de codigo | Codigo vive mientras el tunnel esta activo | Alerta cada 4h + revocacion manual disponible |

---

## 13. Dependencias de Seguridad

| Dependencia | Version | Proposito | Riesgo |
|------------|---------|-----------|--------|
| Node.js `crypto` | Built-in | CSPRNG para tokens y codigos | Bajo (modulo nativo del runtime) |
| `cookie-parser` | Latest | Parsing de cookies HTTP | Bajo (libreria madura, sin logica crypto) |
| `ua-parser-js` | Latest | Parsing de User-Agent | Bajo (solo informativo, no de seguridad) |
| Cloudflare Tunnel | cloudflared CLI | HTTPS/TLS, header CF-Connecting-IP | Medio (dependencia externa para transporte) |

---

## 14. Recomendaciones Futuras

1. **Audit logging** — Registrar eventos de autenticacion (login, revocacion, fallos) en archivo local
2. **Notificaciones push** — Alertar al dueno via sistema de notificaciones cuando alguien se conecta
3. **Rotacion automatica** — Regenerar codigo automaticamente cada N horas
4. **Allowlist de IPs** — Permitir al dueno restringir acceso a rangos de IP especificos
