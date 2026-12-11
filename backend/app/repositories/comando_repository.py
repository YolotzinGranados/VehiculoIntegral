from app.repositories.base import BaseRepository
from app.core.exceptions import ConflictError
from mysql.connector import errors as mysql_errors


class ComandoRepository(BaseRepository):
    def crear(self, id_vehiculo, nombre, codigo, descripcion, conn=None) -> int:
        if conn is not None:
            raise ConflictError("La creación de comandos requiere una transacción independiente")
        fila = self._sp.call_one(
            "sp_crear_comando", (id_vehiculo, nombre, codigo, descripcion), conn)
        return fila["id_comando"]

    def listar_por_vehiculo(self, id_vehiculo: int, conn=None) -> list[dict]:
        return self._sp.call("sp_obtener_comandos_vehiculo", (id_vehiculo,), conn)

    def listar_oficiales_disponibles(self, id_vehiculo: int, conn) -> list[dict]:
        cursor = conn.cursor(dictionary=True)
        try:
            cursor.execute(
                "SELECT c.id_comando, c.nombre, c.codigo, c.descripcion FROM comandos c "
                "WHERE NOT EXISTS (SELECT 1 FROM vehiculo_comandos vc "
                "WHERE vc.id_vehiculo = %s AND vc.id_comando = c.id_comando) ORDER BY c.codigo",
                (id_vehiculo,),
            )
            return cursor.fetchall()
        finally:
            cursor.close()

    def actualizar(self, id_vehiculo, id_comando, nombre, codigo, descripcion, activo, conn=None) -> None:
        if not activo:
            raise ConflictError("V2 no admite desactivar una asignación conservando el historial")
        self._sp.call("sp_actualizar_comando",
                      (id_comando, nombre, codigo, descripcion, activo), conn)

    def eliminar(self, id_vehiculo: int, id_comando: int, conn=None) -> None:
        # El procedimiento global no retira asignaciones. Nunca borrar el catálogo.
        if conn is None:
            raise ConflictError("Retirar una asignación requiere una transacción")
        cursor = conn.cursor(dictionary=True)
        try:
            cursor.execute(
                "DELETE vc FROM vehiculo_comandos vc JOIN comandos c "
                "ON c.id_comando = vc.id_comando "
                "WHERE vc.id_vehiculo = %s AND vc.id_comando = %s "
                "AND c.codigo <> 0 AND UPPER(c.nombre) <> 'DETENER' "
                "AND NOT EXISTS (SELECT 1 FROM demos d JOIN demo_movimientos dm "
                "ON dm.id_demo = d.id_demo WHERE d.id_vehiculo = vc.id_vehiculo "
                "AND dm.id_comando = vc.id_comando)",
                (id_vehiculo, id_comando),
            )
            if cursor.rowcount != 1:
                raise ConflictError("Asignación protegida o inexistente")
        except mysql_errors.IntegrityError as exc:
            raise ConflictError("No se puede retirar un comando utilizado en el estado o historial") from exc
        finally:
            cursor.close()
