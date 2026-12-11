import asyncio
from app.websocket.websocket_manager import WebSocketManager

class Socket:
    def __init__(self): self.messages = []
    async def send_json(self, value): self.messages.append(value)

def test_same_account_same_vehicle_observer_and_controller_are_separate():
    m = WebSocketManager()
    phone, computer, stranger, other_vehicle = (Socket() for _ in range(4))
    assert m.registrar(1, phone, owner=7, session="phone")
    assert m.registrar(1, computer, owner=7, session="pc")
    assert not m.registrar(1, stranger, owner=8, session="other")
    assert not m.registrar(2, other_vehicle, owner=7, session="other")
    assert not m.registrar(1, Socket(), owner=7, session="phone")
    assert m.control_autorizado(1, 7, "phone")
    assert not m.control_autorizado(1, 7, "pc")
    assert not m.reservar_control_invitado(60)
    assert m.asignar_control(1, computer)
    assert not m.control_autorizado(1, 7, "phone")
    assert m.control_autorizado(1, 7, "pc")
    m.desconectar(1, phone)
    assert m.control_autorizado(1, 7, "pc")
    m.desconectar(1, computer)
    assert not m.control_autorizado(1, 7, "pc")

def test_observer_receives_ready_and_movement_without_configuring_or_duplicate_hardware():
    async def scenario():
        m = WebSocketManager()
        phone, computer, esp = Socket(), Socket(), Socket()
        assert m.registrar(1, phone, owner=7, session="phone")
        m._dispositivo, m._vehiculo_activo, m._dispositivo_listo = esp, 1, True
        assert m.registrar(1, computer, owner=7, session="pc")
        await m.informar_dispositivo(1, computer)
        await m.notificar_roles(1)
        assert computer.messages[0]["tipo"] == "dispositivo_listo"
        assert computer.messages[1]["control"] is False
        assert phone.messages[0]["control"] is True
        event = {"tipo":"movimiento","comando":"AVANZAR","id_vehiculo":1}
        result = await m.enviar_movimiento_real(1, event)
        assert result["clientes_notificados"] == 3
        assert esp.messages == [event]
        assert phone.messages[-1] == computer.messages[-1]
        m.desconectar(1, phone)
        assert not m.control_autorizado(1, 7, "pc")
        assert m.miembro(1, computer)
    asyncio.run(scenario())


def test_refresh_rotation_keeps_signed_session_family():
    from types import SimpleNamespace
    from unittest.mock import Mock
    from app.core.auth_crypto import decode_access_token
    from app.services.auth_service import AuthService
    service = AuthService.__new__(AuthService)
    service.repo = Mock()
    service.settings = SimpleNamespace(auth_secret_key=SimpleNamespace(get_secret_value=lambda: "x"*48),
                                       auth_access_ttl_minutes=30, auth_refresh_ttl_days=7)
    user = {"id_usuario":7, "email":"test@example.invalid", "roles":["user"]}
    service.repo.find_refresh_session.return_value = user
    service.repo.rotate_refresh_session.return_value = True
    first = service._issue(user, None)
    second = service._issue(user, None)
    _, renewed = service.refresh(first["refresh_token"], None)
    claims = [decode_access_token(t["access_token"], "x"*48) for t in [first, second, renewed]]
    assert claims[0]["sid"] != claims[1]["sid"]
    assert claims[0]["sid"] == claims[2]["sid"]
    assert claims[0]["jti"] != claims[2]["jti"]
    assert first["refresh_token"] != renewed["refresh_token"]
