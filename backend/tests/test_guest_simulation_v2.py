import asyncio
from unittest.mock import Mock, patch
import pytest
from fastapi.testclient import TestClient
from app.core.exceptions import ConflictError, UnauthorizedError
from app.main import app
from app.services.device_reservation import DeviceReservation
from app.services.guest_admission_v2 import GuestAdmissionV2
from app.services.guest_close_v2 import GuestCloseV2
from app.services.guest_simulation_v2 import GuestSimulationV2


def setup_service():
    db, repo, sessions = Mock(), Mock(), Mock()
    repo.configuration.return_value = {"habilitado": 1, "permitir_sol": 1, "duracion_minutos": 15}
    reservation = DeviceReservation()
    def reserve(vehicle, module, *, session_id):
        return {"id_sesion": session_id, "access_token": "x" * 64}
    sessions.reserve.side_effect = reserve
    sessions.validate.return_value = {"estado": "activa", "segundos_restantes": 60, "permisos": {"sol": True}}
    def close(sid, state):
        return {"id_sesion": sid, "id_vehiculo": 1, "estado": state, "reserva_activa": 0}
    repo.confirm_safe_close.side_effect = close
    service = GuestSimulationV2(db, repo, GuestAdmissionV2(sessions, reservation),
                                sessions, reservation, GuestCloseV2(repo, reservation))
    return repo, sessions, reservation, service


def test_lifecycle_and_exclusive_ownership():
    async def run():
        repo, sessions, reservation, service = setup_service()
        with patch("app.services.guest_simulation_v2.require_no_guest_reservation"):
            result = await service.open(1, "sol")
            sid = reservation.current().owner
            assert result["control_fisico_habilitado"] is False
            with pytest.raises(ConflictError):
                await service.open(1, "sol")
            with pytest.raises(UnauthorizedError):
                await service.close(sid, "wrong", 1)
            await service.status(sid, result["access_token"], 1, touch=True)
            assert sessions.validate.call_args.kwargs["touch"] is True
            assert (await service.close(sid, result["access_token"], 1))["estado"] == "cancelada"
            assert reservation.current() is None
    asyncio.run(run())


def test_reconciliation_never_closes_unknown_reservation():
    async def run():
        repo, _, reservation, service = setup_service()
        await service.reconcile([{"id_sesion": "unknown", "id_vehiculo": 1}])
        repo.confirm_safe_close.assert_not_called()
        with patch("app.services.guest_simulation_v2.require_no_guest_reservation"):
            await service.open(1, "sol")
        sid = reservation.current().owner
        await service.reconcile([{"id_sesion": sid, "id_vehiculo": 1}])
        assert reservation.current() is None
    asyncio.run(run())


def test_public_route_disabled_by_default():
    with patch.object(app.state, "guest_simulation_v2", None, create=True):
        client = TestClient(app)
        assert client.get("/invitado/v2/disponibilidad").json()["habilitado"] is False
        assert client.post("/invitado/v2/sesiones", json={"modulo": "sol"}).status_code == 503


def test_guest_control_and_demo_routes_share_session_and_do_not_dispatch(monkeypatch):
    from app.core.dependencies import get_comando_service, get_demo_service
    from app.routers import guest_access_v2
    from app.services import guest_simulation_v2

    repo, sessions, _, service = setup_service()
    repo.configuration.return_value["permitir_control"] = 1
    sessions.validate.return_value["permisos"].update(
        control=True, demos=True, max_movimientos_demo=2, max_duracion_demo_segundos=3)
    catalog, demos = Mock(), Mock()
    command = {"id_comando": 1, "id_vehiculo": 1, "nombre": "AVANZAR", "codigo": 1, "activo": True}
    catalog.listar_por_vehiculo.return_value = [command, {**command, "id_comando": 2, "activo": False}]
    demo = {"id_demo": 1, "id_vehiculo": 1, "nombre": "Desplazamiento frontal", "activo": True}
    demos.preparar_ejecucion.return_value = {
        "demo": demo, "movimientos": [{"id_comando": 1, "comando": "AVANZAR", "codigo": 1,
                                       "orden": 1, "duracion_ms": 1000, "pausa_ms": 1000}]}
    monkeypatch.setattr(guest_access_v2, "get_settings", lambda: Mock(guest_control_vehicle_id=1))
    monkeypatch.setattr(guest_simulation_v2, "require_no_guest_reservation", lambda db: None)
    monkeypatch.setattr(app.state, "guest_simulation_v2", service, raising=False)
    monkeypatch.setitem(app.dependency_overrides, get_comando_service, lambda: catalog)
    monkeypatch.setitem(app.dependency_overrides, get_demo_service, lambda: demos)
    clock = Mock(return_value=10.0)
    monkeypatch.setattr(guest_simulation_v2, "monotonic", clock)

    client = TestClient(app)
    session = client.post("/invitado/v2/sesiones", json={"modulo": "control"}).json()
    path = "/invitado/v2/sesiones/" + session["id_sesion"]
    headers = {"Authorization": "Bearer " + session["access_token"]}
    command_path = path + "/comandos/1/simular"
    start_path = path + "/demos/1/ejecuciones"
    state_path = path + "/demo-en-curso"

    assert client.post(command_path).status_code == 401
    assert client.post(path + "/comandos/2/simular", headers=headers).status_code == 403
    assert client.post(command_path, headers=headers).json() == {
        "id_comando": 1, "comando": "AVANZAR", "codigo": 1,
        "simulacion": True, "confirmacion_fisica": False}

    sessions.validate.return_value["permisos"]["max_duracion_demo_segundos"] = 1
    assert client.post(start_path, headers=headers).status_code == 409
    sessions.validate.return_value["permisos"]["max_duracion_demo_segundos"] = 3
    sessions.validate.return_value["segundos_restantes"] = 2
    assert client.post(start_path, headers=headers).status_code == 409
    sessions.validate.return_value["segundos_restantes"] = 60
    started = client.post(start_path, headers=headers)
    assert started.status_code == 201
    execution = started.json()
    assert execution["indice"] == 1
    assert execution["en_pausa"] is False
    assert client.post(start_path, headers=headers).status_code == 409
    assert client.post(command_path, headers=headers).status_code == 409

    clock.return_value = 11.25
    assert client.get(state_path, headers=headers).json()["en_pausa"] is True
    cancel_path = state_path + "/" + execution["id_ejecucion"]
    assert client.delete(cancel_path, headers=headers).json()["estado"] == "cancelada"
    assert client.delete(cancel_path, headers=headers).json()["estado"] == "cancelada"
    assert client.post(start_path, headers=headers).status_code == 201
    assert client.delete(cancel_path, headers=headers).status_code == 409
    clock.return_value = 13.25
    assert client.get(state_path, headers=headers).json()["estado"] == "finalizada"
    assert client.delete(path, headers=headers).status_code == 200
    assert client.get(state_path, headers=headers).status_code == 401
    assert {call[0] for call in catalog.mock_calls} == {"listar_por_vehiculo"}
    assert {call[0] for call in demos.mock_calls} == {"preparar_ejecucion"}


