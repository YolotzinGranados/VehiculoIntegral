from app.repositories.base import BaseRepository
from app.core.exceptions import ConflictError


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
                "WHERE c.activo = 1 AND NOT EXISTS (SELECT 1 FROM vehiculo_comandos vc "
                "WHERE vc.id_vehiculo = %s AND vc.id_comando = c.id_comando) ORDER BY c.codigo",
                (id_vehiculo,),
            )
            return cursor.fetchall()
        finally:
            cursor.close()

    def actualizar(self, id_vehiculo, id_comando, nombre, codigo, descripcion, activo, conn=None) -> None:
        self._sp.call("sp_actualizar_comando",
                      (id_vehiculo, id_comando, nombre, codigo, descripcion, activo), conn)

    def eliminar(self, id_vehiculo: int, id_comando: int, conn=None) -> None:
        self._sp.call("sp_eliminar_comando", (id_vehiculo, id_comando), conn)
