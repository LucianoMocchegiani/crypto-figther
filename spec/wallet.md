# Conexión de wallet Cardano (CIP-30)

> Estado: conexión local implementada en el frontend. No autentica al jugador ni habilita partidas o liquidaciones on-chain.

## Flujo actual

- La pelea casual es off-chain y admite invitados o una wallet conectada; ambos usan el mismo matchmaking y las mismas reglas.
- El cliente descubre proveedores inyectados bajo `window.cardano`, solicita permiso solo cuando el jugador pulsa **Conectar wallet** y consulta `getNetworkId`.
- Se muestran el nombre de la wallet y la red reportada: CIP-30 usa `0` para testnet y `1` para mainnet; `0` tampoco permite distinguir Preview/Preprod de la devnet local Yaci.
- Para probar una wallet contra la devnet local se usa Yano, el conector CIP-30 de Yaci DevKit; conectar Lace en Preview solo conecta a la testnet pública. Yano se limita a pruebas locales y no debe usarse con fondos reales.
- La conexión actual solo obtiene `getNetworkId`: no comprueba que la wallet esté conectada a Yaci. Antes de habilitar transacciones, el cliente tendrá que verificar la red/proveedor local además del `networkId`.
- La wallet no se conecta automáticamente. No se pide firma ni se construye/envía una transacción. El usuario puede limpiar el estado local desde el botón **Desconectar**; esto no revoca el permiso que la extensión ya concedió.
- La dirección y la API de la wallet no se envían al servidor. El matchmaking no distingue invitados de wallets conectadas.

## Límites de confianza

La conexión CIP-30 otorga acceso del cliente a la API de la extensión, pero no constituye una prueba criptográfica de identidad. La etiqueta de wallet en la arena es solo local y no está verificada por el servidor. No usarla para ranking, premios, autorización o liquidación.

El modo on-chain permanece no disponible. Una etapa futura deberá definir autenticación y red objetivo. El primer experimento acordado será sin apuestas: cada jugador enviará su propia declaración de resultado y pagará su propia transacción. Registrar dos declaraciones iguales expresa acuerdo sobre esos datos, pero no demuestra que el combate ocurrió así; solo una validación determinista del registro podría verificar el resultado.
