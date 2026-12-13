# Préstamos con colateral ADA

## Estado y alcance

Diseño y prototipo Aiken local en progreso; no hay builders ni integración Yaci, y este documento no autoriza depósitos en redes públicas. `on-chain/validators/lending.ak` valida ofertas individuales, apertura, repago y liquidación con stablecoin y precio de prueba; `simulation/loans.mjs` sigue siendo una referencia aislada. El prototipo local no está auditado y no debe manejar fondos reales. Antes de testnet pública se requieren decisiones de activo/oráculo/red, pruebas integrales y revisión de seguridad. El objetivo es un mercado de préstamos individuales: un prestamista aporta stablecoin a una oferta concreta y el prestatario bloquea ADA como colateral para recibirla.

No es staking: el ADA bloqueado garantiza la deuda; no se usa como liquidez para prestar. El capital prestado proviene de los prestamistas o de una tesorería explícitamente definida, nunca del ADA colateralizado.

## Actores y activos

- **Prestatario:** acepta una oferta, bloquea ADA y recibe stablecoin; devuelve principal más interés para recuperar el ADA.
- **Prestamista:** aporta la stablecoin del préstamo y recibe principal e interés al pagarse la deuda; asume el déficit si la liquidación no recupera todo.
- **Liquidador:** cualquier participante puede pagar stablecoin contra una deuda liquidable y recibir ADA del colateral con el incentivo fijado.
- **Protocolo:** validators y fuentes de precio validan las transiciones. El servidor del juego solo presenta estados observados; no custodia fondos, decide precios ni declara liquidaciones.
- **NFT de recompensa:** activo cosmético separado del préstamo y del colateral. No es garantía, no sustituye pagos y no promete valor de mercado.

El préstamo se denomina en una stablecoin admitida; el colateral es ADA. La stablecoin, su política/identificador de activo y sus riesgos deben configurarse explícitamente antes de implementar. No se fija una stablecoin en este documento.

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

Estos son valores iniciales de diseño para simular y probar en Yaci local; no son parámetros aprobados para una testnet pública ni producción. El importe exacto de deuda a cancelar debe calcularse con el precio validado, el incentivo, la deuda e intereses vigentes y el colateral disponible; nunca debe retirar ADA por encima de lo autorizado por esa regla. El resto del colateral vuelve al prestatario al cerrarse la posición.

Desde 75% de LTV se permite cerrar la posición con una liquidación total. Si el colateral alcanza, el liquidador paga la deuda completa y recibe ADA hasta el valor pagado más el incentivo; el excedente se devuelve al prestatario. Si una caída brusca deja colateral insuficiente, la liquidación puede consumir el ADA disponible, cerrar la posición y registrar el faltante como pérdida del prestamista; no se garantiza recuperación íntegra ni se crea deuda contra el prestatario fuera del colateral.

## Precio y pausas

- El contrato debe verificar el precio ADA/stablecoin a partir de una fuente explícitamente admitida; el servidor de juego, el cliente y el precio spot de una sola operación de DEX no son fuentes de verdad.
- La implementación debe validar autenticidad, par, límites, rango de validez y antigüedad del dato según las capacidades de la fuente elegida.
- Si el dato falta, está vencido, no es válido o se detecta una condición de pausa, se rechazan nuevas aperturas y liquidaciones. El repago debe seguir disponible; no se puede retirar colateral por la pausa.
- La fuente de precio y su tolerancia de antigüedad aún no están seleccionadas. Una pausa de liquidaciones durante un movimiento abrupto puede dejar deuda expuesta; es un riesgo pendiente, no una protección sin costo.

## NFTs de recompensa

- Al cerrar un préstamo, el prestatario puede recibir su NFT si paga íntegramente principal e interés sin que su posición haya sido liquidada; el prestamista puede recibir el suyo solo si recupera íntegramente principal e interés, incluido mediante liquidación. Cada recompensa es cosmética y distinta.
- El NFT del prestatario reconoce el repago; el NFT del prestamista se entrega solo si recupera íntegramente principal e interés, incluso si ese resultado se alcanza mediante liquidación. Si queda déficit, no se entrega la recompensa de prestamista bajo esta propuesta.
- Un prestatario que incumple o cuya posición se liquida no recibe NFT de repago.
- Las recompensas no cambian el saldo de deuda, el precio del colateral, el cálculo del incentivo ni el resultado de liquidación. No tienen efectos de combate.
- Si se usan como cosméticos de Crypto Fighter, deben mapearse al catálogo allowlisted de los cuatro slots existentes y su propiedad debe verificarse en la red/policy configuradas. El mint, colección, metadata, elegibilidad exacta y destino de recompensas no están definidos todavía.

