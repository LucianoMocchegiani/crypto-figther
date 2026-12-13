# Wallet access and match-result declarations

> Estado: el acceso CIP-30 está implementado para las salas on-chain de prueba. No se mueven fondos y el servidor no valida el combate.

## Partidas casuales

- Las partidas casuales siguen siendo off-chain; invitados y usuarios con wallet conectada comparten cola. Conectar una wallet es opcional y no cambia el modo.
- El navegador descubre proveedores inyectados en `window.cardano`; MeshJS `BrowserWallet` solicita permiso CIP-30 solo cuando el jugador elige una wallet.
- En casual no se transmite dirección ni prueba de control al servidor, y la sala rechaza declaraciones.
- Desconectar en el juego solo borra la referencia local; no revoca el permiso de la extensión.

## Salas on-chain de prueba

- Para entrar en la cola on-chain, el cliente debe conectar una wallet con network ID CIP-30 `0` (testnet). El servidor emite un desafío aleatorio, válido para una única conexión y con un plazo de 30 segundos.
- La wallet firma `crypto-fighter/queue/v1|onchain|<challenge>` mediante CIP-30 `signData`, sin fee ni transacción. Antes de crear/asignar una sala, el servidor verifica la firma, dirección embebida, credencial de pago y red testnet; solo conserva el hash de la clave de pago.
- El modo on-chain tiene salas/colas separadas de casual. El servidor no empareja la misma clave de pago consigo misma y conserva la clave al promover una conexión desde la cola.
- La conexión CIP-30 no distingue Preview/Preprod/Yaci por network ID; el servidor verifica testnet, no que la wallet esté específicamente en la Yaci local.

## Declaraciones de resultado

- El flujo activo al finalizar una sala on-chain firma `crypto-fighter/claim/v1|<matchId>|player-<seat>|<result>` y lo publica como metadata CIP-20 (label `674`) con MeshJS/Yaci.
- La declaración debe usar la misma clave que autenticó la entrada a la sala. El server rechaza una clave distinta o la misma clave de pago en ambos puestos.
- El validador Aiken y el builder off-chain registran un claim inmutable en el datum de un UTxO escrow existente. La pantalla de resultado ofrece `Registrar claim en escrow`, pero exige que un escrow ya esté creado y financiado en Yaci local; esta UI aún no inicia depósitos. La publicación de metadata sigue disponible aparte y no equivale a un claim ni liquida fondos. Tribunal sigue deshabilitado.

## Límites de confianza

Una firma válida prueba control de una clave de pago para un desafío o declaración; no demuestra que sean dos personas distintas, que el combate ocurrió ni que el resultado sea correcto. Escrow, depósitos, garantías, aceptación bilateral, timeout, revisión contractual del combate y tribunal no están implementados. Usar solo fondos de testnet para el prototipo.