# BTC RPS Arena — starter multijugador

Prototipo inicial con diseño sobrio, Firebase Authentication, Socket.IO y PostgreSQL. **Solo usa créditos de prueba sin valor monetario. No implementa depósitos, apuestas reales ni retiros.** No desplegar públicamente con dinero real ni considerar este starter auditado.

## Requisitos

Docker Engine con Compose, un proyecto Firebase y un túnel configurado hacia el servicio `app:3000`. Para desarrollar sin publicar el sitio, no hace falta activar el perfil `tunnel`.

## 1. Firebase

En Firebase Console activa Authentication → Sign-in method → Email/Password. En Configuración del proyecto, registra la app web y copia `apiKey`, `authDomain`, `projectId` y `appId`. En Configuración → Cuentas de servicio, genera una clave privada de Firebase Admin. Guárdala fuera del repositorio.

La variable `FIREBASE_SERVICE_ACCOUNT_JSON` debe contener el JSON completo de la cuenta de servicio en una sola línea. En un despliegue real es preferible montar un secreto como archivo en vez de guardar la clave en variables de entorno. Nunca subas la clave a Git.

## 2. Variables y arranque

```sh
cp .env.example .env
```

Edita `.env` y define al menos `POSTGRES_PASSWORD`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID` y `FIREBASE_APP_ID`. Usa una contraseña aleatoria larga para PostgreSQL.

```sh
docker compose up -d --build
docker compose logs -f app
```

El servicio web escucha en el puerto interno 3000. No se publica ningún puerto del host; configura tu túnel/reverse proxy para apuntar a `http://app:3000` desde la red Docker apropiada. Si Cloudflare Tunnel corre dentro de este mismo Compose, configura `CLOUDFLARE_TUNNEL_TOKEN` y arranca con:

```sh
docker compose --profile tunnel up -d --build
```

En Cloudflare, la ruta pública del túnel debe dirigir el hostname a `http://app:3000`. No expongas la interfaz de OMV ni Portainer a través del mismo hostname público.

## 3. Qué incluye

- Alta e inicio de sesión con Firebase Authentication.
- Verificación del ID token de Firebase en el servidor.
- Saldo de créditos de prueba almacenado en PostgreSQL.
- Emparejamiento en memoria y partidas en tiempo real mediante Socket.IO.
- Movimientos ocultos hasta que ambos jugadores eligen; se guarda el hash SHA-256 de cada movimiento.
- Historial persistente de partidas y movimientos contables de créditos demo.
- Interfaz oscura discreta, sin neones ni efectos visuales estridentes.

## Limitaciones conocidas del starter

El emparejamiento y los movimientos pendientes viven en memoria: reiniciar el contenedor puede perder una partida activa. El juego no tiene reconexión, expiración de partidas, moderación, límites antiabuso completos, monitorización ni pruebas de carga. La comprobación de hash se deja registrada, pero no es todavía un sistema público de auditoría de juego justo. El saldo demo se actualiza al cerrar la partida; antes de una beta pública hay que añadir reserva atómica de créditos al crear la partida, límites de concurrencia por usuario y resolución de desconexiones.

La configuración de CORS de Socket.IO es permisiva para facilitar el prototipo; en producción debe limitarse a los dominios exactos. Revisa CSP, rate limiting, logs sin datos sensibles, copias de seguridad y gestión de secretos antes de publicar.

## Antes de habilitar dinero real

Mantén los pagos desactivados. Operar juegos con apuestas o premios monetarios puede activar requisitos de licencia, juego responsable, protección al consumidor, impuestos, AML/KYC y restricciones territoriales. La disponibilidad global no debe asumirse: requiere asesoría jurídica y controles de acceso por país. La seudonimización no garantiza anonimato absoluto, especialmente con pagos y registros técnicos.

## Licencia

Copyright © 2026 Nebula (s-Nebula).

Este programa es software libre bajo la GNU Affero General Public License versión 3 (AGPL-3.0). Ver `LICENSE`.
