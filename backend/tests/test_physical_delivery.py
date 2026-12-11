"""Pruebas sin hardware ni credenciales: orden de WSS y entrega diferenciada."""
import asyncio
from app.websocket.websocket_manager import WebSocketManager


class Socket:
    def __init__(self, callback=None, fail=False):
        self.messages = []
        self.callback = callback
        self.fail = fail

    async def send_json(self, message):
        if self.fail:
            raise ConnectionError("socket offline")
        self.messages.append(message)
        if self.callback:
            await self.callback(message)


def test_ack_rapido_no_se_sobrescribe_con_configurando():
    async def scenario():
        manager = WebSocketManager()
        browser = Socket()
        assert manager.registrar(1, browser, owner=1)

        async def ack(message):
            if message["tipo"] == "configuracion_vehiculo":
                await manager.confirmar_dispositivo(message["id_vehiculo"], device)

        device = Socket(ack)
        await manager.registrar_dispositivo(device)
        assert await manager.seleccionar_vehiculo(1)
        assert manager.listo_para_vehiculo(1)
        assert [m["tipo"] for m in browser.messages] == [
            "dispositivo_configurando", "dispositivo_listo"
        ]

        browser.messages.clear()
        second = Socket()
        async def ack_reconnect(message):
            await manager.confirmar_dispositivo(message["id_vehiculo"], second)
        second.callback = ack_reconnect
        await manager.registrar_dispositivo(second)
        assert [m["tipo"] for m in browser.messages] == [
            "dispositivo_configurando", "dispositivo_listo"
        ]
    asyncio.run(scenario())


def test_entrega_real_no_confunde_web_con_esp():
    async def scenario():
        manager = WebSocketManager()
        browser = Socket()
        assert manager.registrar(1, browser, owner=1)
        manager._vehiculo_activo = 1
        manager._dispositivo_listo = True
        command = {"tipo": "movimiento", "id_vehiculo": 1, "comando": "AVANZAR"}
        device = Socket()
        manager._dispositivo = device
        result = await manager.enviar_movimiento_real(1, command)
        assert result == {
            "evento_enviado_dispositivo": True, "confirmacion_fisica": False,
            "estado_persistido": True, "clientes_notificados": 2,
        }
        assert device.messages == [command]
        assert browser.messages[-1]["evento_enviado_dispositivo"] is True
        assert browser.messages[-1]["confirmacion_fisica"] is False

        device.fail = True
        result = await manager.enviar_movimiento_real(1, command)
        assert result["evento_enviado_dispositivo"] is False
        assert result["clientes_notificados"] == 0
        assert not manager.listo_para_vehiculo(1)
        assert browser.messages[-1]["tipo"] == "dispositivo_offline"
        assert len([m for m in browser.messages if m["tipo"] == "movimiento"]) == 1
    asyncio.run(scenario())
