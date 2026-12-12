# Consigna y entrega — Cardano DevX Hackathon

Checklist de preparación del proyecto frente a la [consigna oficial](https://alwaystrue.io/hackathon). Los estados reflejan lo inspeccionado en el repositorio; **pendiente** significa que aún no hay evidencia verificada de cumplimiento.

| Requisito | Estado | Evidencia / siguiente paso |
|---|---|---|
| Crear el proyecto con `cardano-init` y conservarlo como primer commit | ✅ Cumplido | El historial comienza con `0f67776 chore: scaffold project with cardano-init`. |
| Usar correctamente ContractsLibrary | 🟡 Scaffold solamente | Está integrada en el ejemplo actual de Settings/gift card. Al diseñar el protocolo real, definir su uso y mantener versiones compatibles; la integración está marcada beta/no auditada. |
| Compilar y pasar pruebas del proyecto | ⚪ Sin verificar | Ejecutar `just build` y `just test` con Aiken, Node y herramientas requeridas instaladas. Las pruebas actuales cubren el scaffold, no el juego. |
| Añadir pruebas propias de los validators/protocolo | ⬜ Pendiente | Implementarlas junto con la especificación y los validators del combate/escrow. |
| Probar el flujo en devnet | 🟡 Infraestructura preparada | Hay integración con Yaci DevKit y una ruta Docker documentada. Falta arrancarla y ejecutar pruebas de integración. |
| Desplegar los validators en preprod | ⬜ Pendiente | Desplegar y guardar direcciones de scripts y policy IDs. |
| Frontend funcional conectado a preprod | ⬜ Pendiente | El repositorio todavía no tiene frontend. Definir conexión de wallet y flujo de partida. |
| README con overview, integrantes, direcciones de scripts y policy IDs | 🟡 Parcial | Existe README del scaffold; actualizarlo al juego, agregar integrantes y luego los datos de preprod. |
| `.env.example` y comando documentado para arrancar el frontend | ⬜ Pendiente | Hay un `.env.example` de `off-chain/`; falta el del frontend y su comando/documentación cuando exista. |
| Registro y entrega dentro de los plazos de la convocatoria | ⚪ Sin verificar | Confirmar por separado el registro de cada integrante y las fechas vigentes en la página oficial. |

## Estado técnico actual

- Stack generado: **Aiken** (on-chain), **MeshJS/TypeScript** (off-chain), **Yaci DevKit** (devnet) y ContractsLibrary.
- El código de producto sigue siendo el ejemplo **gift card + Settings**; aún no implementa combate, apuestas ni NFTs de armas.
- Rama de trabajo de estos documentos: `docs/combat-protocol-design`.
- La consigna exige, entre otros puntos, generar el proyecto con `cardano-init`, usar ContractsLibrary y desplegar validators en preprod con sus direcciones/IDs documentados. Revisar la página oficial antes de entregar por si cambia.