def test_sol_audio_simulates_with_sol_permission_and_without_control(monkeypatch):
    from app.core.dependencies import get_comando_service, get_db, get_demo_service
    from app.core.exceptions import ForbiddenError
    from app.routers import guest_access_v2, voice_assistant
    from app.services import guest_simulation_v2

    _, sessions, _, service = setup_service()
    permissions = sessions.validate.return_value["permisos"]
    permissions.update(control=False, demos=False)
    original_validate = sessions.validate.return_value

    def validate(sid, token, vehicle, module, **kwargs):
        if not permissions.get(module):
            raise ForbiddenError("Permiso de sesión denegado")
        return original_validate

    sessions.validate.side_effect = validate
    catalog, demos = Mock(), Mock()
    catalog.listar_por_vehiculo.return_value = [
        {"id_comando": 1, "id_vehiculo": 1, "nombre": "AVANZAR", "codigo": 1, "activo": True}
    ]
    settings = Mock(guest_control_vehicle_id=1, voice_max_audio_bytes=2_000_000)
    monkeypatch.setattr(guest_access_v2, "get_settings", lambda: settings)
    monkeypatch.setattr(voice_assistant, "get_settings", lambda: settings)
    monkeypatch.setattr(voice_assistant, "_assert_guest_vehicle", Mock())
    interpreter = Mock(return_value={"transcripcion": "avanza", "comando": "AVANZAR"})
    monkeypatch.setattr(voice_assistant, "interpret_audio", interpreter)
    monkeypatch.setattr(guest_simulation_v2, "require_no_guest_reservation", lambda db: None)
    monkeypatch.setattr(app.state, "guest_simulation_v2", service, raising=False)
    monkeypatch.setitem(app.dependency_overrides, get_db, lambda: Mock())
    monkeypatch.setitem(app.dependency_overrides, get_comando_service, lambda: catalog)
    monkeypatch.setitem(app.dependency_overrides, get_demo_service, lambda: demos)
    client = TestClient(app)
    session = client.post("/invitado/v2/sesiones", json={"modulo": "sol"}).json()
    headers = {"Authorization": "Bearer " + session["access_token"], "X-Guest-Session": session["id_sesion"]}

    def submit():
        return client.post("/voice/interpret", headers=headers, files={"audio": ("orden.wav", b"audio", "audio/wav")},
                           data={"duration_ms": "1000", "simular": "true"})

    result = submit()
    assert result.status_code == 200
    assert result.json()["tipo"] == "comando_simulado"
    assert result.json()["comando"] == "AVANZAR"
    assert {call[0] for call in catalog.mock_calls} == {"listar_por_vehiculo"}

    interpreter.return_value = {"transcripcion": "ejecuta la demo uno"}
    assert submit().status_code == 403
    permissions["demos"] = True
    demos.listar.return_value = [
        {"id_demo": 1, "id_vehiculo": 1, "nombre": "Desplazamiento frontal", "activo": True}
    ]
    assert submit().json()["tipo"] == "demo_prueba"

    permissions["sol"] = False
    interpreter.reset_mock()
    assert submit().status_code == 403
    interpreter.assert_not_called()
