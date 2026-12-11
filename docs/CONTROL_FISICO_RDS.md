# Integración física: RDS y ESP8266

Los controles autenticados de botones, SOL integrado, visión y sensores comparten
POST /vehiculos/{id}/movimientos. No conectar el navegador ni el ESP directamente
a MySQL: las credenciales y procedimientos permanecen en FastAPI.

## Entorno real (EC2)

- DB_NAME=vehiculo_iot_v2, DB_HOST y credenciales existentes, sin publicarlas.
- GUEST_V2_SIMULATION=false para permitir el WSS de hardware.
- ESP8266_WS_TOKEN idéntico al token privado del firmware.
- Un solo worker Uvicorn: el vínculo físico y los locks son de proceso.
- El firmware debe usar /ws/esp8266 sobre TLS, enviar Authorization Bearer,
  responder vehiculo_configurado para el ID recibido y desactivar la prueba serial.
- Conservar los límites, watchdog local y la autorización del operador.
- Si se actualiza el certificado, validar la confianza TLS del firmware.

Actualizar el checkout real de EC2, instalar dependencias si corresponde,
reiniciar el servicio existente y consultar GET /health. GitHub Pages solo
publica el frontend; no actualiza EC2.

## Verificación

1. API /health debe indicar RDS conectada.
2. Conectar el vehículo autorizado, comprobar dispositivo_listo.
3. En banco seguro con orugas libres, realizar una orden breve y DETENER.
4. Revisar historial RDS y consola serial, repetir con cada control.
5. Desconectar placa y verificar que no se acepte otra orden como enviada.
6. No reintentar automáticamente órdenes de resultado incierto.

El backend diferencia registro RDS, envío al socket físico y confirmación
física. El firmware existente no dispone de ACK por movimiento en este
repositorio; confirmacion_fisica permanece false. Un error tras COMMIT puede
dejar un registro de orden solicitada en RDS aunque falle el envío. No se
modifica el esquema de la base ni se habilita control físico de invitados
simulados. No se debe interpretar el historial como medición mecánica.
