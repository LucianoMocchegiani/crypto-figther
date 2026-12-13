# Wallet access and match-result declarations

> Estado: CIP-30 autentica el acceso a salas de prueba; el escrow paga según el resultado decidido por el servidor. El flujo apunta a Preprod y conserva Yaci local para desarrollo, pero Preprod end-to-end no está verificado. No es trustless ni hay tribunal.

## Partidas casuales

- Las partidas casuales siguen siendo off-chain; invitados y usuarios con wallet conectada comparten cola. Conectar una wallet es opcional y no cambia el modo.
- El navegador descubre proveedores inyectados en `window.cardano`; MeshJS `BrowserWallet` solicita permiso CIP-30 solo cuando el jugador elige una wallet.
- En casual no se transmite dirección ni prueba de control al servidor, y la sala rechaza declaraciones.
- Desconectar en el juego solo borra la referencia local; no revoca el permiso de la extensión.

## Salas on-chain de prueba

- Para entrar en la cola on-chain, el cliente debe conectar una wallet con network ID CIP-30 `0` (testnet). El servidor emite un desafío aleatorio, válido para una única conexión y con un plazo de 30 segundos.
- La wallet firma `crypto-fighter/queue/v1|onchain|<challenge>` mediante CIP-30 `signData`, sin fee ni transacción. Antes de crear/asignar una sala, el servidor verifica la firma, dirección embebida, credencial de pago y red testnet; solo conserva el hash de la clave de pago.
- El modo on-chain tiene salas/colas separadas de casual. El servidor no empareja la misma clave de pago consigo misma y conserva la clave al promover una conexión desde la cola.
- La conexión CIP-30 no distingue Preview/Preprod/Yaci por network ID; el navegador fija el proveedor a Preprod y exige que sus UTxOs coincidan con los del indexer Preprod, mientras el servidor solo valida que la wallet sea testnet.

## Settlement del resultado

- El juego servidor fija ganador o empate y manda construir/enviar una transacción desde un worker con una wallet operativa dedicada. Los jugadores no publican metadata ni claims.
- La key hash de pago de esa wallet se fija como parámetro del validador. La transacción debe llevar su firma; el contrato determina los importes y paga solo a las direcciones de jugadores comprometidas en el datum.
- La wallet del servidor paga el fee por fuera del escrow; sus fondos privados no se incluyen en el bundle web. El refund por timeout no requiere la clave del servidor y devuelve ambos depósitos completos.
- La key hash es pública y debe coincidir entre worker y frontend. La mnemonic solo se almacena como secreto en el entorno del servidor; nunca se comitea ni se añade a variables `VITE_*`.
- El operador sigue siendo árbitro de confianza: el contrato no verifica el combate. No hay tribunal ni recuperación del resultado tras reinicio; solo Preprod y Yaci local están configurados.

## Límites de confianza

La firma CIP-30 del desafío prueba control de una clave para entrar a una cola; no demuestra que sean personas distintas, que el combate ocurrió ni que el resultado sea correcto. El settlement del servidor concentra confianza en el operador. Usar únicamente tADA en Preprod o fondos descartables de Yaci local; no usar ADA real.