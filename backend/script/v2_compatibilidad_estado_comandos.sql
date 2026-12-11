-- Migración de compatibilidad V2; NO se ejecuta al iniciar la API.
-- Aplicar una sola vez, en ventana de mantenimiento con respaldo de RDS.
-- Conserva identificadores, catálogo, asignaciones e historial.
USE vehiculo_iot_v2;

ALTER TABLE vehiculo_comandos
    ADD COLUMN activo TINYINT(1) NOT NULL DEFAULT 1,
    ADD CONSTRAINT chk_vc_activo CHECK (activo IN (0,1));

-- Mismo nombre, parámetros y columnas que el contrato anterior.
DROP PROCEDURE IF EXISTS sp_obtener_comandos_vehiculo;
DELIMITER $$
CREATE PROCEDURE sp_obtener_comandos_vehiculo(IN p_id_vehiculo INT)
READS SQL DATA
BEGIN
    SELECT c.id_comando, vc.id_vehiculo, c.nombre, c.codigo,
           c.descripcion, vc.activo AS activo
    FROM comandos c
    INNER JOIN vehiculo_comandos vc ON vc.id_comando = c.id_comando
    WHERE vc.id_vehiculo = p_id_vehiculo
    ORDER BY c.codigo;
END$$
DELIMITER ;

-- Verificación de solo lectura:
SHOW CREATE TABLE vehiculo_comandos;
SHOW CREATE PROCEDURE sp_obtener_comandos_vehiculo;
