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
