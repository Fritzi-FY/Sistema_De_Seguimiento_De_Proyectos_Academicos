# Cierre funcional y entrega verificable de IS488

## Problema y valor académico

La comprobación de sesión al recuperar el foco interrumpe la interfaz; existen datos técnicos y UUID visibles en flujos académicos, la configuración de OpenRouter no llega explícitamente al adaptador en Workers y CD no demuestra una entrega automática verificable a QA. Resolverlos permite usar el producto durante la sustentación y aportar evidencia honesta de sus límites.

## Alcance

- Revalidación de sesión en segundo plano, sin perder estado y conservando revocación, caducidad y protección frente a respuestas obsoletas.
- Interfaz académica con datos reales autorizados, nombres y roles legibles, integración de participantes por correo institucional exacto y estado de vinculación Google en la cuenta. No se crea un directorio global ni códigos estudiantiles.
- Inyección explícita de configuración de OpenRouter mediante los límites de arquitectura existentes y degradación controlada.
- CD exclusivo para QA a partir de una revisión aprobada de main con controles superados, artefacto identificado, exclusión de despliegues simultáneos y smoke test. La ejecución manual es adicional y respeta las mismas garantías.
- Pruebas, carga autenticada controlada y evidencias de la rúbrica con alcance y limitaciones explícitos. Se preservan los archivos y trabajo preexistentes.

## Exclusiones y condiciones

Sin producción, merge, despliegue, migración 0014, servicios pagados, claves en chat ni uso de cuentas ajenas sin consentimiento. No se propone subir binarios, cambiar arquitectura, desactivar caché privada segura ni modificar caché SQL de Hyperdrive. La disponibilidad de credenciales, cuentas y cuotas determina las comprobaciones remotas realmente posibles. La autorización de esta propuesta no concede autorización de implementación ni de despliegue.

## Costos

No se autorizan gastos nuevos. Antes de prueba real de IA o carga se comprobarán modelo, cuotas y presupuesto; si no se puede garantizar costo adicional cero, no se ejecutará. No se crearán servicios pagados. Los límites gratuitos y sus consumos requieren verificación en el entorno real.