## Modelo de laboratorio local

`simulation/loans.mjs` implementa una referencia aislada con montos enteros (1 ADA = 1,000,000 lovelace; stablecoin con 6 decimales) y cotización de prueba expresada en unidades mínimas de stablecoin por ADA. No está conectado a Yaci, wallets, tokens, un oráculo, prestamistas ni NFTs; crear una posición solo crea estado en memoria.

Para que el comportamiento sea reproducible, esta simulación fija: interés simple de plazo, lineal hasta el vencimiento y sin capitalización; amortizaciones primero contra interés y luego principal; LTV inicial máximo de 40% incluyendo el interés del plazo; liquidación parcial desde 60%, intentando llevar el LTV a 50%, limitada al 50% de la deuda por operación; liquidación total desde 75% o al terminar las 24 horas de gracia; incentivo del 10% en ADA. Si el colateral no respalda deuda más incentivo, se usa todo el ADA disponible y la diferencia queda registrada como pérdida del prestamista. Los cálculos de liquidación requieren cotización positiva no futura y de no más de 300 segundos; el repago no depende de ella. Las unidades, interés, frescura y fuente de precio aquí son parámetros de laboratorio, no valores aprobados para producción.

El validator local `on-chain/validators/lending.ak` admite ofertas financiadas con una unidad estable parametrizada y un colateral en ADA. La oferta fija principal, pago total (principal más interés) y fecha de vencimiento; no acumula interés en cadena. Para abrirla, prestamista y prestatario firman; se comprueba que el pago total no exceda 40% del valor del ADA con un precio inline de prueba cofirmado por una clave-oráculo, válido por hasta 300 segundos. Repagos parciales y totales no requieren precio. La liquidación parcial se permite desde 60%, apunta al 50% y no cancela más del 50% de la deuda por transacción; la total se habilita desde 75% o tras las 24 horas de gracia. La unidad estable y la clave-oráculo son parámetros de prueba, no están conectados a un activo/feed desplegado; el colateral reserva 2 ADA para gastos mínimos. Estos términos del validator son una versión reducida de laboratorio y no reemplazan los términos de producción descritos arriba.

La vista **Préstamos** del hub usa esta simulación en memoria para demostrar apertura, repago y liquidación con una cotización editable. El precio, la antigüedad y los saldos son datos ficticios; no conecta wallet, no envía transacciones y se pierden al recargar/cerrar la pestaña. La vista no representa una oferta financiera ni incorpora financiación real.

El prototipo on-chain no implementa mint/control de la stablecoin de prueba, feed de precio actualizable ni builders/off-chain, comisiones, NFTs, reserva de déficit, pausas ni publicación verificable del oráculo; el feed actual es un datum cofirmado por la clave configurada. La autorización de esa clave equivale a confiar en su firma para cada apertura/liquidación. Esas decisiones siguen abiertas para testnet pública.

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
- Habilitar Preview, Preprod o Mainnet antes de una decisión de red y revisión específica.

## Decisiones pendientes antes de un contrato o testnet

1. Stablecoin y activo/policy admitidos, además de sus riesgos de emisor, congelamiento, despegue y liquidez.
2. Fuente/oráculo ADA-stablecoin, publicación verificable en Cardano, tolerancia de antigüedad, política ante divergencias y circuito de pausa.
3. Parámetros de interés y reglas de plazo, vencimiento, período de gracia y repago parcial; el interés simple del modelo local no se considera aprobado.
4. Mecanismo de financiación individual, expiración/cancelación de ofertas, fees y rol de cualquier tesorería.
5. Cálculo/redondeo de liquidación con unidades reales, costos de transacción, umbrales finales y destino de déficits/excedentes; las reglas de laboratorio requieren validación financiera.
6. Colección y policy de NFTs, distribución/acumulación de recompensas y verificación de ownership para equipamiento.
7. Red inicial, recuperación ante fallas/reorganizaciones y política de actualización/pausa del protocolo.

## Verificación requerida antes de testnet

Las pruebas de validators/builders deben cubrir: apertura en/debajo y por encima del LTV máximo calculado sobre deuda total; precio válido, vencido e inválido; repago con y sin oráculo; posición justo debajo/en/encima de 60% y 75%; cálculo del objetivo 50%, incentivo del 10%, límite de 50% y liquidaciones repetidas; pago insuficiente/excesivo; excedente de colateral; colateral insuficiente tras caída abrupta; vencimiento y período de gracia; pagos parciales; cierre y emisión exactamente una vez de cada recompensa; y rechazo de retiro o doble liquidación.
