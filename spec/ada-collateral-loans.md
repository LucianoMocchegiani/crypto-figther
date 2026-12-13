# Préstamos con colateral ADA

## Estado y alcance

Diseño y prototipo Aiken local en progreso; los builders off-chain P2P para ofertas, apertura, repago y liquidación están implementados, pero no hay integración end-to-end de préstamos. La UI ya consulta ofertas financiadas de Preprod en modo de solo lectura cuando se configuran `VITE_LENDING_SCRIPT_ADDRESS` y `VITE_LENDING_STABLE_UNIT`, y reutiliza la conexión CIP-30 del juego; no crea, acepta ni envía transacciones. La wallet CIP-30 no distingue Preprod de otras redes testnet. La aceptación sigue bloqueada porque la apertura requiere cofirma del publisher y el validator no autentica el UTxO de precio. La fase de prueba acordada apunta directamente a Preprod con activos de test; Yaci no es requisito para esta fase. El adaptador off-chain `fetchKrakenAdaUsd` consulta y valida el estado de ADA/USD y la antigüedad de sus operaciones, pero todavía no publica on-chain. El experimento propone un publisher centralizado estilo Ouro y tUSDM tratado como USD solo bajo un supuesto explícito. Koios Preprod confirma la identidad y los decimales de tUSDM, pero falta comprobar que la wallet de prueba pueda obtenerlo y usarlo. Esto no autoriza depósitos ni fondos de valor. `on-chain/validators/lending.ak` valida ofertas individuales, apertura, repago y liquidación con precio de prueba; `simulation/loans.mjs` sigue siendo una referencia aislada. El prototipo no está auditado y no debe manejar fondos reales. El objetivo es un mercado de préstamos individuales: un prestamista aporta stablecoin a una oferta concreta y el prestatario bloquea ADA como colateral para recibirla.

No es staking: el ADA bloqueado garantiza la deuda; no se usa como liquidez para prestar. El capital prestado proviene de los prestamistas o de una tesorería explícitamente definida, nunca del ADA colateralizado.

## Actores y activos

- **Prestatario:** acepta una oferta, bloquea ADA y recibe stablecoin; devuelve principal más interés para recuperar el ADA.
- **Prestamista:** aporta la stablecoin del préstamo y recibe principal e interés al pagarse la deuda; asume el déficit si la liquidación no recupera todo.
- **Liquidador:** cualquier participante puede pagar stablecoin contra una deuda liquidable y recibir ADA del colateral con el incentivo fijado.
- **Protocolo:** validators y fuentes de precio validan las transiciones. El servidor del juego solo presenta estados observados; no custodia fondos, decide precios ni declara liquidaciones.
- **NFT de recompensa:** activo cosmético separado del préstamo y del colateral. No es garantía, no sustituye pagos y no promete valor de mercado.

