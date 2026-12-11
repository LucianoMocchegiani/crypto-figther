# Matchmaking local off-chain

> Estado: implementado en `game/server`. Describe el matchmaking en memoria del prototipo; no es matchmaking de producción ni un protocolo on-chain.

## Alcance

El lobby off-chain conecta con una única instancia/región de servidor. Invitados y jugadores con wallet conectada usan la misma cola y cada conexión WebSocket a `/ws` se asigna a una sala 1v1. La conexión CIP-30 es local al navegador: no se envía dirección ni prueba de control al servidor. No hay cuentas, apuestas, ranking ni persistencia.

## Asignación de salas

- El servidor busca una sala abierta con un puesto libre y asigna allí al cliente. Si no existe, crea una sala nueva mientras no se alcance `MAX_ROOMS`.
- Cada sala admite como máximo dos clientes. La partida comienza cuando ambos puestos están ocupados; una sala con un solo cliente espera al rival.
- La selección entre salas abiertas no promete orden FIFO ni prioridad: las salas se mantienen en memoria y el servidor no expone un identificador de sala.
- `MAX_ROOMS` limita el total de salas en memoria, tanto en espera como activas. Su valor predeterminado es `32`; si se configura, debe ser un entero positivo. Compose también configura `32`.
- Si se alcanza el límite, el servidor mantiene la conexión en una cola FIFO en memoria y envía el mensaje WebSocket `queued`. El lobby informa que espera capacidad; no se crea una sala adicional mientras aguarda.
- Al eliminarse una sala, el primer cliente de la cola recibe una sala nueva. Si cancela o se desconecta mientras espera, se quita de la cola; si la desconexión coincide con una asignación, esa sala se libera y pasa al siguiente cliente.

## Ciclo de vida

- Una sala avanza su propia simulación con las demás salas en el loop compartido de 60 ticks por segundo.
- Si el único cliente de una sala en espera se desconecta o cancela, la sala se elimina y libera capacidad.
- Si un jugador pierde conexión durante una partida activa, el servidor pausa los ticks y conserva el estado hasta 30 segundos. Un token aleatorio de reconexión permite volver al mismo puesto; al expirar, la partida se anula sin penalización y el rival recibe `match.cancelled`.
- Una desconexión durante la espera de rival elimina la sala. No hay reconexión tras recargar la página ni tras reiniciar el servidor.
- Las salas, tokens y partidas solo existen en la memoria del proceso. Un reinicio del servidor las elimina.

## Límites conocidos

Este mecanismo es asignación básica de salas para el prototipo, no una cola durable. Solo coordina clientes conectados a la misma instancia: no ofrece selección/enrutamiento entre regiones, matchmaking entre procesos, reconexión durable, identidad autenticada, tolerancia a reinicios ni protección para partidas con fondos.

La asignación bajo demanda, la cola FIFO al llegar al tope y la promoción al liberar capacidad se verifican en `game/server/main_test.go`.
