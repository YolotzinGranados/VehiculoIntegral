from typing import Optional

from app.core.database import Database
from app.core.exceptions import ConflictError, NotFoundError
from app.models.comando import ComandoIn, ComandoUpdateIn
from app.repositories.comando_repository import ComandoRepository
from app.repositories.demo_repository import DemoRepository
from app.services.vehiculo_service import VehiculoService


def es_detener(comando: dict) -> bool:
    return comando["codigo"] == 0 or comando["nombre"].strip().upper() == "DETENER"


class ComandoService:
    def __init__(self, db: Database, vehiculos: VehiculoService,
                 comandos: ComandoRepository, demos: DemoRepository):
        self._db = db
        self._vehiculos = vehiculos
        self._comandos = comandos
        self._demos = demos

    def listar_por_vehiculo(self, id_vehiculo: int) -> list[dict]:
        with self._db.connection() as conn:
            self._vehiculos.obtener_existente(id_vehiculo, conn)  # 404 si no existe
            return self._comandos.listar_por_vehiculo(id_vehiculo, conn)  # [] = válido sin resultados

    def obtener_de_vehiculo(self, id_vehiculo: int, id_comando: int, conn=None) -> dict:
        """No hay SP para un solo comando: se busca en el catálogo del vehículo,
        lo que además garantiza que el comando le pertenece."""
        for comando in self._comandos.listar_por_vehiculo(id_vehiculo, conn):
            if comando["id_comando"] == id_comando:
                return comando
        raise NotFoundError(f"El comando {id_comando} no existe en el vehículo {id_vehiculo}")

    @staticmethod
    def _verificar_duplicados(catalogo: list[dict], nombre: str, codigo: int,
                              excluir: Optional[int] = None) -> None:
        # La base usa collation _ai_ci (sin mayúsculas/acentos); casefold() lo aproxima.
        # La restricción UNIQUE de RDS sigue siendo la última defensa.
        for c in catalogo:
            if c["id_comando"] == excluir:
                continue
            if c["codigo"] == codigo:
                raise ConflictError(f"Ya existe un comando con el código {codigo} en este vehículo")
            if c["nombre"].casefold() == nombre.casefold():
                raise ConflictError(f"Ya existe un comando llamado '{c['nombre']}' en este vehículo")

    def crear(self, id_vehiculo: int, datos: ComandoIn) -> dict:
        with self._db.connection() as conn:
            self._vehiculos.obtener_existente(id_vehiculo, conn)
            catalogo = self._comandos.listar_por_vehiculo(id_vehiculo, conn)
            for comando in catalogo:
                if comando["nombre"] == datos.nombre and comando["codigo"] == datos.codigo:
                    return comando  # asignación ya existente: operación idempotente
            self._verificar_duplicados(catalogo, datos.nombre, datos.codigo)
            disponibles = self._comandos.listar_oficiales_disponibles(id_vehiculo, conn)
            oficial = next((c for c in disponibles if c["nombre"] == datos.nombre and
                            c["codigo"] == datos.codigo), None)
            if oficial is None:
                raise ConflictError("Selecciona un comando disponible del catálogo oficial")
            if not es_detener(oficial) and not any(
                    es_detener(c) and c["activo"] for c in catalogo):
                raise ConflictError("Asigna y activa DETENER primero")
        id_comando = self._comandos.crear(id_vehiculo, datos.nombre, datos.codigo, oficial["descripcion"])
        return self.obtener_de_vehiculo(id_vehiculo, id_comando)

    def listar_disponibles(self, id_vehiculo: int) -> list[dict]:
        with self._db.connection() as conn:
            self._vehiculos.obtener_existente(id_vehiculo, conn)
            return self._comandos.listar_oficiales_disponibles(id_vehiculo, conn)

    def _proteger_demo(self, id_vehiculo, id_comando, conn):
        for demo in self._demos.listar(id_vehiculo, conn):
            movimientos = self._demos.obtener_movimientos(demo["id_demo"], conn)
            if any(mov["id_comando"] == id_comando for mov in movimientos):
                raise ConflictError(f"El comando está en uso en la DEMO «{demo['nombre']}»")

    def actualizar(self, id_vehiculo: int, id_comando: int, datos: ComandoUpdateIn) -> dict:
        with self._db.transaction() as conn:
            self._vehiculos.obtener_existente(id_vehiculo, conn)
            actual = self.obtener_de_vehiculo(id_vehiculo, id_comando, conn)
            cambios = datos.model_dump(exclude_unset=True)
            for campo in ("nombre", "codigo", "descripcion"):
                if campo in cambios and cambios[campo] != actual[campo]:
                    raise ConflictError("Los datos del catálogo oficial son compartidos e inmutables")
            activo = cambios.get("activo", actual["activo"])
            if activo == actual["activo"]:
                return actual
            if not activo:
                if es_detener(actual):
                    raise ConflictError("DETENER debe permanecer activo")
                raise ConflictError("La base V2 no admite desactivar comandos individualmente; la asignación permanece activa")
            self._comandos.actualizar(id_vehiculo, id_comando, actual["nombre"], actual["codigo"],
                                     actual["descripcion"], activo, conn)
            return self.obtener_de_vehiculo(id_vehiculo, id_comando, conn)

    def eliminar(self, id_vehiculo: int, id_comando: int) -> None:
        with self._db.transaction() as conn:
            self._vehiculos.obtener_existente(id_vehiculo, conn)
            actual = self.obtener_de_vehiculo(id_vehiculo, id_comando, conn)
            if es_detener(actual):
                raise ConflictError("DETENER debe permanecer asignado")
            self._proteger_demo(id_vehiculo, id_comando, conn)
            self._comandos.eliminar(id_vehiculo, id_comando, conn)