El préstamo de testnet se plantea en tUSDM de Moneta con su valor tratado como USD 1:1 solo para el experimento, no como una cotización ni garantía de paridad. Una consulta directa a [Koios Preprod `asset_info`](https://preprod.koios.rest/api/v1/asset_info) confirmó el unit `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9.0014df10745553444d`, `asset_name_ascii=tUSDM`, metadato CIP-68 con 6 decimales, supply total reportado de 20,120,457 tUSDM y minting tx `17c01db02b7ebaf34528188e6007c7beefa118c4b2a74d4a766a8fa4fc73e297` ([explorador Preprod](https://preprod.cardanoscan.io/transaction/17c01db02b7ebaf34528188e6007c7beefa118c4b2a74d4a766a8fa4fc73e297)). `asset_utxos` también devolvió UTxOs no gastados para el asset. Esto confirma que el activo existe y tiene actividad/supply en Preprod, pero no que la wallet del equipo pueda recibirlo, que la faucet esté operativa ahora ni que tUSDM mantenga paridad con USD. La stablecoin de producción y sus riesgos de emisor, congelamiento, despegue y liquidez siguen sin decidirse.

## Ciclo del préstamo

1. El prestamista crea una oferta con stablecoin disponible, tasa/interés, vencimiento, colateral mínimo y reglas de liquidación. El prestamista no puede cambiar los términos después de la aceptación.
2. El prestatario acepta una oferta y bloquea ADA en el contrato. Al abrirse, el LTV de la deuda contractual máxima (principal más interés fijado para todo el plazo) no puede superar el **40%**. No se permite ignorar intereses futuros al validar la capacidad inicial.
3. El contrato entrega la stablecoin al prestatario y registra deuda, colateral, términos, prestamista, prestatario y vencimiento.
4. El prestatario puede pagar la deuda en stablecoin en cualquier momento. El ADA solo se libera al saldar el total, salvo el ADA transferido en una liquidación autorizada. No se permite retirar colateral mientras haya deuda pendiente.
5. Al pagar principal e interés íntegros, se cierra el préstamo, se devuelve el colateral restante y se habilitan las recompensas NFT descritas abajo.
6. Si hay impago al vencimiento, la deuda completa queda exigible después de un período de gracia propuesto de **24 horas**. El impago por vencimiento no sustituye ni posterga una liquidación por riesgo de colateral.

La fórmula de interés, frecuencia de acumulación, redondeo, tasa máxima, plazo máximo y tratamiento de pagos parciales deben fijarse en los términos antes de implementación. El interés acumulado forma parte de la deuda usada para calcular LTV.

## Valoración y umbrales propuestos

`LTV = deuda total en stablecoin / valor de mercado del ADA bloqueado expresado en esa stablecoin`.

- **LTV máximo al abrir:** 40%, calculado sobre toda la deuda que podrá exigirse al vencimiento (incluido el interés pactado).
- **Liquidación parcial permitida:** desde 60% de LTV.
- **Liquidación total permitida:** desde 75% de LTV, o tras el período de gracia por vencimiento.
- **Incentivo del liquidador:** 10% en ADA sobre el valor de stablecoin efectivamente aplicado a la deuda.
- **Objetivo de LTV tras liquidación parcial:** 50%.
- **Límite por operación parcial:** como máximo 50% de la deuda pendiente. Si el límite no alcanza el objetivo, se permiten liquidaciones parciales adicionales mientras la posición siga sobre el umbral.

Son parámetros iniciales conservadores para este prototipo, no valores universales ni aptos para producción. Como referencias de diseño, [FluidTokens en Cardano](https://docs.fluidtokens.com/cardano/lending/) documenta liquidación a partir de 80% LTV y penalización del 10%; [Aave](https://aave.com/help/borrowing/liquidations) liquida según un health factor inferior a 1 y configura los umbrales por activo. No se copian directamente esos parámetros porque dependen de cada activo, liquidez, oráculo y riesgo. ADA es volátil y la liquidez local no está probada; los valores deberán revisarse con pruebas de estrés, deslizamiento y costo de liquidación.

Estos son valores iniciales de laboratorio para Yaci y para el experimento de testnet propuesto; aún requieren pruebas financieras/de estrés y no son parámetros de producción. El importe exacto de deuda a cancelar debe calcularse con el precio validado, el incentivo, la deuda e intereses vigentes y el colateral disponible; nunca debe retirar ADA por encima de lo autorizado por esa regla. El resto del colateral vuelve al prestatario al cerrarse la posición.

Desde 75% de LTV se permite cerrar la posición con una liquidación total. Si el colateral alcanza, el liquidador paga la deuda completa y recibe ADA hasta el valor pagado más el incentivo; el excedente se devuelve al prestatario. Si una caída brusca deja colateral insuficiente, la liquidación puede consumir el ADA disponible, cerrar la posición y registrar el faltante como pérdida del prestamista; no se garantiza recuperación íntegra ni se crea deuda contra el prestatario fuera del colateral.

## Precio y pausas

### Pausa de emergencia con ContractsLibrary Settings

El validator `lending` lee el Settings UTxO con `contracts-library-aiken` y sus parámetros fijan la policy y el nombre del NFT de Settings. Si `pause_protocol` está activo, rechaza únicamente nuevas aperturas (`Open`). Cancelar ofertas, repagar y liquidar siguen disponibles durante la pausa para no bloquear la devolución de deuda ni la recuperación del colateral. El builder de apertura incluye el UTxO Settings como reference input; aún falta probar esta ruta en Yaci.

### Experimento de testnet (propuesta acordada)

- El adaptador off-chain `off-chain/src/loan-price.ts` consulta `GET /0/public/AssetPairs?pair=ADAUSD` y `GET /0/public/Trades?pair=ADAUSD` de Kraken ([Asset Pairs](https://docs.kraken.com/api/docs/rest-api/get-tradable-asset-pairs/), [Get Recent Trades](https://docs.kraken.com/api/docs/rest-api/get-recent-trades/)); verifica que el par sea `ADA/USD` y esté `online`, escoge el trade de timestamp más reciente y rechaza precios vacíos, inválidos, futuros o con más de 300 segundos. Devuelve unidades de micro-tUSDM por ADA, truncadas conservadoramente a seis decimales, bajo el supuesto de testnet tUSDM = USD 1. El adaptador solo lee y valida cotización: no firma ni publica transacciones. Usar solo el último trade no es un precio agregado ni autentica la cotización en cadena, por lo que este método queda limitado al experimento centralizado de Preprod y no es apropiado para producción sin diseño adicional de mercado/validación.
- Para el préstamo de prueba se convierte ADA/USD a unidades de tUSDM por ADA suponiendo tUSDM = USD 1. Ese supuesto no demuestra redención, reservas ni paridad de tUSDM y no puede reutilizarse como decisión de producción.
- El backend conserva la clave privada del publisher fuera del navegador y del repositorio. La identidad del feed se fija por configuración on-chain; el validator debe aceptar únicamente el UTxO autenticado del feed, comprobar el datum inline, el par, el precio positivo, las unidades y el intervalo de validez. La autenticación del UTxO requiere un identificador no falsificable (p. ej., un NFT singleton de feed bajo una policy controlada), no basta con encontrar cualquier datum inline ni con una firma de publisher añadida a la transacción.
- El publisher no actualiza el feed o no puede obtener una operación reciente: no publica un precio nuevo. Si falta el feed, el UTxO no está autenticado, el dato es inválido o tiene más de 300 segundos, se bloquean apertura y liquidación; se mantiene habilitado el repago y no se libera colateral por la pausa.
- Una ejecución en vivo del adaptador devolvió el par online y una operación con 194.620 ms de antigüedad; es una comprobación puntual, no garantía de disponibilidad sostenida. El adaptador valida estado y frescura en cada consulta, pero Kraken sigue siendo una fuente centralizada y no aprobada para producción. Antes de desplegar deben confirmarse acceso a tUSDM desde la wallet de prueba, disponibilidad del publisher en el entorno, datum, policy/identificador del feed y timestamp. Los límites, unidades y la política de fallos deben probarse en Yaci antes de enviar transacciones a Preprod.

El validator actual todavía no satisface estas propiedades: `trusted_price` confía en la clave publisher como firmante de cada transacción y acepta el primer reference input con datum inline que no contiene el NFT de Settings, sin autenticar feed, par ni timestamp de origen. Debe sustituirse por validación del UTxO/feed identificado antes de habilitar préstamos de testnet. Una pausa de liquidaciones durante un movimiento abrupto puede dejar deuda expuesta; es un riesgo pendiente, no una protección sin costo.

## Tickets de recompensa para armas NFT

- Al abrirse una oferta financiada, se deriva `loan_id = BLAKE2b-256("crypto-fighter/loan-id/v1" || tx_id[32] || output_index[8, unsigned big-endian])` a partir del UTxO de oferta consumido. La policy acuña un marcador único y lo bloquea en `Active`; los repagos/liquidaciones parciales lo conservan y cada cierre válido lo quema.
- Al repagarse toda la deuda, se acuña un ticket único para el prestatario y otro para el prestamista. En una liquidación, solo se acuña el del prestamista si el pago recupera toda la deuda; si queda déficit, no hay ticket. El prestatario no obtiene ticket si su posición se liquidó.
- Los nombres de tickets se derivan con BLAKE2b-256(`"crypto-fighter/loan-reward/v1" || loan_id || role`), con role `0x00` para prestatario y `0x01` para prestamista. Los tickets se envían a la wallet elegible y no son los NFT-arma; el mint de arma debe consumir y quemar el ticket y exigir la autorización del beneficiario original porque el ticket puede transferirse.
- La policy oficial de tickets se deriva del hash del validator de lending configurado. Como el datum `Active` lleva ese policy ID, cualquier contrato consumidor debe verificarlo contra el ID oficial configurado y no confiar en un policy ID aportado por el datum/usuario.
- Los tickets no se pueden volver a acuñar bajo la policy oficial para el mismo `loan_id` y rol; el marcador singleton evita volver a cerrar el mismo préstamo. Los tickets no alteran deuda, colateral, precio, incentivos ni liquidación.
- El mint de arma, consumo del ticket, colección, metadata, catálogo allowlisted y verificación de propiedad todavía no están implementados. No desplegar la versión de lending que acuña tickets hasta completar y probar el ciclo que los consume; la policy de minting cambia el hash/dirección del validator.

## Modelo de laboratorio local

`simulation/loans.mjs` implementa una referencia aislada con montos enteros (1 ADA = 1,000,000 lovelace; stablecoin con 6 decimales) y cotización de prueba expresada en unidades mínimas de stablecoin por ADA. No está conectado a Yaci, wallets, tokens, un oráculo, prestamistas ni NFTs; crear una posición solo crea estado en memoria.

Para que el comportamiento sea reproducible, esta simulación fija: interés simple de plazo, lineal hasta el vencimiento y sin capitalización; amortizaciones primero contra interés y luego principal; LTV inicial máximo de 40% incluyendo el interés del plazo; liquidación parcial desde 60%, intentando llevar el LTV a 50%, limitada al 50% de la deuda por operación; liquidación total desde 75% o al terminar las 24 horas de gracia; incentivo del 10% en ADA. Si el colateral no respalda deuda más incentivo, se usa todo el ADA disponible y la diferencia queda registrada como pérdida del prestamista. Los cálculos de liquidación requieren cotización positiva no futura y de no más de 300 segundos; el repago no depende de ella. Las unidades, interés, frescura y fuente de precio aquí son parámetros de laboratorio, no valores aprobados para producción.

El validator local `on-chain/validators/lending.ak` admite ofertas financiadas con una unidad estable parametrizada y un colateral en ADA. La oferta fija principal, pago total (principal más interés) y fecha de vencimiento; no acumula interés en cadena. El prestamista firma al crear y financiar la oferta; para aceptarla, firma el prestatario, sin requerir una segunda firma del prestamista. También se requiere la firma de la clave-oráculo en cada apertura; se comprueba que el pago total no exceda 40% del valor del ADA con un datum inline de prueba, válido por hasta 300 segundos. La apertura también exige que el Settings de ContractsLibrary configurado no esté pausado. Ese mecanismo no autentica el UTxO del precio ni su origen. Repagos parciales y totales no requieren precio. La liquidación parcial se permite desde 60%, apunta al 50% y no cancela más del 50% de la deuda por transacción; la total se habilita desde 75% o tras las 24 horas de gracia. La unidad estable, el dato y la clave-oráculo son parámetros de prueba, no están conectados a un activo/feed desplegado; el colateral reserva 2 ADA para gastos mínimos. Para Preprod se debe reemplazar la confianza en la cofirma por la autenticación del UTxO dedicado al feed propuesta arriba; estos términos del validator siguen siendo una versión reducida de laboratorio.

La vista **Préstamos** del hub lee ofertas vigentes desde la dirección de lending Preprod configurada al compilar (`VITE_LENDING_SCRIPT_ADDRESS`) y solo las muestra si su UTxO contiene el principal en la unidad estable configurada (`VITE_LENDING_STABLE_UNIT`). Reutiliza el diálogo CIP-30 del juego. CIP-30 solo informa el identificador genérico de testnet y no distingue Preprod de Preview/Yaci. La aceptación está deshabilitada mientras el publisher de precio siga siendo una cofirma y el UTxO de precio no esté autenticado. El simulador local queda separado y plegado; usa cotización editable y saldos ficticios, no envía transacciones y pierde su estado al recargar/cerrar la pestaña.

Los builders off-chain implementan la construcción de oferta, cancelación, apertura, repago y liquidación, y leen los datums para mantener los términos del validator; todavía no hay pruebas end-to-end de préstamos en Yaci ni publisher que emita un UTxO de precio ficticio. El prototipo on-chain no implementa mint/control de la stablecoin de prueba, feed actualizable identificado por NFT, comisiones, NFTs, reserva de déficit ni publicación verificable del publisher. La pausa de emergencia vía ContractsLibrary Settings bloquea aperturas y el builder incluye su reference input. El adaptador Kraken off-chain solo obtiene precio; no firma ni publica UTxOs. La apertura ya no requiere una segunda firma del prestamista, pero todavía requiere la firma del publisher en cada apertura/liquidación y no autentica el reference input de precio. El publisher centralizado, el feed ADA/USD de Kraken y la hipótesis tUSDM = USD 1 están acordados solo como experimento de Preprod; falta su implementación y verificar las condiciones previas de esta especificación.

## Invariantes de seguridad

1. El ADA de cada préstamo permanece bloqueado hasta el repago completo o una liquidación válida; nadie puede redirigir fondos a una dirección elegida por el servidor.
2. La deuda nunca se reduce sin recibir la cantidad correspondiente de stablecoin en la misma transacción, incluido el pago de liquidadores.
3. No hay apertura por encima del LTV máximo ni retiro de colateral mientras exista deuda.
4. Una liquidación exige precio válido y un LTV que alcance el umbral; el pago de stablecoin, reducción de deuda, incentivo y salida de ADA se validan atómicamente.
5. Una misma deuda o recompensa no puede liquidarse/emitirse dos veces; los NFTs no desbloquean ni gastan colateral.
6. Repagar no depende de que el oráculo esté activo. La transacción no puede cobrar tasas, variar términos ni enviar excedentes a un destino no comprometido en la oferta.
7. Los depósitos no se presentan como libres de riesgo: una liquidación puede ser tardía, carecer de liquidador o dejar déficit tras una caída abrupta.

## Fuera de alcance

- Pool común de liquidez, préstamos sin colateral, crédito en ADA, staking de ADA, rendimiento garantizado y cobertura del déficit por tesorería.
- Mercado/venta de NFTs, efectos de combate, custodia por el servidor y uso de NFTs como colateral.
- Habilitar operaciones de préstamo en Preview, Preprod o Mainnet antes de cumplir las condiciones de seguridad y despliegue específicas de esa red. Preprod es el objetivo de prueba acordado y solo debe usar activos de test.

## Condiciones pendientes antes de operar en Preprod

1. Verificado en Koios Preprod `asset_info`: unit `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9.0014df10745553444d`, nombre `tUSDM`, CIP-68 decimals 6, supply reportado 20,120,457 tUSDM y minting tx `17c01db02b7ebaf34528188e6007c7beefa118c4b2a74d4a766a8fa4fc73e297`; Koios `asset_utxos` devolvió UTxOs no gastados. Falta probar recepción y gasto desde la wallet concreta de testnet y verificar que la faucet de Moneta siga disponible. El supuesto tUSDM = USD 1 es solo de prueba.
2. Implementado y probado el adaptador que consulta `AssetPairs` y `Trades` de Kraken, verifica respuesta/estado, trade no vacío y timestamp no futuro de máximo 300 segundos; no asume que una API disponible asegure que haya trades recientes. La API de un exchange y el publisher son fuentes centralizadas; la operación más reciente no es un precio agregado ni un feed on-chain autenticado.
3. Definir y desplegar en Preprod la identidad singleton del feed, la dirección/script del oracle, la clave del publisher y el mecanismo de actualización sin exponer secretos; nunca confiar en un reference input arbitrario.
4. Fijar datum, escala entera, timestamp y ventana de frescura, y cubrir actualización, pausa, publisher offline y recuperación ante datos extremos.
5. Implementar builders, integración y suite Yaci; confirmar conexión de Preprod, faucet, financiación de ofertas y publicación/consulta del feed antes de hacer operaciones públicas.
6. Parámetros de interés y reglas de plazo, vencimiento, período de gracia y repago parcial; el interés simple del modelo local no se considera aprobado.
7. Mecanismo de financiación individual, expiración/cancelación de ofertas, fees y rol de cualquier tesorería.
8. Cálculo/redondeo de liquidación con unidades reales, costos de transacción, umbrales finales y destino de déficits/excedentes; las reglas de laboratorio requieren validación financiera.
9. Colección y policy de NFTs, distribución/acumulación de recompensas y verificación de ownership para equipamiento.
10. Revisión de seguridad del validator, publisher y límites económicos antes de desplegar fondos de valor; Preprod solo usa tokens de prueba.

## Verificación requerida antes de testnet

Las pruebas de validators/builders deben cubrir: apertura en/debajo y por encima del LTV máximo calculado sobre deuda total; feed auténtico, NFT/policy/dirección incorrectos, datum/par/unidades inválidos, precio no positivo, timestamp futuro/vencido y publisher sin autorización; repago con y sin oráculo; posición justo debajo/en/encima de 60% y 75%; cálculo del objetivo 50%, incentivo del 10%, límite de 50% y liquidaciones repetidas; pago insuficiente/excesivo; excedente de colateral; colateral insuficiente tras caída abrupta; vencimiento y período de gracia; pagos parciales; cierre y emisión exactamente una vez de cada recompensa; y rechazo de retiro o doble liquidación. La integración Preprod debe demostrar transacciones reales de publicación y consumo del feed antes de considerarse completada.
