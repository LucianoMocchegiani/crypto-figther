# Matchmaking local casual y on-chain de prueba

> Estado: implementado en `game/server`. Las salas on-chain son solo un prototipo autenticado; no depositan fondos ni liquidan resultados.

## Modos y acceso

- El lobby permite elegir Casual u On-chain de prueba. El modo se envía al abrir `/ws` y el servidor solo acepta `casual` u `onchain`.
- Invitados y wallets conectadas comparten la cola casual. La wallet es opcional y su dirección/prueba no se transmite en ese modo.
- El modo on-chain requiere una wallet CIP-30 en testnet. Antes de crear sala o entrar a la cola, el servidor entrega un desafío aleatorio de un solo uso; el navegador lo firma con `signData` y el servidor verifica la clave de pago y la red testnet. La conexión usa un plazo de 30 segundos. No es una transacción ni cobra fee.
- Las salas se asignan solo a jugadores del mismo modo. En on-chain se guarda en memoria el hash de la clave de pago y no se permite que la misma clave ocupe ambos puestos. Esto no demuestra que sean personas distintas.
- En los mensajes `assigned`, `waiting` y `state`, el servidor comunica el modo de la sala. La declaración CIP-30 final solo funciona para salas on-chain y debe usar la misma clave autenticada al entrar.

## Asignación de salas

- El servidor busca una sala abierta del mismo modo con puesto disponible; si no existe, crea una sala mientras no se alcance `MAX_ROOMS`.
- Cada sala admite como máximo dos clientes. Casual empieza el combate al ocupar ambos puestos; on-chain de prueba entra primero a preparación cosmética y countdown, sin representar depósitos ni fondos en juego. Una sala con un solo cliente espera rival.
- La selección de sala no promete orden ni prioridad. Los `matchId` son identificadores públicos comunicados en `waiting` y `state`.
- `MAX_ROOMS` limita globalmente salas casuales y on-chain, en espera o activas. Su valor predeterminado es `32`; si se configura, debe ser un entero positivo.
- Si se alcanza el límite, la conexión autenticada se conserva en una cola FIFO en memoria. El mensaje `queued` confirma que espera capacidad y la promoción conserva modo y clave de wallet.
- Si se cancela o pierde conexión mientras espera, se elimina de la cola; si la desconexión coincide con una asignación, se libera esa sala.

## Ciclo de vida

- Las salas avanzan en el loop compartido de 60 ticks por segundo.
- En on-chain de prueba, al encontrar rival el servidor inicia 2 minutos de preparación y 30 segundos de cuenta regresiva. Comunica fase y vencimiento; no avanza ticks de combate hasta terminar el countdown.
- Durante preparación, el cliente envía IDs cosméticos del vestidor; el servidor valida el catálogo, los retransmite a ambos puestos y rechaza cambios después del plazo. La selección se bloquea al iniciar el countdown. No tiene efectos de combate ni es inventario propiedad de wallet.
- Si un jugador pierde conexión durante una partida activa, el servidor pausa los ticks y conserva el estado hasta 30 segundos. Un token aleatorio permite volver al mismo puesto; al expirar, la partida se anula sin penalización.
- Al terminar, los jugadores permanecen en la pantalla de resultado con keepalives; no hay retorno automático. Al salir o desconectarse, se cierra la sala y se libera capacidad.
- Las salas, tokens, claves autenticadas y partidas existen solo en memoria. Reiniciar el servidor las elimina.

## Límites conocidos

Esto no es matchmaking durable ni multi-instancia: no ofrece enrutamiento entre regiones, reconexión tras recargar, persistencia o protección económica. La verificación del desafío prueba control de una clave de pago testnet; no prueba identidad humana, integridad del combate ni pertenencia a Yaci local. El modo on-chain actual no bloquea fondos, no aplica garantías, no ofrece aceptación bilateral ni tribunal operativo.

La asignación por modo, la preservación de identidad en la cola y el rechazo de claves repetidas por sala se verifican en `game/server/main_test.go`; los mensajes de wallet se prueban en `game/server/main_test.go` y `web/src/wallet.test.js`.
