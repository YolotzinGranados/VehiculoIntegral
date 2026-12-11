from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import Mock

from fastapi.testclient import TestClient

from app.core import security
from app.core.dependencies import get_comando_service, get_db
from app.main import app
from app.repositories.comando_repository import ComandoRepository
from app.services.comando_service import ComandoService


def command_fixture():
    official = {
        13: dict(id_comando=13, nombre="DETENER", codigo=0, descripcion=None),
        1: dict(id_comando=1, nombre="AVANZAR", codigo=1, descripcion="Frontal"),
        2: dict(id_comando=2, nombre="RETROCEDER", codigo=2, descripcion="Reversa"),
    }
    assignments = {(2, 13): True, (2, 1): True}
    connection, db, executor, vehicles, demos = (Mock() for _ in range(5))
    db.connection.side_effect = db.transaction.side_effect = lambda: nullcontext(connection)
    demos.listar.return_value = [{"id_demo": 10, "nombre": "Desplazamiento frontal"}]
    demos.obtener_movimientos.return_value = []
    cursor = connection.cursor.return_value

    def select(sql, parameters):
        if sql.startswith("UPDATE vehiculo_comandos"):
            active, vehicle, command, guard = parameters
            assert active == guard
            cursor.rowcount = int((vehicle, command) in assignments)
            if cursor.rowcount:
                assignments[vehicle, command] = bool(active)
            return
        if sql.startswith("DELETE vc"):
            vehicle, command = parameters
            cursor.rowcount = int((vehicle, command) in assignments)
            assignments.pop((vehicle, command), None)
            return
        assert "FROM vehiculo_comandos" in sql
        assert "c.activo" not in sql
        vehicle, = parameters
        cursor.fetchall.return_value = [
            row.copy() for command_id, row in official.items() if (vehicle, command_id) not in assignments
        ]

    def read_or_write(procedure, args, conn):
        vehicle, *values = args
        if procedure == "sp_obtener_comandos_vehiculo":
            return [{**official[command], "id_vehiculo": owner, "activo": active}
                    for (owner, command), active in assignments.items() if owner == vehicle]
        assert conn is connection
        command, *fields = values
        if procedure == "sp_actualizar_comando":
            name, code, description, active = fields
            assert (name, code, description) == tuple(official[command][key] for key in ("nombre", "codigo", "descripcion"))
            assignments[vehicle, command] = active
        else:
            assert procedure == "sp_eliminar_comando" and not fields
            del assignments[vehicle, command]
        return []

    def create(procedure, args, conn):
        assert procedure == "sp_crear_comando" and conn is None
        vehicle, name, code, description = args
        command = next(row for row in official.values() if row["nombre"] == name and row["codigo"] == code)
        assert description == command["descripcion"]
        assignments[vehicle, command["id_comando"]] = True
        return {"id_comando": command["id_comando"]}

    cursor.execute.side_effect = select
    executor.call.side_effect = read_or_write
    executor.call_one.side_effect = create
    service = ComandoService(db, vehicles, ComandoRepository(executor), demos)
    return service, assignments, demos


def test_command_assignments_v2_api(monkeypatch):
    service, assignments, demos = command_fixture()

    def identity(request, db):
        profile = request.headers.get("Authorization", "").removeprefix("Bearer ")
        return SimpleNamespace(roles=[profile], id_usuario=1)

    monkeypatch.setattr(security, "_principal_or_legacy", identity)
    monkeypatch.setattr(security.AuthRepository, "can_access_vehicle",
                        lambda self, user, roles, vehicle: vehicle in (1, 2))
    monkeypatch.setitem(app.dependency_overrides, get_comando_service, lambda: service)
    monkeypatch.setitem(app.dependency_overrides, get_db, lambda: Mock())
    client = TestClient(app, headers={"Authorization": "Bearer admin"})
    path = "/vehiculos/1/comandos"
    advance = {"nombre": "AVANZAR", "codigo": 1, "descripcion": "Descripción del cliente"}
    assert client.get(path + "/catalogo", headers={"Authorization": "Bearer user"}).status_code == 403
    assert client.post(path, json=advance, headers={"Authorization": "Bearer user"}).status_code == 403
    assert client.get("/vehiculos/3/comandos/catalogo").status_code == 403
    assert client.post(path, json=advance).status_code == 409
    assert client.post(path, json={"nombre": "DETENER", "codigo": 0}).status_code == 201
    assert client.post(path, json={"nombre": "OTRO", "codigo": 50}).status_code == 409
    assert client.post(path, json=advance).json()["descripcion"] == "Frontal"
    assert client.post(path, json=advance).status_code == 201
    assert [row["id_comando"] for row in client.get(path + "/catalogo").json()] == [2]

    assert client.post(path + "/1/actualizar", json={"nombre": "NUEVO"}).status_code == 409
    assert client.post(path + "/13/actualizar", json={"activo": False}).status_code == 409
    assert client.post(path + "/13/eliminar").status_code == 409
    demos.obtener_movimientos.return_value = [{"id_comando": 1}]
    assert client.post(path + "/1/actualizar", json={"activo": False}).status_code == 409
    assert client.post(path + "/1/eliminar").status_code == 409
    demos.obtener_movimientos.return_value = []
    assert client.post(path + "/1/actualizar", json={"activo": False}).json()["activo"] is False
    assert assignments[2, 1] is True
    assert client.post(path + "/1/actualizar", json={"activo": True}).json()["activo"] is True
    assert client.post(path + "/1/eliminar").status_code == 200
    assert (1, 1) not in assignments
    assert assignments[2, 1] is True
    assert [row["id_comando"] for row in client.get(path + "/catalogo").json()] == [1, 2]
