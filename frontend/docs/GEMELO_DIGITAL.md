# Gemelo digital — fase 2.1 (solo visor)
Integrado debajo de CONTROL, sin alterar los otros paneles ni el backend. Three.js 0.180.0, GLTFLoader y OrbitControls mediante importmap/CDN. Carga manual local sin subir el archivo a ningún servidor. El modelo V6 autocontenido debe colocarse en `frontend/assets/models/excavadora-970-V6-materiales.glb` para habilitar el botón de modelo publicado. El binario no se incluye en este commit.

## Prueba manual
1. Iniciar sesión y abrir CONTROL. Desplazarse al visor. Elegir GLB local V6; comprobar cámara, zoom, reset, pantalla completa y cambio de tamaño.
2. Cambiar de pestaña y volver. Verificar que la escena conserva la pose y que no se dibuja fuera de pantalla.
3. Probar archivo inválido y archivo mayor a 20 MB: error visible, sin afectar CONTROL.
4. Revisar red: el visor no solicita movimientos, autenticación, RDS ni WSS. La descarga CDN y el GLB publicado son las únicas solicitudes propias del visor.

## Límites
Pose estática, no representa estado real ni último comando. No se habilitan movimientos DEMO o REAL hasta validar geometría, colisiones, pivotes y límites. No hay confirmación de ejecución física. No hay resultados de FPS o latencia medidos. Materiales V6 aproximados. No se incluyen mediciones nuevas.

## Revisión 2
Carga automática una sola vez al entrar el visor en pantalla. Si falta el activo publicado, conserva la opción de archivo local. Encuadre más cercano, luces de relleno y material no metálico para GLB V6 con colores por vértice. El archivo binario debe subirse a la ruta indicada arriba; no está incluido todavía. Sin control físico.

## Revisión 3
El panel se ubica fuera de los cinco tabpanel, dentro de main. Conserva una sola escena, modelo y cámara. El manifiesto models/manifest.json indica si el V6 está publicado; cambiar v6 a true únicamente al subir el binario a la ruta indicada. El archivo local permanece en memoria al navegar entre pestañas, no al recargar la página. Ajuste de iluminación y vista lateral. Sin cambios en control físico.

## Fase 2.2 — DEMO local de desplazamiento
Botones independientes del control físico: AVANZAR, RETROCEDER, GIRAR_IZQUIERDA, GIRAR_DERECHA y DETENER. Velocidades virtuales de 25 mm/s por oruga y separación entre centros de 35 mm derivada del modelo, no calibración física. Integración diferencial con delta máximo de 50 ms, máximo 1 s por orden, límite de radio 0.2 m y STOP local. Se detiene al cambiar pestañas, perder foco/visibilidad o salir del visor. Los valores por oruga son estados simulados: la textura de la banda no se anima todavía. No usa REST, RDS ni WSS. Solo se mueve rígidamente la raíz, sin modificar brazos, torreta ni pistones. El modelo V6 todavía presenta una alerta AABB brazo/cucharón en la pose inicial; fase de articulaciones bloqueada. Pruebas unitarias en tests/twin-drive.test.js. Prueba manual: cargar V6, avanzar, girar, detener, cambiar de panel, restablecer pose y verificar ausencia de solicitudes de movimiento originadas por el visor. No se confirma ejecución física. El GLB publicado sigue pendiente.

## Fase 2.3 — representación de bandas
Marcadores instanciados que recorren una cápsula sobre cada oruga V6, con desplazamientos acumulados independientes y sentidos opuestos en giro diferencial. Se verifica la dimensión local de las mallas antes de añadir marcadores. La geometría original permanece fija; no es una sustitución mecánica de las cadenas ni una validación de contacto. La pose y los marcadores se restablecen con el botón DEMO. Brazos y pistones permanecen bloqueados. Pruebas de periodicidad y signos en tests/twin-tracks.test.js.

## Fase 2.4 — plataforma DEMO
Giro local de la torreta sobre Z de SCAD, con brazos fijos. SHA-256 obligatorio del GLB V6 ensayado. Velocidad ilustrativa 30 grados/s, máximo un segundo por orden, mismo STOP y exclusión mutua que desplazamiento. Barrido de 73 posiciones, 44 pares por posición, sin contactos superficiales ni suelo en las muestras; interfaz torreta/chasis excluida, sin garantía continua ni calibración física. Scripts y reporte en tools/twin-validation (Python, numpy, trimesh). No se habilitan los brazos ni REAL. GLB aún no publicado.

## Fase 2.5 — barrido inicial del brazo
Ejecutado sobre V6 SHA-256 indicado en tools/twin-validation/barrido-brazo.json. 21 poses de -10 a +10 grados respecto de la inicial, 77 pares por pose, yaw cero, stick y bucket relativos fijos. Todas las poses presentan contactos superficiales vástago principal/torreta (31 pares de triángulos en pose inicial). Sin contactos con suelo. No habilitar movimiento del brazo hasta corregir geometría y repetir pruebas. No se modifica el visor ni el control físico en este commit.

## Seguimiento WSS de solo lectura
El app.js existente publica eventos internos al visor compartido. Se filtran vehículo, tipo, event_id, marca temporal (ventana 15 s, tolerancia futura 5 s) y orden. Estado inicial solo informativo; sin reproducción. Seguimiento opt-in, excluye DEMO local, anima únicamente desplazamientos y STOP durante máximo 1 s. Brazo y otros comandos se muestran sin movimiento. No se envían peticiones ni comandos físicos desde el visor. Los movimientos individuales son registrados por el backend en RDS antes de notificar WSS; eventos DEMO se distinguen. No se confirma ejecución ni pose física. Desconexión deshabilita seguimiento; cambio de vehículo limpia pose y eventos. Pruebas unitarias de filtrado. Pendiente prueba de integración en navegador.

## Revisión: modelo oficial y seguimiento por defecto
El visor carga exclusivamente el GLB publicado en assets/models, sin selector ni botón de carga manual. Seguimiento WSS activo por defecto al conectar y al seleccionar vehículo; una desactivación manual se conserva durante reconexiones del mismo vehículo. Al perder conexión se detiene la representación y se deshabilita la opción hasta reconectar. DEMO local disponible al desactivar seguimiento o sin conexión. No hay escritura física ni reproducción de eventos anteriores.

## Corrección de desplazamiento visible
La cámara no acompaña automáticamente la raíz; el suelo permanece fijo. Los alias IZQUIERDA/DERECHA del catálogo se normalizan al giro diferencial. La integración de pose continúa al desplazar la página (solo se suspende el render), conservando STOP, límite temporal, pérdida de foco y desconexión. No cambia el control físico.

## Representación vertical V6
SUBIR/BAJAR_BRAZO (alias de pala) mueven el boom en ±10° respecto a la pose original. Los cilindros secundarios acompañan el brazo; el principal conserva la base y orienta el vástago al pasador móvil. El contacto geométrico previamente reportado no se considera resuelto; aproximación visual, no validación de colisiones o carrera física. Se carga el modelo al iniciar el visor aunque esté fuera del viewport. Sin cambios en backend o actuación física.
