# VALIA · Mejoras Etapa 4

## Objetivo
Cerrar la pasada de Frontend/Product Owner del Sprint 4 antes de pasar a documentación, QA y seguridad.

## Cambios
- Se elimina la CTA duplicada “Cargar nueva planilla” del hero del dashboard.
- Se conserva `+ Nueva carga` en el header como acción primaria contextual.
- Se agrega un aviso dinámico de planillas que requieren atención cuando existen estados `Pendiente` o `Rechazada`.
- El dashboard incorpora filtro visible para planillas rechazadas.
- Las planillas rechazadas muestran `Ver detalle` y no ofrecen descarga como acción principal.
- El estado vacío distingue entre “sin planillas” y “sin coincidencias por búsqueda/filtro”.
- Se renombra `Planillas procesadas` a `Mis planillas` en toda la navegación.
- Una sesión expirada redirige al login con un mensaje visual y vuelve a la pantalla anterior después de autenticarse.
- Un `403 Forbidden` muestra un aviso visual de permisos insuficientes sin expulsar al usuario de su sesión.
- Se mantiene el menú de cuenta con acceso a `Mi perfil` y `Cerrar sesión` con icono.

## Responsabilidad funcional cubierta
Estos cambios apoyan directamente HU-05 (Consulta de Estado e Historial) y HU-07 (Autenticación y Control de Acceso) desde la perspectiva de Product Owner y Frontend.
